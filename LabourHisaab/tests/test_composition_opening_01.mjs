// SL-COMPOSITION-OPENING-COSTING-02: phone-side calculation, validation and sync states.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ingredientKg, openingTotals, ingredientError, submitError, searchMasters } from '../src/utils/composition.js';
import { createRecord, createCompositionRepo, syncCompositions, syncState } from '../src/services/CompositionSync.js';

const ing = (bagWeightKg, bags, openingStatus = 'Opened') => ({ id: `${bagWeightKg}x${bags}`, rawMaterialId: 'm', bagWeightKg, bags, openingStatus });
const HEADER = { customerId: 'c', productionDate: '2026-12-05', batchRef: 'B-1', brandId: 'br', meshType: 'PELLET_MESH' };

test('5×50, 2×100, 4×25 = 250, 200, 100; 11 bags, 550 kg', () => {
  const lines = [ing(50, 5), ing(100, 2), ing(25, 4)];
  assert.deepEqual(lines.map(ingredientKg), [250, 200, 100]);
  assert.deepEqual(openingTotals(lines), { count: 3, pending: 0, bags: 11, kg: 550 });
});

test('decimal weights do not drift; pending lines are not counted', () => {
  assert.equal(openingTotals([ing(0.1, 1), ing(0.2, 1)]).kg, 0.3);
  assert.deepEqual(openingTotals([ing(50, 5), ing(50, 5, 'Pending')]), { count: 2, pending: 1, bags: 5, kg: 250 });
});

test('invalid quantities are rejected', () => {
  for (const [w, n] of [['', '1'], ['0', '1'], ['-5', '1'], ['abc', '1'], ['5001', '1'], ['50', '0'], ['50', '1.5'], ['50', '']]) {
    assert.ok(ingredientError({ rawMaterialId: 'm', bagWeightKg: w, bags: n }), `${w} × ${n}`);
  }
  assert.ok(ingredientError({ bagWeightKg: '50', bags: '1' }), 'material required');
  assert.equal(ingredientError({ rawMaterialId: 'm', bagWeightKg: '49.5', bags: '3' }), null);
});

test('submit needs a header and only Opened ingredients', () => {
  assert.ok(submitError({ ...HEADER, ingredients: [] }));
  assert.ok(submitError({ ...HEADER, ingredients: [ing(50, 1, 'Pending')] }));
  assert.ok(submitError({ ...HEADER, batchRef: ' ', ingredients: [ing(50, 1)] }));
  assert.equal(submitError({ ...HEADER, ingredients: [ing(50, 1)] }), null);
});

test('search matches name, Hindi name or code', () => {
  const rows = [{ name: 'Maize', name_hi: 'मक्का', code: 'RM-001' }, { name: 'Bajra', code: 'RM-002' }];
  assert.equal(searchMasters(rows, 'मक्का')[0].name, 'Maize');
  assert.equal(searchMasters(rows, 'rm-002')[0].name, 'Bajra');
  assert.equal(searchMasters(rows, '').length, 2);
});

test('draft survives a restart, never uploads under another sign-in, and reports failures', async () => {
  const data = new Map();
  const store = { loadList: async (k) => structuredClone(data.get(k) ?? null), saveList: async (k, v) => { data.set(k, structuredClone(v)); } };
  const record = createRecord({ ownerId: 'u1', ...HEADER, customerName: 'X' });
  await createCompositionRepo(store).save(record);

  const repo = createCompositionRepo(store);
  assert.equal((await repo.list())[0].id, record.id);
  let calls = 0;
  const adapter = { save: async () => { calls += 1; throw Object.assign(new Error('not allowed'), { code: '42501' }); }, listMine: async () => [] };
  await syncCompositions({ adapter, repo, userId: 'u2' });
  assert.equal(calls, 0);
  const out = await syncCompositions({ adapter, repo, userId: 'u1' });
  assert.equal(out.failed, 1);
  assert.equal(syncState((await repo.list())[0]), 'failed');
});
