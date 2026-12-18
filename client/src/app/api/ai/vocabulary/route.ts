import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_ONLY, authorize, privateJson, serverError } from '@/lib/auth';
import { addTerm, listVocabulary } from '@/lib/ai/vocabulary';

export const dynamic = 'force-dynamic';

/** GET: admin only. Learned vocabulary (?status=suggested|approved|rejected). */
export async function GET(request: NextRequest) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const status = request.nextUrl.searchParams.get('status');
    if (status && !['suggested', 'approved', 'rejected'].includes(status)) return NextResponse.json({ error: 'Statut invalide.' }, { status: 400 });
    return privateJson({ data: await listVocabulary(status ?? undefined) });
  } catch (err) { return serverError('GET /api/ai/vocabulary', err, 'Vocabulaire indisponible (migration 021 appliquée ?).'); }
}

/** POST: admin only. Teach a word directly: { term, kind, value } (approved at once). */
export async function POST(request: NextRequest) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const body = await request.json().catch(() => null);
    const result = await addTerm(body ?? {}, auth.session.userId);
    if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status as number });
    return privateJson({ data: result }, { status: 201 });
  } catch (err) { return serverError('POST /api/ai/vocabulary', err); }
}
