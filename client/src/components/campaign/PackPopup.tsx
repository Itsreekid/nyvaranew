'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { ArrowUpRight, Gift, X } from 'lucide-react';
import { useCampaign, useCountdown, pad2 } from '@/context/CampaignContext';
import { useLanguage } from '@/context/LanguageContext';
import { packCopy } from '@/lib/campaign';
import styles from './PackPopup.module.css';

const DELAY_MS = 2500;

/**
 * "Nouveau pack" window: opens once per visit (per campaign version), a few seconds after the
 * visitor arrives, never in admin or on the pack's own page. Esc, the backdrop or "Plus tard" close it.
 */
export default function PackPopup() {
  const campaign = useCampaign();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { language } = useLanguage();
  const fr = language === 'fr';
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const cta = useRef<HTMLAnchorElement>(null);
  const left = useCountdown(open ? campaign?.endsAt ?? null : null);
  const pack = campaign?.pack;
  const key = `nyvara-pack-popup:${campaign?.version}`;
  const onPackPage = pathname === '/shop' && !!pack?.categoryId && searchParams.get('category') === pack.categoryId;
  const eligible = !!pack?.popup && !pathname.startsWith('/admin') && !onPackPage;

  useEffect(() => {
    if (!eligible || open) return;
    try { if (sessionStorage.getItem(key)) return; } catch { /* storage blocked: still show once */ }
    const timer = window.setTimeout(() => {
      try { sessionStorage.setItem(key, '1'); } catch { /* ignore */ }
      setOpen(true);
    }, DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [eligible, key, open]);

  const close = () => {
    setClosing(true);
    window.setTimeout(() => { setOpen(false); setClosing(false); }, 260);
  };

  useEffect(() => {
    if (!open) return;
    cta.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; };
  }, [open]);

  if (!open || !pack) return null;
  const copy = packCopy(pack, fr);
  const units = left && !left.done ? [
    { value: left.days, label: fr ? 'Jours' : 'أيام' },
    { value: left.hours, label: fr ? 'Heures' : 'ساعات' },
    { value: left.minutes, label: fr ? 'Min' : 'دقائق' },
    { value: left.seconds, label: fr ? 'Sec' : 'ثواني' },
  ] : null;

  return (
    <div className={`${styles.backdrop} ${closing ? styles.closing : ''}`} onClick={close}>
      <div className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="pack-popup-title" onClick={e => e.stopPropagation()}>
        <button type="button" className={styles.close} onClick={close} aria-label={fr ? 'Fermer' : 'سكّر'}><X size={18} /></button>
        <div className={styles.visual}>
          {pack.imageUrl
            ? <Image src={pack.imageUrl} alt="" fill sizes="(max-width: 600px) 92vw, 440px" className={styles.photo} />
            : <div className={styles.giftArt} aria-hidden="true"><Gift size={86} strokeWidth={1.1} /></div>}
          <span className={styles.shine} aria-hidden="true" />
          {[0, 1, 2, 3, 4, 5].map(i => <span key={i} className={styles.sparkle} aria-hidden="true">✦</span>)}
          <span className={styles.ribbon}><Gift size={13} aria-hidden="true" /> {fr ? 'Nouveau pack' : 'باك جديد'}</span>
        </div>
        <div className={styles.body}>
          <p className={styles.badge}>{copy.badge}</p>
          <h2 id="pack-popup-title" className={styles.title}>{copy.title}</h2>
          <p className={styles.subtitle}>{copy.subtitle}</p>
          {units && <div className={styles.countdown} dir="ltr" aria-label={fr ? 'Temps restant' : 'الوقت المتبقي'}>
            {units.map(unit => <span key={unit.label} className={styles.unit}><b>{pad2(unit.value)}</b><small>{unit.label}</small></span>)}
          </div>}
          <Link ref={cta} href={pack.href} className={styles.cta} onClick={close}>
            {copy.ctaLabel} <span className={styles.ctaIcon} aria-hidden="true"><ArrowUpRight size={15} /></span>
          </Link>
          <button type="button" className={styles.later} onClick={close}>{fr ? 'Plus tard' : 'من بعد'}</button>
        </div>
      </div>
    </div>
  );
}
