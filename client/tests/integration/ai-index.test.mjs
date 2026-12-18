// Image index lifecycle on the isolated test DB: new products, changed color images, images replaced
// behind the same URL, deleted products. Recognition always resolves against the live catalog.
// Images are generated locally (no network).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, test } from 'node:test';
import sharp from 'sharp';

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.AI_INDEX_SYNC_DISABLED = '1';   // recognition must not download; the test drives syncs explicitly
process.env.AI_CATALOG_TTL_MS = '0';
const { syncIndex, invalidateIndexCache, loadIndex } = await import('../../src/lib/ai/vision/index-store.ts');
const { recognizeProducts, normalizeUpload } = await import('../../src/lib/ai/vision/recognize.ts');
const { loadCatalog } = await import('../../src/lib/ai/catalog.ts');
const { DEFAULT_SETTINGS } = await import('../../src/lib/ai/settings.ts');
const { sql } = await import('../../src/lib/db.ts');

// Distinct synthetic "product photos" (textured shapes) served from an in-memory map.
const images = new Map();
async function makePhoto(seed) {
  const rnd = crypto.createHash('sha256').update(String(seed)).digest();
  const shapes = Array.from({ length: 9 }, (_, i) => `<rect x="${(rnd[i] * 3) % 420}" y="${(rnd[i + 9] * 3) % 420}" width="${40 + (rnd[i + 18] % 120)}" height="${30 + (rnd[i + 3] % 90)}" fill="rgb(${rnd[i]},${rnd[i + 5]},${rnd[i + 11]})" transform="rotate(${rnd[i + 7] % 60} 250 250)"/>`);
  return sharp(Buffer.from(`<svg width="500" height="500" xmlns="http://www.w3.org/2000/svg"><rect width="500" height="500" fill="#eee"/>${shapes.join('')}<circle cx="${100 + rnd[30]}" cy="${120 + rnd[31]}" r="60" fill="#222"/></svg>`)).png().toBuffer();
}
const fetchImage = async url => { const b = images.get(url); if (!b) throw new Error('404'); return b; };
const ctx = () => ({ settings: { ...DEFAULT_SETTINGS, assistant: { ...DEFAULT_SETTINGS.assistant, mode: 'local', llmEnabled: false, visionLlmEnabled: false } },
  budget: { remaining: 0 }, conversationId: null, source: 'eval', log: [] });
const PID = '33333333-3333-4333-8333-000000000099';
const recognize = async buf => {
  invalidateIndexCache();
  await sql`DELETE FROM ai_vision_cache`;
  const image = await normalizeUpload(buf, 8e6, 1280);
  return (await recognizeProducts({ image, catalog: await loadCatalog(), ctx: ctx() })).outcome;
};

before(async () => {
  for (const k of ['main', 'red', 'blue', 'blue-v2']) images.set(`https://test.local/${k}.png`, await makePhoto(k));
  await sql`DELETE FROM ai_image_index`;
});
after(async () => { await sql`DELETE FROM products WHERE id = ${PID}`; await sql.end(); });

test('a new product is indexed automatically and recognized', async () => {
  await sql`INSERT INTO products (id, title, price, stock, image_url, is_active, color_options)
    VALUES (${PID}, 'Index Test Frame', 80, 5, 'https://test.local/main.png', true,
      ${sql.json([{ id: 'red', name: 'Rouge', hex1: '#f00', image_url: 'https://test.local/red.png' }, { id: 'blue', name: 'Bleu', hex1: '#00f', image_url: 'https://test.local/blue.png' }])})`;
  const r = await syncIndex({ maxNew: 50, fetchImage, recheck: 0 });
  assert.ok(r.added >= 3, JSON.stringify(r));
  const out = await recognize(images.get('https://test.local/blue.png'));
  assert.equal(out.status, 'confident');
  assert.equal(out.candidates[0].productId, PID);
  assert.equal(out.candidates[0].colorId, 'blue');
});

test('a changed color image replaces the old one in the index', async () => {
  await sql`UPDATE products SET color_options = ${sql.json([{ id: 'red', name: 'Rouge', hex1: '#f00', image_url: 'https://test.local/red.png' }, { id: 'blue', name: 'Bleu', hex1: '#00f', image_url: 'https://test.local/blue-v2.png' }])} WHERE id = ${PID}`;
  const r = await syncIndex({ maxNew: 50, fetchImage, recheck: 0 });
  assert.equal(r.removed, 1, 'old blue image dropped');
  assert.equal(r.added, 1, 'new blue image indexed');
  const out = await recognize(images.get('https://test.local/blue-v2.png'));
  assert.equal(out.candidates[0]?.productId, PID);
  assert.equal(out.candidates[0]?.colorId, 'blue');
});

test('an image replaced behind the same URL is re-hashed by the rolling re-check', async () => {
  images.set('https://test.local/red.png', await makePhoto('red-new-photo'));
  await sql`UPDATE ai_image_index SET indexed_at = now() - interval '3 days' WHERE image_url = 'https://test.local/red.png'`;
  const r = await syncIndex({ maxNew: 50, fetchImage, recheck: 10, recheckOlderThanHours: 24 });
  assert.equal(r.refreshed, 1);
  const out = await recognize(images.get('https://test.local/red.png'));
  assert.equal(out.candidates[0]?.colorId, 'red');
});

test('a deleted product is never recognized, even before the next sync', async () => {
  const photo = images.get('https://test.local/main.png');
  invalidateIndexCache();
  assert.ok((await loadIndex()).entries.some(e => e.productId === PID));
  await sql`UPDATE products SET is_active = false WHERE id = ${PID}`;          // hidden
  assert.ok(!(await recognize(photo)).candidates.some(c => c.productId === PID));
  await sql`DELETE FROM products WHERE id = ${PID}`;                            // deleted (index rows cascade)
  assert.ok(!(await recognize(photo)).candidates.some(c => c.productId === PID));
  const r = await syncIndex({ maxNew: 50, fetchImage, recheck: 0 });
  assert.equal(r.indexed, (await sql`SELECT count(*)::int AS n FROM ai_image_index WHERE status = 'indexed'`)[0].n);
  assert.equal((await sql`SELECT count(*)::int AS n FROM ai_image_index WHERE product_id = ${PID}`)[0].n, 0);
});
