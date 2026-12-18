import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_ONLY, authorize, isUuid, privateJson, serverError } from '@/lib/auth';
import { createDraftOrder, rejectDraft } from '@/lib/ai/orders';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/** POST: admin only. { action: 'create' } creates the real order (checkout rules, stock) · { action: 'reject' }. */
export async function POST(request: NextRequest, { params }: Ctx) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'Introuvable.' }, { status: 404 });
    const body = await request.json().catch(() => null);
    if (body?.action === 'create') {
      const r = await createDraftOrder(id, auth.session.userId);
      return r.ok ? privateJson({ data: { orderId: r.orderId } }) : NextResponse.json({ error: r.error }, { status: r.status });
    }
    if (body?.action === 'reject') {
      return (await rejectDraft(id, auth.session.userId))
        ? privateJson({ success: true }) : NextResponse.json({ error: 'Ce brouillon a déjà été traité.' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Action invalide.' }, { status: 400 });
  } catch (err) { return serverError('POST /api/ai/order-drafts/[id]', err); }
}
