'use client';

import Image from 'next/image';
import { useCart } from '@/context/CartContext';
import { useLanguage } from '@/context/LanguageContext';
import { getTranslation } from '@/locales/dictionary';
import { formatTND } from '@/lib/product-display';
import styles from './CheckoutSummary.module.css';

/** What the customer is ordering, above the checkout form on phones (the side panel does this on desktop). */
export default function CheckoutSummary() {
  const { items, total } = useCart();
  const { language } = useLanguage();
  const t = (path: string) => getTranslation(language, path);

  return (
    <section className={styles.summary} aria-label={t('checkout.summaryTitle')}>
      <ul className={styles.items}>
        {items.map(({ product, quantity, selected_color: color }) => {
          const photo = color?.image_url || product.image_url;
          return (
            <li key={`${product.id}:${color?.id ?? ''}`} className={styles.item}>
              <div className={styles.photo}>
                {photo && <Image src={photo} alt="" fill sizes="64px" />}
              </div>
              <div className={styles.info}>
                <p className={styles.name}>{product.title}</p>
                <p className={styles.detail}>{[color?.name, quantity > 1 && `× ${quantity}`].filter(Boolean).join(' ')}</p>
              </div>
            </li>
          );
        })}
      </ul>
      <div className={styles.totalRow}>
        <span className={styles.free}>{t('checkout.freeShipping')}</span>
        <span>{t('cart.total')} <strong>{formatTND(total)}</strong></span>
      </div>
    </section>
  );
}
