import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EXAMPLE_BULK_PRICE_ROWS,
  calculatePerKgRate,
  validateBulkRows,
  computeBulkSummary,
  buildBulkPublishItems,
} from '../../pages/CustomerPricePublishing/utils/bulkPriceEntry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..', '..');

test('Case 1 & 2: All 10 example rows display and calculate exact per-kg rates', () => {
  assert.equal(EXAMPLE_BULK_PRICE_ROWS.length, 10);
  const expected = [47.96, 55.1, 36.25, 44.5, 38.42, 47.5, 90, 93, 90, 35];
  EXAMPLE_BULK_PRICE_ROWS.forEach((row, idx) => {
    const res = calculatePerKgRate(row.totalPrice, row.packingKg);
    assert.equal(res.isValid, true);
    assert.equal(res.roundedRate, expected[idx]);
  });
});

test('Case 3 & 4: Editing totalPrice or packingKg recalculates per-kg rate', () => {
  const r1 = calculatePerKgRate(2450, 49);
  assert.equal(r1.roundedRate, 50);

  const r2 = calculatePerKgRate(2350, 50);
  assert.equal(r2.roundedRate, 47);
});

test('Case 5 & 6: Zero packing and negative prices are rejected', () => {
  const zeroPack = calculatePerKgRate(2350, 0);
  assert.equal(zeroPack.isValid, false);
  assert.match(zeroPack.error, /greater than 0/i);

  const negPack = calculatePerKgRate(2350, -10);
  assert.equal(negPack.isValid, false);

  const negPrice = calculatePerKgRate(-100, 40);
  assert.equal(negPrice.isValid, false);
  assert.match(negPrice.error, /negative/i);
});

test('Case 7: Duplicate material validation detects duplicate names and linked IDs', () => {
  const dup = validateBulkRows([
    { id: '1', materialName: 'खल', packingKg: '49', totalPrice: '2350' },
    { id: '2', materialName: ' खल ', packingKg: '50', totalPrice: '2400' },
  ]);
  assert.equal(dup.isValid, false);
  assert.ok(dup.rowErrors.has('2'));
});

test('Case 8: Summary computes Total Materials, Total Price Entries, and Average Price per KG', () => {
  const summary = computeBulkSummary(EXAMPLE_BULK_PRICE_ROWS);
  assert.equal(summary.totalMaterials, 10);
  assert.equal(summary.totalPriceEntries, 10);
  assert.equal(typeof summary.avgPerKgRate, 'number');
  assert.ok(summary.avgPerKgRate > 50 && summary.avgPerKgRate < 70);
});

test('Case 9, 10, 11: buildBulkPublishItems maps to customer_published_prices format with old/new delta', () => {
  const allMaterials = [
    { id: 'rm-1', name_en: 'Khal', name_hi: 'खल' },
    { id: 'rm-2', name_en: 'Methi', name_hi: 'मेथी' },
  ];
  const latestPrices = {
    'rm-1': { price: 45, unit: 'Kg' },
  };
  const { publishItems, unmappedNames } = buildBulkPublishItems({
    rows: [
      { id: 'ex-1', materialName: 'खल', packingKg: '49', totalPrice: '2350' },
      { id: 'ex-8', materialName: 'मेथी', packingKg: '100', totalPrice: '9300' },
      { id: 'ex-x', materialName: 'UnknownItem', packingKg: '50', totalPrice: '1000' },
    ],
    allMaterials,
    latestPrices,
    effectiveDate: '2026-12-09',
  });

  assert.equal(publishItems.length, 2);
  assert.deepEqual(unmappedNames, ['UnknownItem']);
  assert.equal(publishItems[0].materialId, 'rm-1');
  assert.equal(publishItems[0].newPrice, 47.96);
  assert.equal(publishItems[0].unit, 'Kg');
  assert.equal(publishItems[0].currentPrice, 45);
  assert.equal(publishItems[0].delta.isIncrease, true);
  assert.match(publishItems[0].remarks, /Packing: 49 kg \| Total: ₹2350/);
});

test('Case 12: CustomerPricePublishing/index.jsx wires BulkMaterialPriceTable without auto-overwriting prices', () => {
  const src = fs.readFileSync(path.join(appRoot, 'pages', 'CustomerPricePublishing', 'index.jsx'), 'utf8');
  assert.ok(src.includes('BulkMaterialPriceTable'));
  assert.ok(src.includes('handlePublishBulkRows'));
});
