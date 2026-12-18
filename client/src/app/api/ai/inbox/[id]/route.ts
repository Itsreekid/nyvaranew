import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_ONLY, authorize, isUuid, privateJson, serverError } from '@/lib/auth';
import { getConversationMessages, sendHumanReply, setConversationPause } from '@/lib/ai/channels/service';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/** GET: admin only. Messages of one conversation. */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
    return privateJson({ data: await getConversationMessages(id) });
  } catch (err) { return serverError('GET /api/ai/inbox/[id]', err); }
}

/** PATCH: admin only. { aiPaused: boolean } — take over from the AI, or give it back. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
    const body = await request.json().catch(() => null);
    if (typeof body?.aiPaused !== 'boolean') return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 });
    await setConversationPause(id, body.aiPaused);
    return privateJson({ success: true });
  } catch (err) { return serverError('PATCH /api/ai/inbox/[id]', err); }
}

/** POST: admin only. { text } — a team member replies to the customer (AI paused for this customer). */
export async function POST(request: NextRequest, { params }: Ctx) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
    const body = await request.json().catch(() => null);
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    if (!text || text.length > 1900) return NextResponse.json({ error: 'Message vide ou trop long.' }, { status: 400 });
    const r = await sendHumanReply(id, text);
    return r.ok ? privateJson({ success: true }) : NextResponse.json({ error: r.error ?? 'Envoi impossible.' }, { status: 409 });
  } catch (err) { return serverError('POST /api/ai/inbox/[id]', err); }
}
