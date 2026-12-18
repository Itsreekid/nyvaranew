/**
 * Live catalog access for the AI engine. It reads the EXISTING products,
 * categories and product_images tables. Nothing is copied or "trained": new
 * products, prices, colors and stock are visible on the next query.
 * A very short cache (default 10 s, AI_CATALOG_TTL_MS) keeps search fast, and
 * facts for products shown to the customer are always re-read fresh.
 */
import { sql } from '@/lib/db';
import { toAiProduct, type AiProduct, type ProductRow } from './catalog-model';

let cache: { at: number; products: AiProduct[] } | null = null;
const ttl = () => {
  const v = Number(process.env.AI_CATALOG_TTL_MS);
  return Number.isFinite(v) && v >= 0 ? v : 10_000;
};

async function queryProducts(ids?: string[]): Promise<AiProduct[]> {
  const rows = await sql<(ProductRow & { gallery: string[] | null })[]>`
    SELECT p.id, p.title, p.description, p.features, p.specs, p.price, p.discount, p.quantity_breaks, p.stock,
           p.allow_unlimited_stock, p.is_active, p.color_options, p.image_url, p.gender, p.category_id, p.created_at,
           to_jsonb(p)->>'frame_shape' AS frame_shape, to_jsonb(p)->>'style_vibe' AS style_vibe, to_jsonb(p)->'ideal_faces' AS ideal_faces,
           c.name AS category_name,
           (SELECT coalesce(array_agg(pi.image_url ORDER BY pi.sort_order), '{}') FROM product_images pi WHERE pi.product_id = p.id) AS gallery
    FROM products p LEFT JOIN categories c ON c.id = p.category_id
    WHERE ${ids ? sql`p.id = ANY(${ids}::uuid[])` : sql`TRUE`}
    ORDER BY p.created_at DESC NULLS LAST, p.id`;
  return rows.map(toAiProduct);
}

export async function loadCatalog(): Promise<AiProduct[]> {
  if (cache && Date.now() - cache.at < ttl()) return cache.products;
  const products = await queryProducts();
  cache = { at: Date.now(), products };
  return products;
}

/** Always-fresh facts for specific products (prices/stock may have changed seconds ago). */
export async function freshProducts(ids: string[]): Promise<AiProduct[]> {
  const unique = [...new Set(ids)].filter(id => /^[0-9a-f-]{36}$/i.test(id));
  if (!unique.length) return [];
  const products = await queryProducts(unique);
  const order = new Map(unique.map((id, i) => [id, i]));
  return products.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

export function invalidateCatalogCache() { cache = null; }
