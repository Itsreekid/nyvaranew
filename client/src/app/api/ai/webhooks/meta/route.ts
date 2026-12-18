import crypto from 'node:crypto';
import { after, NextRequest, NextResponse } from 'next/server';
import { verifyMetaSignature } from '@/lib/ai/channels/meta';
import { ingestWebhook, respond, type WebhookBody } from '@/lib/ai/channels/service';

export const dynamic = 'force-dynamic';
export const maxDuration = 120; // human-like reply delays run after the 200 response (after())

/** GET: Meta webhook verification (hub.challenge echo when the verify token matches). */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const expected = process.env.META_WEBHOOK_VERIFY_TOKEN ?? '';
  const given = sp.get('hub.verify_token') ?? '';
  const ok = sp.get('hub.mode') === 'subscribe' && expected.length > 0 && given.length === expected.length
    && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  return ok ? new NextResponse(sp.get('hub.challenge') ?? '', { status: 200, headers: { 'Content-Type': 'text/plain' } })
    : new NextResponse('Forbidden', { status: 403 });
}

/** POST: messages from Messenger / Instagram. Signed by Meta (X-Hub-Signature-256); answered 200 at once. */
export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (!verifyMetaSignature(raw, request.headers.get('x-hub-signature-256'))) {
    return new NextResponse('Invalid signature', { status: 401 });
  }
  let body: WebhookBody;
  try { body = JSON.parse(raw); } catch { return new NextResponse('Bad JSON', { status: 400 }); }
  try {
    const toAnswer = await ingestWebhook(body);
    // Meta expects a fast 200; the (deliberately human-paced) answers are sent after the response.
    for (const t of toAnswer) after(() => respond(t.conversationId, t.messageId));
  } catch (err) {
    console.error('[meta] webhook ingest failed:', (err as Error).message);
    // 200 anyway: Meta would otherwise retry and eventually disable the webhook. The event is logged.
  }
  return new NextResponse('EVENT_RECEIVED', { status: 200 });
}
