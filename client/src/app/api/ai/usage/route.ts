import { ADMIN_ONLY, authorize, privateJson, serverError } from '@/lib/auth';
import { loadSettings } from '@/lib/ai/settings';
import { usageSummary } from '@/lib/ai/usage';

export const dynamic = 'force-dynamic';

/** GET: admin only. API usage, quota counters, latency and recent errors. */
export async function GET() {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    return privateJson({ data: await usageSummary(await loadSettings()) });
  } catch (err) { return serverError('GET /api/ai/usage', err); }
}
