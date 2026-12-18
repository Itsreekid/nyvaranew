-- Rollback for scripts/021-ai-orders-vocabulary.sql. Drops only the two AI tables.
-- Real orders created from a draft stay in `orders` (only the link row is removed).
DROP TABLE IF EXISTS ai_vocabulary;
DROP TABLE IF EXISTS ai_order_drafts;
