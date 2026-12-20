/**
 * Storefront campaign (admin → Campagne & Pack): the announcement bar with its countdown and
 * the featured pack (hero takeover, popup, navbar pill, homepage row).
 * Stored as one JSON value in homepage_settings.campaign. Pure helpers, safe on client and server.
 */

export interface CampaignSettings {
  endsAt: string | null;
  announce: { enabled: boolean; text: string };
  pack: {
    enabled: boolean;
    categoryId: string | null;
    badge: string;
    title: string;
    subtitle: string;
    navLabel: string;
    ctaLabel: string;
    imageUrl: string | null;
    popup: boolean;
  };
  updatedAt?: string;
}

/** What the storefront receives: only what is currently live, already checked. */
export interface LiveCampaign {
  version: string;
  endsAt: string | null;
  announce: { text: string } | null;
  pack: {
    categoryId: string | null;
    href: string;
    badge: string;
    title: string;
    subtitle: string;
    navLabel: string;
    ctaLabel: string;
    imageUrl: string | null;
    popup: boolean;
  } | null;
}

export const EMPTY_CAMPAIGN: CampaignSettings = {
  endsAt: null,
  announce: { enabled: false, text: '' },
  pack: { enabled: false, categoryId: null, badge: '', title: '', subtitle: '', navLabel: '', ctaLabel: '', imageUrl: null, popup: true },
};

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const flag = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);

function date(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function imageUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const url = value.trim();
  if (url.length > 1000) return null;
  if (url.startsWith('/') && !url.startsWith('//')) return url;
  try { return new URL(url).protocol === 'https:' ? url : null; } catch { return null; }
}

/** Accepts anything (stored JSON or an admin request) and returns a clean, complete value. */
export function readCampaign(raw: unknown): CampaignSettings {
  const source = raw && typeof raw === 'object' ? raw as Record<string, any> : {};
  const announce = source.announce && typeof source.announce === 'object' ? source.announce : {};
  const pack = source.pack && typeof source.pack === 'object' ? source.pack : {};
  const categoryId = text(pack.categoryId, 100);
  return {
    endsAt: date(source.endsAt),
    announce: { enabled: flag(announce.enabled, false), text: text(announce.text, 120) },
    pack: {
      enabled: flag(pack.enabled, false),
      categoryId: categoryId || null,
      badge: text(pack.badge, 40),
      title: text(pack.title, 70),
      subtitle: text(pack.subtitle, 180),
      navLabel: text(pack.navLabel, 24),
      ctaLabel: text(pack.ctaLabel, 32),
      imageUrl: imageUrl(pack.imageUrl),
      popup: flag(pack.popup, true),
    },
    updatedAt: date(source.updatedAt) ?? undefined,
  };
}

/** Live parts of a campaign at `now`; `categoryExists` drops a link to a deleted category. */
export function liveCampaign(settings: CampaignSettings, categoryExists: boolean, now = Date.now()): LiveCampaign | null {
  const ended = settings.endsAt !== null && Date.parse(settings.endsAt) <= now;
  if (ended) return null;
  const announce = settings.announce.enabled && settings.announce.text ? { text: settings.announce.text } : null;
  const { pack } = settings;
  const categoryId = pack.enabled && pack.categoryId && categoryExists ? pack.categoryId : null;
  const livePack = pack.enabled ? {
    categoryId,
    href: categoryId ? `/shop?category=${encodeURIComponent(categoryId)}` : '/shop',
    badge: pack.badge, title: pack.title, subtitle: pack.subtitle, navLabel: pack.navLabel,
    ctaLabel: pack.ctaLabel, imageUrl: pack.imageUrl, popup: pack.popup,
  } : null;
  if (!announce && !livePack) return null;
  return { version: settings.updatedAt ?? 'v1', endsAt: settings.endsAt, announce, pack: livePack };
}

/** Default pack copy when the admin leaves a field empty. */
export function packCopy(pack: NonNullable<LiveCampaign['pack']>, fr: boolean) {
  return {
    badge: pack.badge || (fr ? 'Nouveau · Édition limitée' : 'جديد · كمية محدودة'),
    title: pack.title || (fr ? 'Le Pack de Noël' : 'باك الكريسماس'),
    subtitle: pack.subtitle || (fr
      ? 'Lunettes, montre et accessoires réunis dans un coffret prêt à offrir.'
      : 'نظارات، ساعة وإكسسوارات في علبة هدية جاهزة.'),
    navLabel: pack.navLabel || (fr ? 'Pack Noël' : 'باك الكريسماس'),
    ctaLabel: pack.ctaLabel || (fr ? 'Découvrir le pack' : 'اكتشف الباك'),
  };
}
