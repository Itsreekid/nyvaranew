import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { authorize, isUuid, privateJson, serverError, STAFF } from '@/lib/auth';

export const dynamic = 'force-dynamic';

// Staff-only order editing (OrderDetailsDrawer). Staff may set manual line
// prices for phone/manual orders, exactly as before. Anonymous callers can no longer.

const optionalText = (value: unknown, max: number) => value == null || (typeof value === 'string' && value.length <= max);
const optionalPrice = (value: unknown) => value == null || (Number.isFinite(Number(value)) && Number(value) >= 0);

/** POST: insert one or many order items */
export async function POST(request: NextRequest) {
  const auth = await authorize(STAFF);
  if (!auth.ok) return auth.response;
  try {
    const body = await request.json();
    const items = Array.isArray(body) ? body : [body];
    if (items.length === 0 || items.length > 100 || !items.every(item => item
      && isUuid(item.order_id) && isUuid(item.product_id)
      && Number.isSafeInteger(item.quantity) && item.quantity >= 1
      && optionalPrice(item.quantity_break_price)
      && optionalText(item.selected_color_name, 200) && optionalText(item.selected_color_hex1, 32)
      && optionalText(item.selected_color_hex2, 32))) {
      return NextResponse.json({ error: 'Articles invalides.' }, { status: 400 });
    }
    const inserted = [];
    for (const item of items) {
      const rows = await sql`
        INSERT INTO order_items
          (order_id, product_id, quantity, quantity_break_price,
           selected_color_name, selected_color_hex1, selected_color_hex2)
        VALUES
          (${item.order_id}, ${item.product_id}, ${item.quantity},
           ${item.quantity_break_price ?? null},
           ${item.selected_color_name ?? null}, ${item.selected_color_hex1 ?? null},
           ${item.selected_color_hex2 ?? null})
        RETURNING *`;
      inserted.push(rows[0]);
    }
    return privateJson({ data: inserted }, { status: 201 });
  } catch (err) { return serverError('POST /api/order-items', err); }
}

/** DELETE: delete items by ids[] */
export async function DELETE(request: NextRequest) {
  const auth = await authorize(STAFF);
  if (!auth.ok) return auth.response;
  try {
    const { ids } = await request.json().catch(() => ({}));
    if (!ids?.length) return privateJson({ success: true });
    if (!Array.isArray(ids) || ids.length > 500 || !ids.every(isUuid)) {
      return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 });
    }
    await sql`DELETE FROM order_items WHERE id = ANY(${ids}::uuid[])`;
    return privateJson({ success: true });
  } catch (err) { return serverError('DELETE /api/order-items', err); }
}

/** PATCH: update one order item */
export async function PATCH(request: NextRequest) {
  const auth = await authorize(STAFF);
  if (!auth.ok) return auth.response;
  try {
    const body = await request.json();
    const { id, quantity, quantity_break_price, selected_color_name, selected_color_hex1, selected_color_hex2 } = body;
    if (!isUuid(id)) return NextResponse.json({ error: 'id required' }, { status: 400 });
    if (!Number.isSafeInteger(quantity) || quantity < 1 || !optionalPrice(quantity_break_price)
      || !optionalText(selected_color_name, 200) || !optionalText(selected_color_hex1, 32) || !optionalText(selected_color_hex2, 32)) {
      return NextResponse.json({ error: 'Article invalide.' }, { status: 400 });
    }
    await sql`
      UPDATE order_items SET
        quantity = ${quantity},
        quantity_break_price = ${quantity_break_price ?? null},
        selected_color_id = CASE
          WHEN selected_color_name IS DISTINCT FROM ${selected_color_name ?? null}
            OR selected_color_hex1 IS DISTINCT FROM ${selected_color_hex1 ?? null}
            OR selected_color_hex2 IS DISTINCT FROM ${selected_color_hex2 ?? null}
          THEN NULL ELSE selected_color_id END,
        selected_color_name = ${selected_color_name ?? null},
        selected_color_hex1 = ${selected_color_hex1 ?? null},
        selected_color_hex2 = ${selected_color_hex2 ?? null}
      WHERE id = ${id}::uuid`;
    return privateJson({ success: true });
  } catch (err) { return serverError('PATCH /api/order-items', err); }
}
