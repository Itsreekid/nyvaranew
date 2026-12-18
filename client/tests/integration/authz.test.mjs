// Anonymous / forged / under-privileged access to EVERY protected API route.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ROUTE_POLICY } from '../../src/lib/auth/route-policy.ts';
import { IDS, USERS } from '../fixtures/seed.mjs';
import { api, db, mockRequests, randomToken, resetMock, sessionCookie, SESSION_COOKIE } from './helpers.mjs';

const concrete = route => route.replace('[id]', IDS.p1).replace('[orderId]', IDS.order);
const protectedEntries = Object.entries(ROUTE_POLICY).flatMap(([route, methods]) =>
  Object.entries(methods).filter(([, access]) => access === 'staff' || access === 'admin')
    .map(([method, access]) => ({ route, method, access, url: concrete(route) })));

const snapshot = async () => (await db`
  SELECT (SELECT count(*) FROM products)::int AS products, (SELECT count(*) FROM orders)::int AS orders,
         (SELECT count(*) FROM order_items)::int AS items, (SELECT count(*) FROM categories)::int AS categories,
         (SELECT count(*) FROM admin_users)::int AS users,
         (SELECT string_agg(coalesce(call_status,'') || archived::text, ',' ORDER BY id) FROM orders) AS order_state,
         (SELECT string_agg(stock::text || coalesce(title,''), ',' ORDER BY id) FROM products) AS product_state`)[0];

let employee, admin;
before(async () => {
  employee = await sessionCookie(USERS.employee.username);
  admin = await sessionCookie(USERS.admin.username);
});
after(() => db.end());

const bodyFor = method => (method === 'GET' || method === 'DELETE' ? undefined : {});

const forgedCookies = {
  'no cookie': undefined,
  'legacy role cookie nyvara_admin_session=admin': 'nyvara_admin_session=admin',
  'legacy cookie + role=admin': 'nyvara_admin_session=admin; role=admin',
  'random well-formed session token': `${SESSION_COOKIE}=${randomToken()}`,
  'session cookie set to "admin"': `${SESSION_COOKIE}=admin`,
};

test(`${protectedEntries.length} protected endpoints reject anonymous and forged callers with 401 and change nothing`, async () => {
  assert.ok(protectedEntries.length >= 30, `only ${protectedEntries.length} protected entries`);
  await resetMock();
  const before = await snapshot();
  for (const { method, url, route } of protectedEntries) {
    for (const [label, cookie] of Object.entries(forgedCookies)) {
      const res = await api(url + (route === '/api/cosmos/labels' || route === '/api/cosmos/orders' ? '?barcode=X1' : ''),
        { method, cookie, body: bodyFor(method) });
      assert.equal(res.status, 401, `${method} ${url} with ${label} → ${res.status} ${res.text.slice(0, 120)}`);
      assert.match(res.headers.get('cache-control') ?? '', /no-store/, `${method} ${url} 401 must not be cacheable`);
    }
  }
  assert.deepEqual(await snapshot(), before, 'database must be unchanged');
  assert.deepEqual(await mockRequests(), [], 'no Cosmos call may be made');
});

test('employees get 403 on every admin-only endpoint', async () => {
  const before = await snapshot();
  for (const { method, url, access } of protectedEntries.filter(e => e.access === 'admin')) {
    const res = await api(url, { method, cookie: employee.cookie, body: bodyFor(method) });
    assert.equal(res.status, 403, `${method} ${url} (${access}) as employee → ${res.status}`);
  }
  assert.deepEqual(await snapshot(), before);
});

test('employees can reach staff endpoints, admins can reach everything (no 401/403)', async () => {
  for (const { method, url, access } of protectedEntries) {
    if (method !== 'GET') continue; // non-destructive probe only
    const res = await api(url + (url.includes('cosmos') ? '?barcode=X1' : ''), { method, cookie: access === 'staff' ? employee.cookie : admin.cookie });
    assert.ok(![401, 403].includes(res.status), `${method} ${url} as ${access === 'staff' ? 'employee' : 'admin'} → ${res.status}`);
  }
});

test('admin pages: forged cookies redirect to login; employees are kept out of admin-only pages', async () => {
  for (const page of ['/admin', '/admin/orders', '/admin/employees', '/admin/products']) {
    for (const cookie of Object.values(forgedCookies)) {
      const res = await api(page, { cookie, raw: true });
      assert.equal(res.status, 307, `${page} with ${cookie}`);
      assert.match(res.headers.get('location'), /\/admin\/login$/);
    }
  }
  for (const page of ['/admin', '/admin/employees', '/admin/products', '/admin/categories', '/admin/homepage', '/admin/catalog-ad', '/admin/trending']) {
    const res = await api(page, { cookie: employee.cookie, raw: true });
    assert.equal(res.status, 307, `employee ${page}`);
    assert.match(res.headers.get('location'), /\/admin\/orders$/);
  }
  assert.equal((await api('/admin/orders', { cookie: employee.cookie, raw: true })).status, 200);
  assert.equal((await api('/admin/employees', { cookie: admin.cookie, raw: true })).status, 200);
  const legacy = await api('/admin/login', { cookie: 'nyvara_admin_session=admin', raw: true });
  assert.equal(legacy.status, 200, 'login page renders, no auto-redirect for a forged cookie');
  assert.match(legacy.headers.getSetCookie().join(';'), /nyvara_admin_session=;/, 'legacy cookie is deleted');
});

test('role is re-read from admin_users: a demoted admin loses admin access immediately', async () => {
  const demoted = await sessionCookie(USERS.admin2.username);
  assert.equal((await api('/api/orders/stats', { cookie: demoted.cookie })).status, 200);
  await db`UPDATE admin_users SET role = 'employee' WHERE username = ${USERS.admin2.username}`;
  try {
    assert.equal((await api('/api/orders/stats', { cookie: demoted.cookie })).status, 403);
  } finally {
    await db`UPDATE admin_users SET role = 'admin' WHERE username = ${USERS.admin2.username}`;
  }
});
