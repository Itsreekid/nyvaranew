# NYVARA AI Sales Agent — Phase 0 Repository Audit (read-only)

Audit date: 2026-11-27 · Branch: `main` @ `5eba11f` · Method: static reading of tracked source. No code was run, no database was queried, nothing was installed or committed.

Legend: **VERIFIED** = read in source · **INFERRED** = strongly implied by source, not proven · **UNKNOWN** = cannot be determined from the repository.

---

## 0. Executive summary

| Area | Finding |
|---|---|
| Stack | Next.js 16.2 (App Router) + React 19.2 monolith in `client/`, talking to PostgreSQL directly through `postgres.js`. Hosted on Coolify (INFERRED from `client/src/lib/db.ts` comments). |
| Data model | Products hold their color variants as a JSON array (`products.color_options`). **Stock is per product, not per color.** A color only has an `isAvailable` boolean. |
| Checkout | Cash on delivery only. Delivery is free and hard-coded in the UI. Orders are created and stock is decremented in one transaction (`client/src/app/api/orders/route.ts`). There is no draft or pending-order concept. "Approval" is today a manual phone-call workflow (`call_status`). |
| AI | Gemini 3.5 Flash-Lite through REST for product-photo analysis. OpenRouter `text-embedding-3-small` text embeddings are written to `products.embedding` but never queried. pgvector appears to be enabled (`client/script.mjs`). |
| Meta | Pixel, Conversions API and an XML catalog feed. **No messaging integration exists.** |
| Security | **Critical blockers.** The admin session cookie is forgeable, most API routes and server actions have no authorization, and a database credential is committed in git. These must be fixed before any customer conversations are stored (see §12). |
| Tests | Two `node:test` files and no test runner script or CI. |

**Bottom line:** the commerce logic worth reusing is small and clean (`product-availability.ts`, order transaction). The authentication layer is not safe enough to host an inbox of customer conversations. Implementation should start with a security-hardening stage (S0).

---

## 1. Frameworks, dependencies, structure

### 1.1 `client/` — the live application (VERIFIED)
`client/package.json`:
- `next ^16.2.11`, `react 19.2.4`, `postgres ^3.4.9` (postgres.js), `bcryptjs`, `@aws-sdk/client-s3` + `s3-request-presigner` (Cloudflare R2), `framer-motion`, `lucide-react`, `uuid`.
- Dev: TypeScript 5, ESLint 9, Tailwind 3.4, PostCSS.
- Scripts: `dev`, `build`, `start` = `node scripts/migrate-checkout.mjs && next start`, `migrate:checkout`, `lint`. **There is no `test` script.**
- `client/AGENTS.md` warns that this Next.js version has breaking changes. Its docs in `node_modules/next/dist/docs/` must be read before writing code. The repo still uses `src/middleware.ts`. Whether Next 16 renamed or deprecated it (e.g. to `proxy.ts`) must be checked in those docs before implementation (UNKNOWN here).

Layout:
```
client/src/app/            pages + route handlers (App Router)
client/src/app/api/**      REST route handlers (≈30)
client/src/app/admin/**    admin pages + server actions (actions.ts)
client/src/components/**   admin/, cart/, home/, layout/, shop/, ui/
client/src/lib/**          db, availability, meta, r2, gemini, embeddings, morphology
client/src/context/**      Cart, Wishlist, Language (client-side)
client/src/hooks/**        useOrders, useProducts, useCartAvailability, useOrderNotification
client/scripts/**          SQL migrations (001–003), one-off scripts, 2 tests
```

### 1.2 `server/` — legacy Express + Supabase API (INFERRED unused)
`server/src/index.js` mounts `/api/products|categories|orders` backed by `@supabase/supabase-js` (`server/src/lib/supabase.js`). The client does not call it: all client data access goes through `client/src/lib/db.ts`. Whether it is still deployed is **UNKNOWN**. It must not be extended. Recommend confirming with the owner and retiring it.

### 1.3 Root (VERIFIED)
`package.json` has `sharp` (used by `client/src/app/api/upload-image/route.ts` and resolved from the root `node_modules`) plus devDeps `@opennextjs/cloudflare` and `wrangler`. A Cloudflare Workers deployment target conflicts with the Coolify/Postgres-TCP setup. Whether it is in use is **UNKNOWN**. Probably a leftover. `translate.js` is a stand-alone script.

---

## 2. Database

### 2.1 Engine and access (VERIFIED)
- PostgreSQL, through the `DATABASE_URL` singleton in `client/src/lib/db.ts` (`max: 10` connections, SSL off unless `DB_SSL=true`). The comment says "Coolify internal DB".
- Queries are mostly parameterized tagged templates. `sql.unsafe` is used with positional params in `api/products/route.ts`, `api/orders/route.ts` (PATCH) and `api/homepage-settings/route.ts`. Column names in those are server-controlled, so there is no injection found.
- Historical origin: Supabase. Image URLs are being migrated from Supabase Storage to R2 (`client/scripts/migrate-supabase-images-to-r2.*`, `lib/r2.ts`).

### 2.2 Migrations (VERIFIED)
There is no migration framework. There is no base schema in the repository: the original tables were created outside the repo (Supabase), so **the full DDL, constraints, FKs, indexes and triggers are UNKNOWN.** Known incremental scripts:
| File | Effect |
|---|---|
| `client/scripts/001-order-item-color-id.sql` | `order_items.selected_color_id text` (auto-applied on `npm start` via `migrate-checkout.mjs`) |
| `client/scripts/002-product-morphology.sql` | `products.frame_shape, style_vibe, optical_fit, ideal_faces text[]` |
| `client/scripts/003-category-homepage.sql` | `categories.homepage_config jsonb` |
| `client/script.mjs` | `CREATE EXTENSION vector` + `products.embedding vector(1536)`. The file has a syntax-broken one-liner (escaped backticks). Whether it ran in production is **UNKNOWN** (the column is used by INSERT/UPDATE, so it most likely exists). |
| `client/src/lib/homepage-settings.ts` | creates `homepage_settings` lazily at runtime |

### 2.3 Tables observed in queries (column lists are those referenced, not necessarily complete)
| Table | Columns referenced | Source |
|---|---|---|
| `products` | `id uuid, title, description, price, final_price, cost_price, stock, discount, badge, features, specs jsonb, rating, review_count, image_url, created_at, category_id, gender, brand, google_product_category, color_options (jsonb or JSON string), quantity_breaks (jsonb), is_active, allow_unlimited_stock, frame_shape, style_vibe, optical_fit, ideal_faces text[], embedding vector(1536), custom_label_0` | `types/index.ts`, `api/products/**`, `api/meta/feed` |
| `categories` | `id uuid, name, homepage_config jsonb` | `api/categories/**` |
| `product_images` | `id uuid, product_id, image_url, sort_order` — product-level gallery, **no color link** | `api/products/[id]/images` |
| `orders` | `id uuid, customer_name, customer_email, phone, city, postal_code, country, address, total_price, created_at, archived, call_status, private_note, cosmos_barcode, cosmos_label_url, cosmos_label_pdf_url, cosmos_status, last_synced_at` | `api/orders/**`, `api/cosmos/sync` |
| `order_items` | `id uuid, order_id, product_id, quantity, quantity_break_price, selected_color_id, selected_color_name, selected_color_hex1, selected_color_hex2` | `api/orders/route.ts`, `api/order-items` |
| `admin_users` | `id uuid, username unique, password_hash (bcrypt), role ('admin'/'employee'), full_name, created_at` | `app/admin/actions.ts` |
| `wishlist_items` | `device_id, product_id, created_at`, unique `(device_id, product_id)` | `api/wishlist` |
| `product_daily_stats` | `product_id, date, views_count, carts_count, orders_count` + function `increment_product_stat(uuid, text)` | `api/tracking/stats`, `api/trending` |
| `homepage_settings` | singleton row `id=1` | `lib/homepage-settings.ts` |

UNKNOWN: FK `order_items.order_id → orders.id` and `order_items.product_id → products.id` (with or without cascade), CHECK constraints, triggers, whether `orders.call_status` has a default, and the numeric types of prices (`postgres.js` returns NUMERIC as strings, see comment in `lib/meta-catalog.ts:54`). **Before writing migrations, the owner should export the production schema (`pg_dump --schema-only`) into a local, isolated copy.**

---

## 3. Products, categories, variants, images, prices, promotions, stock

### 3.1 Variants (VERIFIED)
`ColorOption` (`client/src/types/index.ts:17`): `{ id: string, name, hex1, hex2?, image_url, image_url2?, isAvailable? }`, stored inside `products.color_options`. Can be a JSON array or a serialized string. `getProductColors()` handles both (`client/src/lib/product-availability.ts:13`).
- Variant IDs are **strings inside JSON**, not rows. They cannot be FK-referenced.
- **Per-color quantity does not exist.** Availability per color is the `isAvailable` boolean only. Quantity is `products.stock` (shared across colors) or unlimited (`allow_unlimited_stock`).

### 3.2 Availability logic to reuse (VERIFIED — `client/src/lib/product-availability.ts`)
- `isProductOutOfStock(product, colors)` — inactive, or stock ≤ 0 without unlimited stock, or every color unavailable.
- `getPurchasableColor(colors, id)` — the color exists exactly once and `isAvailable !== false`.
- `isSelectedColorUnavailable(colors, id)` — the variant is required when colors exist, and is forbidden when none exist.
- `validatePurchase(product, selections)` → `'stock' | 'color' | null`.
- Image helpers: `getImageColors`, `getAvailablePrimaryPhoto`, `getProductThumbnail`, `getProductGallery`, `getColorPhoto`.
- Covered by `client/scripts/product-availability.test.mjs`.

### 3.3 Pricing (VERIFIED — with an inconsistency)
- The **checkout** unit price (`api/orders/route.ts:183-198`) uses the quantity break if `total qty for the product ≥ min_qty`, which gives `break.total_price / totalQty`. Otherwise it uses `round(price × (1 − discount/100))`. **`final_price` is ignored.**
- The **Meta feed** (`lib/meta-catalog.ts:49-59`) uses `final_price` as the sale price.
- Search price filter (`api/products/route.ts:53`) uses `COALESCE(final_price, price)`.
- Consequence: if `final_price` and `price × (1−discount)` disagree, the site, the feed and the order total can show different numbers. **The AI must quote with exactly the checkout formula.** Implementation will extract it into a shared pure function (no behavior change).
- Promotions: `discount` (%), `quantity_breaks` (`[{min_qty,total_price,label}]`), `badge` (free text). No coupon or promotion table exists.

### 3.4 Images (VERIFIED)
Sources per product: `products.image_url` (main), each color's `image_url`/`image_url2`, and `product_images` rows (gallery, not color-linked). Uploads go through `api/upload-image` (sharp → WebP, max width 1200, R2 key `{prefix}/{products|gallery|colors}/{ts}_{rand}.webp`) or `api/upload-url` (presigned PUT). Writes that change images, which an image index must hook into:
- `POST /api/products`, `PATCH /api/products/[id]` (main + color images)
- `POST /api/products/[id]/images` (gallery)
- `deleteProductImageAction` in `app/admin/actions.ts` (gallery delete)
- `DELETE /api/products/[id]`

### 3.5 Categories (VERIFIED)
Dynamic `categories` table (name + homepage config). Products reference `category_id`. Nothing in the commerce logic hard-codes "sunglasses", except Meta feed defaults (`DEFAULT_GOOGLE_PRODUCT_CATEGORY`, fallback titles) and the AI analysis prompt.

### 3.6 Product-data integrity warning (VERIFIED)
`client/src/app/api/analyze-glasses/route.ts` asks Gemini to generate `rating_score` (4.2–4.9), `rating_count` (20–200), prices and stock for new products. **`rating`/`review_count` can therefore be invented, not real reviews.** The sales agent must never quote ratings or review counts. Showing invented ratings to shoppers is also a consumer-protection and Meta-commerce-policy risk the owner should review.

---

## 4. Product URLs and search (VERIFIED)
- Product page: `/shop/[id]` with optional `?color={colorId}` (`client/src/app/shop/[id]/page.tsx`).
- Trusted URL builder: `getCatalogPresentation()` in `client/src/lib/meta-catalog.ts:90` → `https://nyvara.net/shop/{id}?color={availableColorId}`. `SITE_URL` is hard-coded to `https://nyvara.net` in two files.
- Search: `GET /api/products?search=` → `p.title ILIKE %q%` only (`api/products/route.ts:48`). Filters: category, gender, min/max price, frame_shape, quiz, `outOfStockLast`. No full-text search, no description search, and no search over color names.
- Related products: free heuristic scoring in `shop/[id]/page.tsx:62-112` (category, shape, vibe, gender, color-name overlap). It is reusable for "similar available products" once out-of-stock items are filtered out.

## 5. Cart, checkout, order creation and confirmation (VERIFIED)
1. The cart is client-side (`context/CartContext.tsx`). `POST /api/products/[id]` re-validates availability before an item is added.
2. `CheckoutForm.tsx`: first and last name, email (optional), address, postal code, governorate (`CITIES`, the 24 governorates), phone (`^(?:\+216)?\d{8}$`, **client-side only**), country fixed to Tunisie. Delivery is shown as "Standard – Gratuit". Payment is COD only.
3. `POST /api/orders` runs one transaction: `SELECT … FOR UPDATE` on products, validates colors and stock through `validatePurchase`, decrements `products.stock`, computes server prices, inserts `orders` + `order_items`. Overselling is protected by the row lock. **There is no idempotency key, so a double submit creates two orders** (the UI guards with `isSubmitting` only).
4. Admin confirmation is manual: `call_status` goes `pending → attempt_1..5 → confirmed / rejected → packed → delivered / returned` (`components/admin/StatusDropdown.tsx:15`). Then Cosmos shipment creation (`api/cosmos/orders`, `api/admin/cosmos-dispatch`) and status sync (`api/cosmos/sync`).
5. Customer tracking: `/track/[orderId]` → `GET /api/orders/[orderId]` returns `id, customer_name, cosmos_status, cosmos_barcode` to anyone holding the UUID.
6. `OrderDetailsDrawer.tsx:219` re-creates orders through `POST /api/orders` with `is_admin_create: true, items: [], total_price` (client-supplied total).

## 6. Customers, authentication, admin authorization (VERIFIED)
- **There are no customer accounts.** A customer is identified only by `orders.phone` and name. Wishlist is keyed by a random `device_id`. `POST /api/orders/phone-history` returns past `call_status` values per phone. It is reusable for returning-customer and risk signals.
- Admin login (`app/admin/actions.ts:8`): bcrypt check, then **sets cookie `nyvara_admin_session` = the role string** (`'admin'` or `'employee'`). It is unsigned and has no session ID or server-side session.
- `middleware.ts` gates `/admin/*` pages on the presence and value of that cookie. API routes are not gated by middleware.
- Admin identity (which user did what) is not available anywhere after login.

## 7. Delivery, governorates, addresses, payment (VERIFIED)
- Delivery fee to the customer: **0 TND everywhere** (UI text "Gratuit", `OrderDetailsDrawer.tsx:204` `deliveryPrice = 0`). There is no fee table and no per-governorate fees.
- Courier: Cosmos (`api.cosmos.tn`). `COSMOS_CITIES` (24 governorates, ASCII spellings) and `matchCity()` (`api/cosmos/orders/route.ts:7-26`). Note: `matchCity` silently falls back to `'Tunis'` on no match. The AI must validate the governorate strictly instead.
- The address is a single free-text field. `orders.city` actually stores the **governorate**. There is no separate delegation or city field.
- Payment: cash on delivery only. No payment gateway.
- Delivery times: "48h" appears only as editable marketing copy (`homepage_settings`). **It is not an authoritative rule.**

## 8. Existing AI integrations (VERIFIED)
| Integration | File | Notes |
|---|---|---|
| Gemini `gemini-3.5-flash-lite` `generateContent` (REST, `x-goog-api-key`) | `client/src/lib/gemini-image.ts` | Model is hard-coded in a URL constant. Has a good SSRF-safe image fetcher (`fetchProductImage`: https only, host allow-list, `redirect:'error'`, 15 s timeout, 12 MB cap, MIME allow-list). It is reusable for catalog images. |
| Product analysis | `api/analyze-glasses`, `api/admin/bulk-analyze`, `api/admin/fix-ai-quiz` | Admin tools, but **unauthenticated** (see §12). |
| Text embeddings `openai/text-embedding-3-small` via OpenRouter | `client/src/lib/embeddings.ts` | Generated synchronously on product create/update and stored in `products.embedding`. **No code reads it.** It adds latency and cost and sends product data to OpenRouter/OpenAI. |
| Env | `GEMINI_API_KEY`, `OPENROUTER_API_KEY` | Billing tier and data-use settings: **UNKNOWN** |

## 9. File storage (VERIFIED)
Cloudflare R2 through the S3 SDK (`lib/r2.ts`). Public base `https://pub-…r2.dev/nyvarastore` or `assets.nyvara.com`. Env: `R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, R2_KEY_PREFIX, R2_PUBLIC_URL, NEXT_PUBLIC_R2_PUBLIC_BASE_URL`. **The bucket is public-read.** Customer attachments (which can contain personal data) must therefore **not** be stored under the same public prefix. They need a private bucket or prefix with presigned GETs.

## 10. Existing Meta integrations (VERIFIED)
- Pixel: `components/analytics/FacebookPixel.tsx`, `NEXT_PUBLIC_FB_PIXEL_ID`.
- Conversions API: `api/meta/events/route.ts`, Graph `v19.0` (old; current versions should be verified), token in URL query, **debug-logs client IP headers** (line 52) and the full response.
- Catalog feed: `api/meta/feed/route.ts` (public RSS XML; middleware excludes `/api/meta/`). Note: the AI webhook should **not** live under `/api/meta/` by accident of that exclusion. It needs its own deliberate route policy.
- **No Messenger, Instagram or WhatsApp messaging code. No webhook endpoint. No Page or app tokens.**

## 11. Hosting, workers, resources
- Coolify + PostgreSQL on the same host (INFERRED from `lib/db.ts`). There is no Dockerfile, `docker-compose`, `nixpacks.toml` or Coolify config in the repo, so the build method is **UNKNOWN** (likely Nixpacks).
- `npm start` runs an idempotent migration and then `next start`, so there is a single long-lived Node process (good: it allows a second worker process from the same image).
- **No background worker, no cron, no queue.** Cosmos sync is triggered from the admin UI in the browser.
- Server CPU, RAM, disk, Postgres version and pgvector version: **UNKNOWN.** These must be measured before choosing local image embeddings (commands in `NYVARA_AI_IMPLEMENTATION_PLAN.md` §S0).

## 12. Security findings relevant to this feature

> **Update 2026-11-29 (Stage S0, local, not yet deployed):** S-2…S-8 and S-11/S-12 are fixed in code and covered by automated tests. S-1 is fixed in the working tree, but **the password must still be rotated by the owner**. S-9 was kept as a capability link and minimized. S-10 is open (R-9). An additional critical finding, **Next.js 16.2.11 unauthenticated RCE advisories**, was fixed by upgrading to 16.4.6. Full before/after detail, remaining items and the deployment checklist: `docs/security/S0_SECURITY_REPORT.md`.

| # | Severity | Finding | Evidence |
|---|---|---|---|
| S-1 | **Critical** | Production DB credential (user, password, Coolify host) **hard-coded and committed** | `client/check-db.js:2`, commit `252758e`. Must be rotated. Purging it from git history is optional, since it is already exposed to anyone with repo access. |
| S-2 | **Critical** | Admin cookie = plaintext role. Anyone can set `nyvara_admin_session=admin` and get full admin UI access. | `app/admin/actions.ts:22`, `middleware.ts:15` |
| S-3 | **Critical** | Server actions `getEmployeesAction`, `addEmployeeAction`, `removeEmployeeAction`, `deleteProductImageAction` do **no** authorization. Server actions are publicly callable, so anyone can create an admin account. | `app/admin/actions.ts:37-77` |
| S-4 | **Critical** | Unauthenticated PII and admin APIs: `GET/PATCH /api/orders` (every customer's name, phone, address), `GET /api/orders/check-new`, `POST /api/orders/phone-history`, `/api/order-items` (POST/PATCH/DELETE), `POST/PATCH/DELETE /api/products*`, `POST /api/categories`, `PATCH/DELETE /api/categories/[id]`, `PUT /api/homepage-settings`, `POST /api/upload-image`, `/api/cosmos/*`, `/api/admin/*`, `/api/analyze-glasses` (spends the Gemini budget). | grep: only `categories` PATCH, `delete-image` and `upload-url` read the cookie |
| S-5 | High | Public `GET /api/products` and `/api/products/[id]` return `p.*`, including **`cost_price`** and the 1536-float `embedding` | `api/products/route.ts:117` |
| S-6 | High | `POST /api/orders` with `is_admin_create:true, items:[]` accepts an arbitrary `total_price` from anyone. There is no server-side phone, name or governorate validation. | `api/orders/route.ts:130-137` |
| S-7 | Medium | Errors return raw `err.message` (schema leakage). No rate limiting anywhere. | many routes |
| S-8 | Medium | The CAPI route logs IP headers and full Graph responses. The access token is sent in the URL. | `api/meta/events/route.ts:52,105,114` |
| S-9 | Medium | `GET /api/orders/[orderId]` exposes the customer name to anyone holding the UUID (acceptable as a capability link, but **must not** be used by the bot as an authorization method). | |
| S-10 | Low | `next.config.ts` CSP has `'unsafe-eval'`, plus `connect-src http://localhost:*` in production. | |

**Why this blocks the AI feature:** the AI Sales Center will store every customer conversation, phone number, address and photo, and will be able to send messages as the brand. With S-2/S-3/S-4 in place, anyone could read that data or send messages. These are pre-existing issues, and fixing them is a prerequisite (Stage S0). The fixes change auth only, not checkout or inventory behavior.

## 13. Testing infrastructure (VERIFIED)
- `client/scripts/product-availability.test.mjs`, `client/scripts/morphology.test.mjs` use `node:test` + `stripTypeScriptTypes` (needs Node ≥ 22.6/23). Run manually: `node --test client/scripts/*.test.mjs` (Node version on the server: UNKNOWN).
- No integration tests, no DB fixtures, no CI config, no e2e.
- Opportunity: keep `node:test` (zero new dependencies) for unit and integration tests, plus a local Postgres (Docker) seeded from a schema-only dump.

## 14. Reusable assets for the AI agent

| Need | Reuse | Change required |
|---|---|---|
| Variant parsing and availability | `lib/product-availability.ts` (all exports) | none |
| Order creation with stock lock | `POST /api/orders` transaction body | **Extract** into `lib/orders/create-order.ts` (pure move, identical behavior, route calls it) |
| Unit price and quantity breaks | `api/orders/route.ts:183-198` | Extract to `lib/pricing.ts`. Used by both the quote and checkout. |
| Product URL | `getCatalogPresentation()` link logic in `lib/meta-catalog.ts` | Export a small `getProductUrl(product, colorId?)` |
| Governorates | `COSMOS_CITIES` / `CheckoutForm` `CITIES` | Single shared list with alias map (Darija/Arabic/French spellings) |
| Phone rule | `^(?:\+216)?\d{8}$` (`CheckoutForm.tsx:80`) | Move to shared validator, enforce server-side |
| Safe image fetch | `fetchProductImage`, `readInlineImage` in `lib/gemini-image.ts` | Generalize into an AI provider module with configurable model |
| Image processing | `sharp` (already installed at root) | Perceptual hashes and thumbnails |
| Returning-customer signal | `orders.phone` + `phone-history` query | Wrap in an authorized service |
| Similar products | heuristic in `shop/[id]/page.tsx` | Extract and filter by availability |
| Admin UI kit | `AdminShell.tsx`, `admin.module.css`, `ErrorToast`, `SuccessToast`, `StatusDropdown`, `Modal`, `Toggle`, `Badge`, `Button`, lucide icons | Add nav entries |
| Order review | `OrderDetailsDrawer.tsx`, `/admin/orders` | Link AI drafts to the created order |
| pgvector | `products.embedding vector(1536)` (extension appears enabled) | Use a separate `ai_image_index` table, not this column |

## 15. Features that must not change (contract for implementation)
1. Checkout UX, fields and COD flow (`CheckoutForm.tsx`, `/cart`).
2. `POST /api/orders` behavior: server-side pricing, `FOR UPDATE` lock, stock decrement at order creation, error messages and status codes.
3. `lib/product-availability.ts` semantics and its tests.
4. `call_status` workflow, Cosmos dispatch and sync, the `/admin/orders` and `/admin/preparation` pages.
5. Meta Pixel, CAPI and catalog feed output.
6. Product, category and homepage admin pages, and R2 upload paths.
7. Public URLs `/shop/[id]?color=`, `/track/[orderId]`.
8. The existing WhatsApp Business number and app, which stay untouched until the owner explicitly approves.

## 16. Unknowns to resolve
1. Full production schema (FKs, constraints, triggers, numeric types). Needs `pg_dump --schema-only`.
2. Postgres and pgvector versions. Whether `products.embedding` exists in production.
3. Server CPU, RAM, disk and current load. Coolify build pack. Node version.
4. Whether `server/` (Express/Supabase) and the Cloudflare/wrangler deps are deployed.
5. Catalog size (number of products, colors and images). This drives the visual-search choice.
6. Gemini and OpenRouter billing tier and data-use settings.
7. Meta Business Manager state: verified business? Page ↔ Instagram professional account link? Existing Meta app ID (the Pixel and CAPI token belong to some app or dataset)?
8. Current WhatsApp setup: WhatsApp Business **app** on a phone (implied by "do not migrate the existing number")? Number, country, Coexistence eligibility.
9. Whether employees should see the AI inbox (role model).
