-- AI Sales Agent v1.2: Messenger + Instagram channels (Meta), real customer conversations.
-- Additive: three new ai_* tables, plus the ai_usage source check widened to 'channel'. Idempotent.
-- Kept separate from the AI Lab tables (ai_lab_*): real customers never mix with test conversations.
-- Requires migrations 010, 020 and 021.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f scripts/022-ai-channels.sql
-- Rollback: scripts/rollback/022-ai-channels.down.sql
-- NOT applied to production by Claude.

-- One row per connected Facebook Page (messenger) or Instagram professional account (instagram).
CREATE TABLE IF NOT EXISTS ai_channel_accounts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform         text NOT NULL CHECK (platform IN ('messenger', 'instagram')),
  external_id      text NOT NULL,              -- Page id (messenger) or Instagram account id (instagram)
  page_id          text NOT NULL,              -- the Facebook Page whose token sends the replies
  name             text,                       -- Page name or @username
  token_enc        text NOT NULL,              -- Page access token, AES-256-GCM (AI_TOKEN_ENCRYPTION_KEY)
  mode             text NOT NULL DEFAULT 'read_only' CHECK (mode IN ('off', 'read_only', 'ai')),
  status           text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'error', 'disconnected')),
  last_error       text,
  last_event_at    timestamptz,
  connected_by     uuid REFERENCES admin_users(id) ON DELETE SET NULL,
  connected_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (platform, external_id)
);

CREATE TABLE IF NOT EXISTS ai_channel_conversations (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id                uuid NOT NULL REFERENCES ai_channel_accounts(id) ON DELETE CASCADE,
  external_user_id          text NOT NULL,     -- PSID (Messenger) / IGSID (Instagram)
  state                     jsonb NOT NULL DEFAULT '{}'::jsonb,   -- assistant memory
  ai_paused_until           timestamptz,       -- a human is handling this customer
  last_customer_message_at  timestamptz,       -- Meta 24-hour reply window
  last_message_at           timestamptz NOT NULL DEFAULT now(),
  unread                    int NOT NULL DEFAULT 0,
  created_at                timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, external_user_id)
);
CREATE INDEX IF NOT EXISTS ai_channel_conversations_recent_idx ON ai_channel_conversations (last_message_at DESC);

CREATE TABLE IF NOT EXISTS ai_channel_messages (
  id               bigserial PRIMARY KEY,
  conversation_id  uuid NOT NULL REFERENCES ai_channel_conversations(id) ON DELETE CASCADE,
  direction        text NOT NULL CHECK (direction IN ('in', 'out')),
  author           text NOT NULL CHECK (author IN ('customer', 'ai', 'human')),
  text             text NOT NULL DEFAULT '' CHECK (length(text) <= 4000),
  attachments      jsonb,                      -- [{type, url}] as received
  cards            jsonb,
  external_mid     text UNIQUE,                -- Meta message id (duplicate-delivery protection)
  status           text NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'sent', 'failed', 'skipped')),
  error            text,
  diagnostics      jsonb,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_channel_messages_conv_idx ON ai_channel_messages (conversation_id, id);

-- Usage of the Sales Agent key may now come from real channels.
ALTER TABLE ai_usage DROP CONSTRAINT IF EXISTS ai_usage_source_check;
ALTER TABLE ai_usage ADD CONSTRAINT ai_usage_source_check CHECK (source IN ('lab', 'eval', 'channel'));
