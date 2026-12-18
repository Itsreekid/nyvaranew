/**
 * Messenger / Instagram conversations for the AI Sales Agent.
 *
 * Inbound (webhook) → saved → if the account is in "ai" mode and no human is handling the
 * customer: wait like a person (this also groups messages sent in a row), answer with the same
 * engine as the AI Lab (verified facts, orders, vocabulary), and deliver with "typing…" and
 * human-like pauses. A reply typed by the team in Meta Business Suite pauses the AI for that
 * customer (12 h by default). Read-only mode stores messages without replying.
 */
import { sql } from '@/lib/db';
import { runTurn, type ProductCard } from '../engine';
import { loadExamples } from '../lab-store';
import { loadSettings } from '../settings';
import { normalizeUpload } from '../vision/recognize';
import { decryptSecret, encryptSecret } from './crypto';
import {
  downloadAttachment, MetaError, sendCards, sendImage, sendText, sendTyping, subscribePage, unsubscribePage, type MetaPage,
} from './meta';

export type Platform = 'messenger' | 'instagram';
const HUMAN_PAUSE_HOURS = Number(process.env.AI_HUMAN_PAUSE_HOURS ?? 12);
const sleep = (ms: number) => new Promise(r => setTimeout(r, Math.max(0, ms)));

// ── Accounts ───────────────────────────────────────────────────────────────────
export async function saveConnectedPages(pages: MetaPage[], adminUserId: string | null): Promise<{ messenger: number; instagram: number; errors: string[] }> {
  let messenger = 0, instagram = 0;
  const errors: string[] = [];
  for (const page of pages) {
    const tokenEnc = encryptSecret(page.access_token);
    try { await subscribePage(page.id, page.access_token); }
    catch (e) { errors.push(`${page.name}: ${(e as Error).message}`); }
    await sql`
      INSERT INTO ai_channel_accounts (platform, external_id, page_id, name, token_enc, connected_by, status, last_error)
      VALUES ('messenger', ${page.id}, ${page.id}, ${page.name}, ${tokenEnc}, ${adminUserId}, 'connected', NULL)
      ON CONFLICT (platform, external_id) DO UPDATE SET name = EXCLUDED.name, token_enc = EXCLUDED.token_enc,
        status = 'connected', last_error = NULL, connected_by = EXCLUDED.connected_by, connected_at = now()`;
    messenger++;
    const ig = page.instagram_business_account;
    if (ig?.id) {
      await sql`
        INSERT INTO ai_channel_accounts (platform, external_id, page_id, name, token_enc, connected_by, status, last_error)
        VALUES ('instagram', ${ig.id}, ${page.id}, ${ig.username ? `@${ig.username}` : page.name}, ${tokenEnc}, ${adminUserId}, 'connected', NULL)
        ON CONFLICT (platform, external_id) DO UPDATE SET name = EXCLUDED.name, page_id = EXCLUDED.page_id, token_enc = EXCLUDED.token_enc,
          status = 'connected', last_error = NULL, connected_by = EXCLUDED.connected_by, connected_at = now()`;
      instagram++;
    }
  }
  return { messenger, instagram, errors };
}

export async function listAccounts() {
  return sql`
    SELECT a.id, a.platform, a.external_id, a.page_id, a.name, a.mode, a.status, a.last_error, a.last_event_at, a.connected_at,
      (SELECT count(*)::int FROM ai_channel_conversations c WHERE c.account_id = a.id) AS conversations
    FROM ai_channel_accounts a WHERE a.status <> 'disconnected' ORDER BY a.platform, a.name`;
}

export async function setAccountMode(id: string, mode: string) {
  if (!['off', 'read_only', 'ai'].includes(mode)) return null;
  const [row] = await sql`UPDATE ai_channel_accounts SET mode = ${mode} WHERE id = ${id}::uuid RETURNING id, mode`;
  return row ?? null;
}

export async function disconnectAccount(id: string) {
  const [a] = await sql<{ page_id: string; token_enc: string; platform: string }[]>`SELECT page_id, token_enc, platform FROM ai_channel_accounts WHERE id = ${id}::uuid`;
  if (!a) return false;
  // The Page subscription is removed only when no other account still uses it.
  const [{ others }] = await sql<{ others: number }[]>`
    SELECT count(*)::int AS others FROM ai_channel_accounts WHERE page_id = ${a.page_id} AND id <> ${id}::uuid AND status <> 'disconnected'`;
  if (!others) { try { await unsubscribePage(a.page_id, decryptSecret(a.token_enc)); } catch { /* token already invalid */ } }
  await sql`UPDATE ai_channel_accounts SET status = 'disconnected', mode = 'off', token_enc = '' WHERE id = ${id}::uuid`;
  return true;
}

// ── Webhook events ─────────────────────────────────────────────────────────────
interface MessagingEvent {
  sender?: { id: string }; recipient?: { id: string }; timestamp?: number;
  message?: { mid?: string; text?: string; is_echo?: boolean; app_id?: number; attachments?: { type: string; payload?: { url?: string } }[] };
  postback?: { title?: string; payload?: string; mid?: string };
}
export interface WebhookBody { object?: string; entry?: { id: string; messaging?: MessagingEvent[] }[] }

/** Save the events of one webhook delivery. Returns the conversations that need an AI answer. */
export async function ingestWebhook(body: WebhookBody): Promise<{ conversationId: string; messageId: number }[]> {
  const platform: Platform | null = body.object === 'page' ? 'messenger' : body.object === 'instagram' ? 'instagram' : null;
  if (!platform) return [];
  const toAnswer: { conversationId: string; messageId: number }[] = [];
  for (const entry of body.entry ?? []) {
    const [account] = await sql<{ id: string; mode: string; external_id: string }[]>`
      SELECT id, mode, external_id FROM ai_channel_accounts WHERE platform = ${platform} AND external_id = ${entry.id} AND status = 'connected'`;
    if (!account || account.mode === 'off') continue;
    await sql`UPDATE ai_channel_accounts SET last_event_at = now() WHERE id = ${account.id}`;
    for (const ev of entry.messaging ?? []) {
      const msg = ev.message;
      const isEcho = !!msg?.is_echo;
      // Echo = a message sent BY the page. Ours are already stored (same mid); anything else was typed by the team.
      const customerId = isEcho ? ev.recipient?.id : ev.sender?.id;
      if (!customerId || customerId === account.external_id) continue;
      const text = (msg?.text ?? ev.postback?.title ?? '').slice(0, 2000);
      const attachments = (msg?.attachments ?? []).filter(a => a.payload?.url).map(a => ({ type: a.type, url: a.payload!.url! })).slice(0, 4);
      const mid = msg?.mid ?? ev.postback?.mid ?? null;
      if (!text && !attachments.length) continue;

      const [conv] = await sql<{ id: string }[]>`
        INSERT INTO ai_channel_conversations (account_id, external_user_id, last_message_at, last_customer_message_at, unread)
        VALUES (${account.id}, ${customerId}, now(), ${isEcho ? null : sql`now()`}, ${isEcho ? 0 : 1})
        ON CONFLICT (account_id, external_user_id) DO UPDATE SET last_message_at = now(),
          last_customer_message_at = CASE WHEN ${isEcho} THEN ai_channel_conversations.last_customer_message_at ELSE now() END,
          unread = ai_channel_conversations.unread + CASE WHEN ${isEcho} THEN 0 ELSE 1 END
        RETURNING id`;

      if (isEcho) {
        if (mid) {
          const [ours] = await sql`SELECT id FROM ai_channel_messages WHERE external_mid = ${mid}`;
          if (ours) continue;
        }
        // A human answered from Business Suite / the Instagram app: hand the customer to the team.
        await sql`INSERT INTO ai_channel_messages (conversation_id, direction, author, text, attachments, external_mid, status)
          VALUES (${conv.id}, 'out', 'human', ${text}, ${attachments.length ? sql.json(attachments) : null}, ${mid}, 'sent')
          ON CONFLICT (external_mid) DO NOTHING`;
        await sql`UPDATE ai_channel_conversations SET ai_paused_until = now() + make_interval(hours => ${HUMAN_PAUSE_HOURS}) WHERE id = ${conv.id}`;
        continue;
      }
      const [saved] = await sql<{ id: number }[]>`
        INSERT INTO ai_channel_messages (conversation_id, direction, author, text, attachments, external_mid, status)
        VALUES (${conv.id}, 'in', 'customer', ${text}, ${attachments.length ? sql.json(attachments) : null}, ${mid}, 'received')
        ON CONFLICT (external_mid) DO NOTHING RETURNING id`;
      if (!saved) continue; // Meta re-delivered the same message
      if (account.mode === 'ai') toAnswer.push({ conversationId: conv.id, messageId: Number(saved.id) });
    }
  }
  return toAnswer;
}

// ── Responder ──────────────────────────────────────────────────────────────────
const answering = new Set<string>();

export async function respond(conversationId: string, triggerMessageId: number): Promise<void> {
  const settings = await loadSettings();
  // Wait like a person before answering: customers often send 2–3 messages in a row.
  const groupWaitMs = Math.min(15_000, (settings.assistant.replyDelayMinSec ?? 0) * 1000);
  const started = Date.now();
  await sleep(groupWaitMs);
  const [newer] = await sql`SELECT id FROM ai_channel_messages WHERE conversation_id = ${conversationId}::uuid AND direction = 'in' AND id > ${triggerMessageId} LIMIT 1`;
  if (newer) return;                                 // the latest message's handler answers all of them
  if (answering.has(conversationId)) return;
  answering.add(conversationId);
  try {
    const [conv] = await sql<{ id: string; external_user_id: string; state: unknown; ai_paused_until: Date | null; last_customer_message_at: Date | null;
      mode: string; status: string; token_enc: string }[]>`
      SELECT c.id, c.external_user_id, c.state, c.ai_paused_until, c.last_customer_message_at, a.mode, a.status, a.token_enc
      FROM ai_channel_conversations c JOIN ai_channel_accounts a ON a.id = c.account_id WHERE c.id = ${conversationId}::uuid`;
    if (!conv || conv.mode !== 'ai' || conv.status !== 'connected') return;
    // Master switch (AI Sales Center header): off = the message stays saved, nobody is answered automatically.
    if (!(await loadSettings()).assistant.autoReply) return;
    if (conv.ai_paused_until && conv.ai_paused_until > new Date()) return;
    // Meta 24-hour rule: the AI only answers inside the customer service window.
    if (!conv.last_customer_message_at || Date.now() - conv.last_customer_message_at.getTime() > 23.5 * 3600_000) return;

    const history = await sql<{ id: number; direction: string; text: string; attachments: { type: string; url: string }[] | null }[]>`
      SELECT id, direction, text, attachments FROM ai_channel_messages WHERE conversation_id = ${conversationId}::uuid ORDER BY id DESC LIMIT 60`;
    history.reverse();
    const lastOut = [...history].reverse().find(m => m.direction === 'out');
    const pending = history.filter(m => m.direction === 'in' && (!lastOut || m.id > lastOut.id));
    if (!pending.length) return;
    const previous = history.filter(m => !pending.includes(m)).slice(-40)
      .map(m => ({ role: (m.direction === 'in' ? 'user' : 'assistant') as 'user' | 'assistant', text: m.text || (m.attachments?.length ? '[image]' : '') }));

    const token = decryptSecret(conv.token_enc);
    const recipient = conv.external_user_id;
    await sendTyping(token, recipient);

    let image = null;
    const imageUrl = [...pending].reverse().flatMap(m => m.attachments ?? []).find(a => a.type === 'image')?.url;
    if (imageUrl) {
      try { image = await normalizeUpload(await downloadAttachment(imageUrl, settings.limits.maxImageBytes), settings.limits.maxImageBytes, settings.limits.maxImageSide); }
      catch { image = null; }
    }

    const result = await runTurn({ conversationId, state: conv.state, history: previous,
      userTexts: pending.map(m => m.text).filter(Boolean), image, examples: await loadExamples(), source: 'channel', settings });
    await sql`UPDATE ai_channel_conversations SET state = ${sql.json(result.state as never)}, last_message_at = now(), unread = 0 WHERE id = ${conversationId}::uuid`;

    // Deliver like a person: typing…, first message after its delay (minus the time already waited), then the next ones.
    const parts = result.reply.split(/\n{2,}/).filter(Boolean);
    const delays = result.diagnostics.deliveryDelaysMs ?? [];
    for (let i = 0; i < parts.length; i++) {
      await sendTyping(token, recipient);
      await sleep((delays[i] ?? 0) - (i === 0 ? Date.now() - started : 0));
      await deliver(conversationId, token, recipient, { text: parts[i] }, i === 0 ? result.diagnostics : null);
    }
    if (result.cards.length) await deliver(conversationId, token, recipient, { cards: result.cards }, null);
    for (const url of result.images.slice(0, 3)) await deliver(conversationId, token, recipient, { imageUrl: url }, null);
  } catch (error) {
    console.error('[ai-channels] respond failed:', (error as Error).message);
  } finally {
    answering.delete(conversationId);
  }
}

async function deliver(conversationId: string, token: string, recipient: string,
  m: { text?: string; cards?: ProductCard[]; imageUrl?: string }, diagnostics: unknown, author: 'ai' | 'human' = 'ai') {
  let mid: string | null = null, status = 'sent', error: string | null = null;
  try {
    const r = m.text ? await sendText(token, recipient, m.text)
      : m.cards ? await sendCards(token, recipient, m.cards.map(c => ({ title: c.title, imageUrl: c.image, url: c.url,
        subtitle: `${c.price} DT${c.originalPrice ? ` (au lieu de ${c.originalPrice} DT)` : ''}${c.available ? '' : ' · indisponible'}` })))
      : await sendImage(token, recipient, m.imageUrl!);
    mid = r.message_id ?? null;
  } catch (e) {
    status = 'failed'; error = (e as Error).message.slice(0, 300);
    if (e instanceof MetaError && (e.code === 190 || e.status === 401)) {
      await sql`UPDATE ai_channel_accounts a SET status = 'error', last_error = 'Token Meta expiré ou révoqué : reconnectez la page.'
        FROM ai_channel_conversations c WHERE c.id = ${conversationId}::uuid AND a.id = c.account_id`;
    }
  }
  await sql`INSERT INTO ai_channel_messages (conversation_id, direction, author, text, cards, external_mid, status, error, diagnostics)
    VALUES (${conversationId}::uuid, 'out', ${author}, ${m.text ?? (m.imageUrl ? '[image]' : '')}, ${m.cards ? sql.json(m.cards as never) : null},
            ${mid}, ${status}, ${error}, ${diagnostics ? sql.json(diagnostics as never) : null})`;
  return { ok: status === 'sent', error };
}

// ── Inbox (admin) ─────────────────────────────────────────────────────────────
export async function listConversations() {
  return sql`
    SELECT c.id, c.external_user_id, c.ai_paused_until, c.last_message_at, c.last_customer_message_at, c.unread, a.platform, a.name AS account_name, a.mode,
      (SELECT m.text FROM ai_channel_messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_text
    FROM ai_channel_conversations c JOIN ai_channel_accounts a ON a.id = c.account_id
    ORDER BY c.last_message_at DESC LIMIT 200`;
}

export async function getConversationMessages(id: string) {
  await sql`UPDATE ai_channel_conversations SET unread = 0 WHERE id = ${id}::uuid`;
  return sql`SELECT id, direction, author, text, attachments, cards, status, error, diagnostics, created_at
    FROM ai_channel_messages WHERE conversation_id = ${id}::uuid ORDER BY id DESC LIMIT 200`.then(r => r.reverse());
}

export async function setConversationPause(id: string, paused: boolean) {
  await sql`UPDATE ai_channel_conversations SET ai_paused_until = ${paused ? sql`now() + interval '100 years'` : null} WHERE id = ${id}::uuid`;
}

/** A team member replies from the AI Sales Center inbox (the AI stays paused for this customer). */
export async function sendHumanReply(id: string, text: string) {
  const [conv] = await sql<{ external_user_id: string; token_enc: string; last_customer_message_at: Date | null }[]>`
    SELECT c.external_user_id, a.token_enc, c.last_customer_message_at FROM ai_channel_conversations c
    JOIN ai_channel_accounts a ON a.id = c.account_id WHERE c.id = ${id}::uuid AND a.status = 'connected'`;
  if (!conv) return { ok: false, error: 'Conversation introuvable ou compte déconnecté.' };
  if (!conv.last_customer_message_at || Date.now() - conv.last_customer_message_at.getTime() > 24 * 3600_000) {
    return { ok: false, error: 'Plus de 24 h depuis le dernier message du client : Meta n’autorise plus de réponse ici. Répondez depuis Business Suite.' };
  }
  await sql`UPDATE ai_channel_conversations SET ai_paused_until = now() + make_interval(hours => ${HUMAN_PAUSE_HOURS}) WHERE id = ${id}::uuid`;
  return deliver(id, decryptSecret(conv.token_enc), conv.external_user_id, { text }, null, 'human');
}
