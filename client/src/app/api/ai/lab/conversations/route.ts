import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_ONLY, authorize, privateJson, serverError } from '@/lib/auth';
import { createConversation, listConversations } from '@/lib/ai/lab-store';

export const dynamic = 'force-dynamic';

/** GET: admin only. AI Lab test conversations. */
export async function GET() {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    return privateJson({ data: await listConversations() });
  } catch (err) { return serverError('GET /api/ai/lab/conversations', err, 'AI Lab indisponible (migration 020 appliquée ?).'); }
}

/** POST: admin only. Start a new test conversation. */
export async function POST(request: NextRequest) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const body = await request.json().catch(() => ({}));
    if (body?.title !== undefined && typeof body.title !== 'string') return NextResponse.json({ error: 'Titre invalide.' }, { status: 400 });
    return privateJson({ data: await createConversation(auth.session.userId, body?.title) }, { status: 201 });
  } catch (err) { return serverError('POST /api/ai/lab/conversations', err); }
}
