#!/usr/bin/env node
/**
 * Real NYVARA website screenshots for the image evaluation (not synthetic composites).
 * Captures the actual storefront pages (product pages, color variants, shop listing, homepage)
 * rendered by the local AI Lab server with the public catalog snapshot, using headless
 * Chrome/Edge at several real device resolutions. No production traffic, no login.
 *
 *   1. node scripts/ai-lab/dev.mjs                 (lab server on http://localhost:3200)
 *   2. node scripts/ai-lab/capture-screenshots.mjs [--base=http://localhost:3200] [--browser=path]
 *
 * Output: client/.ai-lab-data/screenshots/*.png + manifest.json (gitignored).
 * Each entry records the product/color shown, viewport, the price shown at capture time,
 * the role in the eval (plain, outdated price, unavailable color, deleted product, similar
 * look-alike, listing) and the split (dev or holdout; holdout = every 4th entry, never tuned on).
 */
import { spawn } from 'node:child_process';
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { labDir } from './lab-db.mjs';

const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=')));
const BASE = (args.base || 'http://localhost:3200').replace(/\/+$/, '');
const OUT = path.join(labDir, 'screenshots');

const BROWSERS = [args.browser, process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
let browser = null;
for (const b of BROWSERS) { try { await access(b); browser = b; break; } catch { /* next */ } }
if (!browser) { console.error('No Chrome/Edge found. Pass --browser=<path>.'); process.exit(2); }

const VIEWPORTS = {
  desktop: { w: 1366, h: 768, scale: 1 },
  desktopHd: { w: 1920, h: 1080, scale: 1 },
  mobile: { w: 390, h: 844, scale: 2, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' },
  android: { w: 412, h: 915, scale: 2.6, ua: 'Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36' },
};

const profile = path.join(os.tmpdir(), `nyvara-shots-${process.pid}`);
function shoot(url, file, vp) {
  const v = VIEWPORTS[vp];
  const a = ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--mute-audio',
    `--user-data-dir=${profile}`, `--window-size=${v.w},${v.h}`, `--force-device-scale-factor=${v.scale}`,
    '--virtual-time-budget=25000', `--screenshot=${file}`, ...(v.ua ? [`--user-agent=${v.ua}`] : []), url];
  return new Promise((resolve, reject) => {
    const child = spawn(browser, a, { stdio: 'ignore' });
    const timer = setTimeout(() => { child.kill(); reject(new Error(`timeout ${url}`)); }, 90_000);
    child.on('exit', code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error(`browser exited ${code} for ${url}`)); });
  });
}

// ── Select pages from the public snapshot (deterministic) ────────────────────
const snapshot = JSON.parse(await readFile(path.join(labDir, 'catalog.json'), 'utf8'));
const colorsOf = p => { try { return (typeof p.color_options === 'string' ? JSON.parse(p.color_options) : p.color_options) ?? []; } catch { return []; } };
const avail = c => c.isAvailable !== false;
const price = p => (p.discount ? Math.round(p.price * (1 - p.discount / 100) * 1000) / 1000 : Number(p.price));
const buyable = snapshot.products.filter(p => p.is_active !== false && (p.stock > 0 || p.allow_unlimited_stock) && p.image_url && colorsOf(p).some(avail));
let seed = 4242;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const take = (arr, n, used) => { const pool = arr.filter(p => !used.has(p.id)); const out = []; while (pool.length && out.length < n) { const [p] = pool.splice(Math.floor(rand() * pool.length), 1); used.add(p.id); out.push(p); } return out; };
const used = new Set();
const entries = [];
const addPage = (p, vp, role, colorId = null) => entries.push({ kind: 'product_page', productId: p.id, title: p.title, colorId, viewport: vp, role,
  priceShown: price(p), url: `${BASE}/shop/${encodeURIComponent(p.id)}${colorId ? `?color=${encodeURIComponent(colorId)}` : ''}` });

const vps = ['desktop', 'mobile', 'desktopHd', 'android'];
take(buyable, 24, used).forEach((p, i) => addPage(p, vps[i % vps.length], i % 6 === 1 ? 'outdated_price' : 'plain'));
// Color variants (second available color), two of them later marked unavailable in the eval DB
take(buyable.filter(p => colorsOf(p).filter(c => avail(c) && c.image_url).length >= 2), 6, used).forEach((p, i) => {
  const c = colorsOf(p).filter(x => avail(x) && x.image_url)[1];
  addPage(p, i % 2 ? 'mobile' : 'desktop', i < 2 ? 'unavailable_color' : 'color_variant', c.id);
});
// Look-alike pairs: same category and frame shape, close price
const pairs = [];
for (const p of buyable) {
  if (used.has(p.id) || pairs.length >= 4) continue;
  const twin = buyable.find(q => q.id !== p.id && !used.has(q.id) && q.category_id === p.category_id && q.frame_shape && q.frame_shape === p.frame_shape
    && Math.abs(price(q) - price(p)) / price(p) < 0.25);
  if (twin) { used.add(p.id); used.add(twin.id); pairs.push([p, twin]); }
}
pairs.forEach(([a, b], i) => { addPage(a, i % 2 ? 'mobile' : 'desktop', 'lookalike'); addPage(b, i % 2 ? 'desktop' : 'mobile', 'lookalike'); });
// Products that will be deleted from the eval DB after capture (the assistant must not claim them)
take(buyable, 3, used).forEach((p, i) => addPage(p, i % 2 ? 'mobile' : 'desktop', 'deleted_product'));
// Listing pages (several products visible)
entries.push({ kind: 'listing', productId: null, viewport: 'desktop', role: 'listing', url: `${BASE}/shop` });
entries.push({ kind: 'listing', productId: null, viewport: 'mobile', role: 'listing', url: `${BASE}/shop` });
entries.push({ kind: 'listing', productId: null, viewport: 'desktopHd', role: 'listing', url: `${BASE}/` });
entries.forEach((e, i) => { e.split = i % 4 === 3 ? 'holdout' : 'dev'; e.file = `${String(i).padStart(2, '0')}-${e.role}-${e.viewport}.png`; });

// ── Capture ──────────────────────────────────────────────────────────────────
await mkdir(OUT, { recursive: true });
console.log(`[shots] ${entries.length} pages with ${path.basename(browser)} from ${BASE}`);
for (const url of [`${BASE}/`, `${BASE}/shop`, entries[0].url]) { try { await fetch(url); } catch { console.error(`Lab server not reachable at ${BASE}. Start it: node scripts/ai-lab/dev.mjs`); process.exit(2); } }
const done = [];
for (const e of entries) {
  try {
    await shoot(e.url, path.join(OUT, e.file), e.viewport);
    done.push(e); process.stdout.write('.');
  } catch (err) { process.stdout.write('x'); console.error(`\n${err.message}`); }
}
await rm(profile, { recursive: true, force: true }).catch(() => {});
await writeFile(path.join(OUT, 'manifest.json'), JSON.stringify({ base: BASE, capturedAt: new Date().toISOString(), browser: path.basename(browser), catalogFetchedAt: snapshot.fetchedAt, entries: done }, null, 1));
console.log(`\n[shots] ${done.length}/${entries.length} saved in ${OUT}`);
