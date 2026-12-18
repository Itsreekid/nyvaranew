/**
 * Every provider call goes through here: local quota/limits, per-turn call
 * budget, bounded retries (never on quota exhaustion), usage recording and a
 * structured-output fallback. Nothing provider-specific is decided here.
 */
import { getProvider, isProviderConfigured, ProviderError, type GenerateRequest, type GenerateResult } from './provider';import type { AiSettings } from './settings';
import { quotaState, recordUsage, type UsageRecord } from './usage';

export interface CallContext {
  settings: AiSettings;
  budget: { remaining: number };
  conversationId: string | null;
  source: UsageRecord['source'];
  log: CallLog[];
}

export interface CallLog {
  purpose: UsageRecord['purpose'];
  model: string;
  status: 'ok' | 'error' | 'quota' | 'limited' | 'skipped';
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  error?: string;
}

export type CallOutcome =
  | { ok: true; result: GenerateResult }
  | { ok: false; reason: string; error?: ProviderError };

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export async function callModel(ctx: CallContext, purpose: UsageRecord['purpose'], request: Omit<GenerateRequest, 'timeoutMs'>): Promise<CallOutcome> {
  const { settings } = ctx;
  const providerId = settings.assistant.provider;
  const base = { source: ctx.source, conversationId: ctx.conversationId, purpose, provider: providerId, model: request.model };
  if (!settings.assistant.llmEnabled || settings.assistant.mode === 'local') return skip(ctx, purpose, request.model, 'mode_local');
  if (ctx.budget.remaining <= 0) return skip(ctx, purpose, request.model, 'turn_call_limit');
  // No dedicated Sales Agent key: nothing is sent and nothing is counted (never falls back to another key).
  if (!isProviderConfigured(providerId)) return skip(ctx, purpose, request.model, 'not_configured');
  const quota = await quotaState(settings);
  if (!quota.allowed) {
    await recordUsage({ ...base, status: 'limited', errorKind: quota.reason }, settings);
    ctx.log.push({ purpose, model: request.model, status: 'limited', latencyMs: 0, inputTokens: 0, outputTokens: 0, error: quota.reason ?? undefined });
    return { ok: false, reason: quota.reason ?? 'limited' };
  }

  let provider;
  try { provider = getProvider(providerId); } catch (e) { return { ok: false, reason: 'provider_unavailable', error: e as ProviderError }; }

  let attempt = 0;
  // Customer texts are redacted by the engine before they are put in `turns` (see ./privacy).
  let current = request;
  for (;;) {
    ctx.budget.remaining--;
    const started = Date.now();
    try {
      const result = await provider.generate({ ...current, timeoutMs: settings.limits.requestTimeoutMs });
      await recordUsage({ ...base, usage: result.usage, latencyMs: result.latencyMs, status: 'ok' }, settings);
      ctx.log.push({ purpose, model: request.model, status: 'ok', latencyMs: result.latencyMs, inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens });
      return { ok: true, result };
    } catch (err) {
      const error = err instanceof ProviderError ? err : new ProviderError('network', (err as Error).message);
      const partial = (err as { partial?: GenerateResult }).partial;
      const status = error.kind === 'quota' ? 'quota' : 'error';
      await recordUsage({ ...base, usage: partial?.usage, latencyMs: Date.now() - started, status, errorKind: error.kind }, settings);
      ctx.log.push({ purpose, model: request.model, status, latencyMs: Date.now() - started,
        inputTokens: partial?.usage.inputTokens ?? 0, outputTokens: partial?.usage.outputTokens ?? 0, error: `${error.kind}: ${error.message.slice(0, 160)}` });

      // Structured output not supported by this model/version → retry once without the schema.
      if (error.kind === 'bad_request' && current.json?.schema && ctx.budget.remaining > 0) {
        current = { ...current, json: {} };
        continue;
      }
      const canRetry = error.retryable && attempt < settings.limits.retries && ctx.budget.remaining > 0
        && (error.kind !== 'rate_limit' || (error.retryAfterSeconds ?? 2) <= 5);
      if (!canRetry) return { ok: false, reason: error.kind, error };
      attempt++;
      await sleep(Math.min(5000, (error.retryAfterSeconds ?? 0) * 1000 || 600 * 2 ** attempt));
    }
  }
}

function skip(ctx: CallContext, purpose: UsageRecord['purpose'], model: string, reason: string): CallOutcome {
  ctx.log.push({ purpose, model, status: 'skipped', latencyMs: 0, inputTokens: 0, outputTokens: 0, error: reason });
  return { ok: false, reason };
}
