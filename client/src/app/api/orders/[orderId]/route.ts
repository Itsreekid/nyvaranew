import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { isUuid, serverError } from '@/lib/auth';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store, max-age=0' };

/**
 * GET /api/orders/[orderId]: PUBLIC capability lookup for /track/[orderId].
 * Anyone holding the random order UUID (shown to the customer after checkout)
 * sees the tracking stage only. No phone, address, items or totals are returned.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const { orderId } = await params;
    if (!isUuid(orderId)) return NextResponse.json({ error: 'Order not found' }, { status: 404, headers: NO_STORE });
    const rows = await sql`
      SELECT id, customer_name, cosmos_status, cosmos_barcode
      FROM orders WHERE id = ${orderId}::uuid LIMIT 1
    `;
    if (!rows?.length) return NextResponse.json({ error: 'Order not found' }, { status: 404, headers: NO_STORE });
    return NextResponse.json({ data: rows[0] }, { headers: NO_STORE });
  } catch (err) { return serverError('GET /api/orders/[orderId]', err); }
}
