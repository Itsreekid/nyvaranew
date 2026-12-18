import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { isUuid, serverError } from '@/lib/auth';

/** POST: public. Gallery image URLs for several products (non-sensitive catalog data). */
export async function POST(req: NextRequest) {
  try {
    const { ids } = await req.json().catch(() => ({}));
    if (!ids?.length) return NextResponse.json({ data: [] });
    if (!Array.isArray(ids) || ids.length > 500 || !ids.every(isUuid)) {
      return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 });
    }
    const rows = await sql`
      SELECT product_id, image_url FROM product_images
      WHERE product_id = ANY(${ids}::uuid[])
      ORDER BY sort_order ASC`;
    return NextResponse.json({ data: rows });
  } catch (err) { return serverError('POST /api/products/gallery-batch', err); }
}
