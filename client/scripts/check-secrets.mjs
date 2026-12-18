#!/usr/bin/env node
/**
 * Lightweight secret scanner (no dependencies). It prints file, line and rule, never the value.
 *
 *   node client/scripts/check-secrets.mjs            # scan staged changes (pre-commit)
 *   node client/scripts/check-secrets.mjs --all      # scan every tracked file
 *   node client/scripts/check-secrets.mjs --history  # scan all commits on all refs
 *
 * Exit code 1 when a likely secret is found. A false positive can be allowed
 * on its own line with the marker: secret-scan:allow
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const RULES = [
  ['database URL with password', /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s:'"@/]+:[^\s@'"]{4,}@/],
  ['AWS / R2 access key id', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['Google / Gemini API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['OpenRouter key', /\bsk-or-v1-[0-9a-f]{40,}\b/],
  ['OpenAI-style key', /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b/],
  ['Meta access token', /\bEAA[A-Za-z0-9]{60,}\b/],
  ['JWT', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['private key block', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}/],
  ['Stripe live key', /\b[sr]k_live_[A-Za-z0-9]{20,}\b/],
  ['hard-coded secret assignment',
    /\b[A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_KEY|ACCESS_KEY|PRIVATE_KEY)[A-Z0-9_]*\s*[:=]\s*['"][A-Za-z0-9_\-/+=.]{16,}['"]/],
];
const SKIP_FILE = /(?:^|\/)(?:package-lock\.json|node_modules\/|\.next\/)|\.(?:png|jpe?g|webp|gif|ico|woff2?|pdf|csv)$/i;
const ALLOW = /secret-scan:allow/;
const PLACEHOLDER = /your_|example|placeholder|changeme|<[A-Z_]+>|\$\{|process\.env/i;

export function scanText(text, file) {
  const findings = [];
  text.split(/\r?\n/).forEach((line, index) => {
    if (ALLOW.test(line)) return;
    for (const [rule, re] of RULES) {
      if (re.test(line) && !(rule === 'hard-coded secret assignment' && PLACEHOLDER.test(line))) {
        findings.push({ file, line: index + 1, rule });
      }
    }
  });
  return findings;
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024 });
}

function main() {
  const mode = process.argv.includes('--history') ? 'history' : process.argv.includes('--all') ? 'all' : 'staged';
  const root = git(['rev-parse', '--show-toplevel']).trim();
  let findings = [];

  if (mode === 'history') {
    let commit = '', file = '';
    for (const line of git(['-C', root, 'log', '--all', '-p', '--no-color', '--format=@@COMMIT %h']).split('\n')) {
      if (line.startsWith('@@COMMIT ')) { commit = line.slice(9); continue; }
      if (line.startsWith('+++ b/')) { file = line.slice(6); continue; }
      if (!line.startsWith('+') || line.startsWith('+++') || SKIP_FILE.test(file)) continue;
      findings.push(...scanText(line.slice(1), `${file} @ ${commit}`).map(f => ({ ...f, line: '-' })));
    }
  } else {
    const files = mode === 'all'
      ? git(['-C', root, 'ls-files']).split('\n').filter(Boolean)
      : git(['-C', root, 'diff', '--cached', '--name-only', '--diff-filter=ACMR']).split('\n').filter(Boolean);
    for (const file of files) {
      if (SKIP_FILE.test(file)) continue;
      let content;
      try {
        content = mode === 'all'
          ? readFileSync(join(root, file), 'utf8')             // working tree
          : git(['-C', root, 'show', `:${file}`]).toString(); // staged blob
      } catch { continue; } // deleted file
      findings.push(...scanText(content, file));
    }
  }

  const unique = [...new Map(findings.map(f => [`${f.file}|${f.line}|${f.rule}`, f])).values()];
  for (const f of unique) console.error(`  ✖ ${f.rule}: ${f.file}${f.line === '-' ? '' : `:${f.line}`}`);
  if (unique.length) {
    console.error(`\n${unique.length} potential secret(s) found (${mode}). Values are not printed.`);
    console.error('Move secrets to environment variables (Coolify → Environment Variables).');
    process.exit(1);
  }
  console.log(`No secrets detected (${mode}).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
