-- Rollback for scripts/010-admin-auth.sql.
-- Run ONLY after the previous (pre-S0) application image is redeployed, because
-- S0 code cannot log anyone in without these tables (it fails closed).
-- Dropping them logs out every admin and discards login-attempt history. No business data is affected.
DROP TABLE IF EXISTS admin_login_attempts;
DROP TABLE IF EXISTS admin_sessions;
