-- READ-ONLY report (owner-run). Identifies product ratings/review counts that are
-- likely AI-generated: the pre-S0 analysis prompt produced rating 4.2–4.9 and
-- review_count 20–200, and the admin form auto-filled them. It changes NOTHING.
--   psql "$DATABASE_URL" -f scripts/report-generated-ratings.sql
-- There are no review records in the database at all, so EVERY non-null rating is
-- unsupported by real reviews. The "matches_ai_pattern" flag only shows the most likely AI fills.

SELECT
  p.id,
  p.title,
  p.rating,
  p.review_count,
  p.created_at,
  (p.rating BETWEEN 4.2 AND 4.9 AND p.review_count BETWEEN 20 AND 200) AS matches_ai_pattern
FROM products p
WHERE p.rating IS NOT NULL OR p.review_count IS NOT NULL
ORDER BY matches_ai_pattern DESC, p.created_at DESC;

SELECT
  count(*) FILTER (WHERE rating IS NOT NULL OR review_count IS NOT NULL)            AS products_showing_ratings,
  count(*) FILTER (WHERE rating BETWEEN 4.2 AND 4.9 AND review_count BETWEEN 20 AND 200) AS matching_ai_pattern,
  count(*)                                                                         AS total_products
FROM products;
