-- AI Sales Agent v1: local intelligence engine + AI Lab ("Tester l'assistant").
-- Additive only: new ai_* tables, no change to existing tables. Idempotent.
-- Playground data is kept in ai_lab_* tables, separate from any future real
-- customer conversations (those will get their own tables when channels are built).
-- Requires PostgreSQL 13+ and migration 010 (admin_users.id uuid).
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f scripts/020-ai-lab.sql
-- Rollback: scripts/rollback/020-ai-lab.down.sql
-- NOT applied to production by Claude. For the local lab it is applied by scripts/ai-lab/dev.mjs.

CREATE TABLE IF NOT EXISTS ai_settings (
  key        text PRIMARY KEY,                 -- 'assistant' | 'limits' | 'vision' | 'pricing'
  value      jsonb NOT NULL,
  version    int NOT NULL DEFAULT 1,
  updated_by uuid REFERENCES admin_users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_examples (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_text text NOT NULL CHECK (length(customer_text) BETWEEN 1 AND 1000),
  reply_text    text NOT NULL CHECK (length(reply_text) BETWEEN 1 AND 1000),
  tags          text[] NOT NULL DEFAULT '{}',
  active        boolean NOT NULL DEFAULT true,
  created_by    uuid REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_usage (
  id                    bigserial PRIMARY KEY,
  source                text NOT NULL CHECK (source IN ('lab', 'eval')),
  conversation_id       uuid,
  purpose               text NOT NULL,   -- constraint ai_usage_purpose_check below (re-created idempotently)
  provider              text NOT NULL,
  model                 text NOT NULL,
  input_tokens          int NOT NULL DEFAULT 0,
  output_tokens         int NOT NULL DEFAULT 0,
  total_tokens          int NOT NULL DEFAULT 0,
  cached_tokens         int NOT NULL DEFAULT 0,
  latency_ms            int,
  status                text NOT NULL CHECK (status IN ('ok', 'error', 'quota', 'limited')),
  error_kind            text,
  estimated_cost_micros bigint NOT NULL DEFAULT 0,   -- USD × 1e6 at the configured paid-tier price (free tier = $0 real)
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_usage_created_idx ON ai_usage (created_at);
-- Allowed purposes (includes 'understand', the AI interpretation step of hybrid/enhanced modes).
-- Dropped and re-added so databases created by an earlier draft of this migration are upgraded too.
ALTER TABLE ai_usage DROP CONSTRAINT IF EXISTS ai_usage_purpose_check;
ALTER TABLE ai_usage ADD CONSTRAINT ai_usage_purpose_check
  CHECK (purpose IN ('reply', 'understand', 'vision_extract', 'vision_compare', 'models'));
-- Which integration made the call. This table belongs to the AI Sales Agent only (key AI_SALES_GEMINI_API_KEY);
-- the existing product image analysis (GEMINI_API_KEY) is never recorded or rate-limited here.
ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS integration text NOT NULL DEFAULT 'sales_agent';

-- Catalog image index for recognition (no vectors: ternary gradient hashes + color grid).
CREATE TABLE IF NOT EXISTS ai_image_index (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  color_id    text,                                  -- id inside products.color_options. NULL = product-level image
  color_key   text GENERATED ALWAYS AS (coalesce(color_id, '')) STORED,
  source      text NOT NULL CHECK (source IN ('main', 'color_1', 'color_2', 'gallery')),
  image_url   text NOT NULL,
  sha256      text,
  signatures  jsonb,                                 -- [{crop, t64, t256, color}] ternary gradient hashes at 4 center crops
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'indexed', 'failed')),
  error       text,
  indexed_at  timestamptz,
  UNIQUE (product_id, image_url, color_key)
);
CREATE INDEX IF NOT EXISTS ai_image_index_product_idx ON ai_image_index (product_id);
CREATE INDEX IF NOT EXISTS ai_image_index_sha_idx ON ai_image_index (sha256);

-- Recognition cache: product/color identification only (prices are always re-read fresh).
CREATE TABLE IF NOT EXISTS ai_vision_cache (
  sha256        text NOT NULL,
  index_version text NOT NULL,
  result        jsonb NOT NULL,
  hits          int NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_hit_at   timestamptz,
  PRIMARY KEY (sha256, index_version)
);

-- AI Lab (playground) conversations: synthetic/test data only.
CREATE TABLE IF NOT EXISTS ai_lab_conversations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title       text NOT NULL DEFAULT 'Nouvelle conversation',
  state       jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by  uuid REFERENCES admin_users(id) ON DELETE SET NULL,
  archived    boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_lab_conversations_updated_idx ON ai_lab_conversations (updated_at DESC) WHERE NOT archived;

CREATE TABLE IF NOT EXISTS ai_lab_attachments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES ai_lab_conversations(id) ON DELETE CASCADE,
  sha256          text NOT NULL,
  mime            text NOT NULL,
  width           int,
  height          int,
  bytes           bytea NOT NULL,                    -- normalized JPEG (≤ 1280 px), metadata stripped
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_lab_messages (
  id                bigserial PRIMARY KEY,
  conversation_id   uuid NOT NULL REFERENCES ai_lab_conversations(id) ON DELETE CASCADE,
  role              text NOT NULL CHECK (role IN ('user', 'assistant')),
  text              text NOT NULL DEFAULT '' CHECK (length(text) <= 4000),
  attachment_id     uuid REFERENCES ai_lab_attachments(id) ON DELETE SET NULL,
  cards             jsonb NOT NULL DEFAULT '[]'::jsonb,
  images            jsonb NOT NULL DEFAULT '[]'::jsonb,
  diagnostics       jsonb,
  client_request_id text,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_lab_messages_conv_idx ON ai_lab_messages (conversation_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS ai_lab_messages_request_uid
  ON ai_lab_messages (conversation_id, client_request_id, role) WHERE client_request_id IS NOT NULL;
