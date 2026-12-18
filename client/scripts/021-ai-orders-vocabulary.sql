-- AI Sales Agent v1.1: order taking in conversations + learned vocabulary.
-- Additive only: two new ai_* tables, no change to existing tables. Idempotent.
-- Requires migrations 010 (admin_users) and 020 (ai_lab_*).
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f scripts/021-ai-orders-vocabulary.sql
-- Rollback: scripts/rollback/021-ai-orders-vocabulary.down.sql
-- NOT applied to production by Claude. For the local lab it is applied by scripts/ai-lab/dev.mjs.

-- Orders collected by the assistant. In "draft" mode (production default) a team member
-- reviews each one and creates the real order with one click (same checkout rules as the website).
-- In "create" mode the real order is created at once and linked here.
-- Contains customer contact details: admin-only API, never sent to an AI provider.
CREATE TABLE IF NOT EXISTS ai_order_drafts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id  uuid,                                   -- ai_lab_conversations.id (lab) or a future channel conversation
  source           text NOT NULL DEFAULT 'lab' CHECK (source IN ('lab', 'eval', 'channel')),
  items            jsonb NOT NULL,                         -- [{product_id, title, color_id, color_name, quantity, unit_price, total}]
  customer_name    text NOT NULL CHECK (length(customer_name) <= 120),
  phone            text NOT NULL CHECK (length(phone) <= 20),
  city             text NOT NULL CHECK (length(city) <= 60),  -- governorate, as at checkout
  address          text NOT NULL CHECK (length(address) <= 500),
  total_price      numeric(12,3) NOT NULL,                 -- quote at confirmation (the real order recomputes it)
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'created', 'rejected', 'failed')),
  order_id         uuid REFERENCES orders(id) ON DELETE SET NULL,
  error            text,
  decided_by       uuid REFERENCES admin_users(id) ON DELETE SET NULL,
  decided_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_order_drafts_status_idx ON ai_order_drafts (status, created_at DESC);

-- Vocabulary the assistant learns. Only 'approved' rows change its behavior.
-- 'suggested' rows come from conversations (words it did not know) and wait for an admin.
CREATE TABLE IF NOT EXISTS ai_vocabulary (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  term        text NOT NULL CHECK (length(term) BETWEEN 2 AND 80),
  normalized  text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('intent', 'color', 'category', 'governorate', 'product', 'unclassified')),
  value       text,                                       -- intent key, color key, category key, governorate name, product id
  status      text NOT NULL DEFAULT 'suggested' CHECK (status IN ('approved', 'suggested', 'rejected')),
  source      text NOT NULL DEFAULT 'admin' CHECK (source IN ('admin', 'ai', 'local')),
  example     text CHECK (length(example) <= 300),        -- redacted customer message where it was seen
  hint        jsonb,                                      -- AI interpretation that suggested it
  hits        int NOT NULL DEFAULT 1,
  created_by  uuid REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'approved' OR (kind <> 'unclassified' AND value IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS ai_vocabulary_term_idx ON ai_vocabulary (normalized);
CREATE INDEX IF NOT EXISTS ai_vocabulary_status_idx ON ai_vocabulary (status, hits DESC);
