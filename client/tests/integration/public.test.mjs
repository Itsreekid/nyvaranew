// Public shopping flows keep working, and no private field leaks.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { COST_MARKER, IDS, USERS } from '../fixtures/seed.mjs';
import { api, db, sessionCookie } from './helpers.mjs';

after(() => db.end());

test('homepage theme is admin-only, reversible and independent of hero settings', async () => {
  const path = '/api/homepage-settings';
  const { cookie } = await sessionCookie(USERS.admin.username);
  const employee = await sessionCookie(USERS.employee.username);
  const patch = (cookie, active_theme) => api(path, { method: 'PATCH', cookie, body: { active_theme } });
  const original = (await api(path)).json;
  const next = original.active_theme === 'winter' ? 'default' : 'winter';
  assert.equal((await patch(undefined, next)).status, 401);
  assert.equal((await patch(employee.cookie, next)).status, 403);
  assert.equal((await patch(cookie, 'invalid')).status, 400);
  assert.equal((await api(path)).json.active_theme, original.active_theme);
  try {
    assert.equal((await patch(cookie, next)).status, 200);
    assert.equal((await api(path)).json.hero_title, original.hero_title);
    assert.equal((await api(path, { method: 'PUT', cookie, body: original })).status, 200);
    assert.equal((await api(path)).json.active_theme, next);
  } finally {
    assert.equal((await patch(cookie, original.active_theme)).status, 200);
  }
});

test('dashboard loads with or without the optional orders.status column and reports table', async () => {
  const { cookie } = await sessionCookie(USERS.admin.username);
  const month = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Tunis' }).format(new Date()).slice(0, 7);
  const load = async () => {
    const res = await api(`/api/orders/stats?month=${month}`, { cookie });
    assert.equal(res.status, 200);
    return res.json.data;
  };
  assert.equal((await load()).report, null);

  const inputs = { delivery: '8', back: '3', refunds: '', visits: '', conversions: '', hours: '', expenses: '',
    campaigns: [{ name: '', spend: '', revenue: '' }] };
  const saved = await api('/api/orders/stats', { method: 'PUT', cookie, body: { month, inputs, revision: 0 } });
  assert.equal(saved.status, 200, saved.text);
  assert.deepEqual((await load()).report, { inputs, revision: 1 });

  const before = (await load()).delivered;
  try {
    await db`ALTER TABLE orders ADD COLUMN status text`;
    await db`UPDATE orders SET status = 'Delivered' WHERE id = ${IDS.order}`;
    await db`ALTER TABLE nyvara_monthly_reports RENAME TO reports_hidden`;
    const data = await load();
    assert.equal(data.delivered, before + 1);
    assert.equal(data.report, null);
  } finally {
    await db`ALTER TABLE IF EXISTS reports_hidden RENAME TO nyvara_monthly_reports`;
    await db`ALTER TABLE orders DROP COLUMN IF EXISTS status`;
    await db`DELETE FROM nyvara_monthly_reports`;
  }
});

test('dashboard names the products and orders that block the estimated result', async () => {
  const { cookie } = await sessionCookie(USERS.admin.username);
  const load = async () => (await api('/api/orders/stats', { cookie })).json.data;
  const [product] = await db`INSERT INTO products (title, price, cost_price, stock) VALUES ('Sans coût', 90, 0, 9) RETURNING id`;
  const add = async (name, total) => (await db`
    INSERT INTO orders (customer_name, total_price, call_status) VALUES (${name}, ${total}, 'delivered') RETURNING id`)[0].id;
  const ids = [await add('Coût manquant', 90), await add('Sans article', 50), await add('Sans total', null), await add('Quantité nulle', 40)];
  const [noCost, noItems, noTotal, noQty] = ids;
  try {
    await db`INSERT INTO order_items (order_id, product_id, quantity) VALUES
      (${noCost}, ${product.id}, 1), (${noCost}, ${product.id}, 2), (${noTotal}, ${IDS.p1}, 1), (${noQty}, ${IDS.p1}, 0)`;
    const data = await load();
    assert.deepEqual(data.blocking_products, [{ product_id: product.id, title: 'Sans coût', orders: 1 }]);
    assert.deepEqual(Object.fromEntries(data.blocking_orders.map(o => [o.id, o.reason])), {
      [noItems]: 'Aucun article enregistré',
      [noTotal]: 'Total manquant',
      [noQty]: 'Produit supprimé ou quantité manquante',
    });
    assert.equal(data.incomplete, 3);
    assert.equal(data.unpriced, 1);

    await db`UPDATE products SET cost_price = 30 WHERE id = ${product.id}`;
    assert.equal((await load()).blocking_products, null);
  } finally {
    await db`DELETE FROM orders WHERE id = ANY(${ids}::uuid[])`;
    await db`DELETE FROM products WHERE id = ${product.id}`;
  }
});

test('storefront pages render', async () => {
  for (const page of ['/', '/shop', `/shop/${IDS.p1}`, '/cart', '/wishlist', '/track', `/track/${IDS.order}`, '/admin/login']) {
    const res = await api(page, { raw: true });
    assert.equal(res.status, 200, `${page} → ${res.status}`);
  }
  // app/loading.tsx makes pages stream, so notFound() renders the 404 UI with HTTP 200.
  const missing = await api('/shop/not-a-uuid', { raw: true });
  assert.ok([200, 404].includes(missing.status));
  assert.match(missing.text, /Page Introuvable/);
});

test('cost_price and embeddings never reach anonymous clients (API and HTML)', async () => {
  for (const url of ['/api/products', '/api/products?noLimit=true', `/api/products/${IDS.p1}`,
    '/api/products?quiz=' + encodeURIComponent('homme|ovale|chic|moyen'), `/shop/${IDS.p1}`, '/shop', '/']) {
    const res = await api(url, { raw: true });
    assert.ok(res.status < 500, `${url} → ${res.status}`);
    assert.doesNotMatch(res.text, /cost_price|"embedding"|custom_label_0/, `${url} exposes an internal field`);
    assert.ok(!res.text.includes(COST_MARKER), `${url} leaks the cost price value`);
  }
  const list = await api('/api/products');
  assert.ok(list.json.data.length >= 3);
  assert.equal(list.json.data.find(p => p.id === IDS.p1).title, 'Aviator Test');
  // Admins still get cost data for the product admin page. Employees do not.
  const admin = await sessionCookie(USERS.admin.username);
  const adminList = await api('/api/products', { cookie: admin.cookie });
  assert.equal(Number(adminList.json.data.find(p => p.id === IDS.p1).cost_price), Number(COST_MARKER));
  const employee = await sessionCookie(USERS.employee.username);
  assert.ok(!(await api('/api/products', { cookie: employee.cookie })).text.includes(COST_MARKER));
});

test('public APIs used by the shop and cart keep working', async () => {
  assert.equal((await api('/api/categories')).status, 200);
  assert.equal((await api('/api/homepage-settings')).status, 200);
  const cartOk = await api(`/api/products/${IDS.p1}`, { method: 'POST', body: [{ quantity: 1, colorId: 'black' }] });
  assert.equal(cartOk.status, 200);
  const cartStale = await api(`/api/products/${IDS.p1}`, { method: 'POST', body: [{ quantity: 1, colorId: 'transparent' }] });
  assert.equal(cartStale.status, 409);
  assert.equal((await api(`/api/products/${IDS.p1}/images`)).status, 200);
  assert.equal((await api('/api/products/gallery-batch', { method: 'POST', body: { ids: [IDS.p1] } })).status, 200);
  assert.equal((await api('/api/tracking/stats', { method: 'POST', body: { product_id: IDS.p1, event: 'view' } })).status, 200);
  const device = 'device-test-0001';
  assert.equal((await api('/api/wishlist', { method: 'POST', body: { device_id: device, product_id: IDS.p1, action: 'add' } })).status, 200);
  assert.deepEqual((await api(`/api/wishlist?deviceId=${device}`)).json.product_ids, [IDS.p1]);
  const feed = await api('/api/meta/feed', { raw: true });
  assert.equal(feed.status, 200);
  assert.match(feed.text, /<g:id>22222222-2222-4222-8222-222222222221<\/g:id>/);
  assert.ok(!feed.text.includes(COST_MARKER));
});

test('legitimate admin workflow: create, edit, gallery, categories, delete', async () => {
  const { cookie } = await sessionCookie(USERS.admin.username);
  const created = await api('/api/products', { method: 'POST', cookie, body: { title: 'Admin Created', price: 80, stock: 3, cost_price: 20 } });
  assert.equal(created.status, 201, created.text);
  const id = created.json.data.id;
  assert.equal((await api(`/api/products/${id}`, { method: 'PATCH', cookie, body: { title: 'Admin Edited', price: 90, stock: 4 } })).status, 200);
  assert.equal((await api(`/api/products/${id}/images`, { method: 'POST', cookie, body: { image_url: 'https://assets.nyvara.com/g.webp', sort_order: 0 } })).status, 201);
  assert.equal((await api('/api/categories', { method: 'POST', cookie, body: { name: 'Montres' } })).status, 201);
  // The homepage form always sends every field (the route rejects missing ones, unchanged behavior).
  const current = (await api('/api/homepage-settings')).json;
  assert.equal((await api('/api/homepage-settings', { method: 'PUT', cookie, body: { ...current, hero_title: 'Titre' } })).status, 200);
  assert.equal((await api(`/api/products/${id}`, { method: 'DELETE', cookie })).status, 200);
  assert.equal((await db`SELECT count(*)::int AS n FROM products WHERE id = ${id}`)[0].n, 0);
});

test('legitimate employee workflow: list, update and edit orders', async () => {
  const { cookie } = await sessionCookie(USERS.employee.username);
  const list = await api('/api/orders?pageSize=5', { cookie });
  assert.equal(list.status, 200);
  assert.match(list.headers.get('cache-control'), /private, no-store/);
  assert.equal((await api('/api/orders', { method: 'PATCH', cookie, body: { id: IDS.order, call_status: 'attempt_1' } })).status, 200);
  assert.equal((await api('/api/orders/phone-history', { method: 'POST', cookie, body: { phones: ['98765432'] } })).status, 200);
  assert.equal((await api('/api/orders/check-new', { cookie })).status, 200);
  const [row] = await db`SELECT call_status FROM orders WHERE id = ${IDS.order}`;
  assert.equal(row.call_status, 'attempt_1');
});
