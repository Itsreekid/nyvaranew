// Shared helpers for the LOCAL AI Lab database (embedded PostgreSQL, never production).
import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import postgres from 'postgres';

export const clientDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const labDir = path.join(clientDir, '.ai-lab-data');

const MIGRATIONS = ['scripts/001-order-item-color-id.sql', 'scripts/002-product-morphology.sql', 'scripts/003-category-homepage.sql',
  'scripts/010-admin-auth.sql', 'scripts/011-rate-limits.sql', 'scripts/020-ai-lab.sql', 'scripts/021-ai-orders-vocabulary.sql', 'scripts/022-ai-channels.sql'];

/** Start (or reuse) a local embedded PostgreSQL in `dataDir`. */
export async function startLocalPostgres({ dataDir, port, persistent = true, database = 'nyvara_lab' }) {
  const password = 'local-lab-only';
  // UTF-8 explicitly: on Windows initdb otherwise picks WIN1252, which rejects Arabic text.
  const pg = new EmbeddedPostgres({ databaseDir: dataDir, user: 'postgres', password, port, persistent, onLog: () => {},
    initdbFlags: ['--encoding=UTF8', '--locale=C'] });
  let fresh = false;
  try { await access(path.join(dataDir, 'PG_VERSION')); } catch { fresh = true; }
  if (fresh) await pg.initialise();
  await pg.start();
  if (fresh) await pg.createDatabase(database);
  const url = `postgres://postgres:${password}@127.0.0.1:${port}/${database}`; // secret-scan:allow (throwaway local DB)
  return { pg, url, fresh };
}

export async function migrate(sql) {
  const [{ exists }] = await sql`SELECT to_regclass('public.products') IS NOT NULL AS exists`;
  if (!exists) await sql.unsafe(await readFile(path.join(clientDir, 'tests/fixtures/base-schema.sql'), 'utf8'));
  for (const file of MIGRATIONS) await sql.unsafe(await readFile(path.join(clientDir, file), 'utf8'));
}

/** Load the public catalog snapshot (scripts/ai-lab/fetch-public-catalog.mjs) into the local DB. */
export async function seedCatalog(sql, { reset = false } = {}) {
  const snapshot = JSON.parse(await readFile(path.join(labDir, 'catalog.json'), 'utf8'));
  await sql.begin(async tx => {
    if (reset) {
      await tx`DELETE FROM ai_image_index`; await tx`DELETE FROM ai_vision_cache`;
      await tx`DELETE FROM product_images`; await tx`DELETE FROM order_items`; await tx`DELETE FROM products`; await tx`DELETE FROM categories`;
    }
    for (const c of snapshot.categories) {
      await tx`INSERT INTO categories (id, name) VALUES (${c.id}, ${c.name}) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name`;
    }
    for (const p of snapshot.products) {
      const j = v => (v === null || v === undefined ? null : typeof v === 'string' ? v : JSON.stringify(v));
      await tx`
        INSERT INTO products (id, title, description, price, final_price, stock, discount, badge, features, specs, image_url, created_at,
          category_id, gender, color_options, quantity_breaks, is_active, allow_unlimited_stock, frame_shape, style_vibe, optical_fit, ideal_faces)
        VALUES (${p.id}, ${p.title}, ${p.description ?? null}, ${p.price}, ${p.final_price ?? null}, ${p.stock ?? 0}, ${p.discount ?? null},
          ${p.badge ?? null}, ${p.features ?? null}, ${j(p.specs)}, ${p.image_url ?? null}, ${p.created_at ?? new Date().toISOString()},
          ${snapshot.categories.some(c => c.id === p.category_id) ? p.category_id : null}, ${p.gender ?? null}, ${j(p.color_options)},
          ${j(p.quantity_breaks)}, ${p.is_active ?? true}, ${p.allow_unlimited_stock ?? false}, ${p.frame_shape ?? null},
          ${p.style_vibe ?? null}, ${p.optical_fit ?? null}, ${Array.isArray(p.ideal_faces) ? p.ideal_faces : null})
        ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, price = EXCLUDED.price,
          final_price = EXCLUDED.final_price, stock = EXCLUDED.stock, discount = EXCLUDED.discount, features = EXCLUDED.features,
          specs = EXCLUDED.specs, image_url = EXCLUDED.image_url, category_id = EXCLUDED.category_id, color_options = EXCLUDED.color_options,
          quantity_breaks = EXCLUDED.quantity_breaks, is_active = EXCLUDED.is_active, allow_unlimited_stock = EXCLUDED.allow_unlimited_stock`;
    }
    await tx`DELETE FROM product_images`;
    for (const g of snapshot.gallery) {
      if (snapshot.products.some(p => p.id === g.product_id)) {
        await tx`INSERT INTO product_images (product_id, image_url) VALUES (${g.product_id}, ${g.image_url})`;
      }
    }
  });
  return snapshot;
}

export const openSql = url => postgres(url, { max: 4, onnotice: () => {} });
