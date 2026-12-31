// Checkout integrity, order-total manipulation, is_admin_create, variants,
// concurrency, cross-customer data access and Cosmos authorization.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { IDS, USERS } from '../fixtures/seed.mjs';
import { api, customer, db, mockRequests, randomPhone, resetMock, sessionCookie } from './helpers.mjs';

after(() => db.end());

const orderCount = async () => (await db`SELECT count(*)::int AS n FROM orders`)[0].n;
const stock = async id => (await db`SELECT stock FROM products WHERE id = ${id}`)[0].stock;
const checkout = (items, extra = {}) => api('/api/orders', { method: 'POST', body: { ...customer, phone: randomPhone(), ...extra, items } });

test('legitimate checkout: server prices, stock decremented, color snapshot saved', async () => {
  const before = await stock(IDS.p1);
  const res = await checkout([{ product_id: IDS.p1, quantity: 1, selected_color: { id: 'black', name: 'tampered name' } }]);
  assert.equal(res.status, 201, res.text);
  const [order] = await db`SELECT total_price FROM orders WHERE id = ${res.json.data.id}`;
  assert.equal(Number(order.total_price), 98, 'round(120 × (1 − 18 %)) = 98, same formula as before S0');
  const [item] = await db`SELECT selected_color_id, selected_color_name FROM order_items WHERE order_id = ${res.json.data.id}`;
  assert.deepEqual({ ...item }, { selected_color_id: 'black', selected_color_name: 'Noir Classique' });
  assert.equal(await stock(IDS.p1), before - 1);
});

test('client-supplied totals and prices are ignored; quantity breaks are applied server-side', async () => {
  const res = await checkout(
    [{ product_id: IDS.p1, quantity: 2, selected_color: { id: 'black' }, quantity_break_price: 0.001 }],
    { total_price: 1, final_price: 1, discount: 99 });
  assert.equal(res.status, 201, res.text);
  const [order] = await db`SELECT total_price FROM orders WHERE id = ${res.json.data.id}`;
  assert.equal(Number(order.total_price), 200, 'quantity break 2 → 200 TND');
  const items = await db`SELECT quantity_break_price FROM order_items WHERE order_id = ${res.json.data.id}`;
  assert.equal(Number(items[0].quantity_break_price), 100);
});

test('is_admin_create from an anonymous or forged caller is refused and creates nothing', async () => {
  const before = await orderCount();
  for (const flag of [true, 'true', 1, 'yes']) {
    for (const cookie of [undefined, 'nyvara_admin_session=admin']) {
      const res = await api('/api/orders', { method: 'POST', cookie,
        body: { ...customer, is_admin_create: flag, items: [], total_price: 0.001 } });
      assert.equal(res.status, 403, `is_admin_create=${JSON.stringify(flag)} cookie=${cookie}`);
    }
  }
  // Empty cart without the flag is just invalid.
  assert.equal((await checkout([])).status, 400);
  assert.equal(await orderCount(), before);
});

test('staff manual order (phone order) still works with a verified session', async () => {
  const { cookie } = await sessionCookie(USERS.employee.username);
  const res = await api('/api/orders', { method: 'POST', cookie,
    body: { ...customer, phone: '+216 98 000 000', country: 'TN', is_admin_create: true, items: [], total_price: 145 } });
  assert.equal(res.status, 201, res.text);
  const [order] = await db`SELECT total_price FROM orders WHERE id = ${res.json.data.id}`;
  assert.equal(Number(order.total_price), 145);
  const bad = await api('/api/orders', { method: 'POST', cookie, body: { ...customer, is_admin_create: true, items: [], total_price: -5 } });
  assert.equal(bad.status, 400);
});

test('invalid customer fields are rejected server-side (same rules as the checkout form)', async () => {
  const item = [{ product_id: IDS.p2, quantity: 1 }];
  const before = await orderCount();
  for (const patch of [{ phone: '123' }, { phone: 'abcdefgh' }, { city: 'Paris' }, { customer_name: '' },
    { address: '   ' }, { country: 'France' }, { customer_name: 'x'.repeat(500) }]) {
    const res = await checkout(item, patch);
    assert.equal(res.status, 400, JSON.stringify(patch));
  }
  assert.equal((await api('/api/orders', { method: 'POST', body: 'not json' })).status, 400);
  assert.equal(await orderCount(), before);
});

test('invalid product / variant combinations are rejected without side effects', async () => {
  const before = { orders: await orderCount(), p1: await stock(IDS.p1) };
  const cases = [
    [[{ product_id: '99999999-9999-4999-8999-999999999999', quantity: 1 }], 409],   // unknown product
    [[{ product_id: IDS.p1, quantity: 1, selected_color: { id: 'transparent' } }], 409], // sold-out color
    [[{ product_id: IDS.p1, quantity: 1, selected_color: { id: 'pink' } }], 409],   // nonexistent color
    [[{ product_id: IDS.p1, quantity: 1 }], 409],                                   // color required
    [[{ product_id: IDS.p2, quantity: 1, selected_color: { id: 'black' } }], 409],  // color on a product without colors
    [[{ product_id: IDS.p3, quantity: 1 }], 409],                                   // inactive product
    [[{ product_id: IDS.p4, quantity: 1 }], 409],                                   // stock 0
    [[{ product_id: IDS.p1, quantity: 999, selected_color: { id: 'black' } }], 409], // more than stock
    [[{ product_id: IDS.p1, quantity: 0, selected_color: { id: 'black' } }], 400],
    [[{ product_id: IDS.p1, quantity: -1, selected_color: { id: 'black' } }], 400],
    [[{ product_id: "1' OR '1'='1", quantity: 1 }], 400],
  ];
  for (const [items, status] of cases) {
    const res = await checkout(items);
    assert.equal(res.status, status, `${JSON.stringify(items)} → ${res.status} ${res.text}`);
  }
  assert.equal(await orderCount(), before.orders);
  assert.equal(await stock(IDS.p1), before.p1);
});

test('concurrent checkouts of the last unit: exactly one succeeds, stock never negative', async () => {
  await db`UPDATE products SET stock = 1 WHERE id = ${IDS.p2}`;
  const results = await Promise.all(Array.from({ length: 6 }, () => checkout([{ product_id: IDS.p2, quantity: 1 }])));
  const statuses = results.map(r => r.status).sort();
  assert.deepEqual(statuses, [201, 409, 409, 409, 409, 409], results.map(r => r.text).join('\n'));
  assert.equal(await stock(IDS.p2), 0);
});

test('a customer cannot read other customers’ data', async () => {
  for (const [method, url, body] of [['GET', '/api/orders'], ['GET', '/api/orders?search=98765432'],
    ['GET', '/api/orders/check-new?since=2000-01-01'], ['POST', '/api/orders/phone-history', { phones: ['98765432'] }],
    ['GET', '/api/orders/stats']]) {
    const res = await api(url, { method, body });
    assert.equal(res.status, 401, url);
    assert.doesNotMatch(res.text, /98765432|Private address/);
  }
  // The tracking capability returns the stage only, never contact details.
  const track = await api(`/api/orders/${IDS.order}`);
  assert.equal(track.status, 200);
  assert.deepEqual(Object.keys(track.json.data).sort(), ['cosmos_barcode', 'cosmos_status', 'customer_name', 'id']);
  assert.doesNotMatch(track.text, /98765432|Private address/);
  assert.match(track.headers.get('cache-control'), /no-store/);
  assert.equal((await api('/api/orders/99999999-9999-4999-8999-999999999999')).status, 404);
  assert.equal((await api('/api/orders/not-a-uuid')).status, 404);
  // Anonymous order mutation is impossible.
  assert.equal((await api('/api/orders', { method: 'PATCH', body: { id: IDS.order, phone: '00000000' } })).status, 401);
  assert.equal((await api('/api/order-items', { method: 'POST', body: { order_id: IDS.order, product_id: IDS.p1, quantity: 9 } })).status, 401);
  const [order] = await db`SELECT phone FROM orders WHERE id = ${IDS.order}`;
  assert.equal(order.phone, '98765432');
});

test('Cosmos operations: anonymous callers never reach Cosmos; staff can dispatch', async () => {
  await resetMock();
  for (const [method, url, body] of [
    ['POST', '/api/cosmos/orders', { customer_name: 'x', phone: '1', address: 'a', city: 'Tunis', total_price: 1 }],
    ['GET', '/api/cosmos/orders?barcode=ABC'], ['DELETE', '/api/cosmos/orders?barcode=ABC'],
    ['POST', '/api/cosmos/sync', {}], ['GET', '/api/cosmos/labels?barcode=ABC'],
    ['POST', '/api/admin/cosmos-dispatch', { orders: [{ id: IDS.order }] }],
  ]) {
    assert.equal((await api(url, { method, body })).status, 401, `${method} ${url}`);
  }
  assert.deepEqual(await mockRequests(), []);

  const { cookie } = await sessionCookie(USERS.employee.username);
  const res = await api('/api/cosmos/orders', { method: 'POST', cookie,
    body: { customer_name: 'Client', phone: '27131431', address: 'Rue', city: 'Sfax', total_price: 98, order_id: IDS.order } });
  assert.equal(res.status, 200, res.text);
  const calls = await mockRequests();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].auth, true, 'token is injected server-side');
  // Barcode is URL-encoded before proxying (no parameter injection).
  await api('/api/cosmos/orders?barcode=' + encodeURIComponent('A&page=99'), { cookie });
  assert.match((await mockRequests())[1].url, /barcode=A%26page%3D99$/);
});

test('removing an order from preparation archives it: hidden there, kept in archives, restorable, never sent to Cosmos', async () => {
  await resetMock();
  const { id } = (await checkout([{ product_id: IDS.p1, quantity: 1, selected_color: { id: 'black' } }])).json.data;
  await db`UPDATE orders SET call_status = 'confirmed' WHERE id = ${id}`;
  const { cookie } = await sessionCookie(USERS.employee.username);
  const listed = async archived => (await api(`/api/orders?status=confirmed&pageSize=100&archived=${archived}`, { cookie })).json.data.some(o => o.id === id);
  const archive = archived => api('/api/orders', { method: 'PATCH', cookie, body: { ids: [id], archived } });
  assert.equal(await listed(false), true);
  assert.equal((await archive(true)).status, 200);
  assert.deepEqual([await listed(false), await listed(true)], [false, true]);
  const [row] = await db`SELECT call_status, cosmos_barcode, (SELECT count(*)::int FROM order_items WHERE order_id = o.id) AS items FROM orders o WHERE id = ${id}`;
  assert.deepEqual({ ...row }, { call_status: 'confirmed', cosmos_barcode: null, items: 1 });
  assert.equal((await api('/api/orders', { method: 'PATCH', body: { ids: [id], archived: false } })).status, 401, 'staff only');
  assert.equal((await archive(false)).status, 200);
  assert.equal(await listed(false), true);
  assert.deepEqual(await mockRequests(), []);
});
