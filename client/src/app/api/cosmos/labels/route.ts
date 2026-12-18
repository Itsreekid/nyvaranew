import { NextRequest, NextResponse } from 'next/server';
import { authorize, STAFF } from '@/lib/auth';
import { COSMOS_BASE, cosmosToken, isPlausibleBarcode } from '@/lib/cosmos';

/**
 * GET /api/cosmos/labels?barcode=xxx&format=pdf|html: staff only.
 * Proxies the Cosmos label endpoint, injecting the Bearer token server-side.
 * Labels contain the customer's name, phone and address.
 */
export async function GET(req: NextRequest) {
  const auth = await authorize(STAFF);
  if (!auth.ok) return auth.response;

  const barcode = req.nextUrl.searchParams.get('barcode');
  const format  = req.nextUrl.searchParams.get('format') === 'pdf' ? 'pdf' : 'html';

  if (!isPlausibleBarcode(barcode)) {
    return NextResponse.json({ ok: false, error: 'barcode is required' }, { status: 400 });
  }

  const cosmosUrl = `${COSMOS_BASE}/labels?barcode=${encodeURIComponent(barcode)}&format=${format}`;

  const res = await fetch(cosmosUrl, {
    headers: {
      'Authorization': `Bearer ${cosmosToken()}`,
    },
  });

  if (!res.ok) {
    return NextResponse.json({ ok: false, error: 'Étiquette indisponible.' }, { status: res.status });
  }

  // Stream the response back with the correct Content-Type
  const contentType = res.headers.get('content-type') ?? 'application/octet-stream';
  const body        = await res.arrayBuffer();
  const safeName = barcode.replace(/[^A-Za-z0-9_-]/g, '_');

  return new NextResponse(body, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'private, no-store',
      // For PDF: trigger browser download dialog
      ...(format === 'pdf' && {
        'Content-Disposition': `attachment; filename="etiquette-${safeName}.pdf"`,
      }),
    },
  });
}
