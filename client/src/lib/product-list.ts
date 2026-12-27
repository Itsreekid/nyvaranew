import { sql } from '@/lib/db';
import { normalizeFrameShape } from '@/lib/morphology';
import { getMorphologyRecommendations, parseMorphologyQuiz } from '@/lib/morphology-quiz';
import { toPublicProduct } from '@/lib/public-product';
import type { Product } from '@/types';

type Shape = (row: Record<string, unknown>) => Partial<Record<string, unknown>>;
export interface ProductList {
  data: Partial<Record<string, unknown>>[];
  count: number;
  alternatives?: Partial<Record<string, unknown>>[];
  quiz?: { strongCount: number; alternativeCount: number };
}

/**
 * Product listing shared by GET /api/products and the pages that render products on the
 * server. `shape` is the field allow-list. Returns null when the quiz answers are invalid.
 */
export async function listProducts(searchParams: URLSearchParams, shape: Shape = toPublicProduct): Promise<ProductList | null> {
  const category_id = searchParams.get("category_id");
  const quiz = parseMorphologyQuiz(searchParams.get("quiz"));
  if (searchParams.has("quiz") && (!quiz || searchParams.getAll("quiz").length !== 1)) {
    return null;
  }
  const gender = quiz?.gender ?? searchParams.get("gender");
  const search = searchParams.get("search");
  const sort = searchParams.get("sort") || "newest";
  const page = Math.max(0, parseInt(searchParams.get("page") || "0") || 0);
  const requestedPageSize = parseInt(searchParams.get("pageSize") || searchParams.get("limit") || "20") || 20;
  const pageSize = Math.min(Math.max(1, requestedPageSize), 100);
  const offset = page * pageSize;
  const min_price = searchParams.get("min_price");
  const max_price = searchParams.get("max_price");

  // Build WHERE clauses dynamically
  const conditions: string[] = [];
  const params: any[] = [];
  let paramIdx = 1;

  if (category_id) {
    conditions.push(`p.category_id = $${paramIdx++}`);
    params.push(category_id);
  }
  if (gender && gender !== "all") {
    conditions.push(quiz ? `(p.gender = $${paramIdx++} OR p.gender = 'unisex')` : `p.gender = $${paramIdx++}`);
    params.push(gender);
  }
  if (search) {
    conditions.push(`p.title ILIKE $${paramIdx++}`);
    params.push(`%${search}%`);
  }
  if (min_price) {
    conditions.push(`COALESCE(p.final_price, p.price) >= $${paramIdx++}`);
    params.push(min_price);
  }
  if (max_price) {
    conditions.push(`COALESCE(p.final_price, p.price) <= $${paramIdx++}`);
    params.push(max_price);
  }
  const frame_shape = searchParams.get("frame_shape");
  const normalizedShape = normalizeFrameShape(frame_shape);
  if (frame_shape && !normalizedShape && !quiz) {
    conditions.push(`p.frame_shape = $${paramIdx++}`);
    params.push(frame_shape);
  }

  const filterInMemory = Boolean(quiz || normalizedShape);
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  // Determine ORDER BY
  let orderBy = "p.created_at DESC";
  if (sort === "name_asc") orderBy = "p.title ASC";
  else if (sort === "price_asc" || sort === "price-asc") orderBy = "p.price ASC";
  else if (sort === "price_desc" || sort === "price-desc") orderBy = "p.price DESC";
  else if (sort === "tendance") orderBy = "p.review_count DESC NULLS LAST, p.rating DESC NULLS LAST";

  if (!quiz && searchParams.get("outOfStockLast") === "true") {
    // Match the whole-product availability shown on shop cards.
    orderBy = `(p.is_active IS FALSE
      OR COALESCE((SELECT bool_and(color->'isAvailable' = 'false'::jsonb IS TRUE)
          FROM LATERAL (
            SELECT CASE
              WHEN jsonb_typeof(p.color_options::jsonb) = 'array' THEN p.color_options::jsonb
              WHEN jsonb_typeof(p.color_options::jsonb) = 'string'
                AND left(ltrim(p.color_options::jsonb #>> '{}'), 1) = '['
                AND right(rtrim(p.color_options::jsonb #>> '{}'), 1) = ']'
                THEN (p.color_options::jsonb #>> '{}')::jsonb
              ELSE '[]'::jsonb
            END AS variants
          ) AS stored
          CROSS JOIN LATERAL jsonb_array_elements(stored.variants) AS colors(color)
          WHERE jsonb_typeof(color->'id') = 'string' AND color->>'id' <> ''),
        COALESCE(p.stock, 0) <= 0 AND p.allow_unlimited_stock IS NOT TRUE)
      ) ASC, ${orderBy}`;
  }

  const noLimit = searchParams.get("noLimit") === "true";

  // Count query
  const countRows = filterInMemory ? [] : await sql.unsafe(
    `SELECT COUNT(*) as total FROM products p ${whereClause}`,
    params
  );
  const total = parseInt(countRows[0]?.total || "0");

  // Data query
  let limitClause = "";
  let dataParams = [...params];

  if (!noLimit && !filterInMemory) {
    limitClause = `LIMIT $${paramIdx++} OFFSET $${paramIdx++}`;
    dataParams.push(pageSize, offset);
  }

  const rows = await sql.unsafe<Product[]>(
    `SELECT
      p.*,
      json_build_object('id', c.id, 'name', c.name) AS categories
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     ${whereClause}
     ORDER BY ${orderBy}, p.id ASC
     ${limitClause}`,
    dataParams
  );

  const shapeAll = (list: Product[]) => list.map(row => shape(row as unknown as Record<string, unknown>));

  if (filterInMemory) {
    const filtered = normalizedShape ? rows.filter(row => normalizeFrameShape(row.frame_shape) === normalizedShape) : rows;
    if (quiz) {
      const { strong, alternatives } = getMorphologyRecommendations(filtered, quiz);
      const end = offset + pageSize;
      return {
        data: shapeAll(noLimit ? strong : strong.slice(offset, end)),
        alternatives: shapeAll(noLimit ? alternatives : alternatives.slice(
          Math.max(0, offset - strong.length), Math.max(0, end - strong.length),
        )),
        count: strong.length + alternatives.length,
        quiz: { strongCount: strong.length, alternativeCount: alternatives.length },
      };
    }
    return { data: shapeAll(noLimit ? filtered : filtered.slice(offset, offset + pageSize)), count: filtered.length };
  }
  return { data: shapeAll(rows), count: total };
}

/** Public listing for server-rendered pages, in the exact JSON form the browser gets from the API. */
export async function listPublicProducts(query: string): Promise<{ data: Product[]; count: number }> {
  const result = await listProducts(new URLSearchParams(query));
  return JSON.parse(JSON.stringify({ data: result?.data ?? [], count: result?.count ?? 0 }));
}
