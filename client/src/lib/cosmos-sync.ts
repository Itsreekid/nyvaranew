import { sql } from '@/lib/db';
import { COSMOS_BASE, cosmosToken } from '@/lib/cosmos';

function resolveCallStatus(rawCosmosStatus: string, currentCallStatus: string | null): string {
  const cosmos = rawCosmosStatus?.toLowerCase().trim();
  const current = currentCallStatus || 'pending';

  // ── Determine terminal outcome from Cosmos status ──────────────────────────
  let terminalOutcome: 'delivered' | 'returned' | null = null;

  if (cosmos === 'delivered') {
    terminalOutcome = 'delivered';
  } else if (
    [
      'return-stock',
      'received-return',
      'return-in-transfer',
      'final-return',
      'rejected', // Cosmos "rejected" = customer refused the package at door → return
      'refused', // alternative spelling some APIs use
    ].includes(cosmos)
  ) {
    terminalOutcome = 'returned';
  }

  // ── If current status is still in a call-center manual state, only apply
  //    terminal outcomes (never let Cosmos override a human decision mid-flow) ─
  const isManualCallCenterState = [
    'pending',
    'attempt_1',
    'attempt_2',
    'attempt_3',
    'attempt_4',
    'attempt_5',
  ].includes(current);

  if (isManualCallCenterState) {
    return terminalOutcome ?? current;
  }

  // ── Order is confirmed / packed / already in logistics flow ───────────────
  if (current === 'confirmed' || current === 'packed') {
    if (terminalOutcome) return terminalOutcome;
    // Still in transit → show as packed
    if (['to-be-picked', 'in-depot', 'in-delivery', 'to-be-verified', 'in-transfer'].includes(cosmos))
      return 'packed';
    return current;
  }

  // ── Manually rejected by call center — keep unless Cosmos says delivered ──
  if (current === 'rejected') {
    return terminalOutcome === 'delivered' ? 'delivered' : current;
  }

  // ── Any other state (delivered, returned) — terminal, don't change ────────
  return terminalOutcome ?? current;
}

type Shipment = {
  id: string;
  cosmos_barcode: string;
  cosmos_status: string | null;
  call_status: string | null;
  last_synced_at: Date | null;
};

type CarrierRow = { barcode?: unknown; id?: unknown; status?: unknown };
const active = new Map<string, Promise<number>>();

async function refreshBatch(batch: Shipment[]) {
  const byCode = new Map(batch.map((order) => [order.cosmos_barcode.trim(), order]));
  const codes = Array.from(byCode.keys(), encodeURIComponent).join(',');
  const response = await fetch(`${COSMOS_BASE}/orders?barcode=${codes}`, {
    headers: { Authorization: `Bearer ${cosmosToken()}` },
    signal: AbortSignal.timeout(5000),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('Cosmos HTTP ' + response.status);
  const { data } = await response.json();
  const rows: CarrierRow[] = Array.isArray(data) ? data : [data];
  let updated = 0;
  for (const row of rows) {
    const code = String(row?.barcode || row?.id || '').trim();
    const order = byCode.get(code);
    if (!order || typeof row.status !== 'string' || !row.status.trim()) continue;
    const status = row.status.trim().toLowerCase();
    const call = resolveCallStatus(status, order.call_status);
    const saved = await sql`
      UPDATE orders SET cosmos_status = ${status}, call_status = ${call}, last_synced_at = now()
      WHERE id = ${order.id}::uuid AND cosmos_barcode = ${order.cosmos_barcode}
        AND call_status IS NOT DISTINCT FROM ${order.call_status}
        AND cosmos_status IS NOT DISTINCT FROM ${order.cosmos_status}
      RETURNING id`;
    updated += saved.length;
    byCode.delete(code);
  }
  return updated;
}

export async function syncShipments(orderId?: string, force = false) {
  const orders = await sql<Shipment[]>`
    SELECT id, cosmos_barcode, cosmos_status, call_status, last_synced_at FROM orders
    WHERE nullif(trim(cosmos_barcode),'') IS NOT NULL
      AND coalesce(lower(trim(cosmos_status)), '') NOT IN ('delivered','livré','final-return','received-return','retourné','returned')
      AND (${force} OR last_synced_at IS NULL OR last_synced_at < now() - interval '2 minutes')
      ${orderId ? sql`AND id = ${orderId}::uuid` : sql``}
    ORDER BY last_synced_at NULLS FIRST, created_at DESC, id LIMIT 100`;
  if (orders.length && !cosmosToken()) throw new Error('COSMOS_API_TOKEN absent');
  let updatedCount = 0;
  for (let i = 0; i < orders.length; i += 10) {
    const batch = orders.slice(i, i + 10);
    const key = batch.map((order) => order.id).join(',');
    let pending = active.get(key);
    if (!pending) {
      pending = refreshBatch(batch).finally(() => active.delete(key));
      active.set(key, pending);
    }
    updatedCount += await pending;
  }
  return { updatedCount, unmatched: orders.length - updatedCount };
}
