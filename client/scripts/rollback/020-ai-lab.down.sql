-- Rollback for scripts/020-ai-lab.sql. Drops only AI Lab / AI engine tables.
-- No commerce data (products, orders, customers) is touched.
DROP TABLE IF EXISTS ai_lab_messages;
DROP TABLE IF EXISTS ai_lab_attachments;
DROP TABLE IF EXISTS ai_lab_conversations;
DROP TABLE IF EXISTS ai_vision_cache;
DROP TABLE IF EXISTS ai_image_index;
DROP TABLE IF EXISTS ai_usage;
DROP TABLE IF EXISTS ai_examples;
DROP TABLE IF EXISTS ai_settings;
