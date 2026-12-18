import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { authorize, privateJson, serverError, STAFF } from '@/lib/auth';

/** POST /api/orders/phone-history: staff only (order outcomes per customer phone). */
export async function POST(request: NextRequest) {
  const auth = await authorize(STAFF);
  if (!auth.ok) return auth.response;
  try {
    const { phones } = await request.json().catch(() => ({}));
    if (!phones || !Array.isArray(phones) || phones.length === 0) {
      return privateJson({ data: [] });
    }
    if (phones.length > 500 || !phones.every((p: unknown) => typeof p === 'string' && p.length <= 40)) {
      return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 });
    }

    // We only need phone and call_status to calculate the history
    const rows = await sql`
      SELECT phone, call_status
      FROM orders
      WHERE phone = ANY(${phones}::text[])
    `;

    return privateJson({ data: rows });
  } catch (err) {
    return serverError('POST /api/orders/phone-history', err);
  }
}
