import { NextRequest, NextResponse } from 'next/server';
import { authorize, STAFF } from '@/lib/auth';
import { syncShipments } from '@/lib/cosmos-sync';

export async function POST(req: NextRequest) {
  const auth = await authorize(STAFF);
  if (!auth.ok) return auth.response;
  try {
    const result = await syncShipments(undefined, req.nextUrl.searchParams.get('force') === '1');
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error('[Cosmos Sync]', error instanceof Error ? error.message : 'Erreur');
    return NextResponse.json({ ok: false, error: 'Synchronisation Cosmos indisponible. Vérifiez la connexion et le jeton Cosmos.' }, { status: 502 });
  }
}
