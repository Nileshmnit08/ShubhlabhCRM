import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeCosting, suggestRate, buildRatePayload, toScaled } from '../compositionCosting.js';
import { getNavItemById, SECTION_IDS } from '../navConfig.js';

const LINES = [{ id: 'a', quantityKg: 250, rate: '35' }, { id: 'b', quantityKg: 200, rate: '28' }, { id: 'c', quantityKg: 100, rate: '32' }];
const COSTS = { labour: '2200', electricity: '850', processing: '1000', packing: '500', other: '0' };

test('brief example: amounts, totals and per-kg costs', () => {
  const r = computeCosting(LINES, COSTS);
  assert.deepEqual(r.rows.map((x) => x.amount), [8750, 5600, 3200]);
  assert.deepEqual([r.totalKg, r.rawMaterialCost, r.rawCostPerKg, r.additionalCost, r.totalCost, r.costPerKg], [550, 17550, 31.91, 4550, 22100, 40.18]);
});

test('changing a rate recalculates; additional costs default to zero', () => {
  const r = computeCosting([{ ...LINES[0], rate: '36' }, LINES[1], LINES[2]]);
  assert.deepEqual([r.rawMaterialCost, r.additionalCost, r.totalCost], [17800, 0, 17800]);
});

test('missing or invalid input gives no totals instead of a wrong number', () => {
  assert.equal(computeCosting([{ ...LINES[0], rate: '' }]).costPerKg, null);
  assert.equal(computeCosting([{ ...LINES[0], rate: '-1' }]).rows[0].invalid, true);
  assert.equal(computeCosting([{ ...LINES[0], rate: '1e3' }]).rawMaterialCost, null);
  assert.equal(computeCosting(LINES, { labour: 'abc' }).totalCost, null);
  assert.equal(computeCosting([]).costPerKg, null);
});

test('decimal arithmetic has no float drift and rounds half up', () => {
  assert.equal(computeCosting([{ id: 'x', quantityKg: 0.1, rate: '0.1' }, { id: 'y', quantityKg: 0.2, rate: '0.1' }]).rawMaterialCost, 0.03);
  assert.equal(computeCosting([{ id: 'x', quantityKg: 1.005, rate: '1' }]).rawMaterialCost, 1.01);
  assert.equal(toScaled('35.12345', 4), null);
  assert.equal(computeCosting([{ id: 'x', quantityKg: 100000, rate: '999999.9999' }]).rawMaterialCost, 99999999990);
});

test('no price quote → no suggestion; typed rate is Manual', () => {
  assert.equal(suggestRate([], 'm', '2026-12-05'), null);
  assert.equal(buildRatePayload([{ id: 'a' }], { a: { value: ' 35 ' } })[0].rate_source, 'Manual');
});

test('menu item is admin-only under Operations and the route is guarded', () => {
  const item = getNavItemById('composition-costing');
  assert.deepEqual([item.label, item.href, item.permissionKey, item.sectionId], ['Composition Costing', '/composition-costing', 'admin', SECTION_IDS.OPERATIONS]);
  const app = readFileSync(new URL('../../App.jsx', import.meta.url), 'utf8');
  assert.ok(app.indexOf('path="composition-costing"') > app.indexOf('<Route element={<AdminRoute />}>'));
});
