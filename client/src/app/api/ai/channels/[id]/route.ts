import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_ONLY, authorize, isUuid, privateJson, serverError } from '@/lib/auth';
import { disconnectAccount, setAccountMode } from '@/lib/ai/channels/service';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/** PATCH: admin only. { mode: 'off' | 'read_only' | 'ai' } */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
    const body = await request.json().catch(() => null);
    const row = await setAccountMode(id, String(body?.mode ?? ''));
    return row ? privateJson({ data: row }) : NextResponse.json({ error: 'Mode invalide ou compte introuvable.' }, { status: 400 });
  } catch (err) { return serverError('PATCH /api/ai/channels/[id]', err); }
}

/** DELETE: admin only. Disconnects the account (token erased, webhook subscription removed). */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
    return (await disconnectAccount(id)) ? privateJson({ success: true }) : NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
  } catch (err) { return serverError('DELETE /api/ai/channels/[id]', err); }
}
