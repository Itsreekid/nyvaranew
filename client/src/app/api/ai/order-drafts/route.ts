import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_ONLY, authorize, privateJson, serverError } from '@/lib/auth';
import { listDrafts } from '@/lib/ai/orders';

export const dynamic = 'force-dynamic';

/** GET: admin only (customer contact details). Orders taken by the assistant (?status=pending|created|rejected|failed). */
export async function GET(request: NextRequest) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const status = request.nextUrl.searchParams.get('status');
    if (status && !['pending', 'created', 'rejected', 'failed'].includes(status)) return NextResponse.json({ error: 'Statut invalide.' }, { status: 400 });
    return privateJson({ data: await listDrafts(status ?? undefined) });
  } catch (err) { return serverError('GET /api/ai/order-drafts', err, 'Commandes IA indisponibles (migration 021 appliquée ?).'); }
}
