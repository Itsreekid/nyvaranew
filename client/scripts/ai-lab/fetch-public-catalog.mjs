#!/usr/bin/env node
/**
 * Snapshot of the PUBLIC NYVARA catalog for local AI Lab tests.
 *   node scripts/ai-lab/fetch-public-catalog.mjs [https://nyvara.net]
 * Read-only GET/POST requests to public storefront endpoints only. No login, no
 * customer data. Only an explicit allow-list of public product fields is kept,
 * so internal fields (cost_price, embedding…) are dropped even if a server
 * version still returns them. Product photos are cached locally to build
 * test screenshots. Output: client/.ai-lab-data/ (gitignored).
 */
import { mkdir, writeFile, readFile, access } from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const clientDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.join(clientDir, '.ai-lab-data');
const base = (process.argv[2] || 'https://nyvara.net').replace(/\/+$/, '');
const ALLOWED_HOSTS = new Set(['assets.nyvara.com', 'pub-96ecbfcde03642529999eddf062d31f5.r2.dev']);
const FIELDS = ['id', 'title', 'description', 'price', 'final_price', 'stock', 'discount', 'badge', 'features', 'specs',
  'image_url', 'created_at', 'category_id', 'gender', 'color_options', 'quantity_breaks', 'is_active',
  'allow_unlimited_stock', 'frame_shape', 'style_vibe', 'optical_fit', 'ideal_faces'];

const json = async (url, init) => {
  const res = await fetch(url, { ...init, headers: { 'User-Agent': 'nyvara-ai-lab-snapshot', ...(init?.headers ?? {}) } });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.json();
};

await mkdir(path.join(outDir, 'images'), { recursive: true });
const products = (await json(`${base}/api/products?noLimit=true&sort=newest`)).data ?? [];
const categories = ((await json(`${base}/api/categories`)).data ?? []).map(c => ({ id: c.id, name: c.name }));
const clean = products.map(p => Object.fromEntries(FIELDS.filter(f => f in p).map(f => [f, p[f]])));
const ids = clean.map(p => p.id);
let gallery = [];
for (let i = 0; i < ids.length; i += 100) {
  const chunk = await json(`${base}/api/products/gallery-batch`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: ids.slice(i, i + 100) }) });
  gallery = gallery.concat((chunk.data ?? []).map(g => ({ product_id: g.product_id, image_url: g.image_url })));
}

// Download product photos (main + color images) for local screenshot generation.
const urls = new Set();
for (const p of clean) {
  if (p.image_url) urls.add(p.image_url);
  let colors = p.color_options;
  if (typeof colors === 'string') { try { colors = JSON.parse(colors); } catch { colors = []; } }
  for (const c of Array.isArray(colors) ? colors : []) { if (c?.image_url) urls.add(c.image_url); if (c?.image_url2) urls.add(c.image_url2); }
}
const imageMap = {};
let downloaded = 0, cached = 0, skipped = 0;
for (const url of urls) {
  let u;
  try { u = new URL(url); } catch { skipped++; continue; }
  if (u.protocol !== 'https:' || !ALLOWED_HOSTS.has(u.host)) { skipped++; continue; }
  const file = crypto.createHash('sha1').update(url).digest('hex') + path.extname(u.pathname).slice(0, 6);
  const target = path.join(outDir, 'images', file);
  imageMap[url] = `images/${file}`;
  try { await access(target); cached++; continue; } catch { /* download */ }
  const res = await fetch(url);
  const len = Number(res.headers.get('content-length') ?? 0);
  if (!res.ok || len > 10 * 1024 * 1024) { skipped++; delete imageMap[url]; continue; }
  await writeFile(target, Buffer.from(await res.arrayBuffer()));
  downloaded++;
}

await writeFile(path.join(outDir, 'catalog.json'), JSON.stringify({ source: base, fetchedAt: new Date().toISOString(), categories, products: clean, gallery, imageMap }, null, 1));
const active = clean.filter(p => p.is_active !== false).length;
console.log(`Catalog snapshot: ${clean.length} products (${active} active), ${categories.length} categories, ${gallery.length} gallery images.`);
console.log(`Photos: ${downloaded} downloaded, ${cached} cached, ${skipped} skipped → ${path.relative(clientDir, outDir)}`);
