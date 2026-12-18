/**
 * Low-cost image matching with no AI and no new dependency (sharp only).
 *
 * Ternary gradient hashes: for each pair of neighboring cells we record
 * +1 (left brighter), −1 (right brighter) or 0 (flat). Two images are compared
 * only where at least one of them has real structure, so white or plain
 * backgrounds (very common in product photos and screenshots) do not create
 * false matches the way a classic dHash does.
 *  - 8×8 hash: fast prefilter across many windows
 *  - 16×16 hash: precise scoring/refinement
 *  - 4×4 color grid (ignoring near-white cells) to tell color variants apart
 * Catalog photos are indexed at several center crops (100/85/70/55 %) so cropped
 * customer photos still match. A multi-scale sliding-window search finds a
 * catalog photo embedded in a website, Instagram or mobile screenshot.
 */
import crypto from 'node:crypto';
import sharp from 'sharp';

export interface Raster { width: number; height: number; gray: Float64Array; r: Float64Array; g: Float64Array; b: Float64Array }
export interface Ternary { p: number[]; n: number[] }          // bitmasks (uint32 words) of + and − positions
export interface Signature { crop: number; t64: Ternary; t256: Ternary; color: number[] }
export interface IndexEntry { id: string; productId: string; colorId: string | null; sha256: string; sigs: Signature[] }

const FLAT = 5; // gray-level difference under which two cells count as "flat"

export async function loadRaster(input: Buffer, maxSide: number, opts: { square?: number } = {}): Promise<Raster> {
  let pipeline = sharp(input, { limitInputPixels: 50_000_000, failOn: 'error' }).rotate().flatten({ background: '#ffffff' });
  pipeline = opts.square
    ? pipeline.resize(opts.square, opts.square, { fit: 'fill' })
    : pipeline.resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true });
  const { data, info } = await pipeline.removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return integral(data, info.width, info.height, info.channels);
}

function integral(data: Buffer, width: number, height: number, channels: number): Raster {
  const W = width + 1;
  const size = W * (height + 1);
  const gray = new Float64Array(size), r = new Float64Array(size), g = new Float64Array(size), b = new Float64Array(size);
  for (let y = 0; y < height; y++) {
    let sg = 0, sr = 0, sgg = 0, sb = 0;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * channels;
      const R = data[i], G = data[i + 1] ?? R, B = data[i + 2] ?? R;
      sr += R; sgg += G; sb += B; sg += 0.299 * R + 0.587 * G + 0.114 * B;
      const o = (y + 1) * W + (x + 1);
      gray[o] = gray[o - W] + sg; r[o] = r[o - W] + sr; g[o] = g[o - W] + sgg; b[o] = b[o - W] + sb;
    }
  }
  return { width, height, gray, r, g, b };
}

function boxMean(table: Float64Array, raster: Raster, x0: number, y0: number, x1: number, y1: number): number {
  const W = raster.width + 1;
  const ax = Math.max(0, Math.min(raster.width - 1, Math.round(x0)));
  const ay = Math.max(0, Math.min(raster.height - 1, Math.round(y0)));
  const bx = Math.max(ax + 1, Math.min(raster.width, Math.round(x1)));
  const by = Math.max(ay + 1, Math.min(raster.height, Math.round(y1)));
  const sum = table[by * W + bx] - table[ay * W + bx] - table[by * W + ax] + table[ay * W + ax];
  return sum / ((bx - ax) * (by - ay));
}

/** Horizontal + vertical ternary gradients on a grid (cols×rows cells per direction). */
function regionTernary(raster: Raster, x: number, y: number, w: number, h: number, n: number): Ternary {
  const bits = 2 * n * n;
  const p = new Array(Math.ceil(bits / 32)).fill(0), m = new Array(Math.ceil(bits / 32)).fill(0);
  const cw = w / (n + 1), ch = h / (n + 1);
  const cells: number[][] = [];
  for (let row = 0; row <= n; row++) {
    const line: number[] = [];
    for (let col = 0; col <= n; col++) line.push(boxMean(raster.gray, raster, x + col * cw, y + row * ch, x + (col + 1) * cw, y + (row + 1) * ch));
    cells.push(line);
  }
  let bit = 0;
  const set = (d: number) => {
    if (d > FLAT) p[bit >> 5] |= 1 << (bit & 31);
    else if (d < -FLAT) m[bit >> 5] |= 1 << (bit & 31);
    bit++;
  };
  for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) {
    set(cells[row][col] - cells[row][col + 1]);   // horizontal gradient
    set(cells[row][col] - cells[row + 1][col]);   // vertical gradient
  }
  return { p: p.map(v => v >>> 0), n: m.map(v => v >>> 0) };
}

export const regionT64 = (r: Raster, x: number, y: number, w: number, h: number) => regionTernary(r, x, y, w, h, 4);    // 32 positions
export const regionT256 = (r: Raster, x: number, y: number, w: number, h: number) => regionTernary(r, x, y, w, h, 11);  // 242 positions

export function regionColor(raster: Raster, x: number, y: number, w: number, h: number, grid = 4): number[] {
  const out: number[] = [];
  for (let gy = 0; gy < grid; gy++) for (let gx = 0; gx < grid; gx++) {
    const x0 = x + (gx * w) / grid, y0 = y + (gy * h) / grid, x1 = x + ((gx + 1) * w) / grid, y1 = y + ((gy + 1) * h) / grid;
    out.push(Math.round(boxMean(raster.r, raster, x0, y0, x1, y1)), Math.round(boxMean(raster.g, raster, x0, y0, x1, y1)), Math.round(boxMean(raster.b, raster, x0, y0, x1, y1)));
  }
  return out;
}

function popcount(v: number): number {
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/** Number of "structured" positions (texture) in a ternary hash. */
export const texture = (t: Ternary) => t.p.reduce((s, v, i) => s + popcount((v | t.n[i]) >>> 0), 0);

/**
 * Mismatch ratio (0 = identical structure, 1 = unrelated) over the positions
 * where at least one image has structure. Low-information pairs score 1.
 */
export function ternaryDistance(a: Ternary, b: Ternary, minUnion = 8): number {
  let union = 0, diff = 0;
  for (let i = 0; i < a.p.length; i++) {
    const ua = (a.p[i] | a.n[i]) >>> 0, ub = (b.p[i] | b.n[i]) >>> 0;
    union += popcount((ua | ub) >>> 0);
    diff += popcount(((a.p[i] ^ b.p[i]) | (a.n[i] ^ b.n[i])) >>> 0);
  }
  return union < minUnion ? 1 : diff / union;
}

/** Mean absolute RGB difference (0–1) over cells that are not near-white in both images. */
export function colorDistance(a: number[], b: number[]): number {
  let s = 0, n = 0;
  for (let i = 0; i < a.length; i += 3) {
    const whiteA = a[i] > 238 && a[i + 1] > 238 && a[i + 2] > 238, whiteB = b[i] > 238 && b[i + 1] > 238 && b[i + 2] > 238;
    if (whiteA && whiteB) continue;
    s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); n += 3;
  }
  return n ? s / (n * 255) : 0.5;
}

export const sha256Hex = (buf: Buffer) => crypto.createHash('sha256').update(buf).digest('hex');

export const CATALOG_CROPS = [1, 0.85, 0.7, 0.55];

/** Signatures of a catalog photo at several center crops. */
export async function catalogSignatures(buffer: Buffer): Promise<Signature[]> {
  const raster = await loadRaster(buffer, 320, { square: 320 });
  return CATALOG_CROPS.map(crop => {
    const s = 320 * crop, o = (320 - s) / 2;
    return { crop, t64: regionT64(raster, o, o, s, s), t256: regionT256(raster, o, o, s, s), color: regionColor(raster, o, o, s, s) };
  });
}

export interface WindowMatch {
  entry: IndexEntry;
  crop: number;
  d64: number;
  d256: number;     // 0–1 mismatch ratio on the 16×16-class hash
  color: number;    // 0–1
  box: { x: number; y: number; w: number; h: number };  // relative coordinates in the query image
  score: number;    // lower = better
}

interface Win { x: number; y: number; w: number; h: number }

/** Best window per index entry (whole image + multi-scale square windows + optional regions). */
export function slidingSearch(raster: Raster, index: IndexEntry[], opts: { maxD64?: number; regions?: Win[]; minTexture?: number } = {}): WindowMatch[] {
  if (!index.length) return [];
  const W = raster.width, H = raster.height, m = Math.min(W, H);
  const windows: Win[] = [{ x: 0, y: 0, w: W, h: H }];
  if (W !== H) windows.push({ x: (W - m) / 2, y: (H - m) / 2, w: m, h: m });
  for (const region of opts.regions ?? []) windows.push({ x: region.x * W, y: region.y * H, w: Math.max(8, region.w * W), h: Math.max(8, region.h * H) });
  for (const f of [1, 0.9, 0.8, 0.72, 0.64, 0.57, 0.5, 0.44, 0.38, 0.33, 0.28, 0.24, 0.2]) {
    const s = f * m;
    if (s < 48) continue;
    const step = Math.max(4, s / 8);
    for (let y = 0; y + s <= H + 0.5; y += step) for (let x = 0; x + s <= W + 0.5; x += step) windows.push({ x, y, w: s, h: s });
  }
  const maxD64 = opts.maxD64 ?? 0.34;
  const minTexture = opts.minTexture ?? 10;
  const best = new Map<string, { w: Win; d64: number; sig: Signature }>();
  for (const win of windows) {
    const t = regionT64(raster, win.x, win.y, win.w, win.h);
    if (texture(t) < minTexture) continue;            // plain area: no information
    for (const entry of index) {
      for (const sig of entry.sigs) {
        const d = ternaryDistance(t, sig.t64);
        if (d > maxD64) continue;
        const key = entry.id;
        const prev = best.get(key);
        if (!prev || d < prev.d64) best.set(key, { w: win, d64: d, sig });
      }
    }
  }
  const results: WindowMatch[] = [];
  const byId = new Map(index.map(e => [e.id, e]));
  // Fine refinement (scale ±8 %, shift ±2/32) only for the most promising entries.
  const shortlist = [...best.entries()].sort((a, b) => a[1].d64 - b[1].d64).slice(0, 40);
  for (const [id, hit] of shortlist) {
    const entry = byId.get(id)!;
    let top = { d256: 2, color: 1, w: hit.w, crop: hit.sig.crop };
    for (const sig of entry.sigs) for (const f of [0.92, 0.96, 1, 1.04, 1.08]) for (const dx of [-2, -1, 0, 1, 2]) for (const dy of [-2, -1, 0, 1, 2]) {
      const ww = hit.w.w * f, hh = hit.w.h * f, step = hit.w.w / 32;
      if (ww > W + 1 || hh > H + 1) continue;
      const x = Math.max(0, Math.min(W - ww, hit.w.x + (hit.w.w - ww) / 2 + dx * step));
      const y = Math.max(0, Math.min(H - hh, hit.w.y + (hit.w.h - hh) / 2 + dy * step));
      const d256 = ternaryDistance(regionT256(raster, x, y, ww, hh), sig.t256, 24);
      if (d256 < top.d256) top = { d256, color: colorDistance(regionColor(raster, x, y, ww, hh), sig.color), w: { x, y, w: ww, h: hh }, crop: sig.crop };
    }
    results.push({
      entry, crop: top.crop, d64: hit.d64, d256: top.d256, color: top.color,
      box: { x: top.w.x / W, y: top.w.y / H, w: top.w.w / W, h: top.w.h / H },
      score: effectiveDistance(top.d256, top.color),
    });
  }
  return results.sort((a, b) => a.score - b.score);
}

/** Shape + color evidence in one number (0–~1.6). Color separates look-alike frames in different colors/finishes. */
export const effectiveDistance = (shape: number, color: number) => shape + 0.6 * color;

/** Direct comparison of one region against the whole index (used for AI-detected product boxes). */
export function regionSearch(raster: Raster, index: IndexEntry[], box: Win): { entry: IndexEntry; d256: number; color: number; score: number }[] {
  const t = regionT256(raster, box.x, box.y, box.w, box.h);
  const col = regionColor(raster, box.x, box.y, box.w, box.h);
  return index.map(entry => {
    let best = { d256: 2, color: 1 };
    for (const sig of entry.sigs) {
      const d = ternaryDistance(t, sig.t256, 24);
      if (d < best.d256) best = { d256: d, color: colorDistance(col, sig.color) };
    }
    return { entry, ...best, score: effectiveDistance(best.d256, best.color) };
  }).sort((a, b) => a.score - b.score);
}
