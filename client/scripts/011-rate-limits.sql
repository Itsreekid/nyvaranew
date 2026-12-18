-- Stage S0.1: PostgreSQL-backed fixed-window rate limiting (no Redis).
-- Additive only. Idempotent. Safe to apply before or after deploying the code:
-- the limiter fails OPEN (logs a warning) when the table is missing.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f scripts/011-rate-limits.sql
-- Rollback: scripts/rollback/011-rate-limits.down.sql

CREATE TABLE IF NOT EXISTS rate_limit_hits (
  bucket       text        NOT NULL,   -- e.g. 'checkout:ip:<salted sha256>' (no raw IPs or phones)
  window_start timestamptz NOT NULL,
  hits         integer     NOT NULL DEFAULT 1,
  PRIMARY KEY (bucket, window_start)
);
CREATE INDEX IF NOT EXISTS rate_limit_hits_window_idx ON rate_limit_hits (window_start);
