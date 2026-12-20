import { sql } from '@/lib/db';
import { COSMOS_BASE, cosmosToken } from '@/lib/cosmos';

import { finalStatusCodes, returnStatuses, shipmentStatus } from './shipment-status';

function resolveCallStatus(cosmos: string, currentCallStatus: string | null): string {
  const current = currentCallStatus || 'pending';
  const terminalOutcome = cosmos === 'delivered' ? 'delivered' : returnStatuses.has(cosmos) ? 'returned' : null;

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
    if (['packed', 'shipped', 'to-be-picked', 'in-depot', 'in-delivery', 'to-be-verified', 'in-transfer'].includes(cosmos))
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

type CarrierRow = { barcode?: unknown; integrationBarcode?: unknown; id?: unknown; status?: unknown };
const active = new Map<string, ReturnType<typeof refreshBatch>>();

function matches(row: CarrierRow, code: string) {
  if (!row || typeof row !== 'object') return false;
  if ([row.barcode, row.integrationBarcode, row.id].some(value =>
    (typeof value === 'string' || typeof value === 'number') && String(value).trim() === code
  )) return true;
  // Only Cosmos order IDs have a defined numeric padding convention.
  const id = String(row.id ?? '').trim();
  return /^\d{1,12}$/.test(code) && /^\d{1,12}$/.test(id) && code.padStart(12, '0') === id.padStart(12, '0');
}

async function refreshBatch(batch: Shipment[]) {
  const codes = batch.map(order => encodeURIComponent(order.cosmos_barcode.trim())).join(',');
  const response = await fetch(`${COSMOS_BASE}/orders?page=1&limit=100&barcode=${codes}`, {
    headers: { Authorization: `Bearer ${cosmosToken()}` },
    signal: AbortSignal.timeout(5000),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('Cosmos HTTP ' + response.status);
  const payload = await response.json();
  if (payload?.success === false || !Array.isArray(payload?.data)) {
    throw new Error('Réponse Cosmos invalide');
  }
  const rows: CarrierRow[] = payload.data;
  const result = { updated: 0, missing: 0, invalid: 0, conflicts: 0 };
  for (const order of batch) {
    const candidates = rows.filter(row => matches(row, order.cosmos_barcode.trim()));
    if (!candidates.length) {
      result.missing++;
      continue;
    }
    const [row] = candidates;
    if (candidates.length !== 1 || typeof row.status !== 'string' || !row.status.trim()
      || batch.some(other => other !== order && matches(row, other.cosmos_barcode.trim()))) {
      result.invalid++;
      continue;
    }
    const status = shipmentStatus(row.status);
    const call = resolveCallStatus(status, order.call_status);
    const saved = await sql`
      UPDATE orders SET cosmos_status = ${status}, call_status = ${call}, last_synced_at = now()
      WHERE id = ${order.id}::uuid AND cosmos_barcode = ${order.cosmos_barcode}
        AND call_status IS NOT DISTINCT FROM ${order.call_status}
        AND cosmos_status IS NOT DISTINCT FROM ${order.cosmos_status}
      RETURNING id`;
    if (saved.length) result.updated++;
    else result.conflicts++;
  }
  return result;
}

export async function syncShipments(orderId?: string, force = false, month?: string, after?: string) {
  const paginate = Boolean(month) || after !== undefined;
  const orders = await sql<Shipment[]>`
    SELECT id, cosmos_barcode, cosmos_status, call_status, last_synced_at FROM orders
    WHERE nullif(trim(cosmos_barcode),'') IS NOT NULL
      AND replace(coalesce(lower(trim(cosmos_status)), ''), '_', '-') <> ALL(${finalStatusCodes}::text[])
      AND (${force} OR last_synced_at IS NULL OR last_synced_at < now() - interval '2 minutes')
      ${orderId ? sql`AND id = ${orderId}::uuid` : sql``}
      ${month ? sql`AND created_at >= (${month + '-01'}::timestamp AT TIME ZONE 'Africa/Tunis')
        AND created_at < ((${month + '-01'}::date + interval '1 month') AT TIME ZONE 'Africa/Tunis')` : sql``}
      ${after ? sql`AND id > ${after}::uuid` : sql``}
    ORDER BY ${paginate ? sql`id` : sql`last_synced_at NULLS FIRST, created_at DESC, id`} LIMIT 100`;
  if (orders.length && !cosmosToken()) throw new Error('COSMOS_API_TOKEN absent');
  let updatedCount = 0;
  const issues = { missing: 0, invalid: 0, conflicts: 0 };
  for (let i = 0; i < orders.length; i += 10) {
    const batch = orders.slice(i, i + 10);
    const key = batch.map((order) => order.id).join(',');
    let pending = active.get(key);
    if (!pending) {
      pending = refreshBatch(batch).finally(() => active.delete(key));
      active.set(key, pending);
    }
    const result = await pending;
    updatedCount += result.updated;
    issues.missing += result.missing;
    issues.invalid += result.invalid;
    issues.conflicts += result.conflicts;
  }
  const next = paginate && orders.length === 100 ? orders[99].id : null;
  return { updatedCount, unmatched: orders.length - updatedCount, issues, next };
}

// Walk all months by stable ID, including archives. A missing carrier row must
// never prevent later pages from being checked.
let polling = false;
export function startCosmosPolling() {
  if (polling) return;
  polling = true;
  let cursor = '';
  async function poll() {
    let delay = 120_000;
    try {
      const { next } = await syncShipments(undefined, false, undefined, cursor);
      cursor = next ?? '';
      if (next) delay = 5000;
    } catch {
      console.warn('[Cosmos] Synchronisation automatique indisponible. Nouvelle tentative dans deux minutes.');
    } finally {
      setTimeout(poll, delay).unref();
    }
  }
  setTimeout(poll, 5000).unref();
}
