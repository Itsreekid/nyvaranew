import { sql } from '@/lib/db';
import { ADMIN_ONLY, authorize, privateJson, serverError } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/**
 * GET /api/trending: admin only (internal sales analytics for /admin/trending).
 * Returns products ranked by trending score over the last 7 days.
 */
export async function GET() {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const since = sevenDaysAgo.toISOString().slice(0, 10);

    const stats = await sql`
      SELECT product_id, views_count, carts_count, orders_count
      FROM product_daily_stats WHERE date >= ${since}`;

    if (!stats || stats.length === 0) return privateJson([]);

    const aggregated: Record<string, { views: number; carts: number; orders: number }> = {};
    for (const r of stats as any[]) {
      if (!aggregated[r.product_id]) aggregated[r.product_id] = { views: 0, carts: 0, orders: 0 };
      aggregated[r.product_id].views  += r.views_count  ?? 0;
      aggregated[r.product_id].carts  += r.carts_count  ?? 0;
      aggregated[r.product_id].orders += r.orders_count ?? 0;
    }

    const productIds = Object.keys(aggregated);
    const products = await sql`
      SELECT id, title, image_url, stock, allow_unlimited_stock, custom_label_0
      FROM products WHERE id = ANY(${productIds}::uuid[]) AND (stock > 0 OR allow_unlimited_stock IS TRUE)`;

    const ranked = (products as any[])
      .map(p => {
        const agg = aggregated[p.id] ?? { views: 0, carts: 0, orders: 0 };
        const trending_score = agg.orders * 5 + agg.carts * 2 + agg.views * 0.5;
        return { product_id: p.id, title: p.title, image_url: p.image_url,
          stock: p.stock, allow_unlimited_stock: p.allow_unlimited_stock, custom_label_0: p.custom_label_0,
          views_7d: agg.views, carts_7d: agg.carts, orders_7d: agg.orders, trending_score };
      })
      .sort((a, b) => b.trending_score - a.trending_score);

    return privateJson(ranked);
  } catch (err: any) {
    return serverError('GET /api/trending', err);
  }
}