-- 025 — Storefront campaign (announcement bar + featured pack), admin → Campagne & Pack.
-- One JSON value on the existing homepage_settings row. Additive and idempotent:
-- no existing column, row or data is changed. The app also adds this column itself
-- (ensureHomepageSchema) and reads it defensively, so the site works before and after.
--
-- Shape (validated by src/lib/campaign.ts → readCampaign):
--   { "endsAt": ISO date | null,
--     "announce": { "enabled": bool, "text": string },
--     "pack": { "enabled": bool, "categoryId": string | null, "badge", "title", "subtitle",
--               "navLabel", "ctaLabel": string, "imageUrl": https URL | null, "popup": bool },
--     "updatedAt": ISO date }

BEGIN;
ALTER TABLE homepage_settings
  ADD COLUMN IF NOT EXISTS campaign JSONB NOT NULL DEFAULT '{}'::jsonb;
COMMIT;

-- Rollback (removes the campaign settings only; the storefront then shows no bar and no pack):
--   ALTER TABLE homepage_settings DROP COLUMN IF EXISTS campaign;
-- To only switch the event off without losing the settings, use the admin page or:
--   UPDATE homepage_settings
--   SET campaign = jsonb_set(jsonb_set(campaign, '{announce,enabled}', 'false'), '{pack,enabled}', 'false')
--   WHERE id = 1;
