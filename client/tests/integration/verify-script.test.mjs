// The owner's production verification script must pass against a correct S0 build.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { BASE, db } from './helpers.mjs';

test('scripts/verify-production-security.mjs passes against the S0 build', async () => {
  try {
    const { stdout } = await promisify(execFile)(process.execPath, ['scripts/verify-production-security.mjs', BASE], { timeout: 60_000 });
    assert.match(stdout, /All checks passed/);
    assert.doesNotMatch(stdout, /^FAIL/m);
  } finally {
    await db.end();
  }
});
