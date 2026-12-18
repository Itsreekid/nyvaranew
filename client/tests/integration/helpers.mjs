import crypto from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';

export const BASE = process.env.TEST_BASE_URL;
export const MOCK = process.env.MOCK_COSMOS_URL;
if (!BASE || !process.env.TEST_DATABASE_URL) throw new Error('Run through tests/integration/run.mjs');

// Direct access to the THROWAWAY test database for arranging and asserting state.
export const db = postgres(process.env.TEST_DATABASE_URL, { max: 3, onnotice: () => {} });

export const SESSION_COOKIE = 'nyvara_admin_sid';

// Each request gets its own synthetic client IP (X-Forwarded-For, last hop) so that the
// S0.1 per-IP rate limits do not interfere between unrelated tests. Pass `ip` to pin one.
let ipCounter = 1;
/** A valid random Tunisian test phone (8 digits) so per-phone limits do not collide between tests. */
export const randomPhone = () => String(20000000 + Math.floor(Math.random() * 79999999));

export async function api(pathname, { method = 'GET', body, cookie, headers = {}, raw = false, ip } = {}) {
  const init = { method, headers: { 'X-Forwarded-For': ip ?? `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter++ & 255}`, ...headers }, redirect: 'manual' };
  if (cookie) init.headers.Cookie = cookie;
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  const res = await fetch(BASE + pathname, init);
  const text = await res.text();
  let json = null;
  if (!raw) { try { json = JSON.parse(text); } catch {} }
  return { status: res.status, text, json, headers: res.headers };
}

/** Create a real server-side session row for a seeded user and return its cookie header. */
export async function sessionCookie(username, { expiresInHours = 24 } = {}) {
  const [user] = await db`SELECT id, role FROM admin_users WHERE username = ${username}`;
  const token = crypto.randomBytes(32).toString('base64url');
  const hash = crypto.createHash('sha256').update(token).digest();
  const [row] = await db`
    INSERT INTO admin_sessions (token_hash, admin_user_id, role, expires_at)
    VALUES (${hash}, ${user.id}, ${user.role}, now() + make_interval(hours => ${expiresInHours}))
    RETURNING id`;
  return { cookie: `${SESSION_COOKIE}=${token}`, sessionId: row.id, token };
}

export const randomToken = () => crypto.randomBytes(32).toString('base64url');

export async function mockRequests() {
  return (await fetch(`${MOCK}/__requests`)).json();
}
export async function resetMock() { await fetch(`${MOCK}/__reset`); }

// ── Server actions over HTTP (exactly what a browser or attacker can send) ──
let actionIds;
function loadActionIds() {
  if (actionIds) return actionIds;
  actionIds = {};
  const dist = process.env.TEST_DIST_DIR;
  // The client bundles call createServerReference("<id>", …, "<exportName>").
  const walk = dir => readdirSync(dir).flatMap(n => {
    const full = path.join(dir, n);
    return statSync(full).isDirectory() ? walk(full) : n.endsWith('.js') ? [full] : [];
  });
  const re = /createServerReference\)?\(\s*"([0-9a-f]{40,})"[^)]*?"(\w+Action)"\s*\)/g;
  for (const file of walk(path.join(dist, 'static'))) {
    for (const m of readFileSync(file, 'utf8').matchAll(re)) actionIds[m[2]] = m[1];
  }
  return actionIds;
}

/**
 * Invoke a server action. `formData` encodes like React's encodeReply for a
 * FormData argument; `args` sends plain JSON arguments.
 */
export async function callAction(pagePath, name, { formData, args = [], cookie } = {}) {
  const id = loadActionIds()[name];
  if (!id) throw new Error(`server action id for ${name} not found in build`);
  const headers = { 'Next-Action': id, Origin: BASE, Accept: 'text/x-component' };
  if (cookie) headers.Cookie = cookie;
  let body;
  if (formData) {
    body = new FormData();
    // React 19.2 encodeReply: FormData argument #1 → fields prefixed "_1_", and the
    // root model "0" is written LAST (Next parses the multipart stream incrementally).
    for (const [key, value] of Object.entries(formData)) body.append(`_1_${key}`, value);
    body.append('0', '["$K1"]');
  } else {
    body = JSON.stringify(args);
    headers['Content-Type'] = 'text/plain;charset=UTF-8';
  }
  const res = await fetch(BASE + pagePath, { method: 'POST', headers, body, redirect: 'manual' });
  return { status: res.status, text: await res.text(), headers: res.headers, setCookies: res.headers.getSetCookie() };
}

export const customer = {
  customer_name: 'Client Test', customer_email: '', phone: '27131431', city: 'Sfax',
  postal_code: '3000', country: 'Tunisie', address: 'Rue de test 1',
};
