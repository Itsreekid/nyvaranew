import { connection } from 'next/server';
import { sql } from '@/lib/db';
import { liveCampaign, readCampaign, type LiveCampaign } from '@/lib/campaign';

let schemaReady = false;

export async function ensureHomepageSchema() {
  if (schemaReady) return;
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS homepage_settings (
      id INTEGER PRIMARY KEY DEFAULT 1,
      hero_badge        TEXT DEFAULT 'NOUVELLE COLLECTION 2026',
      hero_title        TEXT DEFAULT 'Voir le monde autrement.',
      hero_subtitle     TEXT DEFAULT 'Des lunettes de luxe taillées pour les visionnaires.\nStyle. Précision. Fashion.',
      hero_stat1_value  TEXT DEFAULT '200+',
      hero_stat1_label  TEXT DEFAULT 'MODÈLES',
      hero_stat2_value  TEXT DEFAULT '100%',
      hero_stat2_label  TEXT DEFAULT 'ARTISANAL',
      hero_stat3_value  TEXT DEFAULT '48h',
      hero_stat3_label  TEXT DEFAULT 'LIVRAISON',
      hero_cta1_label   TEXT DEFAULT 'DÉCOUVRIR',
      hero_cta2_label   TEXT DEFAULT 'EXPLORER LA COLLECTION',
      hero_image_url    TEXT,
      hero_image_badge  TEXT DEFAULT 'COLLECTION EXCLUSIVE 2026',
      updated_at        TIMESTAMPTZ DEFAULT now()
    );
  `);
  await sql.unsafe(`
    ALTER TABLE homepage_settings
      ADD COLUMN IF NOT EXISTS active_theme TEXT NOT NULL DEFAULT 'default' CHECK (active_theme IN ('default', 'winter')),
      ADD COLUMN IF NOT EXISTS campaign JSONB NOT NULL DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS hero_badge        TEXT DEFAULT 'NOUVELLE COLLECTION 2026',
      ADD COLUMN IF NOT EXISTS hero_title        TEXT DEFAULT 'Voir le monde autrement.',
      ADD COLUMN IF NOT EXISTS hero_subtitle     TEXT DEFAULT 'Des lunettes de luxe taillées pour les visionnaires.\nStyle. Précision. Fashion.',
      ADD COLUMN IF NOT EXISTS hero_stat1_value  TEXT DEFAULT '200+',
      ADD COLUMN IF NOT EXISTS hero_stat1_label  TEXT DEFAULT 'MODÈLES',
      ADD COLUMN IF NOT EXISTS hero_stat2_value  TEXT DEFAULT '100%',
      ADD COLUMN IF NOT EXISTS hero_stat2_label  TEXT DEFAULT 'ARTISANAL',
      ADD COLUMN IF NOT EXISTS hero_stat3_value  TEXT DEFAULT '48h',
      ADD COLUMN IF NOT EXISTS hero_stat3_label  TEXT DEFAULT 'LIVRAISON',
      ADD COLUMN IF NOT EXISTS hero_cta1_label   TEXT DEFAULT 'DÉCOUVRIR',
      ADD COLUMN IF NOT EXISTS hero_cta2_label   TEXT DEFAULT 'EXPLORER LA COLLECTION',
      ADD COLUMN IF NOT EXISTS hero_image_url    TEXT,
      ADD COLUMN IF NOT EXISTS hero_image_badge  TEXT DEFAULT 'COLLECTION EXCLUSIVE 2026',
      ADD COLUMN IF NOT EXISTS updated_at        TIMESTAMPTZ DEFAULT now();
  `);
  await sql.unsafe(`INSERT INTO homepage_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;`);
  schemaReady = true;
}

export type SiteTheme = 'default' | 'winter';
export interface StorefrontState { theme: SiteTheme; campaign: LiveCampaign | null }
let stateCache: { value: StorefrontState; at: number } | null = null;

/**
 * Site-wide storefront state for the root layout: the theme (data-season on <html>) and the live
 * campaign (announcement bar, featured pack). One query, read at request time (connection()),
 * never frozen into a page prerendered at build. Cached 5 s per server process; the admin
 * routes clear it when they run in the same module instance (otherwise ≤ 5 s delay).
 * Any error falls back to the default theme without a campaign.
 */
export async function getStorefrontState(): Promise<StorefrontState> {
  await connection();
  if (stateCache && Date.now() - stateCache.at < 5_000) return stateCache.value;
  let value: StorefrontState = { theme: 'default', campaign: null };
  try {
    const [row] = await sql`
      SELECT to_jsonb(h)->>'active_theme' AS theme, to_jsonb(h)->'campaign' AS campaign
      FROM homepage_settings h WHERE id = 1`;
    const settings = readCampaign(row?.campaign);
    let categoryExists = false;
    if (settings.pack.enabled && settings.pack.categoryId) {
      const found = await sql`SELECT 1 FROM categories WHERE id::text = ${settings.pack.categoryId} LIMIT 1`;
      categoryExists = found.length > 0;
    }
    value = { theme: row?.theme === 'winter' ? 'winter' : 'default', campaign: liveCampaign(settings, categoryExists) };
  } catch { /* table or column missing: defaults */ }
  stateCache = { value, at: Date.now() };
  return value;
}
export const getActiveTheme = async (): Promise<SiteTheme> => (await getStorefrontState()).theme;
export const invalidateThemeCache = () => { stateCache = null; };
export async function getHomepageSettings() {
  await ensureHomepageSchema();
  const rows = await sql.unsafe(`SELECT * FROM homepage_settings WHERE id = 1`);
  return rows[0] ?? {};
}
