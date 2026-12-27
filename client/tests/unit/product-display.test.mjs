import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDiscount, formatTND, getShownBadge, getShownFeatures, isAllowedClaim, isOpticalFrame } from '../../src/lib/product-display.ts';
import { isValidCheckoutPhone, normalizePhoneInput, splitFullName } from '../../src/lib/validation/checkout.ts';

const optical = { title: 'X', categories: { name: 'lunettes de vue' } };
const sun = { title: 'X', categories: { name: 'lunettes solaires' } };

test('features: empty by default, only confirmed ones, never UV400 or polarized on optical frames', () => {
  assert.deepEqual(getShownFeatures(sun), []);
  assert.deepEqual(getShownFeatures({ ...sun, confirmed_features: ['polarized', 'uv400', 'fake'] }), ['uv400', 'polarized']);
  assert.deepEqual(getShownFeatures({ ...optical, confirmed_features: ['uv400', 'polarized', 'antiScratch'] }), ['antiScratch']);
  assert.equal(isOpticalFrame({ title: 'Monture Optique', categories: { name: null } }), true);
  assert.equal(isAllowedClaim(optical, 'Verres anti-lumière bleue et UV400'), false);
  assert.equal(isAllowedClaim(optical, 'Verres polarisés'), false);
  assert.equal(isAllowedClaim(optical, 'Style polyvalent, à toute épreuve'), true);
  assert.equal(isAllowedClaim(sun, 'Protection UV400'), true);
});

test('scarcity badges are hidden, the others stay', () => {
  for (const badge of ['Édition Limitée', 'Edition Limitée', 'Tendance Luxe', '', null]) assert.equal(getShownBadge(badge), null, String(badge));
  assert.equal(getShownBadge('Nouveauté'), 'Nouveauté');
});

test('whole discounts and readable prices', () => {
  assert.equal(formatDiscount('51.00'), '51');
  assert.equal(formatDiscount('46.36'), '46');
  assert.equal(formatTND('59.000'), '59 TND');
  assert.equal(formatTND(59.9), '59,900 TND');
});

test('checkout: one name field and an 8-digit phone', () => {
  assert.deepEqual(splitFullName('  Amira Ben Salah '), { firstName: 'Amira', lastName: 'Ben Salah' });
  assert.deepEqual(splitFullName('Amira'), { firstName: '', lastName: 'Amira' });
  for (const typed of ['27131431', '27 131 431', '+216 27 131 431', '0021627131431', '٢٧١٣١٤٣١']) assert.equal(normalizePhoneInput(typed), '27131431', typed);
  assert.equal(isValidCheckoutPhone(normalizePhoneInput('2713143')), false);
});
