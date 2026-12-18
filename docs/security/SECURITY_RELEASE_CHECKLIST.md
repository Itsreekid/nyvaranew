# NYVARA Security Release: Deployment Checklist (S0 + S0.1)

Production security counts as **complete only when all four boxes in §1 are ticked by the owner.** AI Sales Agent channels stay disconnected until then, and automation stays off until the owner explicitly approves activation.

| Gate | Owner | Evidence |
|---|---|---|
| 1. Leaked DB password rotated | Owner | Date of `ALTER USER`. App healthy after restart |
| 2. Migration `010-admin-auth.sql` applied | Owner | `\dt admin_sessions` shows the table |
| 3. S0 code deployed | Owner (Coolify) | Deployed commit hash |
| 4. Production verification passed | Owner | Output of `verify-production-security.mjs` ends with `All checks passed` + manual smoke test signed off |

---

## 1. Release sequence

### Day 0: preparation (no production impact)
- [ ] Review the S0 diff (`git diff`). Commit on a branch, e.g. `security/s0`. Claude has not committed.
- [ ] Run locally: `cd client && npm test && npm run test:integration` → 17/17 and 27/27 pass.
- [ ] In Coolify, add the env var `ADMIN_AUTH_PEPPER` (random 32+ chars) to the web application. Do not redeploy yet.
- [ ] Check GitHub repo visibility. If it is public, do step 2 today.
- [ ] Check in Coolify that the PostgreSQL resource is **not** "publicly available".

### Step 1: backup
- [ ] Coolify → PostgreSQL → Backups → **Backup now**. Download a copy or verify that it is listed.

### Step 2: rotate the database password
Follow `SECRET_ROTATION_RUNBOOK.md` §1 exactly: env first, then `ALTER USER`, then restart, then update the Coolify DB field, then verify. ≤1 min of possible connection errors. Do it at a quiet hour.
- [ ] Done at: ____  · Shop OK · Admin login (old system) OK

### Step 3: apply the migration (before deploying the code)
```
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f client/scripts/010-admin-auth.sql
psql "$DATABASE_URL" -c '\d admin_sessions' -c '\d admin_login_attempts'
```
Run it from the Coolify PostgreSQL terminal (paste the file content) or from a machine that can reach the DB. It only adds two tables, so the **currently deployed (old) code keeps working.**
- [ ] Both tables exist.

### Step 4: deploy S0
- [ ] Merge/deploy the branch in Coolify. All admins and employees are logged out once.
- [ ] Watch the logs for 5 minutes: no `[auth] Session lookup failed`, no `[db] … FAILED`.

### Step 5: verify production
```
cd client
node scripts/verify-production-security.mjs https://nyvara.net
```
It sends GET requests only, so it changes nothing. Expect `All checks passed`.

Manual smoke test (≈10 min):
- [ ] Admin login works. The wrong password message is generic. Logout returns to the login page.
- [ ] Employee login: the orders and preparation pages work. Opening `/admin/products` redirects to orders.
- [ ] In the browser devtools, delete `nyvara_admin_sid` and add a cookie `nyvara_admin_session=admin`, then reload `/admin`. You land on the login page.
- [ ] Products: edit a product, upload a gallery image, delete it.
- [ ] Orders: change a call status, edit an order line, create a manual order, dispatch one order to Cosmos (or the label view).
- [ ] Storefront: browse, add to cart, place a real checkout order, then cancel or archive it. Open `/track/<order id>`.
- [ ] Meta feed URL still loads in Commerce Manager (next scheduled fetch succeeds).

- [ ] **Gate 4 signed off by owner:** ____

### Rollback
| Problem | Action |
|---|---|
| Admin cannot log in after deploy | Check that the migration applied (step 3) and the logs. If it is not quickly fixable, redeploy the previous image. The tables can stay (harmless). |
| Storefront broken | Redeploy the previous image immediately (Coolify → Deployments → previous → Redeploy). |
| DB connection errors after rotation | `ALTER USER … PASSWORD '<old>'` and restart (runbook). |
The rollback SQL (`scripts/rollback/010-admin-auth.down.sql`) is only needed if you want to remove the tables after reverting the code.

---

## 1b. S0.1 status (2026-11-29, local, tests green)
- **G-1 rate limiting:** implemented (`src/lib/rate-limit.ts`, migration `scripts/011-rate-limits.sql`, 5 integration tests). Apply `011` together with `010` at step 3:
  `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f client/scripts/011-rate-limits.sql`. The limiter fails open if the table is missing, so the order doesn't matter, but apply it before relying on it.
- **G-3 dependencies:** `sharp` 0.35.6 at the repo root + `npm audit fix` in `client/` → `npm audit`: **0 vulnerabilities** (root and client).
- **G-4 legacy Express API:** `server/` removed from the repository.
  - **Review 2026-11-30:** nothing in the repository depends on it:
    - the storefront and admin call their own Next.js `/api/*` routes, and no code, script or config references `server/`, port 5000 or a separate API URL;
    - `client/package.json` build/start (`migrate-checkout.mjs` + `next start`) never touch `server/`;
    - the root `package.json` has no scripts.

    It was the old Supabase-backed Express API (`/api/products`, `/api/categories`, `/api/orders`, last changed 2026-08-07). Those routes now exist in the client against PostgreSQL.
  - **Owner still to do:**
    - check in Coolify that every application's base directory is `client/`, and that no service builds `server/`;
    - then rotate the Supabase service-role key that was in `server/.env`.
- **G-2 least-privilege DB role:** owner-executed (SQL below). Not done.
- **AI Sales Agent key separation (2026-11-30):** the assistant uses only `AI_SALES_GEMINI_API_KEY`. The existing `GEMINI_API_KEY` stays for product analysis, unchanged. Add the new key to Coolify **only when the AI Lab deployment is approved**. Keys never reach the browser, the database or logs (integration tests check API responses, `ai_lab_messages`, `ai_usage` and server logs).
- **AI v1.1 (2026-12-18), when the AI Lab deployment is approved:**
  - apply `scripts/020-ai-lab.sql`, then `scripts/021-ai-orders-vocabulary.sql` (new `ai_order_drafts` and `ai_vocabulary` tables only; rollback in `scripts/rollback/021-…`);
  - add `AI_SALES_GEMINI_API_KEY` in Coolify;
  - keep orders in **Brouillon** mode at first.
  - The website checkout now writes orders through `src/lib/orders/create.ts`, shared with the assistant. Behavior is unchanged and covered by the order tests.
- **AI v1.2 Messenger/Instagram (2026-12-18):** apply `scripts/022-ai-channels.sql` after 021 (new `ai_channel_*` tables; `ai_usage` source check widened; rollback in `scripts/rollback/022-…`). Add the Meta variables (`META_APP_ID`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, `AI_TOKEN_ENCRYPTION_KEY`, optional `META_LOGIN_CONFIG_ID`) and follow `docs/ai/NYVARA_META_CONNECT_GUIDE.md`. Accounts start in "Lecture seule". Regression: `npm test` 51/51 · `npm run test:integration` 62/62 (mocked Meta Graph API).
- Regression 2026-12-18: `npm test` 47/47 · `npm run test:integration` 53/53 · secret scan clean.
- Regression 2026-11-30: `npm test` **40/40** · `npm run test:integration` **50/50** · `tsc` clean · secret scan clean (all files).

## 2. Remaining gaps: S0.1 follow-up release (original proposal, kept for reference)

These were found in the S0 review. None of them is required for gates 1–4, but **S0.1 should ship before any Meta channel is connected**, because the AI adds a public webhook and stores conversations.

### G-1 Public checkout and endpoint rate limiting (Medium → required before AI)
Today only login is throttled, so anyone can script thousands of fake COD orders (stock gets consumed and call-center time wasted), spam the CAPI relay, or flood the wishlist/tracking tables.

**Proposal:** a PostgreSQL-backed fixed-window limiter (no Redis), reusing the client-IP logic from S0:
```sql
-- scripts/011-rate-limits.sql (proposed)
CREATE TABLE IF NOT EXISTS rate_limit_hits (
  bucket       text        NOT NULL,      -- e.g. 'checkout:ip:<sha256>'
  window_start timestamptz NOT NULL,
  hits         integer     NOT NULL DEFAULT 1,
  PRIMARY KEY (bucket, window_start)
);
CREATE INDEX IF NOT EXISTS rate_limit_hits_window_idx ON rate_limit_hits (window_start);
```
One `INSERT … ON CONFLICT DO UPDATE SET hits = hits + 1 RETURNING hits` per request, with old windows purged opportunistically.

| Endpoint | Proposed limit (per IP) | Over limit |
|---|---|---|
| `POST /api/orders` (public) | 5 / 10 min and 20 / day; plus 3 / 10 min per phone number | 429 + friendly message |
| `POST /api/meta/events` | 120 / min | 204 silently dropped |
| `POST /api/wishlist`, `POST /api/tracking/stats` | 120 / min | 429 |
| `POST /api/products/[id]` (cart check) | 300 / min | 429 |
| future `POST /api/ai/webhooks/meta` | not limited (signature-verified, Meta must never be rejected) | — |

Optional extra layer: a Traefik rate-limit middleware on the Coolify proxy (coarse, global per IP). Acceptance: integration tests for 429 behavior, and the legitimate checkout test still passes.

### G-2 Database superuser (Medium)
The app connects as `postgres` (superuser). A future SQL-injection bug could then reach the server (e.g. `COPY … PROGRAM`). **Proposal**, executed by the owner in a maintenance window after the rotation:
```sql
CREATE ROLE nyvara_app LOGIN PASSWORD '<generated>' NOSUPERUSER NOCREATEDB NOCREATEROLE;
GRANT CONNECT ON DATABASE postgres TO nyvara_app;   -- use your DB name
GRANT USAGE, CREATE ON SCHEMA public TO nyvara_app;
-- The app runs idempotent DDL at runtime (homepage_settings, order_items.selected_color_id),
-- so it must OWN the application tables:
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I OWNER TO nyvara_app', r.tablename); END LOOP;
  FOR r IN SELECT sequence_name FROM information_schema.sequences WHERE sequence_schema = 'public' LOOP
    EXECUTE format('ALTER SEQUENCE public.%I OWNER TO nyvara_app', r.sequence_name); END LOOP;
  FOR r IN SELECT p.oid::regprocedure AS fn FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e') LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO nyvara_app', r.fn); END LOOP;
END $$;
```
Then switch `DATABASE_URL` to `nyvara_app` (same env-then-restart sequence as the rotation) and keep `postgres` for maintenance only. Extensions (`vector`) stay owned by `postgres`. **Test first on a restored backup** (exact object list unknown, because the production schema is not in the repo).

### G-3 Dependency advisories (High)
After the Next.js 16.4.6 upgrade, `npm audit` still lists **4 high, 9 moderate** (all pre-existing):
| Package | Where | Issue | Fix |
|---|---|---|---|
| `sharp` 0.34.5 | root `package.json` (used by `/api/upload-image` and possibly next/image) | libvips/libheif/librsvg CVEs | upgrade to ≥ 0.35.5, retest uploads + image optimization |
| `zod`, `nanoid`, `postcss`, `js-yaml`, `brace-expansion`, `minimatch`, `@typescript-eslint/*`, `@babel/core`, `source-map-js` | transitive / dev tooling | DoS, file read in build tooling | `npm audit fix` (non-breaking), then `npm test && npm run test:integration` |
Acceptance: `npm audit --omit=dev` shows no high or critical. The full test suite passes.

### G-4 Legacy Express API `server/` (High if deployed)
`server/src` is an Express app using the **Supabase service-role key** (bypasses row-level security). It creates orders **without stock or price-discount checks** (`server/src/routes/orders.js`) and returns **any full order with customer details** by ID (`GET /api/orders/:id`). The Next.js app does not use it.
- [ ] Owner: confirm in Coolify that no service runs `server/` (and no domain points to port 5000).
- [ ] Owner: in Supabase, rotate the JWT secret / service-role key (this invalidates the old key everywhere) or pause the project once you have confirmed that every product image is served from R2 (`next.config.ts` still allows the Supabase image host as a fallback).
- [ ] Code (S0.1): delete `server/` from the repository and the Supabase image host from `next.config.ts` after the check above. The verification script already checks that `/api/health` (the Express health route) is not exposed.

### G-5 Smaller items (Low, scheduled)
- Cosmos dispatch should reload order data from the DB instead of trusting the staff browser payload.
- Admin audit log (comes with the AI stage: `ai_audit_log`) and optional TOTP 2FA for admins.
- CSP: remove `'unsafe-eval'` and `http://localhost:*` (test with the Meta Pixel).
- Storefront ratings/review counts that are likely AI-generated (owner decision; `scripts/report-generated-ratings.sql`).
- Pricing authority decision (`S0_SECURITY_REPORT.md` §6). **The AI agent will quote the checkout formula**, so the price customers are told in chat equals what they are charged.

### S0.1 acceptance
- [ ] G-1 implemented with tests. G-3 resolved. G-4 code removal done.
- [ ] G-2 executed by the owner (or explicitly deferred with a date).
- [ ] Re-run `verify-production-security.mjs` after the S0.1 deploy.
