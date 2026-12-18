/**
 * Provider registry for the AI Sales Agent. The engine asks for a provider by id from settings.
 * To add a provider later: implement AiProvider in ./<name>.ts and register it here with its
 * own dedicated credential variable.
 *
 * Credentials are DEDICATED to the Sales Agent. The Gemini key used by the existing product
 * image analysis (GEMINI_API_KEY, lib/gemini-image.ts) is never read here, and there is no
 * fallback to it: a missing, invalid or exhausted Sales Agent key means local intelligence only.
 */
import { createGeminiProvider } from './gemini';
import { ProviderError, type AiProvider } from './types';

/** Environment variable holding each provider's Sales Agent credential. */
export const SALES_KEY_ENV: Record<string, string> = {
  gemini: 'AI_SALES_GEMINI_API_KEY',
};

const salesKey = (id: string) => {
  const name = SALES_KEY_ENV[id];
  const value = name ? process.env[name] : undefined;
  return value && value.trim() ? value.trim() : '';
};

const factories: Record<string, () => AiProvider> = {
  gemini: () => createGeminiProvider({ apiKey: salesKey('gemini'), baseUrl: process.env.AI_SALES_GEMINI_API_BASE_URL || undefined }),
};

export const SUPPORTED_PROVIDERS = Object.keys(factories);

/** True when the provider's dedicated Sales Agent key is set (never returns or logs the value). */
export const isProviderConfigured = (id: string) => Boolean(factories[id] && salesKey(id));

export function getProvider(id: string): AiProvider {
  const factory = factories[id];
  if (!factory) throw new ProviderError('not_configured', `Unknown AI provider "${id}"`);
  return factory();
}

export * from './types';
