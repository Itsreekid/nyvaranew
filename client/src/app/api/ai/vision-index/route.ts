import { NextRequest } from 'next/server';
import { ADMIN_ONLY, authorize, privateJson, serverError } from '@/lib/auth';
import { indexStatus, syncIndex } from '@/lib/ai/vision/index-store';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** GET: admin only. Catalog image index status. */
export async function GET() {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    return privateJson({ data: await indexStatus() });
  } catch (err) { return serverError('GET /api/ai/vision-index', err); }
}

/** POST: admin only. Synchronize the image index with the live catalog ({ retryFailed?: boolean }). */
export async function POST(request: NextRequest) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const body = await request.json().catch(() => ({}));
    // Also re-verifies the 25 oldest images (replaced behind the same URL → re-hashed).
    return privateJson({ data: await syncIndex({ maxNew: 400, retryFailed: body?.retryFailed === true, recheck: 25 }) });
  } catch (err) { return serverError('POST /api/ai/vision-index', err); }
}
