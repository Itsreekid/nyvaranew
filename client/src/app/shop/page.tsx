import ShopClient, { type ShopInitial } from './ShopClient';
import { sql } from '@/lib/db';
import { listPublicProducts } from '@/lib/product-list';
import { productListQuery, readShopView } from '@/lib/shop-query';
import type { Category } from '@/types';

/**
 * The first page of products is rendered on the server, so ad visitors on slow phones see
 * products and prices before any JavaScript runs. Filters then work in the browser as usual.
 */
async function getInitial(params: URLSearchParams): Promise<ShopInitial> {
  let categories: Category[] | null = null;
  try {
    categories = JSON.parse(JSON.stringify(await sql`SELECT * FROM categories ORDER BY name ASC, id`)) as Category[];
    if (params.has('quiz')) return { categories, products: null };
    const { filters, sort } = readShopView(params, categories);
    const query = productListQuery(filters, sort, true);
    return { categories, products: { query, ...await listPublicProducts(query) } };
  } catch (error) {
    // The browser loads the list itself, as a fallback.
    console.error('[Shop initial products]', error instanceof Error ? error.message : error);
    return { categories, products: null };
  }
}

export default async function ShopPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const item of Array.isArray(value) ? value : [value]) if (item !== undefined) params.append(key, item);
  }
  return <ShopClient initial={await getInitial(params)} />;
}
