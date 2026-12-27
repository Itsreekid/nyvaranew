-- 026 — Per-product display choices (admin → Produits).
-- Additive and idempotent: no existing column, price, discount, stock or row value is changed.
-- Back up first (see the note at the end). The site works before and after this script; until it
-- runs, no feature icon is shown and the first photo is chosen automatically.
--
--   confirmed_features : features the owner confirms for this product. Empty by default.
--   first_image_url    : photo shown first on the product page. NULL = automatic.

BEGIN;
SET LOCAL lock_timeout = '10s';
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS confirmed_features TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS first_image_url TEXT;
COMMIT;

-- Rollback: scripts/rollback/026-product-display.down.sql
-- Backup, from the server terminal, before running it:
--   pg_dump "$DATABASE_URL" -Fc -f nyvara-before-026.dump
