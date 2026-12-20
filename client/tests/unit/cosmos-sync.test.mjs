import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { finalStatusCodes, shipmentStatus } from '@/lib/shipment-status';

test('only completed carrier outcomes end automatic tracking', () => {
  for (const code of ['livrée', 'delivered', 'retourné', 'final-return', 'received-return', 'annulée']) {
    assert.ok(finalStatusCodes.includes(code));
  }
  for (const code of ['packed', 'in_delivery', 'return_in_transfer', 'refused', 'to-be-verified']) {
    assert.ok(!finalStatusCodes.includes(shipmentStatus(code)));
  }
});

test('Cosmos updates only matching barcodes and keeps intermediate returns trackable', async t => {
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (name !== '@/lib/db') return next(name, context);
      return { shortCircuit: true, url: 'data:text/javascript,export const sql=(...args)=>globalThis.mockShipmentSql(...args)' };
    },
  });
  t.after(() => { hooks.deregister(); delete globalThis.mockShipmentSql; });
  const { syncShipments } = await import('@/lib/cosmos-sync');
  const original = process.env.COSMOS_API_TOKEN;
  process.env.COSMOS_API_TOKEN = 'test';
  t.after(() => {
    if (original === undefined) delete process.env.COSMOS_API_TOKEN;
    else process.env.COSMOS_API_TOKEN = original;
  });
  const updates = [];
  globalThis.mockShipmentSql = ([query], ...values) => {
    if (query.includes('SELECT id')) return ['A','B','C','D','E','000000000013','12','INT-14','missing','duplicate'].map(id => ({
      id, cosmos_barcode: id, cosmos_status: 'to-be-picked', call_status: 'confirmed',
    }));
    if (query.includes('UPDATE orders')) {
      updates.push(values.slice(0, 3));
      return [{}];
    }
  };
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(new URL(url).searchParams.get('limit'), '100');
    return Response.json({ success: true, data: [
    { barcode: 'C', status: 'Livrée' }, { barcode: 'B', status: 'in_delivery' },
    { barcode: 'A', status: 'Emballé' }, { barcode: 'D', status: 'return_in_transfer' },
    { barcode: 'X', status: 'delivered' }, { barcode: 'E', status: '' },
    { id: '000000000013', barcode: 'INT-ABC-789', integrationBarcode: 'INT-ABC-789', status: 'delivered' },
    { id: '000000000012', barcode: '000000000012', status: 'in-depot' },
    { id: '000000000014', integrationBarcode: 'INT-14', status: 'received-return' },
    { barcode: 'duplicate', status: 'delivered' }, { barcode: 'duplicate', status: 'returned' },
  ] });
  });
  assert.deepEqual(await syncShipments(), { updatedCount: 7, unmatched: 3, issues: { missing: 1, invalid: 2, conflicts: 0 }, next: null });
  assert.deepEqual(updates, [
    ['packed', 'packed', 'A'], ['in-delivery', 'packed', 'B'],
    ['delivered', 'delivered', 'C'], ['return-in-transfer', 'returned', 'D'],
    ['delivered', 'delivered', '000000000013'], ['in-depot', 'packed', '12'],
    ['received-return', 'returned', 'INT-14'],
  ]);
});
