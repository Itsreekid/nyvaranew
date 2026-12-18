'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import bcrypt from 'bcryptjs';
import { sql } from '@/lib/db';
import { ADMIN_ONLY, authorizeAction, isUuid } from '@/lib/auth';
import {
  createSession, isStaffRole, LEGACY_SESSION_COOKIE, revokeSessionByToken, SESSION_COOKIE,
  sessionCookieOptions, sessionTtlHours,
} from '@/lib/auth/session-core';
import { isLoginBlocked, recordLoginAttempt, throttleKeys } from '@/lib/auth/login-throttle';
import { clientIpFrom } from '@/lib/auth/client-ip';

// Every exported function here is a public POST endpoint (Next.js server action).
// Each one authorizes the caller itself. Page access checks do not protect actions.

const BCRYPT_COST = 12;
const MIN_PASSWORD_LENGTH = 10;
const USERNAME_PATTERN = /^[a-z0-9._-]{3,32}$/;
// Hash of a random secret, compared when the username does not exist so that
// response time does not reveal which usernames are valid.
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= bcrypt.hash(crypto.randomUUID(), BCRYPT_COST));
const LOGIN_FAILED = 'Identifiants incorrects.';
const NOT_ALLOWED = 'Action non autorisée.';

async function clientIp(): Promise<string | null> {
  return clientIpFrom(await headers());
}

// ── Login ────────────────────────────────────────────────────────────────────
export async function loginAction(formData: FormData) {
  const username = String(formData.get('username') ?? '').toLowerCase().trim();
  const password = String(formData.get('password') ?? '');
  if (!username || !password) return { error: 'Veuillez remplir tous les champs.' };
  if (username.length > 64 || password.length > 200) return { error: LOGIN_FAILED };

  try {
    const keys = throttleKeys(username, await clientIp());
    if (await isLoginBlocked(keys)) {
      return { error: 'Trop de tentatives. Réessayez dans 15 minutes.' };
    }

    const rows = await sql<{ id: string; password_hash: string; role: string }[]>`
      SELECT id, password_hash, role FROM admin_users WHERE username = ${username} LIMIT 1`;
    const user = rows[0];
    const valid = await bcrypt.compare(password, user?.password_hash ?? await getDummyHash());
    if (!user || !valid || !isStaffRole(user.role)) {
      await recordLoginAttempt(keys, false);
      return { error: LOGIN_FAILED };
    }
    await recordLoginAttempt(keys, true);

    const h = await headers();
    const { token } = await createSession(user.id, user.role, { ip: await clientIp(), userAgent: h.get('user-agent') });
    const store = await cookies();
    store.delete(LEGACY_SESSION_COOKIE);
    store.set(SESSION_COOKIE, token, sessionCookieOptions(Math.floor(sessionTtlHours() * 3600)));
    return { success: true, role: user.role };
  } catch (error) {
    console.error('[loginAction]', (error as Error).message);
    return { error: 'Connexion momentanément indisponible.' };
  }
}

// ── Logout ───────────────────────────────────────────────────────────────────
export async function logoutAction() {
  const store = await cookies();
  try {
    await revokeSessionByToken(store.get(SESSION_COOKIE)?.value);
  } catch (error) {
    console.error('[logoutAction]', (error as Error).message);
  }
  store.delete(SESSION_COOKIE);
  store.delete(LEGACY_SESSION_COOKIE);
  redirect('/admin/login');
}

// ── Get all users ────────────────────────────────────────────────────────────
export async function getEmployeesAction(): Promise<{ data: unknown[] } | { error: string }> {
  if (!(await authorizeAction(ADMIN_ONLY))) return { error: NOT_ALLOWED };
  try {
    const rows = await sql`
      SELECT id, username, full_name, role, created_at
      FROM admin_users ORDER BY created_at ASC`;
    return { data: rows as unknown[] };
  } catch { return { error: 'Erreur de chargement.' }; }
}

// ── Add user ─────────────────────────────────────────────────────────────────
export async function addEmployeeAction(formData: FormData) {
  if (!(await authorizeAction(ADMIN_ONLY))) return { error: NOT_ALLOWED };

  const username  = String(formData.get('username') ?? '').toLowerCase().trim();
  const password  = String(formData.get('password') ?? '');
  const full_name = String(formData.get('full_name') ?? '').trim();
  const role      = String(formData.get('role') ?? '');
  if (!username || !password || !full_name || !role) return { error: 'Tous les champs sont requis.' };
  if (!USERNAME_PATTERN.test(username)) {
    return { error: "Nom d'utilisateur invalide (3 à 32 caractères : lettres minuscules, chiffres, . _ -)." };
  }
  if (!isStaffRole(role)) return { error: 'Rôle invalide.' };
  if (password.length < MIN_PASSWORD_LENGTH || password.length > 200) {
    return { error: `Le mot de passe doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères.` };
  }
  if (full_name.length > 100) return { error: 'Nom complet trop long.' };

  try {
    const hash = await bcrypt.hash(password, BCRYPT_COST);
    await sql`INSERT INTO admin_users (username, password_hash, role, full_name) VALUES (${username}, ${hash}, ${role}, ${full_name})`;
    return { success: true };
  } catch (err: any) {
    if (err?.code === '23505') return { error: "Ce nom d'utilisateur est déjà pris." };
    console.error('[addEmployeeAction]', err?.message);
    return { error: 'Erreur lors de la création.' };
  }
}

// ── Remove user ──────────────────────────────────────────────────────────────
export async function removeEmployeeAction(id: string) {
  const session = await authorizeAction(ADMIN_ONLY);
  if (!session) return { error: NOT_ALLOWED };
  if (!isUuid(id)) return { error: 'Utilisateur introuvable.' };
  if (id === session.userId) return { error: 'Vous ne pouvez pas supprimer votre propre compte.' };
  try {
    const removed = await sql.begin(async tx => {
      // Serialize removals so two admins cannot delete the last two admins concurrently.
      await tx`LOCK TABLE admin_users IN SHARE ROW EXCLUSIVE MODE`;
      const [target] = await tx<{ role: string }[]>`SELECT role FROM admin_users WHERE id = ${id}::uuid`;
      if (!target) return 'missing';
      if (target.role === 'admin') {
        const [{ admins }] = await tx<{ admins: number }[]>`SELECT count(*)::int AS admins FROM admin_users WHERE role = 'admin'`;
        if (admins <= 1) return 'last-admin';
      }
      // admin_sessions rows are removed by ON DELETE CASCADE, which logs the user out everywhere.
      await tx`DELETE FROM admin_users WHERE id = ${id}::uuid`;
      return 'ok';
    });
    if (removed === 'missing') return { error: 'Utilisateur introuvable.' };
    if (removed === 'last-admin') return { error: 'Impossible de supprimer le dernier administrateur.' };
    return { success: true };
  } catch (error) {
    console.error('[removeEmployeeAction]', (error as Error).message);
    return { error: 'Erreur lors de la suppression.' };
  }
}

// ── Remove Product Image ─────────────────────────────────────────────────────
export async function deleteProductImageAction(id: string) {
  if (!(await authorizeAction(ADMIN_ONLY))) return { error: NOT_ALLOWED };
  if (!isUuid(id)) return { error: 'Image introuvable.' };
  try {
    await sql`DELETE FROM product_images WHERE id = ${id}::uuid`;
    return { success: true };
  } catch (error) {
    console.error('[deleteProductImageAction]', (error as Error).message);
    return { error: "Impossible de supprimer l'image." };
  }
}
