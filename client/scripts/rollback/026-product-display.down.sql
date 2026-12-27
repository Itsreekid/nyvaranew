-- Rollback of 026: removes the confirmed features and first-photo choices only.
BEGIN;
ALTER TABLE products
  DROP COLUMN IF EXISTS confirmed_features,
  DROP COLUMN IF EXISTS first_image_url;
COMMIT;
