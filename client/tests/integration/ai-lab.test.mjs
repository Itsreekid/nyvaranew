// AI Lab API end to end against the real build, with a MOCKED Gemini (no real AI calls).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import sharp from 'sharp';
import { IDS, USERS } from '../fixtures/seed.mjs';
import { BASE, db, sessionCookie } from './helpers.mjs';

const GEMINI = process.env.MOCK_GEMINI_URL;
const setMode = mode => fetch(`${GEMINI}/__mode`, { method: 'POST', body: JSON.stringify({ mode }) });
const geminiCalls = async () => (await (await fetch(`${GEMINI}/__calls`)).json()).calls;
const geminiState = async () => (await fetch(`${GEMINI}/__calls`)).json();
const setAiMode = async mode => {
  const res = await fetch(`${BASE}/api/ai/settings`, { method: 'PUT', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ assistant: { mode } }) });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).data.assistant.mode, mode);
};

let cookie;
before(async () => {
  ({ cookie } = await sessionCookie(USERS.admin.username));
  await fetch(`${GEMINI}/__reset`);
  await db`UPDATE products SET stock = 50 WHERE id = ${IDS.p1}`;
  // The default free-tier protection (10 req/min) would throttle this fast test suite.
  // "enhanced" mode: the AI rewrites every reply (the mode-specific tests below switch modes).
  const res = await fetch(`${BASE}/api/ai/settings`, { method: 'PUT', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ assistant: { mode: 'enhanced' }, limits: { requestsPerMinute: 120, requestsPerDay: 20000 } }) });
  assert.equal(res.status, 200);
});
after(async () => { await setMode('echo'); await db.end(); });

const call = (path, init = {}) => fetch(BASE + path, { ...init, headers: { Cookie: cookie, ...(init.headers ?? {}) } });
const newConversation = async () => (await (await call('/api/ai/lab/conversations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json()).data.id;
let n = 0;
async function send(conversationId, text, { image, requestId } = {}) {
  const form = new FormData();
  if (text) form.append('texts', text);
  if (image) form.append('image', new Blob([image], { type: 'image/png' }), 'shot.png');
  form.append('requestId', requestId ?? `req_${Date.now()}_${n++}`);
  const res = await call(`/api/ai/lab/conversations/${conversationId}/messages`, { method: 'POST', body: form });
  return { status: res.status, json: await res.json() };
}

test('a test conversation answers with the verified checkout price, cards, diagnostics and usage', async () => {
  const id = await newConversation();
  const r = await send(id, 'slm, aviator test b9adeh?');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const a = r.json.data.assistant;
  assert.match(a.text, /^\(IA\)/, `reply written by the (mock) model: ${JSON.stringify({ mode: a.diagnostics.mode, decision: a.diagnostics.replyDecision, fb: a.diagnostics.fallbackReason, calls: a.diagnostics.calls })}`);
  assert.match(a.text, /98/, 'checkout price 98 (120 − 18 %), not final_price 99');
  assert.equal(a.cards[0].productId, IDS.p1);
  assert.equal(a.cards[0].price, 98);
  assert.match(a.cards[0].url, /\/shop\/22222222-2222-4222-8222-222222222221/);
  const d = a.diagnostics;
  assert.equal(d.productId, IDS.p1);
  assert.equal(d.verified.price, 98);
  assert.equal(d.replySource, 'model');
  assert.equal(d.apiRequests, 1);
  assert.equal(d.tokens.input, 1200);
  assert.ok(d.tools.includes('catalog.fresh'));
  assert.ok(d.estimatedCostUsd > 0);
  const [{ count }] = await db`SELECT count(*)::int AS count FROM ai_usage WHERE conversation_id = ${id} AND status = 'ok'`;
  assert.equal(count, 1);
  // Memory: a contextual follow-up resolves the same product
  const follow = await send(id, 'Fama menha noire?');
  assert.equal(follow.json.data.assistant.diagnostics.productId, IDS.p1);
  assert.equal(follow.json.data.assistant.diagnostics.verified.colorStatus, 'available');
  const marron = await send(id, 'w transparent?');
  assert.equal(marron.json.data.assistant.diagnostics.verified.colorStatus, 'unavailable');
});

test('duplicate request ids are answered once (no reprocessing, no extra AI call)', async () => {
  const id = await newConversation();
  const first = await send(id, 'aviator test soum?', { requestId: 'dup_request_0001' });
  const calls = await geminiCalls();
  const again = await send(id, 'aviator test soum?', { requestId: 'dup_request_0001' });
  assert.equal(again.status, 200);
  assert.equal(again.json.data.duplicate, true);
  assert.equal(again.json.data.assistant.id, first.json.data.assistant.id);
  assert.equal(await geminiCalls(), calls);
  const [{ count }] = await db`SELECT count(*)::int AS count FROM ai_lab_messages WHERE conversation_id = ${id}`;
  assert.equal(count, 2);
});

test('model hallucinations are blocked and replaced by the verified draft', async () => {
  await setMode('hallucinate');
  const id = await newConversation();
  const r = await send(id, 'aviator test b9adeh?');
  const a = r.json.data.assistant;
  assert.doesNotMatch(a.text, /1 DT|24h/);
  assert.match(a.text, /98/);
  assert.equal(a.diagnostics.replySource, 'draft');
  assert.ok(a.diagnostics.validationProblems.some(p => /unverified number|delivery time/.test(p)), a.diagnostics.validationProblems.join());
  await setMode('echo');
});

test('quota exhaustion: graceful verified reply, then no further provider calls (local block)', async () => {
  await setMode('quota');
  const id = await newConversation();
  const r = await send(id, 'aviator test b9adeh?');
  assert.equal(r.status, 200);
  const a = r.json.data.assistant;
  assert.match(a.text, /98/);
  assert.equal(a.diagnostics.replySource, 'draft');
  assert.equal(a.diagnostics.fallbackReason, 'quota');
  const calls = await geminiCalls();
  const next = await send(id, 'w soum?');
  assert.equal(next.json.data.assistant.diagnostics.fallbackReason, 'provider_quota_exhausted');
  assert.equal(await geminiCalls(), calls, 'blocked locally, provider not called again');
  const usage = await (await call('/api/ai/usage')).json();
  assert.equal(usage.data.quota.allowed, false);
  await db`DELETE FROM ai_usage WHERE status = 'quota'`;  // lift the block for later tests
  await setMode('echo');
});

test('provider outage and invalid JSON fall back with bounded retries', async () => {
  await setMode('server_error');
  const id = await newConversation();
  const before = await geminiCalls();
  const r = await send(id, 'aviator test b9adeh?');
  assert.equal(r.json.data.assistant.diagnostics.replySource, 'draft');
  assert.ok((await geminiCalls()) - before <= 2, 'at most 1 retry');
  await setMode('bad_json');
  const j = await send(id, 'w soum?');
  assert.equal(j.json.data.assistant.diagnostics.replySource, 'draft');
  assert.match(j.json.data.assistant.text, /98/);
  await setMode('echo');
});

test('product changes are visible immediately (no training, no stale cache)', async () => {
  const id = await newConversation();
  await send(id, 'aviator test b9adeh?');
  await db`UPDATE products SET price = 150, discount = 20 WHERE id = ${IDS.p1}`;
  try {
    const r = await send(id, 'w soum?');
    assert.equal(r.json.data.assistant.diagnostics.verified.price, 120);
    assert.match(r.json.data.assistant.text, /120/);
  } finally {
    await db`UPDATE products SET price = 120, discount = 18 WHERE id = ${IDS.p1}`;
  }
});

test('image upload: validated, stored privately, recognized, never trusts the screenshot price', async () => {
  const id = await newConversation();
  const png = await sharp({ create: { width: 600, height: 400, channels: 3, background: '#ddd' } }).png().toBuffer();
  const r = await send(id, 'b9adeh hedhi?', { image: png });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const a = r.json.data.assistant, u = r.json.data.user;
  assert.ok(u.attachmentId);
  assert.equal(a.diagnostics.recognition.status, 'confident', JSON.stringify(a.diagnostics.recognition));
  assert.equal(a.diagnostics.productId, IDS.p1);
  assert.match(a.text, /98/);
  assert.doesNotMatch(a.text, /150 DT/, 'price seen in the screenshot (150) is not repeated as valid');
  const img = await call(`/api/ai/lab/attachments/${u.attachmentId}`);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/jpeg');
  assert.equal((await fetch(`${BASE}/api/ai/lab/attachments/${u.attachmentId}`)).status, 401, 'not public');
  // Same image again → recognition cache hit (no vision AI call)
  const before = await geminiCalls();
  const again = await send(id, 'w hedhi?', { image: png });
  assert.equal(again.json.data.assistant.diagnostics.recognition.cache, 'hit');
  assert.equal((await geminiCalls()) - before, 1, 'only the reply call');
  // Invalid upload
  const bad = await send(id, 'x', { image: Buffer.from('not an image at all') });
  assert.equal(bad.status, 400);
});

test('conversations: list, resume, reset, delete; settings and examples validated', async () => {
  const id = await newConversation();
  await send(id, 'aviator test b9adeh?');
  const list = await (await call('/api/ai/lab/conversations')).json();
  assert.ok(list.data.some(c => c.id === id));
  const got = await (await call(`/api/ai/lab/conversations/${id}`)).json();
  assert.equal(got.data.messages.length, 2);
  assert.equal(got.data.conversation.state.currentProductId, IDS.p1);
  await call(`/api/ai/lab/conversations/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reset: true }) });
  const reset = await (await call(`/api/ai/lab/conversations/${id}`)).json();
  assert.equal(reset.data.messages.length, 0);
  assert.deepEqual(reset.data.conversation.state, {});
  assert.equal((await call(`/api/ai/lab/conversations/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await call(`/api/ai/lab/conversations/${id}`)).status, 404);

  const s = await call('/api/ai/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ assistant: { model: 'bad model; DROP TABLE', temperature: 99 }, limits: { requestsPerMinute: 5 } }) });
  const saved = (await s.json()).data;
  assert.equal(saved.assistant.model, 'mock-flash-lite', 'invalid model id rejected');
  assert.equal(saved.assistant.temperature, 1.5, 'clamped');
  assert.equal(saved.limits.requestsPerMinute, 5);
  const settings = await (await call('/api/ai/settings')).json();
  const settingsText = JSON.stringify(settings);
  assert.ok(!settingsText.includes(process.env.TEST_SALES_KEY) && !settingsText.includes(process.env.TEST_PRODUCT_KEY), 'API keys never returned');
  assert.equal(settings.providerConfigured.gemini, true, 'dedicated Sales Agent key reported as configured');
  assert.equal(settings.keyVariables.gemini, 'AI_SALES_GEMINI_API_KEY');
  await call('/api/ai/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ limits: { requestsPerMinute: 120 } }) });

  const ex = await call('/api/ai/examples', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_text: 'b9adeh?', reply_text: 'Soumha 98 DT 😊', tags: ['prix'] }) });
  assert.equal(ex.status, 201);
  assert.equal((await call('/api/ai/examples', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_text: '' }) })).status, 400);
});

test('hybrid mode: simple turns answered locally, AI only for uncertain or open-ended turns', async () => {
  await setAiMode('hybrid');
  try {
    const id = await newConversation();
    let before = await geminiCalls();
    const simple = await send(id, 'aviator test b9adeh?');
    const d = simple.json.data.assistant.diagnostics;
    assert.equal(d.mode, 'hybrid');
    assert.equal(d.replySource, 'draft');
    assert.equal(d.apiRequests, 0);
    assert.match(d.replyDecision, /answered locally/);
    assert.match(simple.json.data.assistant.text, /98/);
    assert.equal(await geminiCalls(), before, 'no provider call for a clear price question');

    // Misspelled product the local NLU cannot resolve → the AI interprets, the planner resolves the facts.
    const id2 = await newConversation();
    before = await geminiCalls();
    const fuzzy = await send(id2, 'avyatourr tst chhal?');
    const f = fuzzy.json.data.assistant.diagnostics;
    assert.equal(f.understanding.used, true, JSON.stringify(f.understanding));
    assert.equal(f.understanding.accepted, true);
    assert.equal(f.productId, IDS.p1);
    assert.equal(f.verified.price, 98);
    assert.ok((await geminiState()).purposes.slice(-2).includes('understand'));
    const [{ n }] = await db`SELECT count(*)::int AS n FROM ai_usage WHERE conversation_id = ${id2} AND purpose = 'understand' AND integration = 'sales_agent'`;
    assert.equal(n, 1, 'interpretation calls are counted (usage + rate limits)');
    assert.ok((await geminiCalls()) - before <= 2);

    // Open-ended sales turn → AI-written (and validated) reply.
    const objection = await send(id, 'ghalia barcha');
    assert.equal(objection.json.data.assistant.diagnostics.replySource, 'model');
    assert.match(objection.json.data.assistant.diagnostics.replyDecision, /hybrid: AI reply/);
  } finally { await setAiMode('enhanced'); }
});

test('local mode never calls the provider, even for unclear messages', async () => {
  await setAiMode('local');
  try {
    const id = await newConversation();
    const before = await geminiCalls();
    for (const text of ['avyatourr tst chhal?', 'ghalia barcha', 'aviator test b9adeh?']) {
      const r = await send(id, text);
      assert.equal(r.status, 200);
      assert.equal(r.json.data.assistant.diagnostics.apiRequests, 0);
      assert.equal(r.json.data.assistant.diagnostics.mode, 'local');
    }
    assert.equal(await geminiCalls(), before);
  } finally { await setAiMode('enhanced'); }
});

test('Sales Agent uses only AI_SALES_GEMINI_API_KEY; neither key reaches responses, storage or logs', async () => {
  const id = await newConversation();
  await send(id, 'aviator test b9adeh?');
  const { keys } = await geminiState();
  assert.ok(keys[process.env.TEST_SALES_KEY] > 0, 'the dedicated key is used');
  assert.equal(keys[process.env.TEST_PRODUCT_KEY] ?? 0, 0, 'the product-analysis key is never sent by the Sales Agent');
  const conv = JSON.stringify(await (await call(`/api/ai/lab/conversations/${id}`)).json());
  const usage = JSON.stringify(await (await call('/api/ai/usage')).json());
  const stored = JSON.stringify(await db`SELECT text, diagnostics FROM ai_lab_messages WHERE conversation_id = ${id}`)
    + JSON.stringify(await db`SELECT * FROM ai_usage`);
  const log = await readFile(process.env.TEST_SERVER_LOG, 'utf8');
  for (const [where, text] of [['conversation API', conv], ['usage API', usage], ['database', stored], ['server log', log]]) {
    assert.ok(!text.includes(process.env.TEST_SALES_KEY), `sales key exposed in ${where}`);
    assert.ok(!text.includes(process.env.TEST_PRODUCT_KEY), `product key exposed in ${where}`);
  }
});

test('an invalid Sales Agent key falls back to local intelligence and is not retried on every message', async () => {
  await setMode('auth');
  try {
    const id = await newConversation();
    const r = await send(id, 'aviator test b9adeh?');
    assert.equal(r.status, 200);
    assert.equal(r.json.data.assistant.diagnostics.replySource, 'draft');
    assert.equal(r.json.data.assistant.diagnostics.fallbackReason, 'auth');
    assert.match(r.json.data.assistant.text, /98/);
    const calls = await geminiCalls();
    const next = await send(id, 'w soum?');
    assert.equal(next.json.data.assistant.diagnostics.fallbackReason, 'provider_key_rejected');
    assert.equal(await geminiCalls(), calls, 'blocked locally after the key was rejected');
  } finally {
    await db`DELETE FROM ai_usage WHERE error_kind = 'auth'`;
    await setMode('echo');
  }
});

test('customer phone numbers, e-mails, addresses and names are masked before reaching the provider', async () => {
  const id = await newConversation();
  await send(id, 'aviator test b9adeh?');
  await send(id, 'Nheb nekhou wahda. Esmi Ahmed Trabelsi, noumrou 22 123 456, mail ahmed.t@example.com, adresse rue de Marseille 12 Tunis');
  const bodies = (await (await fetch(`${GEMINI}/__bodies`)).json()).join('\n');
  for (const secret of ['22 123 456', '22123456', 'ahmed.t@example.com', 'Marseille', 'Trabelsi']) {
    assert.ok(!bodies.includes(secret), `"${secret}" was sent to the provider`);
  }
  // That message is an order step, answered locally: nothing about it reaches the provider.
  // A non-order message with a phone number still goes out masked.
  await send(id, 'ken fama mochkla kallmouni 3al 22 123 456, w fama noir?');
  const later = (await (await fetch(`${GEMINI}/__bodies`)).json()).join('\n');
  assert.ok(!later.includes('22 123 456'));
});

const setOrderMode = async mode => {
  const res = await call('/api/ai/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orders: { mode } }) });
  assert.equal((await res.json()).data.orders.mode, mode);
};

test('order in the conversation (draft mode): collected, summarized, confirmed, then created by an admin with checkout rules', async () => {
  await setOrderMode('draft');
  await db`UPDATE products SET stock = 50 WHERE id = ${IDS.p1}`;
  const before = await geminiCalls();
  const id = await newConversation();
  await send(id, 'aviator test b9adeh?');
  const start = (await send(id, 'nheb nekhou zouz')).json.data.assistant;
  assert.equal(start.diagnostics.order.stage, 'collecting', JSON.stringify(start.diagnostics.order));
  assert.match(start.text, /esmek/);
  const details = (await send(id, 'Ahmed Ben Ali, 22 123 456, Sousse, Sahloul rue 5')).json.data.assistant;
  assert.equal(details.diagnostics.order.stage, 'confirming');
  assert.match(details.text, /200 DT/, 'quantity offer from the database (2 for 200)');
  assert.equal(details.diagnostics.replySource, 'draft', 'order steps are never rewritten by the AI');
  const done = (await send(id, 'ey')).json.data.assistant;
  assert.equal(done.diagnostics.order.result.ok, true, JSON.stringify(done.diagnostics.order));
  assert.equal(done.diagnostics.order.result.kind, 'draft');
  assert.match(done.text, /réf\. [0-9A-F]{6}/);
  // The provider never received the customer's details (order turns are local; history is redacted).
  const bodies = (await (await fetch(`${GEMINI}/__bodies`)).json()).join('\n');
  assert.ok(!bodies.includes('22 123 456') && !bodies.includes('22123456') && !bodies.includes('Sahloul'));
  assert.ok((await geminiCalls()) - before <= 1, 'only the first (price) turn may call the AI');

  const [draft] = await db`SELECT * FROM ai_order_drafts WHERE conversation_id = ${id} ORDER BY created_at DESC LIMIT 1`;
  assert.equal(draft.status, 'pending');
  assert.equal(draft.phone, '22123456');
  assert.equal(draft.city, 'Sousse');
  assert.equal(Number(draft.total_price), 200);
  const [{ stock: stockBefore }] = await db`SELECT stock FROM products WHERE id = ${IDS.p1}`;
  assert.equal(stockBefore, 50, 'a draft does not touch stock');

  const list = await (await call('/api/ai/order-drafts')).json();
  assert.ok(list.data.some(d => d.id === draft.id));
  const created = await call(`/api/ai/order-drafts/${draft.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'create' }) });
  assert.equal(created.status, 200, await created.clone().text());
  const { orderId } = (await created.json()).data;
  const [order] = await db`SELECT * FROM orders WHERE id = ${orderId}`;
  assert.equal(Number(order.total_price), 200);
  assert.equal(order.phone, '22123456');
  assert.match(order.private_note, /assistant IA/);
  const [{ stock }] = await db`SELECT stock FROM products WHERE id = ${IDS.p1}`;
  assert.equal(stock, 48, 'stock consumed like a website order');
  const items = await db`SELECT * FROM order_items WHERE order_id = ${orderId}`;
  assert.equal(items[0].quantity, 2);
  assert.equal(items[0].selected_color_id, 'black');
  const again = await call(`/api/ai/order-drafts/${draft.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'create' }) });
  assert.equal(again.status, 409, 'a draft creates at most one order');
});

test('order in the conversation (create mode) creates the real order at once; cancel works', async () => {
  await setOrderMode('create');
  try {
    await db`UPDATE products SET stock = 50 WHERE id = ${IDS.p1}`;
    const id = await newConversation();
    await send(id, 'aviator test');
    await send(id, 'nheb nekhou wahda');
    await send(id, 'esmi Rim, 55 444 333, Ariana, nahj el horria 7');
    const done = (await send(id, 'nconfirmi')).json.data.assistant;
    assert.equal(done.diagnostics.order.result.kind, 'order', JSON.stringify(done.diagnostics.order));
    const [draft] = await db`SELECT * FROM ai_order_drafts WHERE conversation_id = ${id}`;
    assert.equal(draft.status, 'created');
    const [order] = await db`SELECT * FROM orders WHERE id = ${draft.order_id}`;
    assert.equal(Number(order.total_price), 98);
    // Cancellation
    const id2 = await newConversation();
    await send(id2, 'aviator test');
    await send(id2, 'nheb nekhou');
    const cancel = (await send(id2, 'la5ater, annuler')).json.data.assistant;
    assert.equal(cancel.diagnostics.order.action, 'cancelled');
    assert.equal((await db`SELECT count(*)::int AS n FROM ai_order_drafts WHERE conversation_id = ${id2}`)[0].n, 0);
  } finally { await setOrderMode('draft'); }
});

test('vocabulary: unknown words become suggestions; an approved word is understood immediately', async () => {
  await setAiMode('local');
  try {
    const id = await newConversation();
    await send(id, 'zorgablek flimbo?');
    const sugg = (await (await call('/api/ai/vocabulary?status=suggested')).json()).data;
    const s = sugg.find(t => t.term === 'zorgablek');
    assert.ok(s, JSON.stringify(sugg.map(t => t.term)));
    assert.equal(s.kind, 'unclassified');
    // Approving needs a valid meaning
    const bad = await call(`/api/ai/vocabulary/${s.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'approved', kind: 'intent', value: 'nonsense' }) });
    assert.equal(bad.status, 400);
    const ok = await call(`/api/ai/vocabulary/${s.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'approved', kind: 'intent', value: 'price' }) });
    assert.equal(ok.status, 200);
    // Product nickname taught directly
    const nick = await call('/api/ai/vocabulary', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ term: 'nadharet el pilote', kind: 'product', value: IDS.p1 }) });
    assert.equal(nick.status, 201);
    const id2 = await newConversation();
    const r = (await send(id2, 'zorgablek nadharet el pilote?')).json.data.assistant;
    assert.equal(r.diagnostics.productId, IDS.p1);
    assert.ok(r.diagnostics.signals.intents.includes('price'), JSON.stringify(r.diagnostics.signals));
    assert.match(r.text, /98/);
    // Messages with contact details are never mined for vocabulary
    await send(id2, 'esmi Zakaria 22 333 444');
    const after = (await (await call('/api/ai/vocabulary')).json()).data;
    assert.ok(!after.some(t => /zakaria/i.test(t.term)));
  } finally { await setAiMode('enhanced'); }
});

test('employees cannot use the AI Lab; the AI Sales Center page is admin-only', async () => {
  const emp = await sessionCookie(USERS.employee.username);
  for (const path of ['/api/ai/vocabulary', '/api/ai/order-drafts']) {
    assert.equal((await fetch(`${BASE}${path}`, { headers: { Cookie: emp.cookie } })).status, 403, path);
  }
  const employee = await sessionCookie(USERS.employee.username);
  assert.equal((await fetch(`${BASE}/api/ai/lab/conversations`, { headers: { Cookie: employee.cookie } })).status, 403);
  const page = await fetch(`${BASE}/admin/ai`, { headers: { Cookie: employee.cookie }, redirect: 'manual' });
  assert.equal(page.status, 307);
  assert.equal((await fetch(`${BASE}/admin/ai`, { headers: { Cookie: cookie }, redirect: 'manual' })).status, 200);
});
