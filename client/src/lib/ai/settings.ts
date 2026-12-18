/**
 * AI settings stored in ai_settings (migration 020). Missing table or keys fall
 * back to the defaults, so the engine works on a fresh database.
 */
import { sql } from '@/lib/db';
import { DEFAULT_INSTRUCTIONS } from './prompt';

/**
 * Processing modes (admin-configurable):
 *  - local:    local intelligence only, never calls the AI provider ($0, instant).
 *  - hybrid:   economical. Local intelligence answers simple, well-understood turns
 *              (price, colors, stock, delivery, payment, greetings…). The AI is called only
 *              when the local understanding is uncertain, for open-ended sales turns
 *              (objections, cheaper/other models, several products) and for images the
 *              local matcher cannot identify confidently.
 *  - enhanced: the AI rewrites every reply naturally (plus the hybrid cases). Most natural, most calls.
 * In every mode, facts come from the database and replies are validated before sending.
 */
export type ProcessingMode = 'local' | 'hybrid' | 'enhanced';
export const PROCESSING_MODES: ProcessingMode[] = ['local', 'hybrid', 'enhanced'];

export interface AssistantSettings {
  mode: ProcessingMode;
  provider: string;
  model: string;
  visionModel: string;
  temperature: number;
  maxOutputTokens: number;
  reasoning: 'default' | 'off' | 'low';
  useJsonSchema: boolean;
  instructions: string;
  recentMessages: number;
  /** Derived from `mode` (false when mode = local). Kept for the call layer's master switch. */
  llmEnabled: boolean;
  visionLlmEnabled: boolean; // false = local image matching only (even in hybrid/enhanced)
  /** Human-like delivery: wait this long (seconds) before the first message, with 'typing…'. 0 = instant. */
  replyDelayMinSec: number;
  replyDelayMaxSec: number;
  /** Master switch: the AI answers customers on Messenger/Instagram. Off = messages are only saved. */
  autoReply: boolean;
}
export interface LimitSettings {
  requestsPerMinute: number;
  requestsPerDay: number;
  maxCallsPerTurn: number;
  maxImageBytes: number;
  maxImageSide: number;
  requestTimeoutMs: number;
  retries: number;           // bounded retries on transient errors (never on quota)
}
export interface VisionSettings {
  confidentDistance: number; // structural mismatch ratio (0–1) ≤ → confident local match
  plausibleDistance: number; // ≤ → plausible candidate
  minMargin: number;         // distance gap between the best product and the next different product
  confident: number;         // final confidence threshold for "confident"
  plausible: number;
}
export interface PricingSettings { label: string; inputPerMillion: number; outputPerMillion: number }
/** Orders taken in conversations: off | draft (the team validates each one, default) | create (real order at once). */
export interface OrderSettings { mode: 'off' | 'draft' | 'create' }

export interface AiSettings {
  assistant: AssistantSettings;
  limits: LimitSettings;
  vision: VisionSettings;
  pricing: PricingSettings;
  orders: OrderSettings;
}

export const DEFAULT_SETTINGS: AiSettings = {
  assistant: {
    mode: 'hybrid',
    provider: process.env.AI_SALES_PROVIDER || 'gemini',
    model: process.env.AI_SALES_MODEL || 'gemini-3.5-flash-lite',
    visionModel: process.env.AI_SALES_VISION_MODEL || process.env.AI_SALES_MODEL || 'gemini-3.5-flash-lite',
    temperature: 0.5,
    maxOutputTokens: 400,
    reasoning: 'default',
    useJsonSchema: true,
    instructions: DEFAULT_INSTRUCTIONS,
    recentMessages: 8,
    llmEnabled: true,
    visionLlmEnabled: true,
    replyDelayMinSec: 10,
    replyDelayMaxSec: 20,
    autoReply: true,
  },
  limits: {
    requestsPerMinute: 10,
    requestsPerDay: 400,
    maxCallsPerTurn: 3,
    maxImageBytes: 8 * 1024 * 1024,
    maxImageSide: 1280,
    requestTimeoutMs: 30_000,
    retries: 1,
  },
  // Effective distance = shape mismatch + 0.6 × color difference. Calibrated on the public catalog eval (docs/ai/evals).
  vision: { confidentDistance: 0.24, plausibleDistance: 0.42, minMargin: 0.05, confident: 0.85, plausible: 0.5 },
  // Estimate only (free tier costs $0). Paid-tier list price, for "what would this cost" figures.
  pricing: { label: 'Estimation tarif payant Gemini 3.5 Flash-Lite', inputPerMillion: 0.30, outputPerMillion: 2.50 },
  orders: { mode: 'draft' },
};

const clamp = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const str = (v: unknown, max: number, fallback: string) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : fallback);

/** Validate and normalize an untrusted settings patch (admin PUT). */
export function sanitizeSettings(input: unknown, base: AiSettings = DEFAULT_SETTINGS): AiSettings {
  const i = (input ?? {}) as Partial<Record<keyof AiSettings, Record<string, unknown>>>;
  const a = i.assistant ?? {}, l = i.limits ?? {}, v = i.vision ?? {}, p = i.pricing ?? {}, o = i.orders ?? {};
  const modelId = (x: unknown, fb: string) => (typeof x === 'string' && /^[A-Za-z0-9._\-/:]{2,80}$/.test(x) ? x : fb);
  // Mode: explicit value, else the legacy switch (llmEnabled=false meant "local only").
  const mode: ProcessingMode = PROCESSING_MODES.includes(a.mode as ProcessingMode) ? a.mode as ProcessingMode
    : a.llmEnabled === false ? 'local' : base.assistant.mode;
  return {
    assistant: {
      mode,
      provider: typeof a.provider === 'string' && /^[a-z0-9-]{2,30}$/.test(a.provider) ? a.provider : base.assistant.provider,
      model: modelId(a.model, base.assistant.model),
      visionModel: modelId(a.visionModel, base.assistant.visionModel),
      temperature: clamp(a.temperature, 0, 1.5, base.assistant.temperature),
      maxOutputTokens: Math.round(clamp(a.maxOutputTokens, 64, 2048, base.assistant.maxOutputTokens)),
      reasoning: (['default', 'off', 'low'] as const).includes(a.reasoning as 'default') ? a.reasoning as AssistantSettings['reasoning'] : base.assistant.reasoning,
      useJsonSchema: typeof a.useJsonSchema === 'boolean' ? a.useJsonSchema : base.assistant.useJsonSchema,
      instructions: str(a.instructions, 6000, base.assistant.instructions),
      recentMessages: Math.round(clamp(a.recentMessages, 2, 20, base.assistant.recentMessages)),
      llmEnabled: mode !== 'local',
      autoReply: typeof a.autoReply === 'boolean' ? a.autoReply : (base.assistant.autoReply ?? true),
      replyDelayMinSec: Math.round(clamp(a.replyDelayMinSec, 0, 60, base.assistant.replyDelayMinSec ?? 10)),
      replyDelayMaxSec: Math.round(clamp(Math.max(Number(a.replyDelayMaxSec ?? base.assistant.replyDelayMaxSec ?? 20), Number(a.replyDelayMinSec ?? base.assistant.replyDelayMinSec ?? 10)), 0, 90, base.assistant.replyDelayMaxSec ?? 20)),
      visionLlmEnabled: typeof a.visionLlmEnabled === 'boolean' ? a.visionLlmEnabled : base.assistant.visionLlmEnabled,
    },
    limits: {
      requestsPerMinute: Math.round(clamp(l.requestsPerMinute, 1, 120, base.limits.requestsPerMinute)),
      requestsPerDay: Math.round(clamp(l.requestsPerDay, 1, 20000, base.limits.requestsPerDay)),
      maxCallsPerTurn: Math.round(clamp(l.maxCallsPerTurn, 0, 4, base.limits.maxCallsPerTurn)),
      maxImageBytes: Math.round(clamp(l.maxImageBytes, 100_000, 15 * 1024 * 1024, base.limits.maxImageBytes)),
      maxImageSide: Math.round(clamp(l.maxImageSide, 512, 2048, base.limits.maxImageSide)),
      requestTimeoutMs: Math.round(clamp(l.requestTimeoutMs, 3000, 90_000, base.limits.requestTimeoutMs)),
      retries: Math.round(clamp(l.retries, 0, 2, base.limits.retries)),
    },
    vision: {
      confidentDistance: clamp(v.confidentDistance, 0.02, 0.6, base.vision.confidentDistance),
      plausibleDistance: clamp(v.plausibleDistance, 0.05, 0.8, base.vision.plausibleDistance),
      minMargin: clamp(v.minMargin, 0, 0.5, base.vision.minMargin),
      confident: clamp(v.confident, 0.5, 0.99, base.vision.confident),
      plausible: clamp(v.plausible, 0.2, 0.9, base.vision.plausible),
    },
    pricing: {
      label: str(p.label, 120, base.pricing.label),
      inputPerMillion: clamp(p.inputPerMillion, 0, 100, base.pricing.inputPerMillion),
      outputPerMillion: clamp(p.outputPerMillion, 0, 500, base.pricing.outputPerMillion),
    },
    orders: { mode: (['off', 'draft', 'create'] as const).includes(o.mode as 'off') ? o.mode as OrderSettings['mode'] : (base.orders?.mode ?? 'draft') },
  };
}

export async function loadSettings(): Promise<AiSettings> {
  try {
    const rows = await sql<{ key: string; value: unknown }[]>`SELECT key, value FROM ai_settings WHERE key IN ('assistant','limits','vision','pricing','orders')`;
    const merged: Record<string, unknown> = {};
    for (const row of rows) merged[row.key] = { ...(DEFAULT_SETTINGS as unknown as Record<string, object>)[row.key], ...(row.value as object) };
    return sanitizeSettings(merged, DEFAULT_SETTINGS);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(next: AiSettings, adminUserId: string | null): Promise<void> {
  await sql.begin(async tx => {
    for (const key of ['assistant', 'limits', 'vision', 'pricing', 'orders'] as const) {
      await tx`
        INSERT INTO ai_settings (key, value, updated_by, updated_at) VALUES (${key}, ${tx.json(next[key] as never)}, ${adminUserId}, now())
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now(), version = ai_settings.version + 1`;
    }
  });
}
