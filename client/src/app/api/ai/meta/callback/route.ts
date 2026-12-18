import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_ONLY, authorize } from '@/lib/auth';
import { exchangeCode, listPages } from '@/lib/ai/channels/meta';
import { saveConnectedPages } from '@/lib/ai/channels/service';

export const dynamic = 'force-dynamic';
const STATE_COOKIE = 'nyvara_meta_oauth';

const esc = (s: string) => s.replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Small page shown in the popup: tells the AI Sales Center window the result, then closes itself. */
function popup(ok: boolean, message: string, status = 200) {
  const payload = JSON.stringify({ type: 'nyvara-meta', ok, message }).replace(/</g, '\\u003c');
  const html = `<!doctype html><meta charset="utf-8"><title>NYVARA · Meta</title>
<body style="font-family:system-ui,sans-serif;padding:32px;color:#111"><h2>${ok ? '✅ Connecté' : '⚠️ Connexion impossible'}</h2><p>${esc(message)}</p>
<p style="color:#666">Vous pouvez fermer cette fenêtre.</p>
<script>try{if(window.opener){window.opener.postMessage(${payload},location.origin);setTimeout(function(){window.close()},1200)}}catch(e){}</script></body>`;
  const res = new NextResponse(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
  res.cookies.delete({ name: STATE_COOKIE, path: '/api/ai/meta' });
  return res;
}

/** GET: admin only. Facebook redirects here after the owner chose the Page / Instagram account. */
export async function GET(request: NextRequest) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return popup(false, 'Réservé à un administrateur connecté : reconnectez-vous puis réessayez.', auth.response.status);
  const sp = request.nextUrl.searchParams;
  const expected = request.cookies.get(STATE_COOKIE)?.value ?? '';
  const state = sp.get('state') ?? '';
  if (!expected || expected.length !== state.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(state))) {
    return popup(false, 'Lien expiré ou invalide. Relancez la connexion depuis AI Sales Center → Canaux.', 400);
  }
  if (sp.get('error')) return popup(false, `Connexion annulée sur Facebook (${sp.get('error_reason') ?? sp.get('error')}).`, 400);
  const code = sp.get('code');
  if (!code) return popup(false, 'Réponse Facebook incomplète.', 400);
  try {
    const userToken = await exchangeCode(code, request.nextUrl.origin);
    const pages = await listPages(userToken);
    if (!pages.length) return popup(false, 'Aucune page Facebook autorisée. Relancez et cochez la page NYVARA (et son compte Instagram).', 400);
    const r = await saveConnectedPages(pages, auth.session.userId);
    const msg = `${r.messenger} page(s) Facebook et ${r.instagram} compte(s) Instagram connectés, en mode « Lecture seule ».`
      + (r.errors.length ? ` Attention : ${r.errors.join(' · ')}` : '');
    return popup(true, msg);
  } catch (err) {
    console.error('[meta] callback failed:', (err as Error).message);
    return popup(false, `Meta a refusé la connexion : ${(err as Error).message}`, 502);
  }
}
