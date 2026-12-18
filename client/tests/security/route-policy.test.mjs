// Static authorization audit: every route handler and server action must be
// classified in src/lib/auth/route-policy.ts, and every protected one must call
// the matching server-side guard inside its own body.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACTION_POLICY, ROUTE_POLICY } from '../../src/lib/auth/route-policy.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const apiDir = path.join(root, 'src/app/api');
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const GUARD = { staff: 'authorize(STAFF)', admin: 'authorize(ADMIN_ONLY)' };

function walk(dir) {
  return readdirSync(dir).flatMap(name => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : name === 'route.ts' ? [full] : [];
  });
}

/** Map exported HTTP method → source text of the function that handles it. */
function handlers(source) {
  const out = {};
  const fnRe = /export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s*\(/g;
  const starts = [...source.matchAll(fnRe)].map(m => ({ method: m[1], index: m.index }));
  starts.forEach((s, i) => {
    const end = source.indexOf('\nexport ', s.index + 1);
    out[s.method] = source.slice(s.index, end === -1 ? undefined : end);
  });
  for (const m of source.matchAll(/export\s+const\s+(GET|POST|PUT|PATCH|DELETE)\s*=\s*(GET|POST|PUT|PATCH|DELETE)\b/g)) {
    out[m[1]] = out[m[2]];
  }
  return out;
}

const routes = walk(apiDir).map(file => ({
  file,
  route: '/api/' + path.relative(apiDir, path.dirname(file)).split(path.sep).join('/'),
  handlers: handlers(readFileSync(file, 'utf8')),
}));

test('every API route file and method is classified in ROUTE_POLICY', () => {
  assert.ok(routes.length >= 29, `expected ≥29 route files, found ${routes.length}`);
  for (const { route, handlers: h } of routes) {
    const policy = ROUTE_POLICY[route];
    assert.ok(policy, `unclassified route ${route}`);
    for (const method of Object.keys(h)) {
      assert.ok(policy[method], `unclassified method ${method} ${route}`);
    }
    for (const method of Object.keys(policy)) {
      assert.ok(h[method], `policy lists ${method} ${route} but the handler does not exist`);
    }
  }
  const known = new Set(routes.map(r => r.route));
  for (const route of Object.keys(ROUTE_POLICY)) assert.ok(known.has(route), `stale policy entry ${route}`);
});

test('every protected handler calls the matching guard before doing work', () => {
  for (const { route, handlers: h } of routes) {
    for (const [method, body] of Object.entries(h)) {
      const access = ROUTE_POLICY[route][method];
      if (access === 'staff' || access === 'admin') {
        const guardAt = body.indexOf(GUARD[access]);
        assert.ok(guardAt !== -1, `${method} ${route} (${access}) must call ${GUARD[access]}`);
        for (const sink of ['sql`', 'sql.unsafe', 'sql.begin', 'fetch(', 'getR2Client', 'requestGeminiImage']) {
          const sinkAt = body.indexOf(sink);
          assert.ok(sinkAt === -1 || sinkAt > guardAt, `${method} ${route}: ${sink} appears before the guard`);
        }
      }
    }
  }
});

test('webhook POST handlers verify the Meta signature before doing any work', () => {
  for (const { route, handlers: h } of routes) {
    for (const [method, body] of Object.entries(h)) {
      if (ROUTE_POLICY[route][method] !== 'webhook') continue;
      if (method === 'GET') { assert.ok(body.includes('timingSafeEqual'), `${route} GET must compare the verify token in constant time`); continue; }
      const guardAt = body.indexOf('verifyMetaSignature(');
      assert.ok(guardAt !== -1, `${method} ${route} must call verifyMetaSignature`);
      for (const sink of ['JSON.parse', 'ingestWebhook', 'sql`', 'fetch(']) {
        const at = body.indexOf(sink);
        assert.ok(at === -1 || at > guardAt, `${method} ${route}: ${sink} appears before the signature check`);
      }
    }
  }
});

test('no code authorizes from a raw cookie value', () => {
  for (const { file } of routes) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /nyvara_admin_session/, `${file} reads the legacy role cookie`);
    assert.doesNotMatch(source, /cookies\(\)[\s\S]{0,80}\.get\(['"]nyvara_admin/, `${file} reads an admin cookie directly`);
  }
  const proxy = readFileSync(path.join(root, 'src/proxy.ts'), 'utf8');
  assert.match(proxy, /getSessionByToken/, 'proxy must validate the session server-side');
  const layout = readFileSync(path.join(root, 'src/app/admin/layout.tsx'), 'utf8');
  assert.match(layout, /getStaffSession/, 'admin layout must take the role from the server session');
});

test('every server action is classified and protected actions authorize themselves', () => {
  const source = readFileSync(path.join(root, 'src/app/admin/actions.ts'), 'utf8');
  const exported = [...source.matchAll(/export\s+async\s+function\s+(\w+)/g)].map(m => m[1]);
  assert.deepEqual([...exported].sort(), Object.keys(ACTION_POLICY).sort(), 'ACTION_POLICY must list every exported action');
  for (const name of exported) {
    const start = source.indexOf(`export async function ${name}`);
    const end = source.indexOf('\nexport ', start + 1);
    const body = source.slice(start, end === -1 ? undefined : end);
    if (ACTION_POLICY[name] === 'admin') {
      const guardAt = body.indexOf('authorizeAction(ADMIN_ONLY)');
      assert.ok(guardAt !== -1, `${name} must call authorizeAction(ADMIN_ONLY)`);
      assert.ok(body.indexOf('sql`') === -1 || body.indexOf('sql`') > guardAt, `${name} queries before authorizing`);
    }
  }
  // Only server-action modules may use 'use server' (no hidden actions elsewhere).
  const all = [];
  (function scan(dir) {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) scan(full);
      else if (/\.(tsx?|mjs|js)$/.test(name) && /^\s*['"]use server['"]/m.test(readFileSync(full, 'utf8'))) all.push(full);
    }
  })(path.join(root, 'src'));
  assert.deepEqual(all.map(f => path.relative(root, f).split(path.sep).join('/')), ['src/app/admin/actions.ts']);
});

test('public product responses go through the field allow-list', () => {
  for (const rel of ['src/app/api/products/route.ts', 'src/app/api/products/[id]/route.ts', 'src/app/shop/[id]/page.tsx']) {
    assert.match(readFileSync(path.join(root, rel), 'utf8'), /toPublicProduct/, `${rel} must use toPublicProduct`);
  }
});
