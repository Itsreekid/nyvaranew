'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Gift } from 'lucide-react';
import { useCampaign } from '@/context/CampaignContext';
import { packCopy } from '@/lib/campaign';
import ProductCard from '@/components/shop/ProductCard';
import { useLanguage } from '@/context/LanguageContext';
import { getProductColors, isProductOutOfStock } from '@/lib/product-availability';
import type { Product } from '@/types';
import styles from './ProductRows.module.css';

type RowCategory = { id: string; name: string };
const ROW_SIZE = 12;

async function loadProducts(query: string, signal: AbortSignal): Promise<Product[]> {
  const res = await fetch(`/api/products?${query}`, { cache: 'no-store', signal });
  if (!res.ok) return [];
  const { data } = await res.json();
  return (data as Product[] | undefined) ?? [];
}
const inStock = (product: Product) => !isProductOutOfStock(product, getProductColors(product.color_options));

/** One titled, horizontally scrolling row of product cards with "Voir tout". */
function Row({ id, title, href, products, loading, featured = false }: {
  id?: string; title: string; href: string; products: Product[]; loading: boolean; featured?: boolean;
}) {
  const { language } = useLanguage();
  const fr = language === 'fr';
  const track = useRef<HTMLUListElement>(null);
  if (!loading && !products.length) return null;
  const scroll = (direction: 1 | -1) => {
    const el = track.current;
    if (!el) return;
    const rtl = getComputedStyle(el).direction === 'rtl' ? -1 : 1;
    el.scrollBy({ left: direction * rtl * el.clientWidth * 0.85, behavior: 'smooth' });
  };
  const headingId = `${id ?? href.replace(/\W+/g, '-')}-title`;
  return (
    <section id={id} className={featured ? `${styles.row} ${styles.featured}` : styles.row} aria-labelledby={headingId} aria-busy={loading}>
      <div className={styles.header}>
        <h2 id={headingId}>{featured && <Gift size={22} aria-hidden="true" className={styles.featuredIcon} />}{title}</h2>
        <div className={styles.tools}>
          <Link href={href} className={styles.viewAll}>{fr ? 'Voir tout' : 'شوف الكل'} <ArrowRight size={14} aria-hidden="true" /></Link>
          <button type="button" className={styles.arrow} onClick={() => scroll(-1)} aria-label={fr ? 'Produits précédents' : 'المنتجات السابقة'}><ArrowLeft size={16} /></button>
          <button type="button" className={styles.arrow} onClick={() => scroll(1)} aria-label={fr ? 'Produits suivants' : 'المنتجات التالية'}><ArrowRight size={16} /></button>
        </div>
      </div>
      <ul className={styles.track} ref={track}>
        {loading
          ? Array.from({ length: 5 }, (_, i) => <li key={i}><div className={styles.placeholder} /></li>)
          : products.map(product => <li key={product.id}><ProductCard product={product} /></li>)}
      </ul>
    </section>
  );
}

/**
 * Homepage product rows: current promotions, new arrivals, then one row for each of the
 * first homepage categories. Read-only calls to the public products API.
 */
export default function ProductRows({ categories }: { categories: RowCategory[] }) {
  const { language } = useLanguage();
  const fr = language === 'fr';
  const [pool, setPool] = useState<Product[] | null>(null);
  const [byCategory, setByCategory] = useState<Record<string, Product[]>>({});
  const pack = useCampaign()?.pack ?? null;
  const packId = pack?.categoryId ?? null;
  const rowCategories = categories.filter(c => c.id !== packId).slice(0, 2);
  const categoryKey = [...(packId ? [packId] : []), ...rowCategories.map(c => c.id)].join(',');

  useEffect(() => {
    const controller = new AbortController();
    loadProducts('pageSize=60&sort=newest&outOfStockLast=true', controller.signal)
      .then(products => setPool(products.filter(inStock)))
      .catch(() => { if (!controller.signal.aborted) setPool([]); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const ids = categoryKey ? categoryKey.split(',') : [];
    Promise.all(ids.map(id =>
      loadProducts(`category_id=${encodeURIComponent(id)}&pageSize=${ROW_SIZE * 2}&sort=newest&outOfStockLast=true`, controller.signal)
        .then(products => [id, products.filter(inStock).slice(0, ROW_SIZE)] as const)
        .catch(() => [id, []] as const)))
      .then(entries => { if (!controller.signal.aborted) setByCategory(Object.fromEntries(entries)); });
    return () => controller.abort();
  }, [categoryKey]);

  const loading = pool === null;
  const promos = (pool ?? []).filter(p => (p.discount ?? 0) > 0)
    .sort((a, b) => (b.discount ?? 0) - (a.discount ?? 0)).slice(0, ROW_SIZE);
  const newest = (pool ?? []).slice(0, ROW_SIZE);

  return (
    <div className={styles.rows}>
      {pack && packId && <Row id="pack" featured title={packCopy(pack, fr).title} href={pack.href}
        products={byCategory[packId] ?? []} loading={!(packId in byCategory)} />}
      <Row id="promos" title={fr ? 'Promos du moment' : 'تخفيضات الوقت هذا'} href="/shop" products={promos} loading={loading} />
      <Row title={fr ? 'Nouveautés' : 'وصل جديد'} href="/shop?sort=newest" products={newest} loading={loading} />
      {rowCategories.map(category => (
        <Row key={category.id} title={category.name} href={`/shop?category=${encodeURIComponent(category.id)}`}
          products={byCategory[category.id] ?? []} loading={!(category.id in byCategory)} />
      ))}
    </div>
  );
}
