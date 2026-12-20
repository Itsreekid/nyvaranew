'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCampaign, useCountdown, formatCountdown } from '@/context/CampaignContext';
import { useLanguage } from '@/context/LanguageContext';
import styles from './AnnouncementBar.module.css';

const REPEAT = 6;

/**
 * Thin promotional bar fixed above the navbar: the admin text and the live countdown, scrolling
 * slowly (static for reduced motion). The layout reserves its height with html[data-announce].
 */
export default function AnnouncementBar() {
  const campaign = useCampaign();
  const pathname = usePathname();
  const { language } = useLanguage();
  const left = useCountdown(campaign?.endsAt ?? null);
  const expired = left?.done === true;

  // Release the reserved space when the countdown ends while the page is open.
  useEffect(() => {
    if (expired) document.documentElement.removeAttribute('data-announce');
  }, [expired]);

  if (!campaign?.announce || pathname.startsWith('/admin') || expired) return null;
  const clock = left ? formatCountdown(left, language === 'fr') : null;
  const href = campaign.pack?.href ?? '/shop';

  const item = (key: number, hidden: boolean) => (
    <span key={key} className={styles.item} aria-hidden={hidden || undefined}>
      <span className={styles.text}>{campaign.announce!.text}</span>
      {campaign.endsAt && <span className={styles.clock}>
        <span className={styles.spark} aria-hidden="true">✦</span>
        <time suppressHydrationWarning>{clock ?? '--:--:--'}</time>
        <span className={styles.spark} aria-hidden="true">✦</span>
      </span>}
    </span>
  );

  return (
    <Link href={href} className={styles.bar} dir="ltr" aria-label={campaign.announce.text}>
      <span className={styles.track}>
        {Array.from({ length: REPEAT * 2 }, (_, i) => item(i, i > 0))}
      </span>
    </Link>
  );
}
