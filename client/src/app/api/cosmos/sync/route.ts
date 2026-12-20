import { NextRequest, NextResponse } from 'next/server';
import { authorize, isUuid, STAFF } from '@/lib/auth';
import { syncShipments } from '@/lib/cosmos-sync';

export async function POST(req: NextRequest) {
  const auth = await authorize(STAFF);
  if (!auth.ok) return auth.response;
  try {
    const params = req.nextUrl.searchParams;
    const month = params.get('month') ?? undefined;
    const after = params.get('after') ?? undefined;
    if ((month !== undefined && !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month))
      || (after !== undefined && (!month || !isUuid(after)))) {
      return NextResponse.json({ error: 'Période ou curseur invalide.' }, { status: 400 });
    }
    const result = await syncShipments(undefined, params.get('force') === '1', month, after);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error('[Cosmos Sync]', error instanceof Error ? error.message : 'Erreur');
    return NextResponse.json({ ok: false, error: 'Synchronisation Cosmos indisponible. Vérifiez la connexion et le jeton Cosmos.' }, { status: 502 });
  }
}
