'use client';

import { useRef } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Gift } from 'lucide-react';
import { useCampaign } from '@/context/CampaignContext';
import { packCopy } from '@/lib/campaign';
import ProductCard from '@/components/shop/ProductCard';
import { useLanguage } from '@/context/LanguageContext';
import type { Product } from '@/types';
import styles from './ProductRows.module.css';

export type RowCategory = { id: string; name: string };
export interface HomeProducts { promos: Product[]; newest: Product[]; byCategory: Record<string, Product[]> }

/** One titled, horizontally scrolling row of product cards with "Voir tout". */
function Row({ id, title, href, products, featured = false }: {
  id?: string; title: string; href: string; products: Product[]; featured?: boolean;
}) {
  const { language } = useLanguage();
  const fr = language === 'fr';
  const track = useRef<HTMLUListElement>(null);
  if (!products.length) return null;
  const scroll = (direction: 1 | -1) => {
    const el = track.current;
    if (!el) return;
    const rtl = getComputedStyle(el).direction === 'rtl' ? -1 : 1;
    el.scrollBy({ left: direction * rtl * el.clientWidth * 0.85, behavior: 'smooth' });
  };
  const headingId = `${id ?? href.replace(/\W+/g, '-')}-title`;
  return (
    <section id={id} className={featured ? `${styles.row} ${styles.featured}` : styles.row} aria-labelledby={headingId}>
      <div className={styles.header}>
        <h2 id={headingId}>{featured && <Gift size={22} aria-hidden="true" className={styles.featuredIcon} />}{title}</h2>
        <div className={styles.tools}>
          <Link href={href} className={styles.viewAll}>{fr ? 'Voir tout' : 'شوف الكل'} <ArrowRight size={14} aria-hidden="true" /></Link>
          <button type="button" className={styles.arrow} onClick={() => scroll(-1)} aria-label={fr ? 'Produits précédents' : 'المنتجات السابقة'}><ArrowLeft size={16} /></button>
          <button type="button" className={styles.arrow} onClick={() => scroll(1)} aria-label={fr ? 'Produits suivants' : 'المنتجات التالية'}><ArrowRight size={16} /></button>
        </div>
      </div>
      <ul className={styles.track} ref={track}>
        {products.map(product => <li key={product.id}><ProductCard product={product} /></li>)}
      </ul>
    </section>
  );
}

/**
 * Homepage product rows: current promotions, new arrivals, then one row for each of the
 * given categories. The products come from the server (HomeProductRows).
 */
export default function ProductRows({ categories, products }: { categories: RowCategory[]; products: HomeProducts }) {
  const { language } = useLanguage();
  const fr = language === 'fr';
  const pack = useCampaign()?.pack ?? null;
  const packId = pack?.categoryId ?? null;
  const { promos, newest, byCategory } = products;

  return (
    <div className={styles.rows}>
      {pack && packId && <Row id="pack" featured title={packCopy(pack, fr).title} href={pack.href}
        products={byCategory[packId] ?? []} />}
      <Row id="promos" title={fr ? 'Promos du moment' : 'تخفيضات الوقت هذا'} href="/shop" products={promos} />
      <Row title={fr ? 'Nouveautés' : 'وصل جديد'} href="/shop?sort=newest" products={newest} />
      {categories.map(category => (
        <Row key={category.id} title={category.name} href={`/shop?category=${encodeURIComponent(category.id)}`}
          products={byCategory[category.id] ?? []} />
      ))}
    </div>
  );
}
