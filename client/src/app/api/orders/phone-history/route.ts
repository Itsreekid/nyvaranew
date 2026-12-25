import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { authorize, isUuid, privateJson, serverError, STAFF } from '@/lib/auth';

/** POST /api/orders/phone-history: staff only (order outcomes per customer phone). */
export async function POST(request: NextRequest) {
  const auth = await authorize(STAFF);
  if (!auth.ok) return auth.response;
  try {
    const { phones, orderId } = await request.json().catch(() => ({}));
    const outcome = sql`CASE
      WHEN lower(trim(o.cosmos_status)) IN ('returned','retourné','retournée','return-stock','final-return',
        'received-return','return-in-transfer','rejected','refused') THEN 'returned'
      WHEN lower(trim(o.cosmos_status)) IN ('delivered','livré','livrée') THEN 'delivered'
      WHEN o.call_status IN ('returned','delivered') THEN o.call_status
      WHEN lower(trim(to_jsonb(o)->>'status')) IN ('returned','retourné','retournée') THEN 'returned'
      WHEN lower(trim(to_jsonb(o)->>'status')) IN ('delivered','livré','livrée') THEN 'delivered'
      WHEN lower(trim(to_jsonb(o)->>'status')) IN ('cancelled','canceled','annulé','annulée')
        OR lower(trim(o.cosmos_status)) IN ('cancelled','canceled')
        OR lower(trim(o.call_status)) IN ('cancelled','canceled','annulé','annulée') THEN 'cancelled'
      ELSE coalesce(o.call_status,'pending') END`;
    if (orderId !== undefined) {
      if (!isUuid(orderId)) return privateJson({ error: 'Commande invalide.' }, { status: 400 });
      const history = await sql`
        SELECT o.id, o.created_at, o.total_price, o.archived, ${outcome} AS call_status,
          coalesce(json_agg(json_build_object(
            'quantity', i.quantity, 'quantity_break_price', i.quantity_break_price,
            'selected_color_name', i.selected_color_name,
            'products', json_build_object('title', p.title, 'image_url', p.image_url,
              'price', p.price, 'discount', p.discount)
          ) ORDER BY i.id) FILTER (WHERE i.id IS NOT NULL), '[]') AS order_items
        FROM orders current_order
        JOIN orders o ON nyvara_phone_key(o.phone) = nyvara_phone_key(current_order.phone)
          AND o.id <> current_order.id
        LEFT JOIN order_items i ON i.order_id = o.id
        LEFT JOIN products p ON p.id = i.product_id
        WHERE current_order.id = ${orderId}::uuid
        GROUP BY o.id ORDER BY o.created_at DESC NULLS LAST, o.id`;
      return privateJson({ data: history });
    }
    if (!phones || !Array.isArray(phones) || phones.length === 0) {
      return privateJson({ data: [] });
    }
    if (phones.length > 500 || !phones.every((p: unknown) => typeof p === 'string' && p.length <= 40)) {
      return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 });
    }

    // We only need phone and call_status to calculate the history
    const rows = await sql`
      SELECT o.phone, ${outcome} AS call_status
      FROM orders o
      WHERE nyvara_phone_key(o.phone) IN (
        SELECT nyvara_phone_key(value) FROM unnest(${phones}::text[]) AS numbers(value)
      )
    `;

    return privateJson({ data: rows });
  } catch (err) {
    return serverError('POST /api/orders/phone-history', err);
  }
}
