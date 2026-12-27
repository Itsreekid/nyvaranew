import type { Metadata } from 'next';
import dynamic from 'next/dynamic';
import HeroSection, { type HeroSettings } from '@/components/home/HeroSection';
import HomeCategories, { type HomeCategory } from '@/components/home/HomeCategories';
import HomeProductRows from '@/components/home/HomeProductRows';
import { getHomepageSettings, getStorefrontState } from '@/lib/homepage-settings';
import { readCategoryConfig } from '@/lib/category-icons';
import { sql } from '@/lib/db';

const FrameCarousel = dynamic(() => import('@/components/home/FrameCarousel'));

export const metadata: Metadata = {
  title: 'Nyvara — Lunettes, montres et accessoires en Tunisie',
  description: 'Explorez les collections Nyvara, une boutique tunisienne de lunettes, montres et accessoires.',
};

export const revalidate = 0;

async function getHomepageCategories(): Promise<HomeCategory[]> {
  // Read through the row JSON so deployments can show categories before the optional migration.
  // cover_image: the newest active product photo of the category, for the round tile.
  const categories = await sql<(HomeCategory & { has_products: boolean })[]>`
    SELECT c.id, c.name, to_jsonb(c)->'homepage_config' AS homepage_config,
      EXISTS (SELECT 1 FROM products p WHERE p.category_id = c.id AND p.is_active IS NOT FALSE) AS has_products,
      (SELECT p.image_url FROM products p
        WHERE p.category_id = c.id AND p.is_active IS NOT FALSE AND NULLIF(trim(p.image_url), '') IS NOT NULL
        ORDER BY p.created_at DESC, p.id LIMIT 1) AS cover_image
    FROM categories c
    WHERE NULLIF(trim(c.name), '') IS NOT NULL
    ORDER BY c.name, c.id`;

  return categories
    .map(({ has_products, ...category }) => ({ category, hasProducts: has_products, config: readCategoryConfig(category.homepage_config) }))
    .filter(({ config, hasProducts }) => config.visible ?? hasProducts)
    .sort((a, b) => a.config.order - b.config.order)
    .map(({ category, config }) => ({ ...category, homepage_config: config }));
}

async function getMaxDiscount() {
  const [row] = await sql<{ max: number | null }[]>`
    SELECT max(discount)::float AS max FROM products WHERE is_active IS NOT FALSE AND discount > 0`;
  return Number(row?.max) || 0;
}

export default async function HomePage() {
  const [settings, collections, maxDiscount, { campaign }] = await Promise.all([
    getHomepageSettings().catch(() => ({})),
    getHomepageCategories().catch(error => {
      console.error('[Homepage categories]', error);
      return [];
    }),
    getMaxDiscount().catch(() => 0),
    getStorefrontState(),
  ]);
  const packId = campaign?.pack?.categoryId ?? null;
  const rows = collections.filter(({ id }) => id !== packId).slice(0, 2).map(({ id, name }) => ({ id, name: name ?? '' }));

  return (
    <>
      <HeroSection settings={settings as HeroSettings} hasCategories={collections.length > 0} maxDiscount={maxDiscount} />
      <HomeCategories collections={collections} />
      <HomeProductRows categories={rows} packId={packId} />
      <FrameCarousel />
    </>
  );
}
