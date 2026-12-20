import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { ensureHomepageSchema, getHomepageSettings, invalidateThemeCache } from '@/lib/homepage-settings';
import { ADMIN_ONLY, authorize, serverError } from '@/lib/auth';
import { readCampaign } from '@/lib/campaign';

export const dynamic = 'force-dynamic';

/** GET: public homepage copy. */
export async function GET() {
  try {
    const settings = await getHomepageSettings();
    return NextResponse.json(settings);
  } catch (err: any) {
    return serverError('GET /api/homepage-settings', err);
  }
}

// Keep theme and campaign changes independent of the hero editor, including stale open forms.
export async function PATCH(request: Request) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => null);
  if (body && typeof body === 'object' && 'campaign' in body) return saveCampaign(body);
  const theme = body?.active_theme;
  if ((theme !== 'default' && theme !== 'winter') || Object.keys(body).length !== 1) {
    return NextResponse.json({ error: 'Thème invalide.' }, { status: 400 });
  }
  try {
    await ensureHomepageSchema();
    const [saved] = await sql`
      UPDATE homepage_settings SET active_theme = ${theme}, updated_at = now()
      WHERE id = 1 RETURNING active_theme`;
    invalidateThemeCache();
    return NextResponse.json(saved);
  } catch (error) {
    return serverError('PATCH /api/homepage-settings', error);
  }
}

/** Campaign (announcement bar + featured pack): validated and stored as one JSON value. */
async function saveCampaign(body: Record<string, unknown>) {
  if (Object.keys(body).length !== 1 || !body.campaign || typeof body.campaign !== 'object') {
    return NextResponse.json({ error: 'Campagne invalide.' }, { status: 400 });
  }
  const campaign = { ...readCampaign(body.campaign), updatedAt: new Date().toISOString() };
  try {
    await ensureHomepageSchema();
    if (campaign.pack.categoryId) {
      const [category] = await sql`SELECT 1 FROM categories WHERE id::text = ${campaign.pack.categoryId} LIMIT 1`;
      if (!category) return NextResponse.json({ error: 'Catégorie du pack introuvable.' }, { status: 400 });
    }
    const [saved] = await sql`
      UPDATE homepage_settings SET campaign = ${sql.json(campaign as any)}, updated_at = now()
      WHERE id = 1 RETURNING campaign`;
    invalidateThemeCache();
    return NextResponse.json(saved);
  } catch (error) {
    return serverError('PATCH /api/homepage-settings (campaign)', error);
  }
}

/** PUT: admin only. */
export async function PUT(request: Request) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const body = await request.json();
    const {
      hero_badge,
      hero_title,
      hero_subtitle,
      hero_stat1_value,
      hero_stat1_label,
      hero_stat2_value,
      hero_stat2_label,
      hero_stat3_value,
      hero_stat3_label,
      hero_cta1_label,
      hero_cta2_label,
      hero_image_url,
      hero_image_badge,
    } = body;

    const rows = await sql.unsafe(`
      UPDATE homepage_settings
      SET 
        hero_badge = $1,
        hero_title = $2,
        hero_subtitle = $3,
        hero_stat1_value = $4,
        hero_stat1_label = $5,
        hero_stat2_value = $6,
        hero_stat2_label = $7,
        hero_stat3_value = $8,
        hero_stat3_label = $9,
        hero_cta1_label = $10,
        hero_cta2_label = $11,
        hero_image_url = $12,
        hero_image_badge = $13,
        updated_at = now()
      WHERE id = 1
      RETURNING *
    `, [
      hero_badge,
      hero_title,
      hero_subtitle,
      hero_stat1_value,
      hero_stat1_label,
      hero_stat2_value,
      hero_stat2_label,
      hero_stat3_value,
      hero_stat3_label,
      hero_cta1_label,
      hero_cta2_label,
      hero_image_url,
      hero_image_badge,
    ]);

    return NextResponse.json(rows[0]);
  } catch (err: any) {
    console.error('[API /homepage-settings PUT] Error:', err.message);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
