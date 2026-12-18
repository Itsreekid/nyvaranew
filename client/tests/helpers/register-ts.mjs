// Lets node:test import the app's TypeScript modules directly (Node type stripping):
// it resolves the "@/…" alias and extension-less relative imports to .ts/.tsx files.
// Usage: node --import ./tests/helpers/register-ts.mjs --test …
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src');
const candidates = file => [file, `${file}.ts`, `${file}.tsx`, path.join(file, 'index.ts')];

function tryResolve(base) {
  for (const candidate of candidates(base)) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return pathToFileURL(candidate).href;
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const url = tryResolve(path.join(srcDir, specifier.slice(2)));
      if (url) return { url, shortCircuit: true };
    }
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')
      && !path.extname(specifier)) {
      const url = tryResolve(path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier));
      if (url) return { url, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
