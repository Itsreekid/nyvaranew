// S0.1: PostgreSQL-backed rate limits on public endpoints.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { IDS, USERS } from '../fixtures/seed.mjs';
import { api, customer, db, randomPhone, sessionCookie } from './helpers.mjs';

after(() => db.end());

const order = (ip, phone) => api('/api/orders', { method: 'POST', ip,
  body: { ...customer, phone, items: [{ product_id: IDS.p1, quantity: 1, selected_color: { id: 'black' } }] } });

test('checkout: 5 orders per IP per 10 minutes, then 429 with Retry-After; other IPs unaffected', async () => {
  await db`UPDATE products SET stock = 100 WHERE id = ${IDS.p1}`;
  const ip = '203.0.113.10';
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await order(ip, randomPhone())).status);
  assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429]);
  const blocked = await order(ip, randomPhone());
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  assert.match(blocked.json.error, /Trop de commandes/);
  assert.equal((await order('203.0.113.11', randomPhone())).status, 201);
});

test('checkout: 3 orders per phone number per 10 minutes, across different IPs', async () => {
  const phone = randomPhone();
  const statuses = [];
  for (let i = 0; i < 4; i++) statuses.push((await order(`203.0.113.${50 + i}`, phone)).status);
  assert.deepEqual(statuses, [201, 201, 201, 429]);
});

test('rejected (429) checkouts never create orders or touch stock', async () => {
  const ip = '203.0.113.99';
  for (let i = 0; i < 5; i++) await order(ip, randomPhone());
  const before = { orders: (await db`SELECT count(*)::int AS n FROM orders`)[0].n, stock: (await db`SELECT stock FROM products WHERE id = ${IDS.p1}`)[0].stock };
  assert.equal((await order(ip, randomPhone())).status, 429);
  assert.equal((await db`SELECT count(*)::int AS n FROM orders`)[0].n, before.orders);
  assert.equal((await db`SELECT stock FROM products WHERE id = ${IDS.p1}`)[0].stock, before.stock);
});

test('staff manual orders are not rate limited', async () => {
  const { cookie } = await sessionCookie(USERS.employee.username);
  const ip = '203.0.113.120';
  for (let i = 0; i < 7; i++) {
    const res = await api('/api/orders', { method: 'POST', ip, cookie,
      body: { ...customer, is_admin_create: true, items: [], total_price: 10 } });
    assert.equal(res.status, 201);
  }
});

test('wishlist / tracking writes are limited per IP (120/min); limiter stores no raw IP', async () => {
  const ip = '203.0.113.200';
  let last;
  for (let i = 0; i < 121; i++) {
    last = await api('/api/tracking/stats', { method: 'POST', ip, body: { product_id: IDS.p1, event: 'view' } });
  }
  assert.equal(last.status, 429);
  const leaked = await db`SELECT 1 FROM rate_limit_hits WHERE bucket LIKE '%203.0.113%' LIMIT 1`;
  assert.equal(leaked.length, 0);
});
