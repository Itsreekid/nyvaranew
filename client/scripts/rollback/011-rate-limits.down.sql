-- Rollback for scripts/011-rate-limits.sql. Removes only counters. No business data.
DROP TABLE IF EXISTS rate_limit_hits;
