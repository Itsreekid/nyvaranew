'use client';

import Link from 'next/link';
import Image from 'next/image';
import { ArrowUpRight, Gift, ScanFace, Sparkles, Tag } from 'lucide-react';
import { useCampaign, useCountdown, pad2 } from '@/context/CampaignContext';
import { packCopy } from '@/lib/campaign';
import { useLanguage } from '@/context/LanguageContext';
import WinterAir from '@/components/seasonal/WinterAir';
import styles from './HeroSection.module.css';

export interface HeroSettings {
  active_theme?: 'default' | 'winter';
  hero_title?: string | null;
  hero_subtitle?: string | null;
  hero_image_url?: string | null;
  hero_cta1_label?: string | null;
  hero_cta2_label?: string | null;
  hero_badge?: string | null;
  hero_image_badge?: string | null;
  hero_stat1_value?: string | null;
  hero_stat1_label?: string | null;
  hero_stat2_value?: string | null;
  hero_stat2_label?: string | null;
  hero_stat3_value?: string | null;
  hero_stat3_label?: string | null;
}

/**
 * Homepage hero: one main campaign banner (admin photo and texts) and two side cards
 * (current promotions, face-shape quiz). The winter theme restyles the same markup.
 * While a pack campaign is live (admin → Campagne & Pack) the main banner presents the pack.
 */
export default function HeroSection({ settings, hasCategories, maxDiscount }: {
  settings?: HeroSettings; hasCategories: boolean; maxDiscount: number;
}) {
  const { language } = useLanguage();
  const winter = settings?.active_theme === 'winter';
  const fr = language === 'fr';
  const configuredTitle = settings?.hero_title?.trim();
  const title = configuredTitle && configuredTitle !== 'Voir le monde autrement.'
    ? configuredTitle : fr ? 'Voir le monde autrement.' : 'شوف الدنيا بطريقة أخرى.';
  const accent = fr ? 'autrement.' : 'بطريقة أخرى.';
  const splitTitle = title.endsWith(accent) && title !== accent;
  const description = winter
    ? (fr ? "L'élégance se porte en toute saison." : 'الأناقة في كلّ موسم.')
    : settings?.hero_subtitle?.trim();
  const badge = winter
    ? (fr ? 'COLLECTION HIVER 2027' : 'مجموعة شتاء 2027')
    : settings?.hero_badge?.trim();
  const imageBadge = settings?.hero_image_badge?.trim();
  const secondaryLabel = settings?.hero_cta2_label?.trim();
  const stats = [1, 2, 3].map(index => {
    const slot = index as 1 | 2 | 3;
    const value = settings?.[`hero_stat${slot}_value`]?.trim();
    const label = settings?.[`hero_stat${slot}_label`]?.trim();
    const legacy = ['200+ MODÈLES', '100% ARTISANAL', '48H LIVRAISON'];
    return value && label && !legacy.includes((value + ' ' + label).toUpperCase()) ? { value, label, slot } : null;
  }).filter(stat => stat !== null);
  const discount = Math.round(maxDiscount);
  const campaign = useCampaign();
  const pack = campaign?.pack ?? null;
  const packText = pack ? packCopy(pack, fr) : null;
  const left = useCountdown(pack ? campaign?.endsAt ?? null : null);
  const units = left && !left.done ? [
    { value: left.days, label: fr ? 'Jours' : 'أيام' }, { value: left.hours, label: fr ? 'Heures' : 'ساعات' },
    { value: left.minutes, label: fr ? 'Min' : 'دقائق' }, { value: left.seconds, label: fr ? 'Sec' : 'ثواني' },
  ] : null;

  return (
    <section className={winter ? `${styles.hero} ${styles.winter}` : styles.hero} aria-labelledby="home-title">
      <div className={styles.grid}>
        {pack && packText ? <div className={`${styles.banner} ${styles.packBanner}`}>
          <div className={styles.bannerBg} aria-hidden="true" />
          {winter && <WinterAir />}
          {[0, 1, 2, 3, 4].map(i => <span key={i} className={styles.packSpark} aria-hidden="true">✦</span>)}
          <div className={styles.text}>
            <p className={styles.badge}><Gift size={12} aria-hidden="true" />{packText.badge}</p>
            <h1 id="home-title" className={styles.headline}><span className={styles.headlineTop}>{packText.title}</span></h1>
            <p className={styles.subline}>{packText.subtitle}</p>
            {units && <div className={styles.packCountdown} dir="ltr" aria-label={fr ? 'Temps restant' : 'الوقت المتبقي'}>
              {units.map(unit => <span key={unit.label}><b>{pad2(unit.value)}</b><small>{unit.label}</small></span>)}
            </div>}
            <div className={styles.actions}>
              <Link href={pack.href} className={styles.primaryCta}>
                {packText.ctaLabel}
                <span className={styles.ctaIcon} aria-hidden="true"><ArrowUpRight size={16} /></span>
              </Link>
              {pack.categoryId && <Link href="#pack" className={styles.secondaryCta}>{fr ? 'Voir le contenu' : 'شوف المحتوى'}</Link>}
            </div>
          </div>
          <div className={styles.visual}>
            <Image src={pack.imageUrl || settings?.hero_image_url || '/hero-model.png'} alt={packText.title}
              fill priority sizes="(max-width: 900px) 100vw, 40vw" className={styles.photo} />
            <span className={styles.packShine} aria-hidden="true" />
          </div>
        </div> : <div className={styles.banner}>
          <div className={styles.bannerBg} aria-hidden="true" />
          {winter && <WinterAir />}
          <div className={styles.text}>
            <p className={styles.badge}>
              {!winter && <Sparkles size={12} aria-hidden="true" />}
              {badge && badge !== 'NOUVELLE COLLECTION 2026' ? badge : fr ? 'Nyvara · Boutique' : 'نيفارا · بوتيك'}
            </p>
            <h1 id="home-title" className={styles.headline}>
              {splitTitle
                ? <><span className={styles.headlineTop}>{title.slice(0, -accent.length).trimEnd()}</span>{' '}<span className={styles.headlineAccent}>{accent}</span></>
                : <span className={styles.headlineTop}>{title}</span>}
            </h1>
            <p className={styles.subline}>
              {description && !description.startsWith('Des lunettes de luxe taillées pour les visionnaires.')
                ? description
                : fr ? 'Lunettes, montres et accessoires pour affirmer votre style.' : 'نظارات وساعات وإكسسوارات تعبّر على ستايلك.'}
            </p>
            {stats.length > 0 && <dl className={styles.stats}>
              {stats.map(stat => <div key={stat.slot} className={styles.statItem}>
                <dt className={styles.statLabel}>{stat.label}</dt><dd className={styles.statNum}>{stat.value}</dd>
              </div>)}
            </dl>}
            <div className={styles.actions}>
              <Link href="/shop" className={styles.primaryCta}>
                {settings?.hero_cta1_label && settings.hero_cta1_label !== 'DÉCOUVRIR'
                  ? settings.hero_cta1_label : fr ? 'Découvrir la collection' : 'اكتشف المجموعة'}
                <span className={styles.ctaIcon} aria-hidden="true"><ArrowUpRight size={16} /></span>
              </Link>
              {hasCategories && <Link href="#categories" className={styles.secondaryCta}>
                {secondaryLabel && secondaryLabel !== 'EXPLORER LA COLLECTION' ? secondaryLabel : fr ? 'Explorer les catégories' : 'تصفّح الأقسام'}
              </Link>}
            </div>
          </div>
          <div className={styles.visual}>
            <Image src={settings?.hero_image_url || '/hero-model.png'} alt={fr ? 'Campagne de la boutique Nyvara' : 'مجموعة نيفارا'}
              fill priority sizes="(max-width: 900px) 100vw, 40vw" className={styles.photo} />
            {imageBadge && imageBadge !== 'COLLECTION EXCLUSIVE 2026' && <span className={styles.floatTag}>
              <span className={styles.floatTagDot} aria-hidden="true" />{imageBadge}
            </span>}
          </div>
        </div>}

        <div className={styles.side}>
          <Link href="#promos" className={`${styles.card} ${styles.promoCard}`}>
            <span className={styles.cardIcon} aria-hidden="true"><Tag size={18} /></span>
            <span className={styles.cardEyebrow}>{fr ? 'Promotions' : 'تخفيضات'}</span>
            <span className={styles.cardTitle}>
              {discount > 0
                ? (fr ? <>Jusqu’à <strong>-{discount}%</strong></> : <>حتى <strong>-{discount}%</strong></>)
                : (fr ? 'Prix doux' : 'أسعار مزيانة')}
            </span>
            <span className={styles.cardText}>{fr ? 'Sur une sélection de lunettes et montres.' : 'على تشكيلة من النظارات والساعات.'}</span>
            <span className={styles.cardLink}>{fr ? 'Voir les promos' : 'شوف التخفيضات'} <ArrowUpRight size={14} aria-hidden="true" /></span>
          </Link>
          <button type="button" className={`${styles.card} ${styles.quizCard}`} onClick={() => window.dispatchEvent(new Event('openQuizModal'))}>
            <span className={styles.cardIcon} aria-hidden="true"><ScanFace size={18} /></span>
            <span className={styles.cardEyebrow}>{fr ? 'Quiz morphologie' : 'اختبار شكل الوجه'}</span>
            <span className={styles.cardTitle}>{fr ? 'Trouvez la monture idéale' : 'لقى النظارة اللي تليق بيك'}</span>
            <span className={styles.cardText}>{fr ? 'Quelques questions sur votre visage, nos conseils en 1 minute.' : 'أسئلة صغيرة على وجهك ونصايحنا في دقيقة.'}</span>
            <span className={styles.cardLink}>{fr ? 'Commencer' : 'ابدأ'} <ArrowUpRight size={14} aria-hidden="true" /></span>
          </button>
        </div>
      </div>
    </section>
  );
}
