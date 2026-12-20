'use client';

import Link from 'next/link';
import Image from 'next/image';
import { ArrowRight } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { categoryIcons, readCategoryConfig } from '@/lib/category-icons';
import WinterFlakes from '@/components/seasonal/WinterFlakes';
import type { Category } from '@/types';
import styles from './HomeCategories.module.css';

export type HomeCategory = Category & { cover_image?: string | null };

/** Round category tiles in one scrolling row: a product photo when the category has one, else its icon. */
export default function HomeCategories({ collections }: { collections: HomeCategory[] }) {
  const { language } = useLanguage();
  const fr = language === 'fr';
  if (!collections.length) return null;
  return (
    <section id="categories" className={styles.section} aria-labelledby="category-title">
      <WinterFlakes />
      <div className={styles.inner}>
        <div className={styles.header}>
          <h2 id="category-title">{fr ? 'Explorez nos univers' : 'اكتشف مجموعاتنا'}</h2>
          <Link href="/shop" className={styles.viewAll}>{fr ? 'Voir tout' : 'شوف الكل'} <ArrowRight size={14} aria-hidden="true" /></Link>
        </div>
        <ul className={styles.row}>
          {collections.map(category => {
            const Icon = categoryIcons[readCategoryConfig(category.homepage_config).icon].icon;
            return (
              <li key={category.id}>
                <Link href={{ pathname: '/shop', query: { category: category.id } }} className={styles.tile}>
                  <span className={styles.circle}>
                    {category.cover_image
                      ? <Image src={category.cover_image} alt="" fill sizes="104px" className={styles.cover} />
                      : <Icon size={30} strokeWidth={1.4} aria-hidden="true" />}
                  </span>
                  <span className={styles.name}>{category.name}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
