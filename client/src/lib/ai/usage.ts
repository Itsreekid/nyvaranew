/**
 * Usage accounting + local request limits (free-tier quota protection) for the
 * AI SALES AGENT ONLY. Every Sales Agent provider call (key AI_SALES_GEMINI_API_KEY)
 * is recorded in ai_usage (tokens, latency, status, error kind, cost estimate).
 * The existing product image analysis (GEMINI_API_KEY, /api/analyze-glasses) is a
 * separate integration: it is not counted here, does not consume these limits and is
 * not blocked by them.
 * Limits are checked BEFORE calling. When they are exceeded, or the provider reported
 * quota exhaustion or an invalid key, the engine answers with local intelligence.
 */
import { sql } from '@/lib/db';
import type { AiSettings } from './settings';
import type { TokenUsage } from './provider/types';

export interface UsageRecord {
  source: 'lab' | 'eval' | 'channel';
  conversationId?: string | null;
  purpose: 'reply' | 'understand' | 'vision_extract' | 'vision_compare' | 'models';
  provider: string;
  model: string;
  usage?: TokenUsage;
  latencyMs?: number;
  status: 'ok' | 'error' | 'quota' | 'limited';
  errorKind?: string | null;
}

export const estimateCostMicros = (usage: TokenUsage | undefined, pricing: AiSettings['pricing']) =>
  usage ? Math.round(usage.inputTokens * pricing.inputPerMillion + usage.outputTokens * pricing.outputPerMillion) : 0;

export async function recordUsage(rec: UsageRecord, settings: AiSettings): Promise<void> {
  try {
    await sql`
      INSERT INTO ai_usage (source, conversation_id, purpose, provider, model, input_tokens, output_tokens, total_tokens,
                            cached_tokens, latency_ms, status, error_kind, estimated_cost_micros)
      VALUES (${rec.source}, ${rec.conversationId ?? null}, ${rec.purpose}, ${rec.provider}, ${rec.model},
              ${rec.usage?.inputTokens ?? 0}, ${rec.usage?.outputTokens ?? 0}, ${rec.usage?.totalTokens ?? 0},
              ${rec.usage?.cachedTokens ?? 0}, ${rec.latencyMs ?? null}, ${rec.status}, ${rec.errorKind ?? null},
              ${estimateCostMicros(rec.usage, settings.pricing)})`;
  } catch (error) {
    console.warn('[ai-usage] not recorded:', (error as Error).message);
  }
}

export interface QuotaState { minute: number; day: number; allowed: boolean; reason: string | null; quotaBlockedUntil: string | null }

/** Counts real provider attempts (ok/error/quota) in the last minute and the current UTC day. */
export async function quotaState(settings: AiSettings): Promise<QuotaState> {
  try {
    const [row] = await sql<{ minute: number; day: number; blocked_until: Date | null; auth_blocked_until: Date | null }[]>`
      SELECT
        count(*) FILTER (WHERE created_at > now() - interval '60 seconds' AND status <> 'limited')::int AS minute,
        count(*) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AND status <> 'limited')::int AS day,
        max(created_at) FILTER (WHERE status = 'quota' AND created_at > now() - interval '10 minutes') + interval '10 minutes' AS blocked_until,
        max(created_at) FILTER (WHERE error_kind = 'auth' AND created_at > now() - interval '10 minutes') + interval '10 minutes' AS auth_blocked_until
      FROM ai_usage WHERE purpose <> 'models'`;
    // An invalid/revoked key is not retried on every message: local intelligence for 10 minutes.
    const authBlocked = row.auth_blocked_until && row.auth_blocked_until > new Date();
    const quotaBlocked = (row.blocked_until && row.blocked_until > new Date()) || authBlocked;
    const blockedUntil = authBlocked ? row.auth_blocked_until : row.blocked_until;
    const reason = authBlocked ? 'provider_key_rejected' : quotaBlocked ? 'provider_quota_exhausted'
      : row.minute >= settings.limits.requestsPerMinute ? 'local_limit_per_minute'
      : row.day >= settings.limits.requestsPerDay ? 'local_limit_per_day' : null;
    return { minute: row.minute, day: row.day, allowed: !reason, reason, quotaBlockedUntil: quotaBlocked && blockedUntil ? blockedUntil.toISOString() : null };
  } catch {
    return { minute: 0, day: 0, allowed: true, reason: null, quotaBlockedUntil: null };
  }
}

export async function usageSummary(settings: AiSettings) {
  const [totals] = await sql`
    SELECT
      count(*) FILTER (WHERE created_at >= date_trunc('day', now()))::int AS calls_today,
      coalesce(sum(total_tokens) FILTER (WHERE created_at >= date_trunc('day', now())), 0)::int AS tokens_today,
      coalesce(sum(estimated_cost_micros) FILTER (WHERE created_at >= date_trunc('month', now())), 0)::bigint AS est_cost_month_micros,
      count(*) FILTER (WHERE created_at >= date_trunc('month', now()))::int AS calls_month,
      count(*) FILTER (WHERE status = 'quota' AND created_at >= date_trunc('day', now()))::int AS quota_errors_today,
      count(*) FILTER (WHERE status = 'error' AND created_at >= date_trunc('day', now()))::int AS errors_today,
      count(*) FILTER (WHERE status = 'limited' AND created_at >= date_trunc('day', now()))::int AS limited_today,
      round(avg(latency_ms) FILTER (WHERE status = 'ok' AND created_at >= now() - interval '7 days'))::int AS avg_latency_ms_7d
    FROM ai_usage`;
  const byPurpose = await sql`
    SELECT purpose, count(*)::int AS calls, coalesce(sum(input_tokens),0)::int AS input_tokens, coalesce(sum(output_tokens),0)::int AS output_tokens
    FROM ai_usage WHERE created_at >= date_trunc('month', now()) GROUP BY purpose ORDER BY purpose`;
  const recentErrors = await sql`
    SELECT created_at, purpose, model, status, error_kind FROM ai_usage
    WHERE status IN ('error','quota') ORDER BY created_at DESC LIMIT 15`;
  return { totals, byPurpose, recentErrors, quota: await quotaState(settings), limits: settings.limits, pricing: settings.pricing };
}
