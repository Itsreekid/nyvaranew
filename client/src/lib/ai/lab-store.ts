/**
 * AI Lab persistence (ai_lab_* tables): test conversations only, never mixed with
 * real customer data. It also handles duplicate-request protection and
 * per-conversation serialization.
 */
import { sql } from '@/lib/db';
import { runTurn, type TurnResult } from './engine';
import type { Example } from './prompt';
import { loadSettings } from './settings';
import { normalizeUpload } from './vision/recognize';

export interface LabMessage {
  id: number; role: 'user' | 'assistant'; text: string; attachmentId: string | null;
  cards: unknown[]; images: string[]; diagnostics: unknown; createdAt: string;
}

const mapMessage = (r: Record<string, unknown>): LabMessage => ({
  id: Number(r.id), role: r.role as LabMessage['role'], text: String(r.text ?? ''), attachmentId: (r.attachment_id as string) ?? null,
  cards: (r.cards as unknown[]) ?? [], images: (r.images as string[]) ?? [], diagnostics: r.diagnostics ?? null,
  createdAt: new Date(r.created_at as string).toISOString(),
});

export async function listConversations() {
  return sql`
    SELECT c.id, c.title, c.updated_at, c.created_at,
      (SELECT count(*)::int FROM ai_lab_messages m WHERE m.conversation_id = c.id) AS message_count
    FROM ai_lab_conversations c WHERE NOT c.archived ORDER BY c.updated_at DESC LIMIT 200`;
}

export async function createConversation(adminUserId: string | null, title?: string) {
  const [row] = await sql`
    INSERT INTO ai_lab_conversations (title, created_by) VALUES (${(title ?? '').trim().slice(0, 120) || 'Nouvelle conversation'}, ${adminUserId})
    RETURNING id, title, created_at, updated_at`;
  return row;
}

export async function getConversation(id: string) {
  const [conversation] = await sql`SELECT id, title, state, created_at, updated_at FROM ai_lab_conversations WHERE id = ${id}::uuid AND NOT archived`;
  if (!conversation) return null;
  const messages = (await sql`
    SELECT id, role, text, attachment_id, cards, images, diagnostics, created_at
    FROM ai_lab_messages WHERE conversation_id = ${id}::uuid ORDER BY id`).map(mapMessage);
  return { conversation, messages };
}

export async function updateConversation(id: string, patch: { title?: string; reset?: boolean; archived?: boolean }) {
  return sql.begin(async tx => {
    if (patch.reset) {
      await tx`DELETE FROM ai_lab_messages WHERE conversation_id = ${id}::uuid`;
      await tx`DELETE FROM ai_lab_attachments WHERE conversation_id = ${id}::uuid`;
      await tx`UPDATE ai_lab_conversations SET state = '{}'::jsonb, updated_at = now() WHERE id = ${id}::uuid`;
    }
    if (patch.title !== undefined) await tx`UPDATE ai_lab_conversations SET title = ${patch.title.trim().slice(0, 120) || 'Conversation'}, updated_at = now() WHERE id = ${id}::uuid`;
    if (patch.archived !== undefined) await tx`UPDATE ai_lab_conversations SET archived = ${patch.archived}, updated_at = now() WHERE id = ${id}::uuid`;
    const [row] = await tx`SELECT id, title, updated_at FROM ai_lab_conversations WHERE id = ${id}::uuid`;
    return row ?? null;
  });
}

export async function deleteConversation(id: string) {
  await sql`DELETE FROM ai_lab_conversations WHERE id = ${id}::uuid`;
}

export async function getAttachment(id: string) {
  const [row] = await sql<{ mime: string; bytes: Buffer }[]>`SELECT mime, bytes FROM ai_lab_attachments WHERE id = ${id}::uuid`;
  return row ?? null;
}

export async function loadExamples(limit = 8): Promise<Example[]> {
  try {
    const rows = await sql<{ customer_text: string; reply_text: string; tags: string[] }[]>`
      SELECT customer_text, reply_text, tags FROM ai_examples WHERE active ORDER BY created_at DESC LIMIT ${limit}`;
    return rows.map(r => ({ customer: r.customer_text, reply: r.reply_text, tags: r.tags }));
  } catch { return []; }
}

// One turn at a time per conversation within this server process.
const inFlight = new Map<string, Promise<unknown>>();

export class LabError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export async function processLabMessage(input: {
  conversationId: string; texts: string[]; image?: Buffer | null; requestId: string; adminUserId: string | null;
}): Promise<{ user: LabMessage; assistant: LabMessage; result?: TurnResult; duplicate: boolean }> {
  const { conversationId, requestId } = input;
  const texts = input.texts.map(t => t.trim()).filter(Boolean).map(t => t.slice(0, 2000)).slice(0, 10);
  if (!texts.length && !input.image) throw new LabError(400, 'Message vide.');

  // Duplicate protection: the same client request id is answered once.
  const existing = await sql`
    SELECT id, role, text, attachment_id, cards, images, diagnostics, created_at FROM ai_lab_messages
    WHERE conversation_id = ${conversationId}::uuid AND client_request_id = ${requestId} ORDER BY id`;
  if (existing.length) {
    const user = existing.find(r => r.role === 'user'), assistant = existing.find(r => r.role === 'assistant');
    if (user && assistant) return { user: mapMessage(user), assistant: mapMessage(assistant), duplicate: true };
    throw new LabError(409, 'Cette requête est déjà en cours de traitement.');
  }
  if (inFlight.has(conversationId)) throw new LabError(409, 'Une réponse est déjà en cours pour cette conversation.');

  const job = (async () => {
    const found = await getConversation(conversationId);
    if (!found) throw new LabError(404, 'Conversation introuvable.');
    const settings = await loadSettings();

    let attachmentId: string | null = null;
    let normalized = null;
    if (input.image) {
      try {
        normalized = await normalizeUpload(input.image, settings.limits.maxImageBytes, settings.limits.maxImageSide);
      } catch (error) { throw new LabError(400, (error as Error).message); }
      const [att] = await sql`
        INSERT INTO ai_lab_attachments (conversation_id, sha256, mime, width, height, bytes)
        VALUES (${conversationId}::uuid, ${normalized.sha256}, ${normalized.mimeType}, ${normalized.width}, ${normalized.height}, ${normalized.buffer})
        RETURNING id`;
      attachmentId = att.id;
    }
    const [userRow] = await sql`
      INSERT INTO ai_lab_messages (conversation_id, role, text, attachment_id, client_request_id)
      VALUES (${conversationId}::uuid, 'user', ${texts.join('\n')}, ${attachmentId}, ${requestId})
      RETURNING id, role, text, attachment_id, cards, images, diagnostics, created_at`;

    const history = found.messages.slice(-40).map(m => ({ role: m.role, text: m.text || (m.attachmentId ? '[image]' : ''), createdAt: m.createdAt }));
    const result = await runTurn({
      conversationId, state: found.conversation.state, history, userTexts: texts, image: normalized,
      examples: await loadExamples(), source: 'lab', settings,
    });

    const [assistantRow] = await sql`
      INSERT INTO ai_lab_messages (conversation_id, role, text, cards, images, diagnostics, client_request_id)
      VALUES (${conversationId}::uuid, 'assistant', ${result.reply.slice(0, 4000)}, ${sql.json(result.cards as never)},
              ${sql.json(result.images as never)}, ${sql.json(result.diagnostics as never)}, ${requestId})
      RETURNING id, role, text, attachment_id, cards, images, diagnostics, created_at`;
    const autoTitle = found.messages.length === 0 && found.conversation.title === 'Nouvelle conversation'
      ? (texts[0] ?? 'Image').slice(0, 60) : null;
    await sql`
      UPDATE ai_lab_conversations SET state = ${sql.json(result.state as never)}, updated_at = now()
        ${autoTitle ? sql`, title = ${autoTitle}` : sql``}
      WHERE id = ${conversationId}::uuid`;
    return { user: mapMessage(userRow), assistant: mapMessage(assistantRow), result, duplicate: false };
  })();
  inFlight.set(conversationId, job);
  try { return await job; } finally { inFlight.delete(conversationId); }
}
