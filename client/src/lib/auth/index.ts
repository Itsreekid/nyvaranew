/**
 * Authorization helpers for route handlers, server actions and server components.
 *
 * Every protected entry point must call one of these itself. Proxy redirects,
 * layouts and hidden buttons only affect what the UI shows. They are not security.
 */
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getSessionByToken, SESSION_COOKIE, type StaffRole, type StaffSession } from './session-core';

export type { StaffRole, StaffSession } from './session-core';

/** Admins can do everything employees can. */
export const ADMIN_ONLY: readonly StaffRole[] = ['admin'];
export const STAFF: readonly StaffRole[] = ['admin', 'employee'];

const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store, max-age=0', Vary: 'Cookie' };

/** The current staff session from the request cookie, or null. Never throws. */
export async function getStaffSession(): Promise<StaffSession | null> {
  try {
    const store = await cookies();
    return await getSessionByToken(store.get(SESSION_COOKIE)?.value);
  } catch {
    return null;
  }
}

type Authorized = { ok: true; session: StaffSession };
type Denied = { ok: false; response: NextResponse };

/**
 * Route-handler guard:
 *   const auth = await authorize(ADMIN_ONLY); if (!auth.ok) return auth.response;
 */
export async function authorize(roles: readonly StaffRole[]): Promise<Authorized | Denied> {
  const session = await getStaffSession();
  if (!session) {
    return { ok: false, response: NextResponse.json({ error: 'Authentification requise.' }, { status: 401, headers: PRIVATE_HEADERS }) };
  }
  if (!roles.includes(session.role)) {
    return { ok: false, response: NextResponse.json({ error: 'Accès refusé.' }, { status: 403, headers: PRIVATE_HEADERS }) };
  }
  return { ok: true, session };
}

/** Server-action guard. It returns the session, or null when the caller is not allowed. */
export async function authorizeAction(roles: readonly StaffRole[]): Promise<StaffSession | null> {
  const session = await getStaffSession();
  return session && roles.includes(session.role) ? session : null;
}

/** JSON response for data that depends on the caller's identity. Never cacheable. */
export function privateJson(body: unknown, init: { status?: number } = {}) {
  return NextResponse.json(body, { status: init.status ?? 200, headers: PRIVATE_HEADERS });
}

/** Log the real error server-side. The client gets a generic message. */
export function serverError(tag: string, error: unknown, message = 'Erreur serveur. Réessayez plus tard.') {
  console.error(`[${tag}]`, error instanceof Error ? error.message : error);
  return NextResponse.json({ error: message }, { status: 500, headers: PRIVATE_HEADERS });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
