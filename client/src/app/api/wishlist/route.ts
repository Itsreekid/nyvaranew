import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { serverError } from '@/lib/auth';
import { checkRateLimits, requestIp, RULES, tooManyRequests } from '@/lib/rate-limit';

// PUBLIC, device-scoped: the random device id held by the browser is the only key.
// Only product ids are stored, no personal data.
const validDeviceId = (value: unknown): value is string =>
  typeof value === 'string' && value.length >= 8 && value.length <= 128;
const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function GET(request: NextRequest) {
  try {
    const deviceId = request.nextUrl.searchParams.get('deviceId');
    if (!validDeviceId(deviceId)) return NextResponse.json({ error: 'Device ID required' }, { status: 400 });
    const rows = await sql`SELECT product_id FROM wishlist_items WHERE device_id = ${deviceId}`;
    return NextResponse.json({ device_id: deviceId, product_ids: rows.map((w: any) => w.product_id), count: rows.length }, { headers: NO_STORE });
  } catch (error: any) {
    return serverError('GET /api/wishlist', error, 'Failed to fetch wishlist');
  }
}

export async function POST(request: NextRequest) {
  try {
    const limited = await checkRateLimits([[RULES.publicWrite(), requestIp(request)]]);
    if (limited) return tooManyRequests(limited);
    const body = await request.json().catch(() => null);
    const { device_id, product_id, action } = body ?? {};
    if (!validDeviceId(device_id) || typeof product_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(product_id)) {
      return NextResponse.json({ error: 'Device ID and Product ID required' }, { status: 400 });
    }
    if (action === 'add') {
      await sql`
        INSERT INTO wishlist_items (device_id, product_id, created_at)
        VALUES (${device_id}, ${product_id}, ${new Date().toISOString()})
        ON CONFLICT (device_id, product_id) DO NOTHING`;
      return NextResponse.json({ success: true, action: 'added' });
    }
    if (action === 'remove') {
      await sql`DELETE FROM wishlist_items WHERE device_id = ${device_id} AND product_id = ${product_id}`;
      return NextResponse.json({ success: true, action: 'removed' });
    }
    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (error: any) {
    return serverError('POST /api/wishlist', error, 'Failed to update wishlist');
  }
}
