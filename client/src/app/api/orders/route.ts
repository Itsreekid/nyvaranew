import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { authorize, getStaffSession, isUuid, privateJson, serverError, STAFF } from '@/lib/auth';
import { createOrderRecord } from '@/lib/orders/create';
import { validateCheckoutCustomer, validateCheckoutItems, validateStaffOrderFields } from '@/lib/validation/checkout';
import { checkRateLimits, requestIp, RULES, tooManyRequests } from '@/lib/rate-limit';
import type { CreateOrderPayload } from '@/types';

export const dynamic = 'force-dynamic';

/**
 * GET /api/orders: staff only (customer names, phones, addresses).
 * Query params: page, pageSize, archived (bool), search, includeItems (bool), limit
 */
export async function GET(request: NextRequest) {
  const auth = await authorize(STAFF);
  if (!auth.ok) return auth.response;
  try {
    const sp = request.nextUrl.searchParams;
    const page = Math.max(0, parseInt(sp.get('page') || '0') || 0);
    const requestedPageSize = parseInt(sp.get('pageSize') || sp.get('limit') || '10') || 10;
    const pageSize = Math.min(Math.max(1, requestedPageSize), 100);
    const offset = page * pageSize;
    const archived = sp.get('archived') === 'true';
    const search = sp.get('search') || '';
    const status = sp.get('status') || '';

    // Build search condition
    let countRows, rows, total;
    if (search.trim()) {
      const q = `%${search.trim()}%`;
      countRows = await sql`
        SELECT COUNT(*) AS total FROM orders
        WHERE archived = ${archived}
        AND (customer_name ILIKE ${q} OR phone ILIKE ${q})
        AND (
          ${status} = '' 
          OR (${status} = 'attempts' AND COALESCE(call_status, 'pending') LIKE 'attempt_%')
          OR (${status} != 'attempts' AND COALESCE(call_status, 'pending') = ${status})
        )`;
      total = parseInt(countRows[0]?.total || '0');

      rows = await sql`
        SELECT o.*,
          COALESCE(
            json_agg(
              json_build_object(
                'id', oi.id, 'product_id', oi.product_id, 'quantity', oi.quantity,
                'quantity_break_price', oi.quantity_break_price,
                'selected_color_id', to_jsonb(oi)->>'selected_color_id',
                'selected_color_name', oi.selected_color_name,
                'selected_color_hex1', oi.selected_color_hex1,
                'selected_color_hex2', oi.selected_color_hex2,
                'products', json_build_object('id', p.id, 'title', p.title, 'price', p.price,
                  'discount', p.discount, 'image_url', p.image_url,
                  'color_options', p.color_options, 'quantity_breaks', p.quantity_breaks)
              ) ORDER BY oi.id
            ) FILTER (WHERE oi.id IS NOT NULL),
            '[]'
          ) AS order_items
        FROM orders o
        LEFT JOIN order_items oi ON oi.order_id = o.id
        LEFT JOIN products p ON p.id = oi.product_id
        WHERE o.archived = ${archived}
        AND (o.customer_name ILIKE ${q} OR o.phone ILIKE ${q})
        AND (
          ${status} = '' 
          OR (${status} = 'attempts' AND COALESCE(o.call_status, 'pending') LIKE 'attempt_%')
          OR (${status} != 'attempts' AND COALESCE(o.call_status, 'pending') = ${status})
        )
        GROUP BY o.id
        ORDER BY o.created_at DESC
        LIMIT ${pageSize} OFFSET ${offset}`;
    } else {
      countRows = await sql`
        SELECT COUNT(*) AS total FROM orders 
        WHERE archived = ${archived}
        AND (
          ${status} = '' 
          OR (${status} = 'attempts' AND COALESCE(call_status, 'pending') LIKE 'attempt_%')
          OR (${status} != 'attempts' AND COALESCE(call_status, 'pending') = ${status})
        )`;
      total = parseInt(countRows[0]?.total || '0');

      rows = await sql`
        SELECT o.*,
          COALESCE(
            json_agg(
              json_build_object(
                'id', oi.id, 'product_id', oi.product_id, 'quantity', oi.quantity,
                'quantity_break_price', oi.quantity_break_price,
                'selected_color_id', to_jsonb(oi)->>'selected_color_id',
                'selected_color_name', oi.selected_color_name,
                'selected_color_hex1', oi.selected_color_hex1,
                'selected_color_hex2', oi.selected_color_hex2,
                'products', json_build_object('id', p.id, 'title', p.title, 'price', p.price,
                  'discount', p.discount, 'image_url', p.image_url,
                  'color_options', p.color_options, 'quantity_breaks', p.quantity_breaks)
              ) ORDER BY oi.id
            ) FILTER (WHERE oi.id IS NOT NULL),
            '[]'
          ) AS order_items
        FROM orders o
        LEFT JOIN order_items oi ON oi.order_id = o.id
        LEFT JOIN products p ON p.id = oi.product_id
        WHERE o.archived = ${archived}
        AND (
          ${status} = '' 
          OR (${status} = 'attempts' AND COALESCE(o.call_status, 'pending') LIKE 'attempt_%')
          OR (${status} != 'attempts' AND COALESCE(o.call_status, 'pending') = ${status})
        )
        GROUP BY o.id
        ORDER BY o.created_at DESC
        LIMIT ${pageSize} OFFSET ${offset}`;
    }

    return privateJson({ data: rows, count: total });
  } catch (err) {
    return serverError('GET /api/orders', err);
  }
}

/**
 * POST /api/orders: create a new order.
 *
 * Public website checkout: prices, discounts, quantity breaks, delivery and the
 * total are computed here from the database. Client-sent totals are ignored.
 *
 * Staff manual creation (OrderDetailsDrawer "create" mode, phone orders) may set
 * a manual total with no items. That privilege comes ONLY from a verified staff
 * session. The `is_admin_create` body flag just states the intent and grants nothing.
 */
export async function POST(request: NextRequest) {
  let payload: CreateOrderPayload & { is_admin_create?: unknown; total_price?: unknown };
  try {
    payload = await request.json();
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('not an object');
  } catch {
    return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 });
  }
  try {
    const { customer_name, customer_email, phone, city, postal_code, country, address, items } = payload;

    let staffCreate = false;
    let providedTotal = 0;
    if (payload.is_admin_create !== undefined && payload.is_admin_create !== false) {
      const staff = await getStaffSession();
      if (!staff) return NextResponse.json({ error: 'Action réservée au personnel.' }, { status: 403 });
      staffCreate = true;
      const fieldError = validateStaffOrderFields(payload as unknown as Record<string, unknown>);
      if (fieldError) return NextResponse.json({ error: fieldError }, { status: 400 });
      const total = Number(payload.total_price ?? 0);
      if (!Number.isFinite(total) || total < 0 || total > 1_000_000) {
        return NextResponse.json({ error: 'Total invalide.' }, { status: 400 });
      }
      providedTotal = total;
    } else {
      const customerError = validateCheckoutCustomer(payload as unknown as Record<string, unknown>);
      if (customerError) return NextResponse.json({ error: customerError }, { status: 400 });
    }

    if (!validateCheckoutItems(items, staffCreate)) {
      return NextResponse.json({ error: 'Articles ou quantités invalides.' }, { status: 400 });
    }

    // S0.1: public checkout rate limits (per client IP and per phone number). Staff orders are exempt.
    if (!staffCreate) {
      const ip = requestIp(request);
      const phoneKey = String(phone ?? '').replace(/\D/g, '').slice(-8);
      const blocked = await checkRateLimits([
        [RULES.checkoutIp10m(), ip], [RULES.checkoutIpDay(), ip], [RULES.checkoutPhone10m(), phoneKey],
      ]);
      if (blocked) return tooManyRequests(blocked, 'Trop de commandes en peu de temps. Réessayez dans quelques minutes ou contactez-nous.');
    }

    // Shared with orders taken by the AI assistant (lib/orders/create.ts): same prices, colors and stock lock.
    const result = await createOrderRecord({
      customer: { customer_name, customer_email, phone, city, postal_code, country, address },
      items: items ?? [], manualTotal: staffCreate ? providedTotal : undefined,
    });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ data: result.order }, { status: 201, headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    return serverError('POST /api/orders', err, 'Impossible de créer la commande. Réessayez.');
  }
}

/**
 * PATCH /api/orders: staff only. Update one or multiple orders.
 * Body: { id, ...fieldsToUpdate } or { ids: string[], archived: bool }
 */
export async function PATCH(request: NextRequest) {
  const auth = await authorize(STAFF);
  if (!auth.ok) return auth.response;
  try {
    const body = await request.json();
    const {
      id, ids, archived, call_status,
      cosmos_barcode, cosmos_label_url, cosmos_label_pdf_url, cosmos_status,
      total_price,
      customer_name, customer_email, phone, city, address, postal_code, country,
      private_note,
    } = body;

    // Bulk archive/unarchive
    if (ids && archived !== undefined) {
      if (!Array.isArray(ids) || ids.length > 1000 || !ids.every(isUuid) || typeof archived !== 'boolean') {
        return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 });
      }
      await sql`UPDATE orders SET archived = ${archived} WHERE id = ANY(${ids}::uuid[])`;
      return privateJson({ success: true });
    }

    // Single order update
    if (!isUuid(id)) return NextResponse.json({ error: 'id is required' }, { status: 400 });

    const updates: string[] = [];
    const params: any[] = [];
    let pi = 1;

    const addField = (col: string, val: any) => {
      updates.push(`${col} = $${pi++}`);
      params.push(val);
    };

    if (call_status          !== undefined) addField('call_status',          call_status);
    if (archived             !== undefined) addField('archived',             archived);
    if (cosmos_barcode       !== undefined) addField('cosmos_barcode',       cosmos_barcode);
    if (cosmos_label_url     !== undefined) addField('cosmos_label_url',     cosmos_label_url);
    if (cosmos_label_pdf_url !== undefined) addField('cosmos_label_pdf_url', cosmos_label_pdf_url);
    if (cosmos_status        !== undefined) addField('cosmos_status',        cosmos_status);
    if (total_price          !== undefined) addField('total_price',          total_price);
    if (customer_name        !== undefined) addField('customer_name',        customer_name);
    if (customer_email       !== undefined) addField('customer_email',       customer_email);
    if (phone                !== undefined) addField('phone',                phone);
    if (city                 !== undefined) addField('city',                 city);
    if (address              !== undefined) addField('address',              address);
    if (postal_code          !== undefined) addField('postal_code',          postal_code);
    if (country              !== undefined) addField('country',              country);
    if (private_note         !== undefined) addField('private_note',         private_note);

    if (!updates.length) return NextResponse.json({ error: 'Nothing to update' }, { status: 400 });

    params.push(id);
    const [saved] = await sql.unsafe(
      `UPDATE orders SET ${updates.join(', ')} WHERE id = $${pi} RETURNING call_status, confirmed_at`, params);
    if (!saved) return privateJson({ error: 'Commande introuvable.' }, { status: 404 });
    return privateJson({ success: true, data: saved });
  } catch (err) {
    return serverError('PATCH /api/orders', err);
  }
}