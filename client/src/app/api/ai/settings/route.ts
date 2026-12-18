import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_ONLY, authorize, privateJson, serverError } from '@/lib/auth';
import { loadSettings, sanitizeSettings, saveSettings, DEFAULT_SETTINGS } from '@/lib/ai/settings';
import { isProviderConfigured, SALES_KEY_ENV, SUPPORTED_PROVIDERS } from '@/lib/ai/provider';

export const dynamic = 'force-dynamic';

/** GET: admin only. AI configuration (never includes API keys). */
export async function GET() {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    // Only booleans and variable NAMES are returned: key values never reach the browser.
    return privateJson({ data: await loadSettings(), defaults: DEFAULT_SETTINGS, providers: SUPPORTED_PROVIDERS,
      providerConfigured: Object.fromEntries(SUPPORTED_PROVIDERS.map(id => [id, isProviderConfigured(id)])),
      keyVariables: SALES_KEY_ENV });
  } catch (err) { return serverError('GET /api/ai/settings', err); }
}

/** PUT: admin only. Validated settings update. */
export async function PUT(request: NextRequest) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 });
    const current = await loadSettings();
    const next = sanitizeSettings({ ...current, ...body, assistant: { ...current.assistant, ...(body.assistant ?? {}) },
      limits: { ...current.limits, ...(body.limits ?? {}) }, vision: { ...current.vision, ...(body.vision ?? {}) },
      pricing: { ...current.pricing, ...(body.pricing ?? {}) }, orders: { ...current.orders, ...(body.orders ?? {}) } }, current);
    if (!SUPPORTED_PROVIDERS.includes(next.assistant.provider)) return NextResponse.json({ error: 'Fournisseur non supporté.' }, { status: 400 });
    await saveSettings(next, auth.session.userId);
    return privateJson({ data: next });
  } catch (err) { return serverError('PUT /api/ai/settings', err, 'Enregistrement impossible (migration 020 appliquée ?).'); }
}
