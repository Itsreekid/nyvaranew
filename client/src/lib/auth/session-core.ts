/**
 * Server-side admin sessions (framework-independent core).
 *
 * The browser only ever holds a random 256-bit token. The database stores its
 * SHA-256 hash, so a database leak does not yield usable cookies. The role is
 * always re-read from admin_users, so a cookie can never grant a role by itself.
 *
 * Server-side only. Never import from a 'use client' module.
 */
import crypto from 'node:crypto';
import { sql } from '@/lib/db';

export const SESSION_COOKIE = 'nyvara_admin_sid';
/** Pre-S0 cookie that stored the plain role. It is ignored and deleted on sight. */
export const LEGACY_SESSION_COOKIE = 'nyvara_admin_session';

export const STAFF_ROLES = ['admin', 'employee'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export interface StaffSession {
  sessionId: string;
  userId: string;
  role: StaffRole;
  username: string;
  fullName: string | null;
}

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/; // 32 random bytes, base64url, no padding

function hoursFromEnv(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** Absolute lifetime of a session (matches the previous 7-day cookie). */
export const sessionTtlHours = () => hoursFromEnv('ADMIN_SESSION_TTL_HOURS', 24 * 7);
/** A session unused for this long is rejected even before it expires. */
export const sessionIdleHours = () => hoursFromEnv('ADMIN_SESSION_IDLE_HOURS', 24);

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === 'string' && (STAFF_ROLES as readonly string[]).includes(value);
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): Buffer {
  return crypto.createHash('sha256').update(token, 'utf8').digest();
}

export function isWellFormedToken(token: unknown): token is string {
  return typeof token === 'string' && TOKEN_PATTERN.test(token);
}

/** Hash an identifier (IP, username) so throttling rows carry no raw personal data. */
export function hashIdentifier(value: string): Buffer {
  const pepper = process.env.ADMIN_AUTH_PEPPER ?? '';
  return crypto.createHash('sha256').update(`${pepper}:${value}`, 'utf8').digest();
}

export async function createSession(
  userId: string,
  role: StaffRole,
  meta: { ip?: string | null; userAgent?: string | null } = {},
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + sessionTtlHours() * 3600_000);
  await sql`
    INSERT INTO admin_sessions (token_hash, admin_user_id, role, expires_at, ip_hash, user_agent)
    VALUES (${hashSessionToken(token)}, ${userId}::uuid, ${role}, ${expiresAt},
            ${meta.ip ? hashIdentifier(meta.ip) : null}, ${meta.userAgent?.slice(0, 300) ?? null})`;
  return { token, expiresAt };
}

/**
 * Resolve a raw cookie token to a live session, or null.
 * It fails closed on any malformed token, expired/idle/revoked session, deleted
 * user or unknown role, and also on database errors.
 */
export async function getSessionByToken(token: unknown): Promise<StaffSession | null> {
  if (!isWellFormedToken(token)) return null;
  try {
    const idleHours = sessionIdleHours();
    const rows = await sql<{
      id: string; admin_user_id: string; role: string; username: string; full_name: string | null; stale: boolean;
    }[]>`
      SELECT s.id, s.admin_user_id, u.role, u.username, u.full_name,
             s.last_seen_at < now() - interval '5 minutes' AS stale
      FROM admin_sessions s
      JOIN admin_users u ON u.id = s.admin_user_id
      WHERE s.token_hash = ${hashSessionToken(token)}
        AND s.revoked_at IS NULL
        AND s.expires_at > now()
        AND s.last_seen_at > now() - make_interval(secs => ${idleHours * 3600})
      LIMIT 1`;
    const row = rows[0];
    if (!row || !isStaffRole(row.role)) return null;
    if (row.stale) {
      // Throttled sliding activity marker for the idle timeout.
      await sql`UPDATE admin_sessions SET last_seen_at = now() WHERE id = ${row.id}::uuid`;
    }
    return { sessionId: row.id, userId: row.admin_user_id, role: row.role, username: row.username, fullName: row.full_name };
  } catch (error) {
    console.error('[auth] Session lookup failed:', (error as Error).message);
    return null;
  }
}

export async function revokeSessionByToken(token: unknown): Promise<void> {
  if (!isWellFormedToken(token)) return;
  await sql`UPDATE admin_sessions SET revoked_at = now()
            WHERE token_hash = ${hashSessionToken(token)} AND revoked_at IS NULL`;
}

export async function revokeAllSessionsForUser(userId: string): Promise<void> {
  await sql`UPDATE admin_sessions SET revoked_at = now()
            WHERE admin_user_id = ${userId}::uuid AND revoked_at IS NULL`;
}

/** Cookie attributes shared by login and logout. */
export function sessionCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path: '/',
    maxAge: maxAgeSeconds,
    priority: 'high' as const,
  };
}
