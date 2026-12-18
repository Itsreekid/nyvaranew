// Credential separation between the two Gemini integrations (no real network, fetch is stubbed):
//   - existing product image analysis (/api/analyze-glasses) → GEMINI_API_KEY only
//   - AI Sales Agent → AI_SALES_GEMINI_API_KEY only, never a fallback to the other key
// Also: privacy redaction and key scrubbing in provider errors.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import test, { afterEach, beforeEach } from 'node:test';
import { runInNewContext } from 'node:vm';

process.env.DATABASE_URL ??= 'postgres://unit:unit@127.0.0.1:9/none'; // unreachable on purpose: usage logging fails silently. secret-scan:allow (fake test value)
const geminiImage = await import('../../src/lib/gemini-image.ts');
const { normalizeMorphology } = await import('../../src/lib/morphology.ts');
const { getProvider, isProviderConfigured, SALES_KEY_ENV } = await import('../../src/lib/ai/provider/index.ts');
const { callModel } = await import('../../src/lib/ai/llm.ts');
const { DEFAULT_SETTINGS } = await import('../../src/lib/ai/settings.ts');
const { redactText } = await import('../../src/lib/ai/privacy.ts');

const PRODUCT_KEY = 'unit-product-analysis-key';
const SALES_KEY = 'unit-sales-agent-key';
const realFetch = globalThis.fetch;
let seen;
const okGemini = text => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }],
  usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 } }), { status: 200, headers: { 'content-type': 'application/json' } });
let respond = () => okGemini('{"frame_shape":null}');
const saved = {};
beforeEach(() => {
  seen = [];
  for (const k of ['GEMINI_API_KEY', 'AI_SALES_GEMINI_API_KEY', 'AI_SALES_GEMINI_API_BASE_URL']) saved[k] = process.env[k];
  process.env.AI_SALES_GEMINI_API_BASE_URL = 'http://mock.invalid';
  globalThis.fetch = async (url, init = {}) => {
    seen.push({ url: String(url), key: new Headers(init.headers).get('x-goog-api-key') });
    return respond(String(url));
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
  respond = () => okGemini('{"frame_shape":null}');
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});

/** The real /api/analyze-glasses handler, with only framework/auth stubbed (its Gemini helper is the real one). */
async function productAnalysisRoute() {
  const source = await readFile(new URL('../../src/app/api/analyze-glasses/route.ts', import.meta.url), 'utf8');
  const js = stripTypeScriptTypes(source, { mode: 'strip' }).replace(/^import [\s\S]*?;$/gm, '').replace(/^export /gm, '');
  const NextResponse = { json: (body, init) => ({ body, status: init?.status ?? 200 }) };
  return runInNewContext(`${js}\n({ POST })`, {
    ...geminiImage, normalizeMorphology, NextResponse, ADMIN_ONLY: 'admin', authorize: async () => ({ ok: true }), process,
  }).POST;
}
const analysisRequest = { json: async () => ({ imageBase64: 'data:image/png;base64,iVBORw0KGgo=' }) };

test('existing product analysis still uses GEMINI_API_KEY (and only it)', async () => {
  process.env.GEMINI_API_KEY = PRODUCT_KEY;
  process.env.AI_SALES_GEMINI_API_KEY = SALES_KEY;
  const POST = await productAnalysisRoute();
  const res = await POST(analysisRequest);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(seen.length, 1);
  assert.equal(seen[0].key, PRODUCT_KEY);
  assert.match(seen[0].url, /generativelanguage\.googleapis\.com/);
});

test('a missing Sales Agent key does not affect product analysis', async () => {
  process.env.GEMINI_API_KEY = PRODUCT_KEY;
  delete process.env.AI_SALES_GEMINI_API_KEY;
  const res = await (await productAnalysisRoute())(analysisRequest);
  assert.equal(res.status, 200);
  assert.equal(seen[0].key, PRODUCT_KEY);
});

test('product analysis never borrows the Sales Agent key', async () => {
  delete process.env.GEMINI_API_KEY;
  process.env.AI_SALES_GEMINI_API_KEY = SALES_KEY;
  const res = await (await productAnalysisRoute())(analysisRequest);
  assert.equal(res.status, 500);
  assert.equal(seen.length, 0);
});

test('the Sales Agent uses AI_SALES_GEMINI_API_KEY only', async () => {
  assert.equal(SALES_KEY_ENV.gemini, 'AI_SALES_GEMINI_API_KEY');
  process.env.GEMINI_API_KEY = PRODUCT_KEY;
  process.env.AI_SALES_GEMINI_API_KEY = SALES_KEY;
  assert.equal(isProviderConfigured('gemini'), true);
  const r = await getProvider('gemini').generate({ model: 'm', turns: [{ role: 'user', parts: [{ type: 'text', text: 'hi' }] }] });
  assert.equal(r.text, '{"frame_shape":null}');
  assert.deepEqual(seen.map(s => s.key), [SALES_KEY]);
  assert.match(seen[0].url, /^http:\/\/mock\.invalid\//);
  assert.doesNotMatch(seen[0].url, new RegExp(SALES_KEY), 'key never in the URL');
});

test('no Sales Agent key → no fallback to GEMINI_API_KEY: nothing is sent, local intelligence answers', async () => {
  process.env.GEMINI_API_KEY = PRODUCT_KEY;
  delete process.env.AI_SALES_GEMINI_API_KEY;
  assert.equal(isProviderConfigured('gemini'), false);
  await assert.rejects(getProvider('gemini').generate({ model: 'm', turns: [] }), e => e.kind === 'not_configured');
  const log = [];
  const out = await callModel({ settings: DEFAULT_SETTINGS, budget: { remaining: 3 }, conversationId: null, source: 'eval', log }, 'reply',
    { model: 'm', turns: [{ role: 'user', parts: [{ type: 'text', text: 'b9adeh?' }] }] });
  assert.equal(out.ok, false);
  assert.equal(out.reason, 'not_configured');
  assert.equal(log[0].status, 'skipped');
  assert.equal(seen.length, 0, 'no request at all');
});

test('quota exhaustion is reported as such (the engine then answers with local intelligence) and is not retried', async () => {
  process.env.AI_SALES_GEMINI_API_KEY = SALES_KEY;
  respond = () => new Response(JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded … per day' } }), { status: 429 });
  const log = [];
  const out = await callModel({ settings: DEFAULT_SETTINGS, budget: { remaining: 3 }, conversationId: null, source: 'eval', log }, 'reply',
    { model: 'm', turns: [{ role: 'user', parts: [{ type: 'text', text: 'b9adeh?' }] }] });
  assert.equal(out.ok, false);
  assert.equal(out.reason, 'quota');
  assert.equal(seen.length, 1, 'quota errors are never retried');
});

test('local mode never calls the provider', async () => {
  process.env.AI_SALES_GEMINI_API_KEY = SALES_KEY;
  const settings = { ...DEFAULT_SETTINGS, assistant: { ...DEFAULT_SETTINGS.assistant, mode: 'local', llmEnabled: false } };
  const out = await callModel({ settings, budget: { remaining: 3 }, conversationId: null, source: 'eval', log: [] }, 'reply', { model: 'm', turns: [] });
  assert.equal(out.reason, 'mode_local');
  assert.equal(seen.length, 0);
});

test('provider error texts are scrubbed of the key before they are logged', async () => {
  process.env.AI_SALES_GEMINI_API_KEY = SALES_KEY;
  respond = () => new Response(JSON.stringify({ error: { message: `API key ${SALES_KEY} not valid` } }), { status: 400 });
  await assert.rejects(getProvider('gemini').generate({ model: 'm', turns: [] }), e => !e.message.includes(SALES_KEY) && e.message.includes('[redacted]'));
});

test('privacy: phones, e-mails, addresses and names are masked; prices and product words are kept', () => {
  const out = redactText('Esmi Ahmed Trabelsi, noumrou 22 123 456 wala +216 98.765.432, mail a.b@x.tn\nadresse: rue de Marseille 12, Tunis\naviator b 59.900 DT x2');
  for (const s of ['Trabelsi', '22 123 456', '98.765.432', 'a.b@x.tn', 'Marseille']) assert.ok(!out.includes(s), `${s} kept: ${out}`);
  assert.match(out, /\[TEL\].*\[TEL\]/s);
  assert.match(out, /aviator b 59\.900 DT x2/);
  assert.equal(redactText('اسمي محمد علي و العنوان نهج الحرية'), '[NOM] و [ADRESSE]');
});
