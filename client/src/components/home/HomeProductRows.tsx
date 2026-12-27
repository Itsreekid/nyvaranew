import ProductRows, { type HomeProducts, type RowCategory } from './ProductRows';
import { listPublicProducts } from '@/lib/product-list';
import { getProductColors, isProductOutOfStock } from '@/lib/product-availability';
import type { Product } from '@/types';

const ROW_SIZE = 12;
const inStock = (product: Product) => !isProductOutOfStock(product, getProductColors(product.color_options));

async function load(query: string): Promise<Product[]> {
  try {
    return (await listPublicProducts(`${query}&sort=newest&outOfStockLast=true`)).data.filter(inStock);
  } catch (error) {
    console.error('[Homepage products]', error instanceof Error ? error.message : error);
    return [];
  }
}

/** Loads the homepage rows on the server. Not in <Suspense>: a saved Arabic choice would then change the texts before React attaches to them. */
export default async function HomeProductRows({ categories, packId }: { categories: RowCategory[]; packId: string | null }) {
  const ids = [...(packId ? [packId] : []), ...categories.map(category => category.id)];
  const [pool, ...lists] = await Promise.all([
    load('pageSize=60'),
    ...ids.map(id => load(`category_id=${encodeURIComponent(id)}&pageSize=${ROW_SIZE * 2}`)),
  ]);
  const products: HomeProducts = {
    promos: pool.filter(p => (p.discount ?? 0) > 0).sort((a, b) => (b.discount ?? 0) - (a.discount ?? 0)).slice(0, ROW_SIZE),
    newest: pool.slice(0, ROW_SIZE),
    byCategory: Object.fromEntries(ids.map((id, index) => [id, lists[index].slice(0, ROW_SIZE)])),
  };
  return <ProductRows categories={categories} products={products} />;
}
