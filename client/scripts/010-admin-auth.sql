-- Stage S0: server-side admin sessions and login throttling.
-- Additive only. It does not modify any existing table. Idempotent.
-- Requires PostgreSQL 13+ (gen_random_uuid built in) and admin_users.id of type uuid.
-- Apply MANUALLY after a backup and BEFORE deploying the S0 application code:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f scripts/010-admin-auth.sql
-- Rollback: scripts/rollback/010-admin-auth.down.sql

CREATE TABLE IF NOT EXISTS admin_sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash    bytea NOT NULL UNIQUE,          -- sha256(cookie token); the raw token is never stored
  admin_user_id uuid NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  role          text NOT NULL,                  -- informational snapshot; authorization re-reads admin_users.role
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  revoked_at    timestamptz,
  ip_hash       bytea,
  user_agent    text
);
CREATE INDEX IF NOT EXISTS admin_sessions_user_active_idx
  ON admin_sessions (admin_user_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS admin_sessions_expires_idx ON admin_sessions (expires_at);

CREATE TABLE IF NOT EXISTS admin_login_attempts (
  id           bigserial PRIMARY KEY,
  attempted_at timestamptz NOT NULL DEFAULT now(),
  username_key bytea NOT NULL,                  -- salted sha256 of the normalized username
  ip_key       bytea,                           -- salted sha256 of the client IP
  success      boolean NOT NULL
);
CREATE INDEX IF NOT EXISTS admin_login_attempts_user_idx ON admin_login_attempts (username_key, attempted_at DESC);
CREATE INDEX IF NOT EXISTS admin_login_attempts_ip_idx ON admin_login_attempts (ip_key, attempted_at DESC);
