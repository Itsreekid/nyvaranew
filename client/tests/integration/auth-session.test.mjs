// Login, cookies, expiry, idle timeout, revocation, logout, throttling and server actions.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { USERS } from '../fixtures/seed.mjs';
import { api, callAction, db, sessionCookie, SESSION_COOKIE } from './helpers.mjs';

after(() => db.end());

const userCount = async () => (await db`SELECT count(*)::int AS n FROM admin_users`)[0].n;
const cookieFrom = setCookies => setCookies.find(c => c.startsWith(`${SESSION_COOKIE}=`) && !c.startsWith(`${SESSION_COOKIE}=;`));

async function login(user, pass) {
  return callAction('/admin/login', 'loginAction', { formData: { username: user, password: pass } });
}

test('login creates a server-side session with a hardened cookie; only the hash is stored', async () => {
  const before = (await db`SELECT count(*)::int AS n FROM admin_sessions`)[0].n;
  const res = await login(USERS.admin.username, USERS.admin.pass);
  const setCookie = cookieFrom(res.setCookies);
  assert.ok(setCookie, `no session cookie: ${res.status} ${res.text.slice(0, 200)}`);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Strict/i);
  assert.match(setCookie, /Secure/i);
  assert.match(setCookie, /Path=\//);
  const token = setCookie.split(';')[0].split('=')[1];
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal((await db`SELECT count(*)::int AS n FROM admin_sessions`)[0].n, before + 1);
  const stored = await db`SELECT 1 FROM admin_sessions WHERE token_hash::text LIKE ${'%' + Buffer.from(token).toString('hex') + '%'}`;
  assert.equal(stored.length, 0, 'raw token must not be stored');
  assert.equal((await api('/api/orders', { cookie: `${SESSION_COOKIE}=${token}` })).status, 200);
});

test('wrong password and unknown user give the same generic error', async () => {
  const wrong = await login(USERS.employee.username, 'not-the-password');
  const unknown = await login('nobody.here', 'whatever-password');
  for (const res of [wrong, unknown]) {
    assert.match(res.text, /Identifiants incorrects/);
    assert.equal(cookieFrom(res.setCookies), undefined);
  }
});

test('login is rate limited per username (5 failures → locked even with the right password)', async () => {
  for (let i = 0; i < 5; i++) await login(USERS.throttle.username, `wrong-${i}-password`);
  const blocked = await login(USERS.throttle.username, USERS.throttle.pass);
  assert.match(blocked.text, /Trop de tentatives/);
  assert.equal(cookieFrom(blocked.setCookies), undefined);
  // Other accounts are not affected.
  assert.ok(cookieFrom((await login(USERS.employee.username, USERS.employee.pass)).setCookies));
  // Window expiry: age the failures beyond 15 minutes and the account works again.
  await db`UPDATE admin_login_attempts SET attempted_at = now() - interval '16 minutes'`;
  assert.ok(cookieFrom((await login(USERS.throttle.username, USERS.throttle.pass)).setCookies));
});

test('expired, idle, revoked and orphaned sessions are rejected', async () => {
  const expired = await sessionCookie(USERS.admin.username);
  await db`UPDATE admin_sessions SET expires_at = now() - interval '1 second' WHERE id = ${expired.sessionId}`;
  assert.equal((await api('/api/orders', { cookie: expired.cookie })).status, 401);

  const idle = await sessionCookie(USERS.admin.username);
  await db`UPDATE admin_sessions SET last_seen_at = now() - interval '25 hours' WHERE id = ${idle.sessionId}`;
  assert.equal((await api('/api/orders', { cookie: idle.cookie })).status, 401);

  const revoked = await sessionCookie(USERS.admin.username);
  await db`UPDATE admin_sessions SET revoked_at = now() WHERE id = ${revoked.sessionId}`;
  assert.equal((await api('/api/orders', { cookie: revoked.cookie })).status, 401);

  const live = await sessionCookie(USERS.admin.username);
  assert.equal((await api('/api/orders', { cookie: live.cookie })).status, 200);
});

test('logout revokes the session server-side (a copied cookie stops working)', async () => {
  const res = await login(USERS.employee.username, USERS.employee.pass);
  const cookie = cookieFrom(res.setCookies).split(';')[0];
  assert.equal((await api('/api/orders', { cookie })).status, 200);
  const out = await callAction('/admin/orders', 'logoutAction', { cookie });
  assert.ok([200, 303].includes(out.status), `logout status ${out.status}`);
  assert.equal((await api('/api/orders', { cookie })).status, 401, 'replayed cookie must be rejected');
});

test('anonymous and employee callers cannot create, list or remove admin accounts via server actions', async () => {
  const before = await userCount();
  const newUser = { username: 'attacker', password: 'Attacker-pass-123', full_name: 'X', role: 'admin' };
  const employee = await sessionCookie(USERS.employee.username);
  const attempts = [
    ['/admin/login', undefined], ['/', undefined], ['/admin/employees', undefined],
    ['/admin/login', 'nyvara_admin_session=admin'], ['/admin/orders', employee.cookie], ['/', employee.cookie],
  ];
  for (const [page, cookie] of attempts) {
    const res = await callAction(page, 'addEmployeeAction', { formData: newUser, cookie });
    assert.doesNotMatch(res.text, /"success":true/, `addEmployeeAction via ${page} (${cookie ?? 'anonymous'})`);
    const list = await callAction(page, 'getEmployeesAction', { cookie });
    assert.doesNotMatch(list.text, /admin\.test|password_hash/, `getEmployeesAction leaked via ${page}`);
  }
  const [target] = await db`SELECT id FROM admin_users WHERE username = ${USERS.admin2.username}`;
  for (const [page, cookie] of attempts) {
    await callAction(page, 'removeEmployeeAction', { args: [target.id], cookie });
  }
  assert.equal(await userCount(), before, 'no account may be created or removed');
  assert.equal((await db`SELECT count(*)::int AS n FROM admin_users WHERE username = 'attacker'`)[0].n, 0);
});

test('admins can manage accounts, with password policy and last-admin / self-removal protection', async () => {
  const admin = await sessionCookie(USERS.admin.username);
  const weak = await callAction('/admin/employees', 'addEmployeeAction', {
    cookie: admin.cookie, formData: { username: 'new.staff', password: 'short', full_name: 'New', role: 'employee' } });
  assert.match(weak.text, /au moins 10/);
  const badRole = await callAction('/admin/employees', 'addEmployeeAction', {
    cookie: admin.cookie, formData: { username: 'new.staff', password: 'Long-enough-pass', full_name: 'New', role: 'superadmin' } });
  assert.match(badRole.text, /Rôle invalide/);
  const ok = await callAction('/admin/employees', 'addEmployeeAction', {
    cookie: admin.cookie, formData: { username: 'new.staff', password: 'Long-enough-pass', full_name: 'New', role: 'employee' } });
  assert.match(ok.text, /"success":true/, ok.text.slice(0, 300));
  const [created] = await db`SELECT id, password_hash FROM admin_users WHERE username = 'new.staff'`;
  assert.match(created.password_hash, /^\$2[aby]\$12\$/, 'bcrypt cost 12');

  // Removing a user revokes their sessions (ON DELETE CASCADE).
  const victim = await sessionCookie('new.staff');
  assert.equal((await api('/api/orders', { cookie: victim.cookie })).status, 200);
  const removed = await callAction('/admin/employees', 'removeEmployeeAction', { cookie: admin.cookie, args: [created.id] });
  assert.match(removed.text, /"success":true/);
  assert.equal((await api('/api/orders', { cookie: victim.cookie })).status, 401);

  const [self] = await db`SELECT id FROM admin_users WHERE username = ${USERS.admin.username}`;
  const selfRemove = await callAction('/admin/employees', 'removeEmployeeAction', { cookie: admin.cookie, args: [self.id] });
  assert.match(selfRemove.text, /propre compte/);
});
