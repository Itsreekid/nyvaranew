import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_ONLY, authorize, isUuid, privateJson, serverError } from '@/lib/auth';
import { deleteTerm, updateTerm } from '@/lib/ai/vocabulary';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/** PATCH: admin only. Approve/reject a suggestion or change its meaning: { status?, kind?, value? }. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
    const body = await request.json().catch(() => null);
    const result = await updateTerm(id, body ?? {});
    if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status as number });
    return privateJson({ data: result });
  } catch (err) { return serverError('PATCH /api/ai/vocabulary/[id]', err); }
}

/** DELETE: admin only. */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
    await deleteTerm(id);
    return privateJson({ success: true });
  } catch (err) { return serverError('DELETE /api/ai/vocabulary/[id]', err); }
}
