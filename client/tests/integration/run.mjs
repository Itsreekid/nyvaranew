// Integration test runner. Everything is local and throwaway:
//   1. embedded PostgreSQL in client/.test-db (never the production database)
//   2. inferred base schema + repository migrations 001–003 + 010 (S0)
//   3. mock Cosmos API (no request leaves the machine)
//   4. `next build` into .next-test, then `next start`
//   5. node:test over tests/integration/*.test.mjs
// Set SKIP_BUILD=1 to reuse an existing .next-test build.
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import postgres from 'postgres';
import { seed } from '../fixtures/seed.mjs';

const clientDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PG_PORT = 54329, APP_PORT = 3107, MOCK_PORT = 3108, GEMINI_PORT = 3109, META_PORT = 3110;
const META_SECRET = 'test-meta-app-secret';          // secret-scan:allow (fake test value)
const META_VERIFY = 'test-meta-verify-token-12345';  // secret-scan:allow (fake test value)
const PG_PASS = 'local-test-only';
// Two distinct fake keys prove the integrations never share credentials.
const SALES_KEY = 'test-sales-agent-key';        // secret-scan:allow (fake test value)
const PRODUCT_KEY = 'test-product-analysis-key'; // secret-scan:allow (fake test value)
const SERVER_LOG = path.join(clientDir, '.test-db', 'server.log');
const DATABASE_URL = `postgres://postgres:${PG_PASS}@127.0.0.1:${PG_PORT}/nyvara_test`; // secret-scan:allow (throwaway local test DB)
const BASE_URL = `http://127.0.0.1:${APP_PORT}`;
const MOCK_URL = `http://127.0.0.1:${MOCK_PORT}`;
const DIST = '.next-test';

const children = [];
let pg, mock, geminiMock, metaMock;

function run(cmd, args, env, { wait = true, quiet = false } = {}) {
  const child = spawn(cmd, args, { cwd: clientDir, env: { ...process.env, ...env }, stdio: quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit' });
  children.push(child);
  if (quiet) {
    // Server output is kept in a log file so tests can assert that no secret is ever logged.
    child.stdout.on('data', d => { appendFileSync(SERVER_LOG, d); if (process.env.TEST_SERVER_LOGS) process.stdout.write(d); });
    child.stderr.on('data', d => { appendFileSync(SERVER_LOG, d); process.stderr.write(`[next] ${d}`); });
  }
  if (!wait) return child;
  return new Promise((resolve, reject) => child.on('exit', code => (code === 0 ? resolve() : reject(new Error(`${args.join(' ')} exited ${code}`)))));
}

// Mock Gemini (generateContent). Mode is switched by tests: echo | quota | hallucinate | server_error | bad_json.
function startMockGemini() {
  const state = { mode: 'echo', calls: 0, keys: {}, purposes: [], lastBodies: [] };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => (body += c));
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/__mode' && req.method === 'POST') { state.mode = JSON.parse(body).mode; return res.end('{}'); }
      if (req.url === '/__calls') return res.end(JSON.stringify({ calls: state.calls, keys: state.keys, purposes: state.purposes }));
      if (req.url === '/__bodies') return res.end(JSON.stringify(state.lastBodies));
      if (req.url === '/__reset') { state.calls = 0; state.mode = 'echo'; state.purposes = []; return res.end('{}'); }
      const key = req.headers['x-goog-api-key'] ?? '(none)';
      state.keys[key] = (state.keys[key] ?? 0) + 1;
      if (req.method === 'GET' && req.url.startsWith('/v1beta/models')) {
        return res.end(JSON.stringify({ models: [{ name: 'models/mock-flash-lite', displayName: 'Mock Flash-Lite', supportedGenerationMethods: ['generateContent'] }] }));
      }
      if (!body) { res.statusCode = 400; return res.end('{"error":{"message":"empty body"}}'); }
      state.calls++;
      state.lastBodies = [...state.lastBodies.slice(-19), body];
      // Only the dedicated Sales Agent key is accepted (the product-analysis key must never arrive here).
      if (key !== SALES_KEY) { res.statusCode = 401; return res.end('{"error":{"message":"API key not valid"}}'); }
      if (state.mode === 'auth') { res.statusCode = 403; return res.end('{"error":{"status":"PERMISSION_DENIED","message":"API key not valid. Please pass a valid API key."}}'); }
      if (state.mode === 'quota') { res.statusCode = 429; return res.end(JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded for metric: generate_content_free_tier_requests, limit: 0 per day' } })); }
      if (state.mode === 'server_error') { res.statusCode = 503; return res.end('{"error":{"message":"overloaded"}}'); }
      const req1 = JSON.parse(body);
      const system = req1.systemInstruction?.parts?.[0]?.text ?? '';
      const lastText = (req1.contents.at(-1)?.parts ?? []).map(p => p.text ?? '').join('\n');
      let out;
      state.purposes.push(system.includes('You interpret ONE customer message') ? 'understand' : system.includes('You analyze a customer image') ? 'vision_extract'
        : system.includes('You compare a customer image') ? 'vision_compare' : 'reply');
      if (system.includes('You interpret ONE customer message')) {
        // Interprets the misspelled "avyator tst" as the product "aviator test" asking the price.
        out = /avyat/i.test(lastText)
          ? { intents: ['price'], product_names: ['aviator test'], colors: [], quantity: null, reference: 'none', category: null, wants_cheaper: false, max_price: null, governorate: null }
          : { intents: [], product_names: [], colors: [], quantity: null, reference: 'none', category: null, wants_cheaper: false, max_price: null, governorate: null };
      } else if (system.includes('You analyze a customer image')) out = { is_product_image: true, multiple_products: false, items: [{ name_text: 'Aviator Test', colors: ['noir'], box_2d: [0, 0, 1000, 1000] }], visible_text: ['Aviator Test'], price_seen: 150 };
      else if (system.includes('You compare a customer image')) out = { match_index: 1, confidence: 0.9, same_color: true };
      else {
        const draft = (lastText.match(/DRAFT \(correct[^)]*\): ([\s\S]*?)\n\nCUSTOMER MESSAGE/) ?? [])[1] ?? 'Ahla';
        const focus = (lastText.match(/"focus_product_id":"([0-9a-f-]{36})"/) ?? [])[1] ?? null;
        out = { reply: state.mode === 'hallucinate' ? 'Soumha 1 DT barka, w livraison 24h 😉' : `(IA) ${draft}`, intent: 'price', product_id: focus, color_id: null,
          show_product_ids: focus ? [focus] : [], show_image: false, asked: null, needs_product_lookup: null };
      }
      const text = state.mode === 'bad_json' ? 'not json {' : JSON.stringify(out);
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 60, totalTokenCount: 1260 }, modelVersion: 'mock-flash-lite' }));
    });
  });
  return new Promise(resolve => server.listen(GEMINI_PORT, '127.0.0.1', () => resolve(server)));
}

function startMockCosmos() {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => (body += c));
    req.on('end', () => {
      if (req.url === '/__requests') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify(requests)); }
      if (req.url === '/__reset') { requests.length = 0; return res.end('{}'); }
      requests.push({ method: req.method, url: req.url, auth: Boolean(req.headers.authorization), body });
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ data: req.method === 'POST'
        ? { barcode: 'MOCK123', labelUrl: 'https://mock/l', labelPdfUrl: 'https://mock/l.pdf', status: 'to-be-picked' }
        : [], message: 'ok' }));
    });
  });
  return new Promise(resolve => server.listen(MOCK_PORT, '127.0.0.1', () => resolve(server)));
}

// Mock Meta Graph API: OAuth exchange, pages, page subscription, Send API, an image for attachments.
function startMockMeta() {
  const state = { sent: [], subscribed: [] };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => (body += c));
    req.on('end', async () => {
      const url = new URL(req.url, 'http://x');
      res.setHeader('content-type', 'application/json');
      if (url.pathname === '/__sent') return res.end(JSON.stringify(state));
      if (url.pathname === '/__reset') { state.sent = []; state.subscribed = []; return res.end('{}'); }
      if (url.pathname === '/img.png') {
        const { default: sharp } = await import('sharp');
        res.setHeader('content-type', 'image/png');
        return res.end(await sharp({ create: { width: 300, height: 300, channels: 3, background: '#2e86de' } }).png().toBuffer());
      }
      if (url.pathname.endsWith('/oauth/access_token')) {
        if (url.searchParams.get('client_secret') !== META_SECRET) { res.statusCode = 400; return res.end(JSON.stringify({ error: { message: 'bad secret', code: 1 } })); }
        return res.end(JSON.stringify({ access_token: url.searchParams.get('grant_type') ? 'EAAlongusertoken000000' : 'EAAshortusertoken000000' }));
      }
      if (url.pathname.endsWith('/me/accounts')) {
        return res.end(JSON.stringify({ data: [{ id: 'PAGE1', name: 'NYVARA Test', access_token: 'EAApagetokensecret0000000000', instagram_business_account: { id: 'IG1', username: 'nyvara.test' } }] }));
      }
      if (url.pathname.endsWith('/subscribed_apps')) { state.subscribed.push({ method: req.method, path: url.pathname }); return res.end('{"success":true}'); }
      if (url.pathname.endsWith('/me/messages')) {
        if (url.searchParams.get('access_token') !== 'EAApagetokensecret0000000000') { res.statusCode = 401; return res.end(JSON.stringify({ error: { message: 'Invalid OAuth access token', code: 190 } })); }
        const b = JSON.parse(body || '{}');
        state.sent.push(b);
        return res.end(JSON.stringify(b.sender_action ? { recipient_id: b.recipient?.id } : { recipient_id: b.recipient?.id, message_id: `m_out_${state.sent.length}` }));
      }
      res.statusCode = 404; res.end('{}');
    });
  });
  return new Promise(resolve => server.listen(META_PORT, '127.0.0.1', () => resolve(server)));
}

async function waitForServer() {
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(`${BASE_URL}/api/categories`)).ok) return; } catch {}
    await new Promise(r => setTimeout(r, 1000));
  }
  throw new Error('Next.js test server did not start');
}

async function main() {
  const dataDir = path.join(clientDir, '.test-db', `pg-${Date.now()}`);
  mkdirSync(path.dirname(SERVER_LOG), { recursive: true });
  await writeFile(SERVER_LOG, '');
  pg = new EmbeddedPostgres({ databaseDir: dataDir, user: 'postgres', password: PG_PASS, port: PG_PORT, persistent: false, onLog: () => {},
    initdbFlags: ['--encoding=UTF8', '--locale=C'] });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase('nyvara_test');

  const sql = postgres(DATABASE_URL, { max: 1, onnotice: () => {} });
  for (const file of ['tests/fixtures/base-schema.sql', 'scripts/001-order-item-color-id.sql',
    'scripts/002-product-morphology.sql', 'scripts/003-category-homepage.sql', 'scripts/010-admin-auth.sql',
    'scripts/011-rate-limits.sql', 'scripts/020-ai-lab.sql', 'scripts/021-ai-orders-vocabulary.sql', 'scripts/022-ai-channels.sql', 'scripts/023-monthly-reports.sql', 'scripts/024-order-confirmation.sql', 'scripts/026-product-display.sql']) {
    await sql.unsafe(await readFile(path.join(clientDir, file), 'utf8'));
  }
  // Migrations must be idempotent: apply them twice.
  for (const file of ['scripts/010-admin-auth.sql', 'scripts/011-rate-limits.sql', 'scripts/020-ai-lab.sql', 'scripts/021-ai-orders-vocabulary.sql', 'scripts/022-ai-channels.sql', 'scripts/023-monthly-reports.sql', 'scripts/024-order-confirmation.sql', 'scripts/026-product-display.sql']) {
    await sql.unsafe(await readFile(path.join(clientDir, file), 'utf8'));
  }
  await seed(sql);
  await sql.end();
  console.log('[setup] isolated test database ready');

  mock = await startMockCosmos();
  geminiMock = await startMockGemini();
  metaMock = await startMockMeta();
  const appEnv = {
    DATABASE_URL, NEXT_DIST_DIR: DIST, COSMOS_API_BASE_URL: MOCK_URL, COSMOS_API_TOKEN: 'mock-token',
    ADMIN_AUTH_PEPPER: 'test-pepper', NEXT_TELEMETRY_DISABLED: '1',
    // AI: mocked Gemini only. No real AI provider is ever called by the test suite.
    // GEMINI_API_KEY = product analysis (separate integration), AI_SALES_GEMINI_API_KEY = Sales Agent.
    GEMINI_API_KEY: PRODUCT_KEY, AI_SALES_GEMINI_API_KEY: SALES_KEY,
    AI_SALES_GEMINI_API_BASE_URL: `http://127.0.0.1:${GEMINI_PORT}`, AI_SALES_MODEL: 'mock-flash-lite',
    AI_INDEX_SYNC_DISABLED: '1', AI_CATALOG_TTL_MS: '0',
    // Meta: mocked Graph API only (no real Meta call). Webhook signatures use a fake app secret.
    META_APP_ID: 'test-meta-app', META_APP_SECRET: META_SECRET, META_WEBHOOK_VERIFY_TOKEN: META_VERIFY,
    AI_TOKEN_ENCRYPTION_KEY: 'test-token-encryption-key-0123456789', META_GRAPH_VERSION: 'v23.0', // secret-scan:allow (fake test value)
    META_GRAPH_BASE_URL: `http://127.0.0.1:${META_PORT}`, META_DIALOG_BASE_URL: `http://127.0.0.1:${META_PORT}`, META_REDIRECT_BASE_URL: BASE_URL,
    OPENROUTER_API_KEY: '', FB_CONVERSIONS_API_TOKEN: '', NEXT_PUBLIC_FB_PIXEL_ID: '',
  };
  const nextBin = path.join(clientDir, 'node_modules/next/dist/bin/next');
  if (!process.env.SKIP_BUILD) {
    console.log('[setup] next build …');
    // `next build` adds the test distDir to tsconfig.json. Restore the developer's file afterwards.
    const tsconfigPath = path.join(clientDir, 'tsconfig.json');
    const tsconfig = await readFile(tsconfigPath, 'utf8');
    try {
      await run(process.execPath, [nextBin, 'build'], appEnv);
    } finally {
      await writeFile(tsconfigPath, tsconfig);
    }
  }
  run(process.execPath, [nextBin, 'start', '-p', String(APP_PORT), '-H', '127.0.0.1'], { ...appEnv, NODE_ENV: 'production' }, { wait: false, quiet: true });
  await waitForServer();
  console.log('[setup] test server ready');

  const files = process.argv.slice(2).length ? process.argv.slice(2) : ['tests/integration/'];
  await run(process.execPath, ['--import', './tests/helpers/register-ts.mjs', '--test', '--test-concurrency=1', ...(files[0].endsWith('/')
    ? (await import('node:fs')).readdirSync(path.join(clientDir, files[0])).filter(f => f.endsWith('.test.mjs')).map(f => files[0] + f)
    : files)], {
    TEST_BASE_URL: BASE_URL, TEST_DATABASE_URL: DATABASE_URL, MOCK_COSMOS_URL: MOCK_URL, TEST_DIST_DIR: path.join(clientDir, DIST),
    MOCK_GEMINI_URL: `http://127.0.0.1:${GEMINI_PORT}`, TEST_SERVER_LOG: SERVER_LOG,
    MOCK_META_URL: `http://127.0.0.1:${META_PORT}`, TEST_META_SECRET: META_SECRET, TEST_META_VERIFY: META_VERIFY,
    TEST_SALES_KEY: SALES_KEY, TEST_PRODUCT_KEY: PRODUCT_KEY,
  });
}

async function teardown() {
  for (const child of children) if (child.exitCode === null) child.kill();
  mock?.close();
  geminiMock?.close();
  metaMock?.close();
  try { await pg?.stop(); } catch {}
  await rm(path.join(clientDir, '.test-db'), { recursive: true, force: true }).catch(() => {});
}

main().then(async () => { await teardown(); process.exit(0); })
  .catch(async error => { console.error(error); await teardown(); process.exit(1); });
