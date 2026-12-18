// Messenger / Instagram connector end to end against the real build, with a MOCKED Meta Graph API.
// No real Meta account, page or customer is involved.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, test } from 'node:test';
import { USERS } from '../fixtures/seed.mjs';
import { BASE, db, sessionCookie } from './helpers.mjs';

const META = process.env.MOCK_META_URL;
let cookie;
const call = (path, init = {}) => fetch(BASE + path, { ...init, headers: { Cookie: cookie, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
const sent = async () => (await (await fetch(`${META}/__sent`)).json());
const sleep = ms => new Promise(r => setTimeout(r, ms));
let mid = 0;

function webhook(body, { secret = process.env.TEST_META_SECRET } = {}) {
  const raw = JSON.stringify(body);
  const sig = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
  return fetch(`${BASE}/api/ai/webhooks/meta`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sig }, body: raw });
}
const customerMessage = (object, accountId, userId, text, extra = {}) => ({ object, entry: [{ id: accountId, time: Date.now(),
  messaging: [{ sender: { id: userId }, recipient: { id: accountId }, timestamp: Date.now(), message: { mid: `m_in_${++mid}_${Date.now()}`, text, ...extra } }] }] });
async function waitFor(check, ms = 15_000) {
  const end = Date.now() + ms;
  for (;;) { const v = await check(); if (v) return v; if (Date.now() > end) return null; await sleep(250); }
}

before(async () => {
  ({ cookie } = await sessionCookie(USERS.admin.username));
  await fetch(`${META}/__reset`);
  // Fast tests: no human-like delay, local intelligence only (no AI provider).
  const r = await call('/api/ai/settings', { method: 'PUT', body: JSON.stringify({ assistant: { mode: 'local', replyDelayMinSec: 0, replyDelayMaxSec: 0 } }) });
  assert.equal(r.status, 200);
});
after(async () => {
  await call('/api/ai/settings', { method: 'PUT', body: JSON.stringify({ assistant: { mode: 'enhanced', replyDelayMinSec: 10, replyDelayMaxSec: 20 } }) });
  await db.end();
});

test('webhook verification handshake: right token echoes the challenge, wrong token is refused', async () => {
  const ok = await fetch(`${BASE}/api/ai/webhooks/meta?hub.mode=subscribe&hub.verify_token=${process.env.TEST_META_VERIFY}&hub.challenge=12345`);
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), '12345');
  assert.equal((await fetch(`${BASE}/api/ai/webhooks/meta?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1`)).status, 403);
});

test('unsigned or wrongly signed webhook posts are rejected before any work', async () => {
  const body = customerMessage('page', 'PAGE1', 'U0', 'hello');
  assert.equal((await fetch(`${BASE}/api/ai/webhooks/meta`, { method: 'POST', body: JSON.stringify(body) })).status, 401);
  assert.equal((await webhook(body, { secret: 'not-the-secret' })).status, 401);
});

test('one-click connect: Facebook login popup → page + Instagram saved (token encrypted), webhook subscribed, read-only by default', async () => {
  const start = await call('/api/ai/meta/connect', { redirect: 'manual' });
  assert.equal(start.status, 307);
  const location = new URL(start.headers.get('location'));
  assert.match(location.pathname, /\/v23\.0\/dialog\/oauth$/);
  assert.equal(location.searchParams.get('client_id'), 'test-meta-app');
  assert.match(location.searchParams.get('redirect_uri'), /\/api\/ai\/meta\/callback$/);
  const state = location.searchParams.get('state');
  const stateCookie = start.headers.get('set-cookie').match(/nyvara_meta_oauth=([^;]+)/)[1];

  // Wrong state → refused
  const bad = await fetch(`${BASE}/api/ai/meta/callback?code=abc&state=forged`, { headers: { Cookie: `${cookie}; nyvara_meta_oauth=${stateCookie}` } });
  assert.equal(bad.status, 400);

  const cb = await fetch(`${BASE}/api/ai/meta/callback?code=abc&state=${state}`, { headers: { Cookie: `${cookie}; nyvara_meta_oauth=${stateCookie}` } });
  const html = await cb.text();
  assert.equal(cb.status, 200, html);
  assert.match(html, /1 page\(s\) Facebook et 1 compte\(s\) Instagram/);
  assert.match(html, /postMessage/);

  const accounts = await db`SELECT platform, external_id, page_id, mode, token_enc FROM ai_channel_accounts ORDER BY platform`;
  assert.deepEqual(accounts.map(a => [a.platform, a.external_id, a.mode]), [['instagram', 'IG1', 'read_only'], ['messenger', 'PAGE1', 'read_only']]);
  for (const a of accounts) assert.ok(!a.token_enc.includes('EAApagetoken'), 'Page token stored encrypted');
  assert.ok((await sent()).subscribed.some(s => s.path.endsWith('/PAGE1/subscribed_apps') && s.method === 'POST'));

  const api = await (await call('/api/ai/channels')).json();
  assert.equal(api.data.accounts.length, 2);
  assert.ok(!JSON.stringify(api).includes('EAA'), 'no token in the admin API');
  assert.equal(api.data.config.appSecret, true);
});

test('read-only mode: messages are saved, nothing is sent to the customer', async () => {
  await fetch(`${META}/__reset`);
  const r = await webhook(customerMessage('instagram', 'IG1', 'IGUSER1', 'slm, aviator test b9adeh?'));
  assert.equal(r.status, 200);
  await sleep(1500);
  const [{ n }] = await db`SELECT count(*)::int AS n FROM ai_channel_messages m JOIN ai_channel_conversations c ON c.id = m.conversation_id WHERE c.external_user_id = 'IGUSER1'`;
  assert.equal(n, 1);
  assert.equal((await sent()).sent.length, 0);
});

test('AI mode: the customer gets a verified answer (typing, text, product card) through the Send API', async () => {
  await fetch(`${META}/__reset`);
  const [acc] = await db`SELECT id FROM ai_channel_accounts WHERE platform = 'messenger'`;
  assert.equal((await call(`/api/ai/channels/${acc.id}`, { method: 'PATCH', body: JSON.stringify({ mode: 'ai' }) })).status, 200);
  assert.equal((await webhook(customerMessage('page', 'PAGE1', 'USER1', 'slm, aviator test b9adeh?'))).status, 200);
  const out = await waitFor(async () => { const s = (await sent()).sent; return s.some(m => m.message?.text) ? s : null; });
  assert.ok(out, 'no reply sent');
  assert.ok(out.some(m => m.sender_action === 'typing_on' && m.recipient.id === 'USER1'));
  const text = out.find(m => m.message?.text);
  assert.equal(text.recipient.id, 'USER1');
  assert.equal(text.messaging_type, 'RESPONSE');
  assert.match(text.message.text, /98/, 'verified checkout price');
  const card = await waitFor(async () => (await sent()).sent.find(m => m.message?.attachment?.type === 'template'));
  assert.ok(card, 'product card sent');
  assert.match(card.message.attachment.payload.elements[0].title, /Aviator Test/);
  const stored = await db`SELECT author, status, external_mid FROM ai_channel_messages m JOIN ai_channel_conversations c ON c.id = m.conversation_id
    WHERE c.external_user_id = 'USER1' AND m.direction = 'out'`;
  assert.ok(stored.length >= 1 && stored.every(m => m.author === 'ai' && m.status === 'sent' && m.external_mid));
});

test('master switch: auto replies off → message saved, nobody answered; back on → answered', async () => {
  await fetch(`${META}/__reset`);
  const off = await call('/api/ai/settings', { method: 'PUT', body: JSON.stringify({ assistant: { autoReply: false } }) });
  assert.equal((await off.json()).data.assistant.autoReply, false);
  await webhook(customerMessage('page', 'PAGE1', 'USER9', 'aviator test b9adeh?'));
  await sleep(2000);
  assert.equal((await sent()).sent.filter(m => m.message?.text).length, 0);
  const [{ n }] = await db`SELECT count(*)::int AS n FROM ai_channel_messages m JOIN ai_channel_conversations c ON c.id = m.conversation_id WHERE c.external_user_id = 'USER9'`;
  assert.equal(n, 1, 'message saved');
  await call('/api/ai/settings', { method: 'PUT', body: JSON.stringify({ assistant: { autoReply: true } }) });
  await webhook(customerMessage('page', 'PAGE1', 'USER9', 'w soum?'));
  assert.ok(await waitFor(async () => (await sent()).sent.some(m => m.message?.text && m.recipient.id === 'USER9')));
});

test('Meta re-delivering the same message does not produce a second answer', async () => {
  await fetch(`${META}/__reset`);
  const body = customerMessage('page', 'PAGE1', 'USER2', 'aviator test soum?');
  await webhook(body);
  await webhook(body);
  await waitFor(async () => (await sent()).sent.some(m => m.message?.text));
  await sleep(1500);
  assert.equal((await sent()).sent.filter(m => m.message?.text && m.recipient.id === 'USER2').length, 1);
});

test('a reply typed by the team in Business Suite pauses the AI for that customer; the inbox can give it back', async () => {
  await fetch(`${META}/__reset`);
  await webhook({ object: 'page', entry: [{ id: 'PAGE1', messaging: [{ sender: { id: 'PAGE1' }, recipient: { id: 'USER3' }, timestamp: Date.now(),
    message: { mid: `m_human_${Date.now()}`, text: 'Ahla, ena Sami mel équipe', is_echo: true } }] }] });
  await sleep(800);
  const [conv] = await db`SELECT c.id, c.ai_paused_until FROM ai_channel_conversations c WHERE c.external_user_id = 'USER3'`;
  assert.ok(conv.ai_paused_until > new Date(), 'AI paused');
  await webhook(customerMessage('page', 'PAGE1', 'USER3', 'aviator test b9adeh?'));
  await sleep(2000);
  assert.equal((await sent()).sent.filter(m => m.message?.text).length, 0, 'AI stays silent while a human handles the customer');

  // Inbox: list, read, give back to the AI, human reply
  const list = await (await call('/api/ai/inbox')).json();
  assert.ok(list.data.some(c => c.id === conv.id));
  const msgs = await (await call(`/api/ai/inbox/${conv.id}`)).json();
  assert.ok(msgs.data.some(m => m.author === 'human'));
  const reply = await call(`/api/ai/inbox/${conv.id}`, { method: 'POST', body: JSON.stringify({ text: 'Mar7ba, nchoufoulek tawa' }) });
  assert.equal(reply.status, 200);
  assert.ok((await sent()).sent.some(m => m.message?.text === 'Mar7ba, nchoufoulek tawa'));
  assert.equal((await call(`/api/ai/inbox/${conv.id}`, { method: 'PATCH', body: JSON.stringify({ aiPaused: false }) })).status, 200);
  const [after] = await db`SELECT ai_paused_until FROM ai_channel_conversations WHERE id = ${conv.id}`;
  assert.equal(after.ai_paused_until, null);
});

test('a customer photo is downloaded from Meta and recognized (no crash on unknown products)', async () => {
  await fetch(`${META}/__reset`);
  await webhook(customerMessage('page', 'PAGE1', 'USER4', '', { attachments: [{ type: 'image', payload: { url: `${META}/img.png` } }] }));
  const out = await waitFor(async () => (await sent()).sent.find(m => m.message?.text && m.recipient.id === 'USER4'));
  assert.ok(out, 'answer to the photo');
});

test('employees cannot use channel or inbox APIs; disconnect erases the token', async () => {
  const emp = await sessionCookie(USERS.employee.username);
  for (const path of ['/api/ai/channels', '/api/ai/inbox', '/api/ai/meta/connect']) {
    assert.equal((await fetch(`${BASE}${path}`, { headers: { Cookie: emp.cookie }, redirect: 'manual' })).status, 403, path);
  }
  const [acc] = await db`SELECT id FROM ai_channel_accounts WHERE platform = 'instagram'`;
  assert.equal((await call(`/api/ai/channels/${acc.id}`, { method: 'DELETE' })).status, 200);
  const [row] = await db`SELECT status, mode, token_enc FROM ai_channel_accounts WHERE id = ${acc.id}`;
  assert.deepEqual([row.status, row.mode, row.token_enc], ['disconnected', 'off', '']);
});
