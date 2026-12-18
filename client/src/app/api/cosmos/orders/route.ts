import { NextRequest, NextResponse } from 'next/server';
import { authorize, STAFF } from '@/lib/auth';
import { COSMOS_BASE, cosmosToken, isPlausibleBarcode } from '@/lib/cosmos';

// All handlers are staff-only: they spend the company's Cosmos account and expose shipments.

/** Valid Tunisian cities accepted by Cosmos API */
export const COSMOS_CITIES = [
  'Ariana', 'Ben Arous', 'Manouba', 'Tunis', 'Sfax', 'Kairouan',
  'Gafsa', 'Gabes', 'Bizerte', 'Beja', 'Jendouba', 'Kasserine',
  'Kebili', 'Kef', 'Mahdia', 'Medenine', 'Monastir', 'Nabeul',
  'Sidi Bouzid', 'Siliana', 'Sousse', 'Tataouine', 'Tozeur', 'Zaghouan',
] as const;

export type CosmosCity = typeof COSMOS_CITIES[number];

/** Remove accents/diacritics from a string */
const removeAccents = (str: string) => str.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Try to match a free-text city to a valid Cosmos city */
export function matchCity(input: string): CosmosCity {
  const normalized = removeAccents((input || '').trim().toLowerCase());
  const match = COSMOS_CITIES.find(c => removeAccents(c.toLowerCase()) === normalized);
  if (match) return match;
  const partial = COSMOS_CITIES.find(c => removeAccents(c.toLowerCase()).includes(normalized) || normalized.includes(removeAccents(c.toLowerCase())));
  return partial ?? 'Tunis';
}

// ─── POST /api/cosmos/orders ─────────────────────────────────────────────────
export async function POST(req: NextRequest) {
  const auth = await authorize(STAFF);
  if (!auth.ok) return auth.response;
  try {
    const body = await req.json();

    // Format items array into a clean string like "1x Product A, 2x Product B"
    const formattedContent = Array.isArray(body.items) && body.items.length > 0
      ? body.items.map((item: any) => `${item.quantity}x ${item.product_title || item.name}`).join(', ')
      : "Luxury Eyewear";

    // Map Nyvara order fields → Cosmos fields with safe city formatting
    const cosmosPayload = {
      name: body.customer_name,
      phone: body.phone,
      address: body.address,
      city: matchCity(body.city), // ✅ Fixed: Cleans database string (e.g. Béja -> Beja)
      totalAmount: Number(body.total_price),
      quantity: Number(body.quantity) || 1,
      content: formattedContent.slice(0, 255),
      note: body.note ?? undefined,
      source: 'nyvara',
      externalBarcode: body.order_id ?? undefined,
      options: {
        allowToOpen: true,
        isFragile: true, // ✅ Fixed: Safe transport designation for luxury eyewear
      },
    };

    const res = await fetch(`${COSMOS_BASE}/orders`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${cosmosToken()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(cosmosPayload),
    });

    const data = await res.json();

    if (!res.ok) {
      console.error('[Cosmos] Create order error:', data);
      return NextResponse.json({ ok: false, error: data }, { status: res.status });
    }

    return NextResponse.json({ ok: true, data: data.data });
  } catch (err) {
    console.error('[Cosmos] Unexpected error:', err);
    return NextResponse.json({ ok: false, error: 'Internal server error' }, { status: 500 });
  }
}

// ─── GET /api/cosmos/orders?barcode=xxx ──────────────────────────────────────
export async function GET(req: NextRequest) {
  const auth = await authorize(STAFF);
  if (!auth.ok) return auth.response;
  const barcode = req.nextUrl.searchParams.get('barcode');
  if (barcode !== null && !isPlausibleBarcode(barcode)) {
    return NextResponse.json({ ok: false, error: 'barcode invalide' }, { status: 400 });
  }

  try {
    const url = barcode
      ? `${COSMOS_BASE}/orders?barcode=${encodeURIComponent(barcode)}`
      : `${COSMOS_BASE}/orders?page=1&limit=100`;

    const res = await fetch(url, {
      headers: {
        'Authorization': `Bearer ${cosmosToken()}`,
        'Content-Type': 'application/json',
      },
    });

    const data = await res.json();
    if (!res.ok) return NextResponse.json({ ok: false, error: data }, { status: res.status });
    return NextResponse.json({ ok: true, data: data.data });
  } catch (err) {
    console.error('[Cosmos] Get orders error:', err);
    return NextResponse.json({ ok: false, error: 'Internal server error' }, { status: 500 });
  }
}

// ─── DELETE /api/cosmos/orders?barcode=xxx ───────────────────────────────────
export async function DELETE(req: NextRequest) {
  const auth = await authorize(STAFF);
  if (!auth.ok) return auth.response;
  const barcode = req.nextUrl.searchParams.get('barcode');
  if (!isPlausibleBarcode(barcode)) return NextResponse.json({ ok: false, error: 'barcode required' }, { status: 400 });

  try {
    const res = await fetch(`${COSMOS_BASE}/orders?barcode=${encodeURIComponent(barcode)}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${cosmosToken()}` },
    });

    const data = await res.json();
    if (!res.ok) return NextResponse.json({ ok: false, error: data }, { status: res.status });
    return NextResponse.json({ ok: true, message: data.message });
  } catch (err) {
    console.error('[Cosmos] Delete order error:', err);
    return NextResponse.json({ ok: false, error: 'Internal server error' }, { status: 500 });
  }
}