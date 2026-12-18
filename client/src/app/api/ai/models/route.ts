import { NextResponse } from 'next/server';
import { ADMIN_ONLY, authorize, privateJson } from '@/lib/auth';
import { getProvider, ProviderError } from '@/lib/ai/provider';
import { loadSettings } from '@/lib/ai/settings';

export const dynamic = 'force-dynamic';

/** GET: admin only. Models available to the configured API key (for the model picker). */
export async function GET() {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const settings = await loadSettings();
    const provider = getProvider(settings.assistant.provider);
    const models = provider.listModels ? await provider.listModels() : [];
    return privateJson({ data: models });
  } catch (err) {
    const e = err as ProviderError;
    return NextResponse.json({ error: e.kind === 'not_configured' ? 'Clé dédiée à l’assistant non configurée (AI_SALES_GEMINI_API_KEY).' : `Liste des modèles indisponible (${e.kind ?? 'erreur'}).` },
      { status: e.kind === 'not_configured' ? 503 : 502, headers: { 'Cache-Control': 'private, no-store' } });
  }
}
