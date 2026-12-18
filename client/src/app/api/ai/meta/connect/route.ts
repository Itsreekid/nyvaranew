import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_ONLY, authorize } from '@/lib/auth';
import { metaConfigStatus, metaReady, oauthDialogUrl } from '@/lib/ai/channels/meta';

export const dynamic = 'force-dynamic';
const STATE_COOKIE = 'nyvara_meta_oauth';

/** GET: admin only. Opens Facebook Login for Business (in the popup) to connect the NYVARA Page and Instagram. */
export async function GET(request: NextRequest) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  if (!metaReady()) {
    return new NextResponse(`<p style="font-family:sans-serif">Configuration Meta incomplète : ${JSON.stringify(metaConfigStatus())}. Voir AI Sales Center → Canaux.</p>`,
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
  const state = crypto.randomBytes(24).toString('base64url');
  const res = NextResponse.redirect(oauthDialogUrl(state, request.nextUrl.origin));
  res.cookies.set(STATE_COOKIE, state, { httpOnly: true, secure: request.nextUrl.protocol === 'https:', sameSite: 'lax', path: '/api/ai/meta', maxAge: 600 });
  res.headers.set('Cache-Control', 'no-store');
  return res;
}
