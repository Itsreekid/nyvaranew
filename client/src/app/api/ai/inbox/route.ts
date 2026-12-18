import { ADMIN_ONLY, authorize, privateJson, serverError } from '@/lib/auth';
import { listConversations } from '@/lib/ai/channels/service';

export const dynamic = 'force-dynamic';

/** GET: admin only. Messenger / Instagram conversations (most recent first). */
export async function GET() {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    return privateJson({ data: await listConversations() });
  } catch (err) { return serverError('GET /api/ai/inbox', err, 'Messages indisponibles (migration 022 appliquée ?).'); }
}
