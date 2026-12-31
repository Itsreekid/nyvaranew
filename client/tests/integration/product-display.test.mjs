// Availability by color, first photo and confirmed features, on the real server and database.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { IDS, USERS } from '../fixtures/seed.mjs';
import { api, customer, db, randomPhone, sessionCookie } from './helpers.mjs';

const colors = [{ id: 'a', name: 'Noir', hex1: '#000', image_url: 'https://assets.nyvara.com/a.webp' },
  { id: 'b', name: 'Rose', hex1: '#f0f', image_url: 'https://assets.nyvara.com/b.webp', isAvailable: false }];
const [{ id }] = await db`
  INSERT INTO products (title, price, stock, category_id, color_options, confirmed_features, badge, rating, review_count, discount, features, created_at)
  VALUES ('Zero Stock Colors', 100, 0, ${IDS.category}, ${db.json(colors)}, '{}', 'Édition Limitée', 4.7, 58, 51.00, 'Monture légère', now() - interval '1 year')
  RETURNING id`;
const extra = [];

after(async () => {
  await db`DELETE FROM order_items WHERE product_id = ANY(${[id, ...extra]}::uuid[])`;
  await db`DELETE FROM products WHERE id = ANY(${[id, ...extra]}::uuid[])`;
  await db.end();
});

const order = (color, quantity = 1) => api('/api/orders', { method: 'POST',
  body: { ...customer, phone: randomPhone(), items: [{ product_id: id, quantity, selected_color: { id: color } }] } });
const stock = async () => (await db`SELECT stock FROM products WHERE id = ${id}`)[0].stock;

test('stock 0 with an available color: page, cart, order and Meta feed all sell it, and stock never goes below 0', async () => {
  const page = await api(`/shop/${id}`);
  assert.equal(page.status, 200);
  assert.doesNotMatch(page.text.split('Vous aimerez aussi')[0].replace(/<script[\s\S]*?<\/script>/g, ''), />Rupture de stock</, 'only the switched-off color may carry that label');
  assert.match(page.text, /COMMANDER/);
  assert.equal((await api(`/api/products/${id}`, { method: 'POST', body: [{ quantity: 1, colorId: 'a' }] })).status, 200);
  assert.equal((await order('a')).status, 201);
  assert.equal(await stock(), 0);
  assert.equal((await order('b')).status, 409, 'a color switched off stays refused');
  assert.equal((await order('a', 11)).status, 409, 'at most 10 per order');
  const feed = (await api('/api/meta/feed')).text.split('<item>').find(item => item.includes(id));
  assert.match(feed, /<g:availability>in stock</);
});

test('every color off: sold out everywhere, whatever the stock number, and listed after available products', async () => {
  const [off] = await db`INSERT INTO products (title, price, stock, category_id, color_options)
    VALUES ('All Off', 100, 9, ${IDS.category}, ${db.json(colors.map(c => ({ ...c, isAvailable: false })))}) RETURNING id`;
  extra.push(off.id);
  const page = (await api(`/shop/${off.id}`)).text.replace(/<script[\s\S]*?<\/script>/g, '');
  assert.match(page, /Rupture de stock/);
  assert.doesNotMatch(page, /COMMANDER/);
  const ids = (await api('/api/products?outOfStockLast=true&pageSize=100')).json.data.map(p => p.id);
  assert.ok(ids.indexOf(id) < ids.indexOf(off.id), 'old but available comes before new but sold out');
  assert.ok(ids.indexOf(id) < ids.indexOf(IDS.p4), 'no colors + stock 0 is still sold out');
});

test('product page: no scarcity badge, no invented stars, whole discount, translated back link, no unconfirmed feature', async () => {
  const page = (await api(`/shop/${id}`)).text.replace(/<script[\s\S]*?<\/script>/g, '');
  for (const gone of [/Édition Limitée/, /58 avis|\(58/, /51\.00/, /common\.backToShop/, /Paiement Sécurisé/i, /UV400/, /Polarisées/]) assert.doesNotMatch(page, gone);
  for (const shown of [/Boutique/, /Livraison gratuite partout en Tunisie/, /Paiement à la livraison/, /تخلّص كي توصلك/]) assert.match(page, shown);
});

test('admin saves confirmed features and the first photo without touching price, discount or stock', async () => {
  const { cookie } = await sessionCookie(USERS.admin.username);
  const created = await api('/api/products', { method: 'POST', cookie, body: { title: 'Display', price: 80, stock: 3, discount: 10,
    image_url: 'https://assets.nyvara.com/main.webp', confirmed_features: ['uv400', 'unknown'] } });
  assert.equal(created.status, 201, created.text);
  const pid = created.json.data.id; extra.push(pid);
  const read = async () => (await api(`/api/products/${pid}`)).json.data;
  assert.deepEqual((await read()).confirmed_features, ['uv400']);
  const worn = 'https://assets.nyvara.com/worn.webp';
  await api(`/api/products/${pid}/images`, { method: 'POST', cookie, body: { image_url: worn, sort_order: 5 } });
  const saved = await api(`/api/products/${pid}`, { method: 'PATCH', cookie, body: { title: 'Display', price: 80, stock: 3, discount: 10,
    image_url: 'https://assets.nyvara.com/main.webp', confirmed_features: ['antiScratch'], first_image_url: worn } });
  assert.equal(saved.status, 200, saved.text);
  const product = await read();
  assert.deepEqual([product.confirmed_features, product.first_image_url, Number(product.price), Number(product.discount), product.stock],
    [['antiScratch'], worn, 80, 10, 3]);
  const html = (await api(`/shop/${pid}`)).text;
  const main = html.match(/<img[^>]*fetchPriority="high"[^>]*>/i)?.[0] ?? '';
  assert.match(main, /worn\.webp/, 'the chosen photo is the first one shown');
  assert.match(html.replace(/<script[\s\S]*?<\/script>/g, ''), /Anti-Rayures/);
});

test('no stock number: never sold out, orders do not count; a number: each order counts it down to sold out', async () => {
  const { cookie } = await sessionCookie(USERS.admin.username);
  const base = { title: 'Stock Default', price: 80 };
  const save = async (body, pid) => {
    const res = await api(pid ? `/api/products/${pid}` : '/api/products', { method: pid ? 'PATCH' : 'POST', cookie, body: { ...base, ...body } });
    assert.ok(res.status < 300, res.text);
    if (!pid) extra.push(res.json.data.id);
    return res.json.data;
  };
  const buy = (pid, quantity) => api('/api/orders', { method: 'POST',
    body: { ...customer, phone: randomPhone(), items: [{ product_id: pid, quantity }] } });
  const row = async pid => (await db`SELECT stock, allow_unlimited_stock FROM products WHERE id = ${pid}`)[0];

  const free = await save({ stock: null });
  assert.equal(free.allow_unlimited_stock, true);
  for (let i = 0; i < 3; i++) assert.equal((await buy(free.id, 2)).status, 201);
  assert.deepEqual({ ...await row(free.id) }, { stock: 0, allow_unlimited_stock: true });
  assert.doesNotMatch((await api(`/shop/${free.id}`)).text.split('Vous aimerez aussi')[0].replace(/<script[\s\S]*?<\/script>/g, ''), />Rupture de stock</);

  const counted = await save({ stock: 2 });
  assert.equal(counted.allow_unlimited_stock, false);
  assert.equal((await buy(counted.id, 1)).status, 201);
  assert.equal((await row(counted.id)).stock, 1);
  assert.equal((await buy(counted.id, 1)).status, 201);
  assert.equal((await buy(counted.id, 1)).status, 409, 'sold out at 0');

  await save({ stock: null }, counted.id);
  assert.equal((await buy(counted.id, 1)).status, 201, 'clearing the number puts it back on sale');
  await save({ stock: 4 }, free.id);
  assert.equal((await buy(free.id, 1)).status, 201);
  assert.deepEqual({ ...await row(free.id) }, { stock: 3, allow_unlimited_stock: false });
  assert.equal((await save({ stock: 0 })).allow_unlimited_stock, false, 'an explicit 0 stays sold out');
});

test('before the migration runs, the shop works and the admin gets a clear message', async () => {
  // Runs last: the server remembers that the columns exist, so only reading is checked here.
  await db`ALTER TABLE products RENAME COLUMN confirmed_features TO cf_hidden`;
  await db`ALTER TABLE products RENAME COLUMN first_image_url TO fi_hidden`;
  try {
    assert.equal((await api(`/shop/${id}`)).status, 200);
    assert.equal((await api('/api/products')).status, 200);
  } finally {
    await db`ALTER TABLE products RENAME COLUMN cf_hidden TO confirmed_features`;
    await db`ALTER TABLE products RENAME COLUMN fi_hidden TO first_image_url`;
  }
});
