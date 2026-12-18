#!/usr/bin/env node
/**
 * Local AI Lab: isolated database + public catalog snapshot + `next dev`.
 *   node scripts/ai-lab/fetch-public-catalog.mjs   (once, or to refresh the catalog)
 *   node scripts/ai-lab/dev.mjs [--reset-catalog]
 * Then open http://localhost:3200/admin/ai and log in with the local lab admin
 * (credentials written to client/.ai-lab-data/lab-admin.txt, never to the repo).
 * GEMINI_API_KEY is read from client/.env.local by Next.js. Without it the
 * assistant still works with verified deterministic replies (no AI calls).
 * Never connects to the production database.
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { access, writeFile } from 'node:fs/promises';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { clientDir, labDir, migrate, openSql, seedCatalog, startLocalPostgres } from './lab-db.mjs';

const PORT = Number(process.env.AI_LAB_PORT || 3200);
const PG_PORT = Number(process.env.AI_LAB_PG_PORT || 54330);

try { await access(path.join(labDir, 'catalog.json')); } catch {
  console.error('Missing catalog snapshot. Run: node scripts/ai-lab/fetch-public-catalog.mjs');
  process.exit(1);
}

const { pg, url, fresh } = await startLocalPostgres({ dataDir: path.join(labDir, 'pg'), port: PG_PORT });
const sql = openSql(url);
await migrate(sql);
const [{ n }] = await sql`SELECT count(*)::int AS n FROM products`;
if (fresh || n === 0 || process.argv.includes('--reset-catalog')) {
  const snap = await seedCatalog(sql, { reset: process.argv.includes('--reset-catalog') });
  console.log(`[lab] catalog loaded: ${snap.products.length} products from ${snap.source} (${snap.fetchedAt})`);
}
const [admin] = await sql`SELECT id FROM admin_users WHERE username = 'lab.admin'`;
if (!admin) {
  const password = crypto.randomBytes(12).toString('base64url');
  await sql`INSERT INTO admin_users (username, password_hash, role, full_name) VALUES ('lab.admin', ${await bcrypt.hash(password, 10)}, 'admin', 'Local AI Lab')`;
  await writeFile(path.join(labDir, 'lab-admin.txt'), `Local AI Lab admin (this machine only)\nusername: lab.admin\npassword: ${password}\n`);
  console.log(`[lab] local admin created → credentials in ${path.relative(clientDir, path.join(labDir, 'lab-admin.txt'))}`);
}
await sql.end();

// Image index from the cached public photos (incremental: only new/changed images).
await new Promise((resolve, reject) => {
  const child = spawn(process.execPath, ['--import', './tests/helpers/register-ts.mjs', 'scripts/ai-lab/build-index.mjs'],
    { cwd: clientDir, stdio: 'inherit', env: { ...process.env, DATABASE_URL: url } });
  child.on('exit', code => (code === 0 ? resolve() : reject(new Error(`index build exited ${code}`))));
});

// `next dev` adds its distDir to tsconfig.json. Restore the developer's file on exit.
// (Next 16.4 `next dev` also rewrites client/AGENTS.md.) Both are restored on a normal Ctrl+C exit.
const { readFile } = await import('node:fs/promises');
const tsconfigPath = path.join(clientDir, 'tsconfig.json');
const agentsPath = path.join(clientDir, 'AGENTS.md');
const tsconfig = await readFile(tsconfigPath, 'utf8');
const agents = await readFile(agentsPath, 'utf8').catch(() => null);
const restoreTsconfig = async () => {
  await writeFile(tsconfigPath, tsconfig).catch(() => {});
  if (agents !== null) await writeFile(agentsPath, agents).catch(() => {});
};

const next = spawn(process.execPath, [path.join(clientDir, 'node_modules/next/dist/bin/next'), 'dev', '-p', String(PORT)], {
  cwd: clientDir, stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: url, NEXT_DIST_DIR: '.next-lab', AI_CATALOG_TTL_MS: '5000', NEXT_TELEMETRY_DISABLED: '1' },
});
console.log(`[lab] AI Lab → http://localhost:${PORT}/admin/ai  (Ctrl+C to stop)`);
const stop = async () => { next.kill(); await restoreTsconfig(); try { await pg.stop(); } catch {} process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
next.on('exit', async code => { await restoreTsconfig(); try { await pg.stop(); } catch {} process.exit(code ?? 0); });
