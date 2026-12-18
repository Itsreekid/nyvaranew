import assert from 'node:assert/strict';
import test from 'node:test';
import { getCheckoutUnitPrice, getDiscountedUnitPrice } from '../../src/lib/pricing.ts';
import { isValidCheckoutPhone, validateCheckoutCustomer, validateCheckoutItems } from '../../src/lib/validation/checkout.ts';
import { toAdminProduct, toPublicProduct } from '../../src/lib/public-product.ts';
import { scanText } from '../../scripts/check-secrets.mjs';

const uuid = '0f8fad5b-d9cb-469f-a165-70867728950e';
const customer = { customer_name: 'Amine Ben Salah', phone: '27131431', city: 'Sfax', address: 'Rue 1', country: 'Tunisie' };

test('pricing keeps the exact pre-S0 checkout formula', () => {
  assert.equal(getDiscountedUnitPrice({ price: 120, discount: 18 }), 98);      // not final_price 99
  assert.equal(getDiscountedUnitPrice({ price: 89.9, discount: 22 }), 70);
  assert.equal(getDiscountedUnitPrice({ price: '50.000', discount: null }), '50.000'); // raw DB value as before
  assert.equal(getCheckoutUnitPrice({ price: 120, discount: 18, quantity_breaks: [{ min_qty: 2, total_price: 200 }] }, 2), 100);
  assert.equal(getCheckoutUnitPrice({ price: 120, discount: 18, quantity_breaks: '[{"min_qty":3,"total_price":270}]' }, 2), 98);
  assert.equal(getCheckoutUnitPrice({ price: 120, discount: 0, quantity_breaks: [{ min_qty: 2, total_price: 200 }, { min_qty: 3, total_price: 270 }] }, 4), 67.5);
});

test('checkout validation mirrors the CheckoutForm rules', () => {
  assert.equal(validateCheckoutCustomer(customer), null);
  assert.equal(validateCheckoutCustomer({ ...customer, phone: '+216 27 131 431' }), null);
  for (const phone of ['2713143', '271314310', 'abcdefgh', '0021627131431', '', null]) {
    assert.ok(validateCheckoutCustomer({ ...customer, phone }), `phone ${phone} must be rejected`);
  }
  assert.equal(isValidCheckoutPhone('27 131 431'), true);
  assert.ok(validateCheckoutCustomer({ ...customer, city: 'Paris' }));
  assert.ok(validateCheckoutCustomer({ ...customer, customer_name: '   ' }));
  assert.ok(validateCheckoutCustomer({ ...customer, address: '' }));
  assert.ok(validateCheckoutCustomer({ ...customer, country: 'France' }));
  assert.equal(validateCheckoutItems([{ product_id: uuid, quantity: 1 }], false), true);
  assert.equal(validateCheckoutItems([], false), false);
  assert.equal(validateCheckoutItems([], true), true);
  assert.equal(validateCheckoutItems([{ product_id: uuid, quantity: 0 }], false), false);
  assert.equal(validateCheckoutItems([{ product_id: uuid, quantity: 1.5 }], false), false);
  assert.equal(validateCheckoutItems([{ product_id: "x' OR 1=1", quantity: 1 }], false), false);
});

test('public product shape drops cost and internal fields', () => {
  const row = { id: uuid, title: 'A', price: 1, cost_price: 7777.777, embedding: '[0.1]', custom_label_0: 'trending', secret_future_column: 1 };
  assert.deepEqual(Object.keys(toPublicProduct(row)).sort(), ['id', 'price', 'title']);
  assert.equal(toAdminProduct(row).cost_price, 7777.777);
  assert.equal('embedding' in toAdminProduct(row), false);
});

test('secret scanner flags credentials without echoing them', () => {
  const dbUrl = ['postgres://', 'user:', 'S3cretPassw0rd', '@db:5432/x'].join(''); // assembled to avoid self-detection
  const findings = scanText(`const a = "${dbUrl}";\nconst b = process.env.DATABASE_URL;`, 'x.js');
  assert.deepEqual(findings, [{ file: 'x.js', line: 1, rule: 'database URL with password' }]);
  assert.equal(JSON.stringify(findings).includes('S3cret'), false);
  assert.deepEqual(scanText('API_KEY=your_key_here_placeholder_value', 'y'), []);
  assert.equal(scanText(['GEMINI_API_KEY = "', 'AIza', 'Sy'.padEnd(35, 'A'), '"'].join(''), 'z').length > 0, true);
});
