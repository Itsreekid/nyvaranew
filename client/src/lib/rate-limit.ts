/**
 * PostgreSQL fixed-window rate limiter (table rate_limit_hits, migration 011).
 * One upsert per check. Keys are salted hashes (no raw IPs/phones stored).
 * Fails OPEN on database errors (e.g. migration not yet applied) so that a
 * limiter problem can never take the checkout down. The error is logged.
 */
import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { hashIdentifier } from '@/lib/auth/session-core';
import { clientIpFrom } from '@/lib/auth/client-ip';

export interface RateRule { name: string; limit: number; windowSeconds: number }

function envLimit(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

/** Defaults can be tuned per environment without a deploy of new code. */
export const RULES = {
  checkoutIp10m:   () => ({ name: 'checkout:ip:10m',   limit: envLimit('RATE_LIMIT_CHECKOUT_IP_10M', 5),    windowSeconds: 600 }),
  checkoutIpDay:   () => ({ name: 'checkout:ip:day',   limit: envLimit('RATE_LIMIT_CHECKOUT_IP_DAY', 20),   windowSeconds: 86400 }),
  checkoutPhone10m:() => ({ name: 'checkout:phone:10m',limit: envLimit('RATE_LIMIT_CHECKOUT_PHONE_10M', 3), windowSeconds: 600 }),
  metaEvents:      () => ({ name: 'meta-events:ip',    limit: envLimit('RATE_LIMIT_META_EVENTS_MIN', 120),  windowSeconds: 60 }),
  publicWrite:     () => ({ name: 'public-write:ip',   limit: envLimit('RATE_LIMIT_PUBLIC_WRITE_MIN', 120), windowSeconds: 60 }),
  cartCheck:       () => ({ name: 'cart-check:ip',     limit: envLimit('RATE_LIMIT_CART_CHECK_MIN', 300),   windowSeconds: 60 }),
} satisfies Record<string, () => RateRule>;

export interface RateResult { allowed: boolean; hits: number; retryAfterSeconds: number }

export async function hitRateLimit(rule: RateRule, key: string): Promise<RateResult> {
  const bucket = `${rule.name}:${hashIdentifier(`${rule.name}:${key}`).toString('base64url')}`;
  try {
    const [row] = await sql<{ hits: number; retry_after: number }[]>`
      INSERT INTO rate_limit_hits (bucket, window_start, hits)
      VALUES (${bucket}, to_timestamp(floor(extract(epoch FROM now()) / ${rule.windowSeconds}::int) * ${rule.windowSeconds}::int), 1)
      ON CONFLICT (bucket, window_start) DO UPDATE SET hits = rate_limit_hits.hits + 1
      RETURNING hits,
        ceil(${rule.windowSeconds}::int - (extract(epoch FROM now()) - extract(epoch FROM window_start)))::int AS retry_after`;
    if (Math.random() < 0.01) {
      await sql`DELETE FROM rate_limit_hits WHERE window_start < now() - interval '2 days'`;
    }
    return { allowed: row.hits <= rule.limit, hits: row.hits, retryAfterSeconds: Math.max(1, row.retry_after) };
  } catch (error) {
    console.warn('[rate-limit] check skipped (fail-open):', (error as Error).message);
    return { allowed: true, hits: 0, retryAfterSeconds: 0 };
  }
}

/** Check several (rule, key) pairs. Returns the first blocking result, or null. */
export async function checkRateLimits(checks: [RateRule, string | null | undefined][]): Promise<RateResult | null> {
  for (const [rule, key] of checks) {
    if (!key) continue;
    const result = await hitRateLimit(rule, key);
    if (!result.allowed) return result;
  }
  return null;
}

export function tooManyRequests(result: RateResult, message = 'Trop de requêtes. Réessayez dans quelques minutes.') {
  return NextResponse.json({ error: message }, {
    status: 429,
    headers: { 'Retry-After': String(result.retryAfterSeconds), 'Cache-Control': 'private, no-store' },
  });
}

export const requestIp = (request: Request) => clientIpFrom(request.headers) ?? 'unknown';
