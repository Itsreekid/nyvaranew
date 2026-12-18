/**
 * Meta (Facebook Messenger + Instagram) Graph API client for the AI Sales Agent.
 * Configuration (Coolify environment, never in the code or the database):
 *   META_APP_ID, META_APP_SECRET           the NYVARA Meta app (type Business)
 *   META_LOGIN_CONFIG_ID                    optional: Facebook Login for Business configuration id
 *   META_WEBHOOK_VERIFY_TOKEN               random string, also pasted in the Meta app webhook settings
 *   META_GRAPH_VERSION                      e.g. v23.0 (check the current version on developers.facebook.com)
 *   AI_TOKEN_ENCRYPTION_KEY                 encrypts the Page tokens stored in the database
 *   META_GRAPH_BASE_URL / META_DIALOG_BASE_URL   tests only (local mock)
 * Tokens are only ever sent to Meta, in the request body or query, never logged.
 */
import crypto from 'node:crypto';
import { encryptionConfigured } from './crypto';

export const graphVersion = () => (process.env.META_GRAPH_VERSION || 'v23.0').replace(/^\/+|\/+$/g, '');
const graphBase = () => (process.env.META_GRAPH_BASE_URL || 'https://graph.facebook.com').replace(/\/+$/, '');
const dialogBase = () => (process.env.META_DIALOG_BASE_URL || 'https://www.facebook.com').replace(/\/+$/, '');

/** Public base URL of the site (for the OAuth redirect and the webhook URL shown to the admin). */
export const siteBase = (fallbackOrigin?: string) =>
  (process.env.META_REDIRECT_BASE_URL || process.env.NEXT_PUBLIC_SITE_URL || fallbackOrigin || 'https://nyvara.net').replace(/\/+$/, '');
export const redirectUri = (origin?: string) => `${siteBase(origin)}/api/ai/meta/callback`;
export const webhookUrl = (origin?: string) => `${siteBase(origin)}/api/ai/webhooks/meta`;

export function metaConfigStatus() {
  return {
    appId: Boolean(process.env.META_APP_ID),
    appSecret: Boolean(process.env.META_APP_SECRET),
    loginConfigId: Boolean(process.env.META_LOGIN_CONFIG_ID),
    verifyToken: Boolean(process.env.META_WEBHOOK_VERIFY_TOKEN),
    encryptionKey: encryptionConfigured(),
    graphVersion: graphVersion(),
  };
}
export const metaReady = () => { const s = metaConfigStatus(); return s.appId && s.appSecret && s.verifyToken && s.encryptionKey; };

// Permissions used when no Login for Business configuration id is set.
export const META_SCOPES = ['pages_show_list', 'pages_messaging', 'pages_manage_metadata', 'pages_read_engagement',
  'instagram_basic', 'instagram_manage_messages', 'business_management'];

export function oauthDialogUrl(state: string, origin?: string): string {
  const u = new URL(`${dialogBase()}/${graphVersion()}/dialog/oauth`);
  u.searchParams.set('client_id', process.env.META_APP_ID ?? '');
  u.searchParams.set('redirect_uri', redirectUri(origin));
  u.searchParams.set('state', state);
  u.searchParams.set('response_type', 'code');
  if (process.env.META_LOGIN_CONFIG_ID) u.searchParams.set('config_id', process.env.META_LOGIN_CONFIG_ID);
  else u.searchParams.set('scope', META_SCOPES.join(','));
  return u.href;
}

export class MetaError extends Error {
  readonly status: number;
  readonly code: number | null;
  constructor(message: string, status: number, code: number | null) { super(message); this.status = status; this.code = code; }
}

async function graph<T>(path: string, init: { method?: 'GET' | 'POST' | 'DELETE'; query?: Record<string, string>; body?: unknown; token?: string } = {}): Promise<T> {
  const u = new URL(`${graphBase()}/${graphVersion()}${path}`);
  for (const [k, v] of Object.entries(init.query ?? {})) u.searchParams.set(k, v);
  if (init.token) u.searchParams.set('access_token', init.token);
  let res: Response;
  try {
    res = await fetch(u, {
      method: init.method ?? 'GET', signal: AbortSignal.timeout(20_000),
      headers: init.body ? { 'Content-Type': 'application/json' } : undefined,
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
  } catch (e) { throw new MetaError(`network: ${(e as Error).message}`, 0, null); }
  const json = await res.json().catch(() => ({})) as { error?: { message?: string; code?: number } } & T;
  if (!res.ok || json.error) {
    // Never echo tokens: Meta error messages do not contain them, but strip anything token-like anyway.
    const msg = (json.error?.message ?? `HTTP ${res.status}`).replace(/EAA[A-Za-z0-9]{10,}/g, '[token]').slice(0, 300);
    throw new MetaError(msg, res.status, json.error?.code ?? null);
  }
  return json;
}

// ── OAuth (Facebook Login for Business) ───────────────────────────────────────
export async function exchangeCode(code: string, origin?: string): Promise<string> {
  const short = await graph<{ access_token: string }>('/oauth/access_token', { query: {
    client_id: process.env.META_APP_ID ?? '', client_secret: process.env.META_APP_SECRET ?? '', redirect_uri: redirectUri(origin), code } });
  // Long-lived user token → Page tokens that do not expire.
  const long = await graph<{ access_token: string }>('/oauth/access_token', { query: {
    grant_type: 'fb_exchange_token', client_id: process.env.META_APP_ID ?? '', client_secret: process.env.META_APP_SECRET ?? '',
    fb_exchange_token: short.access_token } }).catch(() => short);
  return long.access_token;
}

export interface MetaPage { id: string; name: string; access_token: string; instagram_business_account?: { id: string; username?: string } }

export async function listPages(userToken: string): Promise<MetaPage[]> {
  const r = await graph<{ data: MetaPage[] }>('/me/accounts', { token: userToken,
    query: { fields: 'id,name,access_token,instagram_business_account{id,username}', limit: '50' } });
  return r.data ?? [];
}

/** Ask Meta to deliver this Page's messages (Messenger, and Instagram through the Page) to our webhook. */
export async function subscribePage(pageId: string, pageToken: string): Promise<void> {
  await graph(`/${pageId}/subscribed_apps`, { method: 'POST', token: pageToken,
    query: { subscribed_fields: 'messages,messaging_postbacks,message_echoes' } });
}
export async function unsubscribePage(pageId: string, pageToken: string): Promise<void> {
  await graph(`/${pageId}/subscribed_apps`, { method: 'DELETE', token: pageToken }).catch(() => undefined);
}

// ── Webhook security ─────────────────────────────────────────────────────────
/** X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(app secret, raw body). Constant-time comparison. */
export function verifyMetaSignature(rawBody: string, header: string | null): boolean {
  const secret = process.env.META_APP_SECRET;
  if (!secret || !header?.startsWith('sha256=')) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  const given = header.slice(7);
  return given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given, 'hex'), Buffer.from(expected, 'hex'));
}

// ── Send API (Page token; works for Messenger and for Instagram through the Page) ──
interface SendResult { message_id?: string }
const sendTo = (pageToken: string, body: Record<string, unknown>) => graph<SendResult>('/me/messages', { method: 'POST', token: pageToken, body });

export const sendTyping = (pageToken: string, recipientId: string) =>
  sendTo(pageToken, { recipient: { id: recipientId }, sender_action: 'typing_on' }).catch(() => ({}));

export const sendText = (pageToken: string, recipientId: string, text: string) =>
  sendTo(pageToken, { recipient: { id: recipientId }, messaging_type: 'RESPONSE', message: { text: text.slice(0, 1990) } });

export const sendImage = (pageToken: string, recipientId: string, url: string) =>
  sendTo(pageToken, { recipient: { id: recipientId }, messaging_type: 'RESPONSE', message: { attachment: { type: 'image', payload: { url, is_reusable: true } } } });

export interface CardElement { title: string; subtitle: string; imageUrl: string | null; url: string }
/** Product cards as a generic template (Messenger and Instagram): photo, name, price, "Voir le produit". */
export const sendCards = (pageToken: string, recipientId: string, cards: CardElement[]) =>
  sendTo(pageToken, { recipient: { id: recipientId }, messaging_type: 'RESPONSE', message: { attachment: { type: 'template', payload: {
    template_type: 'generic',
    elements: cards.slice(0, 10).map(c => ({
      title: c.title.slice(0, 80), subtitle: c.subtitle.slice(0, 80), ...(c.imageUrl ? { image_url: c.imageUrl } : {}),
      default_action: { type: 'web_url', url: c.url }, buttons: [{ type: 'web_url', url: c.url, title: 'Voir le produit' }],
    })),
  } } } });

/** Customer image attachments come from Meta's CDN only. */
const ATTACHMENT_HOSTS = /(^|\.)(fbcdn\.net|fbsbx\.com|cdninstagram\.com|facebook\.com|instagram\.com)$/i;
export async function downloadAttachment(url: string, maxBytes: number): Promise<Buffer> {
  const u = new URL(url);
  const testHost = process.env.META_GRAPH_BASE_URL ? new URL(process.env.META_GRAPH_BASE_URL).host : null;
  if (u.protocol !== 'https:' && u.host !== testHost) throw new Error('attachment URL must be https');
  if (!ATTACHMENT_HOSTS.test(u.hostname) && u.host !== testHost) throw new Error('attachment host not allowed');
  const res = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`attachment HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error('attachment too large');
  return buf;
}
