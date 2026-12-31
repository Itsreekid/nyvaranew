import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { headers } from "next/headers";
import { MORPHOLOGY_NOT_SPECIFIED, normalizeMorphology } from '@/lib/morphology';
import { listProducts } from '@/lib/product-list';
import { ADMIN_ONLY, authorize, getStaffSession, serverError } from '@/lib/auth';
import { toAdminProduct, toPublicProduct } from '@/lib/public-product';
import { prepareProductDisplay } from '@/lib/product-display-columns';

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * GET /api/products
 * Query params: category_id, gender, search, sort, page, pageSize, limit
 */
export async function GET(request: NextRequest) {
  try {
    headers(); // FORCE DYNAMIC RENDERING
    // Public callers get an explicit field allow-list. Admins also get cost data.
    const session = await getStaffSession();
    const shape = session?.role === 'admin' ? toAdminProduct : toPublicProduct;
    const url = new URL(request.url);
    const searchParams = url.searchParams;
    const result = await listProducts(searchParams, shape);
    if (!result) return NextResponse.json({ error: "Réponses du quiz invalides. Recommencez le quiz." }, { status: 400 });
    return NextResponse.json(result, { headers: { Vary: 'Cookie' } });
  } catch (err: any) {
    return serverError('GET /api/products', err);
  }
}

import { generateProductEmbedding } from '@/lib/embeddings';

/**
 * POST /api/products: admin only. Create a new product.
 */
export async function POST(request: NextRequest) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const body = await request.json();
    const {
      title, price, final_price, cost_price, stock, discount, description,
      image_url, gender, category_id, badge, features, rating, review_count,
      specs, color_options, quantity_breaks, is_active, allow_unlimited_stock,
      frame_shape, style_vibe, optical_fit, ideal_faces
    } = body;

    const morphology = normalizeMorphology({ frame_shape, style_vibe, optical_fit, ideal_faces });

    const saveDisplay = await prepareProductDisplay(body);
    // No stock number given: the product is not counted and never sells out.

    // Generate vector embedding
    const embedding = await generateProductEmbedding(body);
    const embeddingStr = embedding ? JSON.stringify(embedding) : null;

    const rows = await sql`
      INSERT INTO products
        (title, price, final_price, cost_price, stock, discount, description,
         image_url, gender, category_id, badge, features, rating, review_count,
         specs, color_options, quantity_breaks, is_active, allow_unlimited_stock,
         frame_shape, style_vibe, optical_fit, ideal_faces, embedding)
      VALUES
        (${title}, ${price}, ${final_price ?? null}, ${cost_price ?? null},
         ${stock ?? 0}, ${discount ?? null}, ${description ?? null},
         ${image_url ?? null}, ${gender ?? "unisex"}, ${category_id ?? null},
         ${badge ?? null}, ${features ?? null}, ${rating ?? null},
         ${review_count ?? null},
         ${specs ? JSON.stringify(specs) : null},
         ${color_options ? JSON.stringify(color_options) : null},
         ${quantity_breaks ? JSON.stringify(quantity_breaks) : null},
         ${is_active ?? true}, ${allow_unlimited_stock ?? stock == null},
         ${frame_shape === MORPHOLOGY_NOT_SPECIFIED ? frame_shape : morphology.frame_shape},
         ${style_vibe === MORPHOLOGY_NOT_SPECIFIED ? style_vibe : morphology.style_vibe},
         ${optical_fit === MORPHOLOGY_NOT_SPECIFIED ? optical_fit : morphology.optical_fit},
         ${morphology.ideal_faces.length || Array.isArray(ideal_faces) ? sql.array(morphology.ideal_faces, 25) : null},
         ${embeddingStr})
      RETURNING *
    `;
    await saveDisplay(rows[0].id);
    return NextResponse.json({ data: toAdminProduct(rows[0]) }, { status: 201, headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err: any) {
    // Admin-only: keep the database message so the product form can show it.
    console.error("[API POST /products] Error:", err.message);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
