#!/usr/bin/env node
/**
 * Read-only production security verification (owner-run after deploying S0).
 *   node scripts/verify-production-security.mjs https://nyvara.net
 *
 * It sends ONLY GET requests, so it changes nothing even if the deployment is
 * missing or wrong. No cookies, credentials or customer data are used or printed.
 * Exit code 0 = all checks passed.
 */
const base = (process.argv[2] || '').replace(/\/+$/, '');
// https only, except a local test server (used by tests/integration/verify-script.test.mjs).
if (!/^https:\/\//.test(base) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) {
  console.error('Usage: node scripts/verify-production-security.mjs https://your-domain');
  process.exit(2);
}

const FORGED = ['', 'nyvara_admin_session=admin', 'nyvara_admin_sid=admin'];
const PROTECTED_GET = [
  '/api/orders', '/api/orders?search=2', '/api/orders/check-new?since=2000-01-01', '/api/orders/stats',
  '/api/trending', '/api/cosmos/orders?barcode=X1', '/api/cosmos/labels?barcode=X1',
  '/api/admin/bulk-analyze', '/api/admin/fix-ai-quiz',
];
const ADMIN_PAGES = ['/admin', '/admin/orders', '/admin/employees', '/admin/products'];

let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) failures++; };
const get = (path, cookie) => fetch(base + path, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });

for (const path of PROTECTED_GET) {
  for (const cookie of FORGED) {
    const res = await get(path, cookie);
    check(res.status === 401, `${path} ${cookie ? `[${cookie}]` : '[anonymous]'} → ${res.status} (expect 401)`);
    check(/no-store/.test(res.headers.get('cache-control') ?? ''), `${path} 401 not cacheable`);
  }
}

for (const page of ADMIN_PAGES) {
  for (const cookie of FORGED) {
    const res = await get(page, cookie);
    const location = res.headers.get('location') ?? '';
    check([302, 303, 307, 308].includes(res.status) && location.endsWith('/admin/login'),
      `${page} ${cookie ? `[${cookie}]` : '[anonymous]'} → ${res.status} ${location} (expect redirect to /admin/login)`);
  }
}

for (const path of ['/api/products?limit=50', '/api/products?noLimit=true']) {
  const res = await get(path);
  const text = await res.text();
  check(res.ok, `${path} public → ${res.status}`);
  check(!/cost_price|"embedding"/.test(text), `${path} exposes no cost_price/embedding`);
  try {
    const first = JSON.parse(text).data?.[0];
    if (first?.id) {
      const one = await (await get(`/api/products/${first.id}`)).text();
      check(!/cost_price|"embedding"/.test(one), `/api/products/[id] exposes no cost_price/embedding`);
      const page = await (await get(`/shop/${first.id}`)).text();
      check(!/cost_price/.test(page), `/shop/[id] page payload has no cost_price`);
    }
  } catch { check(false, `${path} returned non-JSON`); }
}

for (const path of ['/', '/shop', '/api/categories', '/api/homepage-settings', '/api/meta/feed', '/admin/login']) {
  const res = await get(path);
  check(res.status === 200, `public ${path} → ${res.status} (expect 200)`);
}

const home = await get('/');
check(/max-age=\d+/.test(home.headers.get('strict-transport-security') ?? ''), 'HSTS header present');
// Old Express API (server/) must not be reachable through the site.
const legacy = await get('/api/health');
check(legacy.status === 404 || !(await legacy.text()).includes('nyvara-api'), '/api/health legacy Express API not exposed');

console.log(failures ? `\n${failures} check(s) FAILED. Do not mark the security release as verified.` : '\nAll checks passed.');
process.exit(failures ? 1 : 0);
