# NYVARA Stage S0: Security Hardening Report

Date: 2026-11-29 · Base commit: `5eba11f` (main) · Status: **implemented and tested locally. Nothing committed, pushed, deployed or migrated in production.**

Related: `docs/security/SECURITY_RELEASE_CHECKLIST.md` (**deployment, production verification and S0.1 gaps: start here**) · `docs/security/SECRET_ROTATION_RUNBOOK.md` (credential rotation) · `client/scripts/010-admin-auth.sql` (migration) · `client/src/lib/auth/route-policy.ts` (endpoint classification).

---

## 1. Verdict

| Question | Answer |
|---|---|
| Is the S0 code ready to deploy? | **GO, conditional.** First apply migration `010` (§7). Deploy at a quiet hour and run the smoke test (§9). |
| Is production secure today? | **NO**, until the owner (1) rotates the leaked database password (§5) and (2) deploys S0. Before S0, anyone could become admin with one cookie. |
| May the AI Sales Agent start? | After S0 is deployed and verified, and the rotation is done. |

## 2. Vulnerabilities fixed

| ID | Severity | Before | After | Main files |
|---|---|---|---|---|
| S-1 | Critical | Production `DATABASE_URL` (with password) hard-coded in `client/check-db.js`. Committed in `252758e` and pushed to GitHub. | The file reads `process.env.DATABASE_URL` only. A secret scanner, pre-commit hook and `.gitignore` rules were added. **The password is still valid and still in history. The owner must rotate it (§5).** | `client/check-db.js`, `client/scripts/check-secrets.mjs`, `.githooks/pre-commit`, `.gitignore`, `client/.env.example` |
| S-2 | Critical | The admin cookie `nyvara_admin_session` held the plain role (`admin`). Setting it in the browser granted full admin. | A random 256-bit token goes in the `nyvara_admin_sid` cookie (HttpOnly, Secure, SameSite=Strict, Path=/). The DB stores only its SHA-256. The role is re-read from `admin_users` on every request. 7-day absolute expiry, 24 h idle timeout, revocation on logout and on user deletion. The legacy cookie is ignored and deleted. | `src/lib/auth/*`, `src/app/admin/actions.ts`, `src/proxy.ts` (replaces deprecated `middleware.ts`), `src/app/admin/layout.tsx` |
| S-3 | Critical | Server actions `getEmployeesAction`, `addEmployeeAction`, `removeEmployeeAction`, `deleteProductImageAction` had **no** authorization, so anyone could create an admin account. | Each action calls `authorizeAction(ADMIN_ONLY)` itself. Usernames are validated, roles are restricted to `admin`/`employee`, passwords need ≥10 chars (bcrypt cost 12). Self-removal and removal of the last admin are refused (table lock prevents races). | `src/app/admin/actions.ts` |
| S-4 | Critical | ~30 API handlers had no authentication: all orders and customer PII, order edits, products, categories, homepage settings, uploads, Cosmos shipping (company token), the AI analysis (paid Gemini quota), trending tags. | Every handler is classified (§3). Every staff/admin handler calls `authorize(STAFF)` or `authorize(ADMIN_ONLY)` **before** any DB/network work. A static test enforces this for every current and future route. | 25 route files under `src/app/api/` |
| S-5 | High | Public `GET /api/products`, `/api/products/[id]` and the `/shop/[id]` page payload returned `p.*`, including **`cost_price`** and the 1536-float `embedding`. | An explicit public field allow-list (`toPublicProduct`). `cost_price` is returned only to an admin session. Product page props are allow-listed too. | `src/lib/public-product.ts`, `api/products/route.ts`, `api/products/[id]/route.ts`, `app/shop/[id]/page.tsx` |
| S-6 | High | `POST /api/orders` with `is_admin_create: true, items: []` let anyone create an order with **any total**. There was no server-side validation of phone, name or governorate. | `is_admin_create` grants nothing by itself: a verified staff session is required (403 otherwise). Public checkout validates customer fields server-side with the same rules as the form. The total is always recomputed from locked DB rows. | `api/orders/route.ts`, `src/lib/validation/checkout.ts` |
| S-7 | Medium | Raw `err.message` was returned to clients (schema leakage). There was no rate limiting. | Public and staff endpoints return generic errors (details logged server-side). Login is throttled in the DB: 5 failures per username or 20 per IP in 15 minutes. Same error and similar timing for unknown users. | `src/lib/auth/index.ts`, `src/lib/auth/login-throttle.ts` |
| S-8 | Medium | The CAPI route logged every client IP header and the full Meta response. | Debug logging removed. Only Meta's error code/type is logged. | `api/meta/events/route.ts` |
| S-11 | High | Parameter injection into Cosmos URLs (`barcode` unencoded). Any upload folder or file name was accepted. `delete-image` accepted any key. There was no image-size or decompression-bomb limit. | Barcodes are URL-encoded and length-checked. The label format is limited to `pdf`/`html`. Upload folders are allow-listed (`products`/`gallery`/`colors`) and file names pattern-checked. Delete is restricted to those folders, without `..`. 15 MB / 50 MP limit on sharp. | `api/cosmos/*`, `api/upload-url`, `api/upload-image`, `api/delete-image`, `src/lib/cosmos.ts` |
| S-12 | High | The AI product analysis prompt **asked Gemini to invent ratings (4.2–4.9), review counts (20–200) and promo badges**, and the admin form auto-filled them. | The prompt forbids ratings, reviews, popularity claims, badges, materials, UV/polarization, certifications, warranty and dimensions. The server strips those fields if the model still returns them. The form no longer fills rating/review/badge. | `api/analyze-glasses/route.ts`, `app/admin/products/page.tsx` |
| S-13 | **Critical (found during S0)** | **Next.js 16.2.11 had multiple unauthenticated RCE advisories**, incl. the Image Optimization API with AVIF (enabled in `next.config.ts`), SSRF in image optimization and a Server Actions DoS (GHSA-2xp9-vwfh-vxw4, GHSA-p293-qw3h-jr36, GHSA-2464-fhr4-w9xw, GHSA-673q-mjm6-r5xr, GHSA-cjq9-62q9-8jv4, GHSA-p3m5-59mp-jv5r…). | Upgraded to **Next.js 16.4.6** (+ `eslint-config-next` 16.4.6). `npm audit` reports no Next.js advisories. | `client/package.json`, `client/package-lock.json` |
| — | Low | Many inputs were unvalidated (ids, arrays, sizes): 500 errors on bad UUIDs, unbounded arrays. | UUID checks, array caps, type checks on order items, wishlist, tracking, trending, phone history and dispatch. | various |

## 3. Endpoint classification (every route handler and server action)

Source of truth: `client/src/lib/auth/route-policy.ts`, enforced by `tests/security/route-policy.test.mjs`. **staff** = admin or employee.

| Route | GET | POST | PUT | PATCH | DELETE | Notes |
|---|---|---|---|---|---|---|
| `/api/products` | public | admin | | | | GET: allow-listed fields. `cost_price` for admins only |
| `/api/products/[id]` | public | public | | admin | admin | POST = cart availability check |
| `/api/products/[id]/images` | public | admin | | | | |
| `/api/products/gallery-batch` | | public | | | | image URLs only |
| `/api/categories` | public | admin | | admin | | PATCH (reorder) was staff before |
| `/api/categories/[id]` | | | | admin | admin | |
| `/api/homepage-settings` | public | | admin | | | |
| `/api/orders` | staff | **public** | | staff | | POST = checkout. The staff manual-order mode needs a session |
| `/api/orders/[orderId]` | public | | | | | capability (random UUID): tracking stage only |
| `/api/orders/check-new` | staff | | | | | |
| `/api/orders/phone-history` | | staff | | | | |
| `/api/orders/stats` | admin | | | | | |
| `/api/order-items` | | staff | | staff | staff | |
| `/api/cosmos/orders` | staff | staff | | | staff | |
| `/api/cosmos/sync` | | staff | | | | |
| `/api/cosmos/labels` | staff | | | | | |
| `/api/admin/cosmos-dispatch` | | staff | | | | |
| `/api/admin/bulk-analyze` | admin | admin | | | | retired (410) |
| `/api/admin/fix-ai-quiz` | admin | | | | | retired (410) |
| `/api/analyze-glasses` | | admin | | | | Gemini quota |
| `/api/upload-url`, `/api/upload-image`, `/api/delete-image` | | admin | | | | |
| `/api/trending` | admin | | | | | |
| `/api/trending/tag` | | admin | | | | |
| `/api/tracking/stats` | | public | | | | anonymous counters |
| `/api/wishlist` | public | public | | | | capability: browser device id |
| `/api/meta/events` | | public | | | | browser → CAPI relay |
| `/api/meta/feed` | public | | | | | Meta crawler |

| Server action | Class |
|---|---|
| `loginAction` | public (rate limited) |
| `logoutAction` | public (revokes only the caller's session) |
| `getEmployeesAction`, `addEmployeeAction`, `removeEmployeeAction`, `deleteProductImageAction` | admin |

Customer-authenticated: **none exist** (there are no customer accounts). Customer-scoped data is protected by capabilities: the order UUID for `/track` (returns only `id, customer_name, cosmos_status, cosmos_barcode`, never phone, address or items) and the browser device id for the wishlist (product ids only). External webhooks: none yet (reserved for Meta in the AI stages). Admin **pages**: `proxy.ts` redirects unauthenticated users to the login page and employees away from `/admin`, `/admin/products`, `/admin/categories`, `/admin/employees`, `/admin/homepage`, `/admin/catalog-ad`, `/admin/trending`. This is UI only. The APIs enforce authorization independently.

## 4. Before → after behavior (security-relevant)

| Attack | Before | After (verified by tests) |
|---|---|---|
| `Cookie: nyvara_admin_session=admin`, then open `/admin` | full admin panel | 307 → `/admin/login`. The cookie is deleted |
| Same cookie on `GET /api/orders` | every customer's name, phone, address | **401** |
| No cookie, `GET /api/orders` / `check-new` / `phone-history` / `stats` | 200 with PII | **401** |
| Anonymous `addEmployeeAction` (server action POST) | creates an admin account | refused. No row created |
| Employee calls an admin-only API (32 endpoints tested) | allowed | **403** |
| Anonymous `POST /api/orders {is_admin_create:true, items:[], total_price:0.001}` | order created | **403**. No row |
| Checkout with `total_price: 1` | ignored only when items exist | always ignored. Total = server price |
| Anonymous product create/edit/delete, category edit, homepage edit, uploads | allowed | **401** |
| Anonymous Cosmos create/delete/sync/labels/dispatch | proxied with the company token | **401**. Zero calls reach Cosmos |
| `cost_price` in public API / page HTML | exposed | absent (checked in API, `/shop`, `/shop/[id]`, `/`, feed) |
| Stolen cookie after logout | (no server state) | **401**. The session is revoked server-side |
| Demoted admin with an open session | n/a | loses admin rights on the next request |
| 6th wrong-password attempt | unlimited | locked 15 min |
| 6 concurrent orders for the last unit | (row lock already existed) | exactly 1 × 201, 5 × 409. Stock 0, never negative |

## 5. Secrets
- **History scan (all 4 remote branches, all commits):** 1 finding, the database URL with password in `client/check-db.js` @ `252758e`. No Gemini, OpenRouter, R2, Cosmos, Meta, GitHub, JWT or private-key material was found. Values were never printed (`npm run check:secrets:history`).
- **Working tree:** clean (`npm run check:secrets`).
- **Protection added:** `client/scripts/check-secrets.mjs` (no dependencies) + `.githooks/pre-commit`. Enable it with `git config core.hooksPath .githooks`. Also recommended: GitHub secret scanning with push protection.
- **Rotation:** owner-executed, see `SECRET_ROTATION_RUNBOOK.md`. Short version: (1) update `DATABASE_URL` in Coolify (do not redeploy yet), (2) `ALTER USER … PASSWORD` in the DB terminal, (3) restart the app immediately, (4) update the Coolify DB password field, (5) verify. Expect ≤1 minute of connection errors. **Not done by Claude.** History rewrite: optional and **not done**.

## 6. Pricing investigation (no customer-facing price changed)
**Root cause:** the admin enters a "final price". The form stores `discount = round((price − final)/price × 100)` (an integer %) and `final_price = round(final)`. The storefront (`ProductCard`, `ProductDetail`, `CartContext`, `CartItem`, `useProducts`, `meta-purchase`) and **checkout** all charge `round(price × (1 − discount/100))`. The **Meta catalog feed**, the admin product list, the margin calculation and the catalog-ad page use **`final_price`**. Because the percentage is rounded, the two can differ by ±1 TND or more (e.g. price 120, final 99 → discount 18 % → customers pay **98**, while Meta advertises **99**). Quantity breaks (`total_price / qty`) apply only in cart/checkout.

**Done in S0:** the checkout formula is extracted verbatim into `src/lib/pricing.ts` (`getCheckoutUnitPrice`, `CHECKOUT_DELIVERY_FEE = 0`) and used by `POST /api/orders`. Unit tests pin the current behavior.

**Proposed (needs your approval because it changes displayed or advertised prices):** make `lib/pricing.ts` the single authority everywhere (storefront, cart, Meta feed, CAPI values, admin margin, future AI quotes), and pick one rule:
- **Option A (recommended):** charge exactly the admin-entered `final_price` when it is set (store an exact price, derive the % badge only for display). Customers and Meta then see the number the admin typed.
- **Option B:** keep the % rule and make the feed and admin use it (Meta prices change by up to ±1 TND).

Before switching, run a read-only query listing the products where `final_price ≠ round(price × (1 − discount/100))`.

## 7. Database migration (requires your approval to run in production)
`client/scripts/010-admin-auth.sql`: **additive only**. Two new tables: `admin_sessions`, `admin_login_attempts`. It does not modify any existing table. Idempotent (applied twice in tests). Requires PG ≥ 13 and `admin_users.id uuid`.
```
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f client/scripts/010-admin-auth.sql
```
Rollback (after redeploying the previous image): `client/scripts/rollback/010-admin-auth.down.sql` (drops only these two tables: everyone is logged out, no business data is touched). **Order matters:** apply 010 **before** deploying S0 code. Without the tables, S0 fails closed: nobody can log in, while the public shop keeps working. It is intentionally **not** added to `npm start`.

## 8. Environment variables
| Variable | Status | Notes |
|---|---|---|
| `ADMIN_AUTH_PEPPER` | **new, recommended** | random 32+ chars. Salts login-throttle hashes |
| `ADMIN_SESSION_TTL_HOURS` | new, optional | default 168 (7 days, same as before) |
| `ADMIN_SESSION_IDLE_HOURS` | new, optional | default 24 |
| `TRUSTED_CLIENT_IP_HEADER` | new, optional | set to `cf-connecting-ip` only if Cloudflare proxies the site. By default the last `X-Forwarded-For` hop (added by Traefik) is used |
| `COSMOS_API_BASE_URL` | new, optional | test/staging override. Default unchanged |
| `DATABASE_URL` | **change** | new password after rotation |
| all others | unchanged | full list in `client/.env.example` (names only) |

## 9. Deployment and rollback checklist
**Before**
- [ ] Rotate the DB password (runbook). It can be done before or after S0 but should not wait.
- [ ] Coolify backup of PostgreSQL. Restore tested.
- [ ] Review the diff and commit (Claude did not commit).
- [ ] Set `ADMIN_AUTH_PEPPER` in Coolify.
- [ ] Apply `010-admin-auth.sql` (§7).
- [ ] Optional: confirm the legacy `server/` Express+Supabase API is **not** deployed (it has no auth at all).

**Deploy** (quiet hour). All admins and employees are logged out once and must sign in again.

**Smoke test (production)**
```
curl -s -o /dev/null -w "%{http_code}\n" https://nyvara.net/api/orders
curl -s -o /dev/null -w "%{http_code}\n" -H "Cookie: nyvara_admin_session=admin" https://nyvara.net/api/orders
curl -s https://nyvara.net/api/products?limit=1 | findstr cost_price
```
Expect `401`, `401`, and no output. Then: log in as admin and as an employee, open the orders and products pages, edit a product, upload an image, change an order status, dispatch to Cosmos, place a real checkout order (cancel it afterwards), open `/track/<id>` and check the Meta feed URL.

**Rollback:** redeploy the previous image (it ignores the new tables; the old vulnerabilities return). Optionally run the rollback SQL afterwards. Rotated credentials are **not** rolled back.

## 10. Automated test results (local, isolated)
Environment: portable Node 26.13.1, embedded PostgreSQL 17.12 (throwaway, `client/.test-db`), mock Cosmos API, `next build` + `next start` (production mode) into `.next-test`. No production access and no external calls.

| Suite | Command | Result |
|---|---|---|
| Existing tests (`scripts/*.test.mjs`) | `npm test` | **8/8 pass** (baseline before changes: 8/8. **No pre-existing failures.** Two sandbox tests were updated to inject the new shared modules and send a valid customer payload) |
| Unit + static authorization audit | `npm test` | **9/9 pass**: pricing parity, checkout validation, field allow-list, secret scanner; every route/method classified; every protected handler guarded before any DB/network sink; no raw-cookie authorization; every server action guarded; only one `'use server'` module |
| Integration (HTTP against the real build) | `npm run test:integration` | **27/27 pass** (26 below + the production verification script `scripts/verify-production-security.mjs` run against the build) |

Integration coverage: forged cookies (5 variants × 32 protected endpoints, DB and Cosmos unchanged) · employee 403 on all admin-only endpoints · page redirects · role re-read on every request · login cookie flags and hashed storage · generic login errors · rate limiting and window expiry · expired/idle/revoked sessions · logout revocation · server-action admin creation/listing/removal by anonymous and employee callers (refused) · admin account management (password policy, bcrypt cost, cascade logout, self-removal) · legitimate checkout (price, stock, color snapshot) · total/price manipulation · `is_admin_create` (4 truthy variants × 2 cookies) · staff manual order · invalid customer fields · 11 invalid product/variant cases · 6-way concurrent last-unit checkout · cross-customer data access · Cosmos authorization and URL encoding · storefront pages · `cost_price` absence (7 URLs) · public APIs (cart check, gallery, wishlist, tracking, feed) · admin product/category/homepage workflow · employee order workflow.

Not covered automatically: real R2 uploads, real Gemini calls, real Cosmos, real Meta (all external), and browser-level UI clicks. They are covered by the manual smoke test (§9).

Lint: new files are lint-clean. On the modified files the problem count went down (71 → 56). The remaining items are pre-existing `any` usages.

## 11. Remaining vulnerabilities and blockers
| # | Severity | Item | Recommendation |
|---|---|---|---|
| R-1 | **Critical until done** | The leaked DB password is still valid and is in Git history/GitHub | Rotate now (runbook). History rewrite optional |
| R-2 | High | `npm audit`: 4 high / 9 moderate remain (pre-existing). Notably **`sharp` 0.34.5** (libvips/libheif/librsvg CVEs, root `package.json`), `zod`, `postcss`, `nanoid` (transitive) | Separate change: upgrade sharp to ≥0.35.5 and run `npm audit fix`, then retest uploads and image optimization. Exposure is reduced: uploads are now admin-only and next/image only fetches allow-listed hosts |
| R-3 | High (compliance) | The **storefront displays star ratings and review counts** (`ProductDetail.tsx`) that were likely AI-generated. There is no reviews table at all | Owner decision: hide them until real reviews exist (a one-line UI change, not made without approval). Run the read-only `client/scripts/report-generated-ratings.sql` to list affected products. No data was deleted |
| R-4 | Medium | No rate limiting on public endpoints (checkout spam, CAPI relay, wishlist, tracking) | Coolify/Traefik rate-limit middleware, or an app-level limiter in a later stage |
| R-5 | Medium | The app connects as the `postgres` superuser and runs DDL at runtime (`homepage-settings`, `migrate-checkout`) | Dedicated least-privilege role (runbook §2) |
| R-6 | Medium | The legacy `server/` Express+Supabase API has no auth. Deployment status unknown | Confirm it is not deployed. Remove it from the repo |
| R-7 | Low | Cosmos dispatch/create trust the order fields the staff browser sends (they are not reloaded from the DB) | Reload orders from the DB in the dispatch routes |
| R-8 | Low | No audit log of admin actions. No 2FA for admins | Audit log arrives with the AI stage (`ai_audit_log`). Consider TOTP 2FA |
| R-9 | Low | CSP allows `'unsafe-eval'` and `http://localhost:*` in production (pre-existing) | Tighten in a separate change, tested against the Pixel |
| R-10 | Info | The pricing discrepancy (§6) | Owner choice A/B |
| R-11 | Info | Tests use an inferred base schema (the production DDL is not in the repo) | Export `pg_dump --schema-only` (no data) and replace `tests/fixtures/base-schema.sql` |

## 12. Intentional behavior changes (non-security users may notice)
1. Everyone is logged out once on deploy (new cookie name). Logout now redirects to `/admin/login`.
2. Employees can no longer reorder categories (that API was staff-level, the page was admin-only) and cannot open `/admin/homepage`, `/admin/catalog-ad`, `/admin/trending` (already hidden in their menu).
3. New staff accounts: username `a–z 0–9 . _ -` (3–32 chars), password ≥10 chars, role `admin` or `employee` only.
4. Direct API checkout calls must pass the same validation as the form (`country` must be `Tunisie`). Valid website orders are unaffected.
5. Admin API errors are generic (product create/edit still show the DB message for admins).
6. The AI product analysis no longer suggests ratings, review counts, badges or unverifiable specifications.
7. `/shop/<invalid id>` shows the 404 page instead of an error.
8. Next.js 16.2.11 → 16.4.6. `middleware.ts` → `proxy.ts` (Next 16 convention, same matcher).

## 13. Files
**New:** `client/src/lib/auth/{session-core,index,login-throttle,route-policy}.ts` · `client/src/lib/{pricing,public-product,governorates,cosmos}.ts` · `client/src/lib/validation/checkout.ts` · `client/src/proxy.ts` · `client/scripts/010-admin-auth.sql` · `client/scripts/rollback/010-admin-auth.down.sql` · `client/scripts/check-secrets.mjs` · `client/scripts/report-generated-ratings.sql` · `client/.env.example` · `.githooks/pre-commit` · `client/tests/**` (helpers, fixtures, unit, security, integration) · `docs/security/*`.

**Modified:** `.gitignore`, `client/.gitignore`, `client/check-db.js`, `client/next.config.ts` (optional `NEXT_DIST_DIR` for tests), `client/package.json`/`package-lock.json` (next 16.4.6, eslint-config-next 16.4.6, dev: embedded-postgres; test scripts), `client/scripts/product-availability.test.mjs`, `client/src/app/admin/{actions.ts,layout.tsx,products/page.tsx}`, `client/src/app/shop/[id]/page.tsx`, `client/src/components/cart/CheckoutForm.tsx`, and route handlers: `admin/{bulk-analyze,cosmos-dispatch,fix-ai-quiz}`, `analyze-glasses`, `categories`, `categories/[id]`, `cosmos/{labels,orders,sync}`, `delete-image`, `homepage-settings`, `meta/events`, `order-items`, `orders`, `orders/{[orderId],check-new,phone-history,stats}`, `products`, `products/[id]`, `products/[id]/images`, `products/gallery-batch`, `tracking/stats`, `trending`, `trending/tag`, `upload-image`, `upload-url`, `wishlist`.

**Deleted:** `client/src/middleware.ts` (replaced by `proxy.ts`).

Unchanged on purpose: the checkout UI and COD flow, the order transaction (`FOR UPDATE` and stock decrement), `product-availability.ts`, the call-status/Cosmos workflow, the Meta feed/Pixel output and public URLs.
