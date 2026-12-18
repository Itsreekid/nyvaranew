import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_ONLY, authorize, isUuid, privateJson, serverError } from '@/lib/auth';
import { deleteConversation, getConversation, updateConversation } from '@/lib/ai/lab-store';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/** GET: admin only. Conversation with its messages (resume). */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
    const data = await getConversation(id);
    return data ? privateJson({ data }) : NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
  } catch (err) { return serverError('GET /api/ai/lab/conversations/[id]', err); }
}

/** PATCH: admin only. { title } | { reset: true } | { archived } */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
    const body = await request.json().catch(() => null);
    if (!body || (body.title !== undefined && typeof body.title !== 'string')
      || (body.reset !== undefined && body.reset !== true) || (body.archived !== undefined && typeof body.archived !== 'boolean')) {
      return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 });
    }
    const row = await updateConversation(id, body);
    return row ? privateJson({ data: row }) : NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
  } catch (err) { return serverError('PATCH /api/ai/lab/conversations/[id]', err); }
}

/** DELETE: admin only. Deletes a test conversation and its images. */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
    await deleteConversation(id);
    return privateJson({ success: true });
  } catch (err) { return serverError('DELETE /api/ai/lab/conversations/[id]', err); }
}
