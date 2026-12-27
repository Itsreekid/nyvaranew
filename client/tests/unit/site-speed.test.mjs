import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { imagePlan } from '../../src/lib/prepare-image.ts';
import { findCategoryId, productListQuery, readShopView } from '../../src/lib/shop-query.ts';

const source = file => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

test('a phone photo is cropped to a centred square and reduced', () => {
  assert.deepEqual(imagePlan(3024, 4032, true), { sx: 0, sy: 504, sw: 3024, sh: 3024, width: 1600, height: 1600 });
  assert.deepEqual(imagePlan(4000, 2000, false), { sx: 0, sy: 0, sw: 4000, sh: 2000, width: 1600, height: 800 });
  const small = imagePlan(800, 800, true);
  assert.equal(small.width, 800, 'small pictures are never enlarged');
});

test('shop URL gives the same list query on the server and in the browser', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const categories = [{ id, name: 'Lunettes de Soleil' }];
  assert.equal(findCategoryId(categories, 'lunettes-de-soleil'), id);
  assert.equal(findCategoryId(categories, id.toUpperCase()), id);
  assert.equal(findCategoryId(categories, 'unknown'), undefined);
  const { filters, sort } = readShopView(new URLSearchParams('category=lunettes-de-soleil&gender=femme&max_price=100'), categories);
  assert.equal(productListQuery(filters, sort, true), `category_id=${id}&gender=femme&max_price=100&sort=newest&outOfStockLast=true&page=0&pageSize=20`);
});

test('the first page is visible before JavaScript and the pixel queue exists before the first event', () => {
  assert.doesNotMatch(source('src/components/layout/MainWrapper.tsx'), /framer-motion|opacity/);
  assert.match(source('src/components/analytics/FacebookPixel.tsx'), /<script id="fb-pixel" dangerouslySetInnerHTML/);
  assert.match(source('src/components/analytics/FacebookPixel.tsx'), /strategy="afterInteractive"/);
});
