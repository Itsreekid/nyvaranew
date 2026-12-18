-- Rollback for scripts/022-ai-channels.sql. Drops only the channel tables (no orders or products touched).
DROP TABLE IF EXISTS ai_channel_messages;
DROP TABLE IF EXISTS ai_channel_conversations;
DROP TABLE IF EXISTS ai_channel_accounts;
DELETE FROM ai_usage WHERE source = 'channel';
ALTER TABLE ai_usage DROP CONSTRAINT IF EXISTS ai_usage_source_check;
ALTER TABLE ai_usage ADD CONSTRAINT ai_usage_source_check CHECK (source IN ('lab', 'eval'));
