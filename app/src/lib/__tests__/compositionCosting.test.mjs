import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeCosting, suggestRate, buildRatePayload, toScaled, applyOpeningFilters, costingStatus, autoQuantity, lineError, lineAdjustment, isManualQuantity, openingLine, buildWorkingLines, needsReason, buildLinePayload } from '../compositionCosting.js';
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

test('filters send ids and codes; grade only with a graded type; batch wildcards are literal', () => {
  const run = (filters) => {
    const calls = [];
    const q = Object.fromEntries(['eq', 'gte', 'lte', 'ilike'].map((op) => [op, (c, v) => { calls.push(`${c} ${op} ${v}`); return q; }]));
    applyOpeningFilters(q, filters);
    return calls;
  };
  assert.deepEqual(run({}), []);
  assert.deepEqual(run({ brandId: 'b', meshType: 'MOLASSES', grade: 'LOW', batch: ' 5%_ ' }),
    ['brand_id eq b', 'mesh_type eq MOLASSES', 'molasses_grade eq LOW', 'batch_ref ilike %5\\%\\_%']);
  assert.deepEqual(run({ meshType: 'PELLET_MESH', grade: 'LOW' }), ['mesh_type eq PELLET_MESH']);
});

test('costing status follows the newest revision', () => {
  const opening = { status: 'Submitted', revision: 3 };
  assert.equal(costingStatus({ ...opening, status: 'Draft' }), '—');
  assert.equal(costingStatus(opening), 'Not costed');
  const saved = [{ revision_no: 2, opening_revision: 3 }, { revision_no: 1, opening_revision: 2 }];
  assert.equal(costingStatus({ ...opening, composition_costings: saved }), 'Costed (rev 2)');
  assert.equal(costingStatus({ ...opening, revision: 4, composition_costings: saved }), 'Needs re-costing');
});

const OPENED = [
  { id: 'i1', raw_material_id: 'm1', raw_material_name: 'A1', bags: 5, bag_weight_kg: '50.000', total_kg: '250.000' },
  { id: 'i2', raw_material_id: 'm2', raw_material_name: 'B1', bags: 2, bag_weight_kg: '100.000', total_kg: '200.000' },
];
const revision = (lines, removed_lines = []) => ({
  removed_lines,
  composition_costing_ingredients: lines.map((l, n) => ({ line_no: n + 1, line_key: l.opening_ingredient_id || 'added', rate_per_kg: '30', adjustment: l.opening_ingredient_id ? 'Edited' : 'Added', ...l })),
});

test('quantity follows bags × weight; manual quantity and bad input are told apart', () => {
  assert.equal(autoQuantity('3', '33.333'), '99.999');
  assert.equal(autoQuantity('1.5', '50'), '');
  const line = openingLine(OPENED[0]);
  assert.equal(lineAdjustment(line), 'Original');
  assert.equal(lineAdjustment({ ...line, quantityKg: '240' }), 'Edited');
  assert.equal(isManualQuantity({ ...line, quantityKg: '240' }), true);
  assert.equal(isManualQuantity(line), false);
  assert.equal(lineError(line), null);
  for (const bad of [{ bags: '0' }, { bags: '1.5' }, { bagWeightKg: '0' }, { quantityKg: '' }, { materialId: '' }, { rate: '-1' }]) {
    assert.ok(lineError({ ...line, ...bad }), JSON.stringify(bad));
  }
});

test('working copy keeps adjustments, removals and added lines', () => {
  const latest = revision([
    { opening_ingredient_id: 'i1', raw_material_id: 'm1', raw_material_name: 'A1', bags: 4, bag_weight_kg: 50, quantity_kg: 200,
      original_material_id: 'm1', original_material_name: 'A1', original_bags: 5, original_bag_weight_kg: 50, original_quantity_kg: 250 },
    { opening_ingredient_id: null, raw_material_id: 'm3', raw_material_name: 'C1', bags: 1, bag_weight_kg: 25, quantity_kg: 25 },
  ], [{ opening_ingredient_id: 'i2', raw_material_id: 'm2', raw_material_name: 'B1', bags: 2, bag_weight_kg: 100, quantity_kg: 200 }]);
  const same = buildWorkingLines(OPENED, latest);
  assert.deepEqual(same.lines.map((l) => [l.name, l.quantityKg, l.rate]), [['A1', '200', '30'], ['C1', '25', '30']]);
  assert.deepEqual([same.removed.map((l) => l.name), same.notCarried], [['B1'], []]);

  // The opening was corrected: corrected lines win and are reported; the added line stays.
  const corrected = buildWorkingLines(OPENED.map((r) => ({ ...r, bags: r.bags + 1, total_kg: (r.bags + 1) * Number(r.bag_weight_kg) })), latest);
  assert.deepEqual(corrected.lines.map((l) => [l.name, l.quantityKg, l.rate]), [['A1', '300', '30'], ['B1', '300', ''], ['C1', '25', '30']]);
  assert.deepEqual([corrected.removed, corrected.notCarried], [[], ['A1', 'B1']]);
});

test('a reason is needed for material or quantity changes only; payload carries the line', () => {
  const basis = OPENED.map(openingLine);
  assert.equal(needsReason(basis.map((l) => ({ ...l, rate: '9', remarks: 'x' })), basis), false);
  assert.equal(needsReason(basis.slice(1), basis), true);
  assert.equal(needsReason([basis[0], { ...basis[1], bags: '3' }], basis), true);
  const [payload] = buildLinePayload([{ ...basis[0], rate: ' 35 ', remarks: ' ' }]);
  assert.deepEqual([payload.line_key, payload.opening_ingredient_id, payload.quantity_kg, payload.rate_per_kg, payload.remarks, payload.rate_source],
    ['i1', 'i1', '250', '35', null, 'Manual']);
});
