/**
 * Catalog image index (ai_image_index): one row per (product, color, image URL).
 * It syncs incrementally from the live catalog, so new, changed or deleted
 * product images are picked up automatically (no manual "training").
 */
import { sql } from '@/lib/db';
import { fetchProductImage } from '@/lib/gemini-image';
import { getImageColors, getProductColors } from '@/lib/product-availability';
import { catalogSignatures, sha256Hex, type IndexEntry, type Signature } from './hash';

interface Desired { productId: string; colorId: string | null; source: 'main' | 'color_1' | 'color_2' | 'gallery'; url: string }

async function desiredImages(): Promise<Desired[]> {
  const rows = await sql<{ id: string; image_url: string | null; color_options: unknown; gallery: string[] | null }[]>`
    SELECT p.id, p.image_url, p.color_options,
      (SELECT coalesce(array_agg(pi.image_url ORDER BY pi.sort_order), '{}') FROM product_images pi WHERE pi.product_id = p.id) AS gallery
    FROM products p`;
  const out: Desired[] = [];
  const seen = new Set<string>();
  const push = (d: Desired) => {
    if (!d.url || !/^https:\/\//.test(d.url)) return;
    const key = `${d.productId}|${d.colorId ?? ''}|${d.url}`;
    if (!seen.has(key)) { seen.add(key); out.push(d); }
  };
  for (const row of rows) {
    const colors = getProductColors(row.color_options);
    if (row.image_url) {
      const owners = getImageColors(row.image_url, row.image_url, colors);
      if (owners.length) owners.forEach(c => push({ productId: row.id, colorId: c.id, source: 'main', url: row.image_url! }));
      else push({ productId: row.id, colorId: null, source: 'main', url: row.image_url });
    }
    for (const c of colors) {
      if (c.image_url) push({ productId: row.id, colorId: c.id, source: 'color_1', url: c.image_url });
      if (c.image_url2) push({ productId: row.id, colorId: c.id, source: 'color_2', url: c.image_url2 });
    }
    for (const g of row.gallery ?? []) push({ productId: row.id, colorId: null, source: 'gallery', url: g });
  }
  return out;
}

let indexCache: { at: number; entries: IndexEntry[]; version: string } | null = null;

export async function loadIndex(): Promise<{ entries: IndexEntry[]; version: string }> {
  if (indexCache && Date.now() - indexCache.at < 30_000) return indexCache;
  const rows = await sql<{ id: string; product_id: string; color_id: string | null; sha256: string; signatures: Signature[]; indexed_at: Date }[]>`
    SELECT id, product_id, color_id, sha256, signatures, indexed_at
    FROM ai_image_index WHERE status = 'indexed' AND signatures IS NOT NULL`;
  const entries: IndexEntry[] = rows.map(r => ({
    id: r.id, productId: r.product_id, colorId: r.color_id, sha256: r.sha256, sigs: r.signatures,
  }));
  const latest = rows.reduce((m, r) => Math.max(m, new Date(r.indexed_at).getTime()), 0);
  indexCache = { at: Date.now(), entries, version: `${entries.length}:${latest}` };
  return indexCache;
}

export interface SyncResult { desired: number; indexed: number; added: number; removed: number; refreshed: number; failed: number; pending: number; errors: string[] }

/** Index missing images (up to maxNew per call) and drop rows for images no longer in the catalog. */
export async function syncIndex(opts: {
  maxNew?: number; retryFailed?: boolean;
  /** Re-download up to N of the oldest indexed images and re-hash them if their bytes changed
   *  (an image replaced behind the same URL). Default 3 per sync; 0 disables. */
  recheck?: number; recheckOlderThanHours?: number;
  /** Image loader override (local AI Lab/eval: read the cached public photos instead of downloading). */
  fetchImage?: (url: string) => Promise<Buffer>;
} = {}): Promise<SyncResult> {
  const load = opts.fetchImage ?? (async (url: string) => Buffer.from((await fetchProductImage(url)).data, 'base64'));
  const desired = await desiredImages();
  const existing = await sql<{ id: string; product_id: string; color_id: string | null; image_url: string; status: string }[]>`
    SELECT id, product_id, color_id, image_url, status FROM ai_image_index`;
  const key = (p: string, c: string | null, u: string) => `${p}|${c ?? ''}|${u}`;
  const desiredKeys = new Set(desired.map(d => key(d.productId, d.colorId, d.url)));
  const existingByKey = new Map(existing.map(e => [key(e.product_id, e.color_id, e.image_url), e]));

  const stale = existing.filter(e => !desiredKeys.has(key(e.product_id, e.color_id, e.image_url))).map(e => e.id);
  if (stale.length) await sql`DELETE FROM ai_image_index WHERE id = ANY(${stale}::uuid[])`;

  const todo = desired.filter(d => {
    const e = existingByKey.get(key(d.productId, d.colorId, d.url));
    return !e || (opts.retryFailed && e.status === 'failed');
  });
  const batch = todo.slice(0, opts.maxNew ?? 40);
  const errors: string[] = [];
  let added = 0, failed = 0;
  // Images shared by several colors are downloaded once.
  const sigByUrl = new Map<string, Promise<{ sha: string; sigs: Signature[] } | Error>>();
  const work = batch.map(async d => {
    if (!sigByUrl.has(d.url)) {
      sigByUrl.set(d.url, (async () => {
        try {
          const buf = await load(d.url);
          return { sha: sha256Hex(buf), sigs: await catalogSignatures(buf) };
        } catch (error) { return error as Error; }
      })());
    }
    const got = await sigByUrl.get(d.url)!;
    if (got instanceof Error) {
      failed++; if (errors.length < 5) errors.push(`${d.url.slice(-40)}: ${got.message}`);
      await sql`
        INSERT INTO ai_image_index (product_id, color_id, source, image_url, status, error)
        VALUES (${d.productId}, ${d.colorId}, ${d.source}, ${d.url}, 'failed', ${got.message.slice(0, 200)})
        ON CONFLICT (product_id, image_url, color_key) DO UPDATE SET status = 'failed', error = EXCLUDED.error`;
      return;
    }
    await sql`
      INSERT INTO ai_image_index (product_id, color_id, source, image_url, sha256, signatures, status, indexed_at)
      VALUES (${d.productId}, ${d.colorId}, ${d.source}, ${d.url}, ${got.sha}, ${sql.json(got.sigs as never)}, 'indexed', now())
      ON CONFLICT (product_id, image_url, color_key) DO UPDATE SET sha256 = EXCLUDED.sha256, signatures = EXCLUDED.signatures,
        status = 'indexed', error = NULL, indexed_at = now(), source = EXCLUDED.source`;
    added++;
  });
  // Bounded concurrency
  for (let i = 0; i < work.length; i += 6) await Promise.all(work.slice(i, i + 6));

  // Same URL, new bytes: re-verify a few of the oldest entries per sync (cheap rolling check).
  let refreshed = 0;
  const recheck = opts.recheck ?? 3;
  if (recheck > 0) {
    const old = await sql<{ id: string; image_url: string; sha256: string | null }[]>`
      SELECT id, image_url, sha256 FROM ai_image_index
      WHERE status = 'indexed' AND indexed_at < now() - make_interval(hours => ${opts.recheckOlderThanHours ?? 24})
      ORDER BY indexed_at ASC LIMIT ${recheck}`;
    for (const row of old) {
      try {
        const buf = await load(row.image_url);
        const sha = sha256Hex(buf);
        if (sha !== row.sha256) {
          await sql`UPDATE ai_image_index SET sha256 = ${sha}, signatures = ${sql.json((await catalogSignatures(buf)) as never)}, indexed_at = now() WHERE id = ${row.id}`;
          refreshed++;
        } else await sql`UPDATE ai_image_index SET indexed_at = now() WHERE id = ${row.id}`;
      } catch { /* keep the previous signature; retried on a later sync */ }
    }
  }
  if (added || stale.length || refreshed) indexCache = null;
  const [{ indexed }] = await sql<{ indexed: number }[]>`SELECT count(*)::int AS indexed FROM ai_image_index WHERE status = 'indexed'`;
  return { desired: desired.length, indexed, added, removed: stale.length, refreshed, failed, pending: Math.max(0, todo.length - batch.length), errors };
}

/** Forget the in-memory index copy (tests/admin after a manual sync). */
export const invalidateIndexCache = () => { indexCache = null; };

export async function indexStatus() {
  const [row] = await sql<{ indexed: number; failed: number; products: number; last: Date | null }[]>`
    SELECT count(*) FILTER (WHERE status = 'indexed')::int AS indexed, count(*) FILTER (WHERE status = 'failed')::int AS failed,
           count(DISTINCT product_id) FILTER (WHERE status = 'indexed')::int AS products, max(indexed_at) AS last
    FROM ai_image_index`;
  return row;
}
