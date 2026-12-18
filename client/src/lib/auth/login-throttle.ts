/**
 * Database-backed login throttling. It survives restarts and works across processes.
 * Rows hold only salted hashes of the username and IP.
 */
import { sql } from '@/lib/db';
import { hashIdentifier } from './session-core';

export const LOGIN_WINDOW_MINUTES = 15;
/** Failed attempts allowed per username inside the window (since its last success). */
export const MAX_FAILURES_PER_USERNAME = 5;
/** Failed attempts allowed per client IP inside the window (credential stuffing). */
export const MAX_FAILURES_PER_IP = 20;

export interface ThrottleKeys { usernameKey: Buffer; ipKey: Buffer | null }

export function throttleKeys(username: string, ip: string | null): ThrottleKeys {
  return {
    usernameKey: hashIdentifier(`user:${username}`),
    ipKey: ip ? hashIdentifier(`ip:${ip}`) : null,
  };
}

export async function isLoginBlocked({ usernameKey, ipKey }: ThrottleKeys): Promise<boolean> {
  const [row] = await sql<{ user_failures: number; ip_failures: number }[]>`
    SELECT
      (SELECT count(*)::int FROM admin_login_attempts a
        WHERE a.username_key = ${usernameKey} AND NOT a.success
          AND a.attempted_at > now() - make_interval(mins => ${LOGIN_WINDOW_MINUTES})
          AND a.attempted_at > COALESCE((SELECT max(b.attempted_at) FROM admin_login_attempts b
                                         WHERE b.username_key = ${usernameKey} AND b.success), '-infinity')
      ) AS user_failures,
      (SELECT count(*)::int FROM admin_login_attempts a
        WHERE ${ipKey}::bytea IS NOT NULL AND a.ip_key = ${ipKey}::bytea AND NOT a.success
          AND a.attempted_at > now() - make_interval(mins => ${LOGIN_WINDOW_MINUTES})
      ) AS ip_failures`;
  return row.user_failures >= MAX_FAILURES_PER_USERNAME || row.ip_failures >= MAX_FAILURES_PER_IP;
}

export async function recordLoginAttempt({ usernameKey, ipKey }: ThrottleKeys, success: boolean): Promise<void> {
  await sql`INSERT INTO admin_login_attempts (username_key, ip_key, success)
            VALUES (${usernameKey}, ${ipKey}, ${success})`;
  // Opportunistic cleanup keeps the table tiny without a cron job.
  if (Math.random() < 0.05) {
    await sql`DELETE FROM admin_login_attempts WHERE attempted_at < now() - interval '2 days'`;
  }
}
