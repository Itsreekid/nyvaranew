import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { ADMIN_ONLY, authorize, isUuid, serverError } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/** GET: public gallery image URLs for a product (same data the product page shows). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ data: [] });
    const rows = await sql`SELECT id, image_url, sort_order FROM product_images WHERE product_id = ${id}::uuid ORDER BY sort_order ASC`;
    return NextResponse.json({ data: rows });
  } catch (err) { return serverError('GET /api/products/[id]/images', err); }
}

/** POST: admin only. Attach an uploaded image to the product gallery. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize(ADMIN_ONLY);
  if (!auth.ok) return auth.response;
  try {
    const { id } = await params;
    const { image_url, sort_order } = await req.json();
    if (!isUuid(id) || typeof image_url !== 'string' || !/^https:\/\//i.test(image_url) || image_url.length > 2000
      || (sort_order != null && !Number.isSafeInteger(sort_order))) {
      return NextResponse.json({ error: 'Image invalide.' }, { status: 400 });
    }
    const rows = await sql`
      INSERT INTO product_images (product_id, image_url, sort_order)
      VALUES (${id}::uuid, ${image_url}, ${sort_order ?? 0}) RETURNING *`;
    return NextResponse.json({ data: rows[0] }, { status: 201 });
  } catch (err) { return serverError('POST /api/products/[id]/images', err); }
}
