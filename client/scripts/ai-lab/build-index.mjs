#!/usr/bin/env node
// Build/refresh the local AI Lab image index from the cached public photos (no re-download).
// Run with: node --import ./tests/helpers/register-ts.mjs scripts/ai-lab/build-index.mjs   (DATABASE_URL = local lab DB)
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { labDir } from './lab-db.mjs';

if (!process.env.DATABASE_URL?.includes('127.0.0.1')) { console.error('Refusing to run: DATABASE_URL must be the LOCAL lab database.'); process.exit(1); }
const { syncIndex } = await import('../../src/lib/ai/vision/index-store.ts');
const { sql } = await import('../../src/lib/db.ts');
const { imageMap } = JSON.parse(await readFile(path.join(labDir, 'catalog.json'), 'utf8'));
const fetchImage = async url => {
  const local = imageMap[url];
  if (local) return readFile(path.join(labDir, local));
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
};
let total = { added: 0, removed: 0, failed: 0 };
for (let round = 0; round < 50; round++) {
  const r = await syncIndex({ maxNew: 120, fetchImage, retryFailed: round === 0, recheck: 0 });
  total = { added: total.added + r.added, removed: total.removed + r.removed, failed: total.failed + r.failed };
  process.stdout.write(`\r[index] ${r.indexed}/${r.desired} images indexed, pending ${r.pending}   `);
  if (!r.pending) { console.log(`\n[index] done: +${total.added} −${total.removed} failed ${total.failed}${r.errors.length ? ` (${r.errors[0]})` : ''}`); break; }
}
await sql.end();
