import { NextRequest, NextResponse } from 'next/server';
import { syncShipments } from '@/lib/cosmos-sync';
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
    let stale = false;
    try {
      const result = await syncShipments(orderId);
      stale = result.unmatched > 0;
    } catch {
      stale = true;
    }
    const rows = await sql`
      SELECT id, customer_name, cosmos_barcode,
        CASE WHEN coalesce(lower(trim(cosmos_status)), '') IN ('','pending','en attente','confirmed')
          THEN CASE WHEN call_status IN ('packed','delivered','returned','confirmed') THEN call_status
            WHEN call_status = 'rejected' AND cosmos_barcode IS NULL THEN 'cancelled'
            ELSE cosmos_status END
          ELSE cosmos_status END AS cosmos_status
      FROM orders WHERE id = ${orderId}::uuid LIMIT 1
    `;
    if (!rows?.length) return NextResponse.json({ error: 'Order not found' }, { status: 404, headers: NO_STORE });
    return NextResponse.json({ data: rows[0], stale }, { headers: NO_STORE });
  } catch (err) { return serverError('GET /api/orders/[orderId]', err); }
}
