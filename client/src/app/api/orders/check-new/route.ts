import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { authorize, privateJson, serverError, STAFF } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/** GET /api/orders/check-new: staff only (new-order notifications with customer details). */
export async function GET(request: NextRequest) {
  const auth = await authorize(STAFF);
  if (!auth.ok) return auth.response;
  try {
    const since = request.nextUrl.searchParams.get('since');
    if (!since) {
      const rows = await sql`SELECT id FROM orders ORDER BY created_at DESC LIMIT 1`;
      return privateJson({ newOrders: [], latestId: rows[0]?.id ?? null });
    }
    if (Number.isNaN(Date.parse(since))) return NextResponse.json({ error: 'since invalide' }, { status: 400 });
    const newOrders = await sql`
      SELECT id, customer_name, customer_email, phone, city, postal_code,
             country, total_price, created_at, cosmos_status, address
      FROM orders WHERE created_at > ${since}::timestamptz
      ORDER BY created_at ASC
      LIMIT 200`;
    return privateJson({ newOrders });
  } catch (err) { return serverError('GET /api/orders/check-new', err); }
}
