/**
 * SL-COMPOSITION-OPENING-COSTING-02: proposal 267 on a throw-away PostgreSQL (PGlite), driven by
 * the real phone sync module and CRM costing code. Never connects to Supabase.
 *
 *   PGLITE=file:///<dir>/node_modules/@electric-sql/pglite/dist/index.js node --test supabase/tests/267_composition_e2e.test.mjs
 *
 * The tables 267 depends on (auth, app_users, masters, price entries) are minimal stand-ins.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRecord, createCompositionRepo, createCompositionAdapter, syncCompositions, syncState, keepMine, useServer, fromServer, toPayload } from '../../LabourHisaab/src/services/CompositionSync.js';
import { makeUuid } from '../../LabourHisaab/src/services/CloudSync.js';
import { computeCosting, suggestRate, buildRatePayload } from '../../app/src/lib/compositionCosting.js';

const { PGlite } = await import(process.env.PGLITE || '@electric-sql/pglite');
const sql = (file) => readFileSync(new URL(`../proposals/${file}`, import.meta.url), 'utf8');

const ADMIN = '00000000-0000-4000-8000-00000000000a';
const SUP = '00000000-0000-4000-8000-000000000001';
const SUP2 = '00000000-0000-4000-8000-000000000002';
const STAFF = '00000000-0000-4000-8000-000000000003';
const BUYER = '00000000-0000-4000-8000-000000000004';
const CUSTOMER = '10000000-0000-4000-8000-000000000001';
const [A1, B1, C1, OLD] = [1, 2, 3, 4].map((n) => `20000000-0000-4000-8000-00000000000${n}`);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated;
  CREATE SCHEMA auth;
  CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('test.uid', true), '')::uuid $$;
  GRANT USAGE ON SCHEMA auth, public TO authenticated, anon;
  GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated, anon;
  CREATE TABLE public.app_users (id uuid PRIMARY KEY, email text, role text, is_active boolean DEFAULT true, display_name text);
  CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql SECURITY DEFINER AS
    $$ SELECT EXISTS (SELECT 1 FROM public.app_users WHERE id = auth.uid() AND is_active AND role = 'Admin') $$;
  CREATE TABLE public.crm_parties (id uuid PRIMARY KEY, display_name text NOT NULL, city text);
  CREATE TABLE public.raw_materials (id uuid PRIMARY KEY, name_en text NOT NULL, name_hi text, code text, active boolean DEFAULT true);
  CREATE TABLE public.lh_operators (user_id uuid PRIMARY KEY, is_active boolean DEFAULT true);
  INSERT INTO auth.users VALUES ('${ADMIN}','admin@x.test'), ('${SUP}','sup@x.test'), ('${SUP2}','sup2@x.test'), ('${STAFF}','staff@x.test'), ('${BUYER}','buyer@x.test');
  INSERT INTO public.app_users VALUES ('${ADMIN}','admin@x.test','Admin',true,'Manager'), ('${SUP}','sup@x.test','Operator',true,'Ravi'),
    ('${STAFF}','staff@x.test','Operator',true,'Staff'), ('${BUYER}','buyer@x.test','Buyer',true,'Buyer');
  INSERT INTO public.lh_operators VALUES ('${SUP}', true), ('${SUP2}', true), ('${BUYER}', true);
  INSERT INTO public.crm_parties VALUES ('${CUSTOMER}', 'Sharma Dairy', 'Jaipur');
  INSERT INTO public.raw_materials VALUES ('${A1}','A1','ए1','RM-A1',true), ('${B1}','B1','बी1','RM-B1',true), ('${C1}','C1','सी1','RM-C1',true), ('${OLD}','Retired','x','RM-X',false);
`);
await db.exec(sql('267_sprint_SL_COMPOSITION_OPENING_COSTING_02.sql'));

let queue = Promise.resolve(); // one connection: role switches must not interleave
const as = (uid, fn) => {
  const run = queue.then(async () => {
    await db.exec(`SET test.uid = '${uid || ''}'; SET ROLE ${uid ? 'authenticated' : 'anon'};`);
    try { return await fn(); } finally { await db.exec('RESET ROLE; RESET test.uid;'); }
  });
  queue = run.catch(() => {});
  return run;
};
const rpcClient = (uid) => ({
  rpc: async (name, args = {}) => {
    const keys = Object.keys(args);
    const values = keys.map((k) => (args[k] !== null && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]));
    try {
      const out = await as(uid, () => db.query(`SELECT public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) AS r`, values));
      return { data: out.rows[0].r, error: null };
    } catch (e) {
      return { data: null, error: { code: e.code, message: e.message } };
    }
  },
});
const query = (uid, text, params) => as(uid, () => db.query(text, params)).then((r) => r.rows);

const memory = () => {
  const data = new Map();
  return { loadList: async (k) => structuredClone(data.get(k) ?? null), saveList: async (k, v) => { data.set(k, structuredClone(v)); } };
};
const phone = (uid) => {
  const repo = createCompositionRepo(memory());
  const adapter = createCompositionAdapter(rpcClient(uid));
  return { repo, adapter, sync: (a = adapter) => syncCompositions({ adapter: a, repo, userId: uid }), get: async (id) => (await repo.list()).find((r) => r.id === id) };
};
const line = (rawMaterialId, bagWeightKg, bags, openingStatus = 'Opened') => ({ id: makeUuid(), rawMaterialId, bagWeightKg, bags, openingStatus, openedAt: new Date().toISOString() });
const newRecord = (uid, batchRef) => createRecord({ ownerId: uid, supervisorName: 'x', customerId: CUSTOMER, customerName: 'Sharma Dairy', productionDate: '2026-12-05', batchRef });

const p = phone(SUP);
let opening;

test('masters: only id and names, only for supervisors and admins', async () => {
  const m = await p.adapter.masters();
  assert.equal(m.customers[0].name, 'Sharma Dairy');
  assert.deepEqual(m.raw_materials.map((r) => r.name), ['A1', 'B1', 'C1'], 'inactive material is not offered');
  assert.equal(m.user_name, 'Ravi');
  for (const uid of [STAFF, BUYER]) await assert.rejects(createCompositionAdapter(rpcClient(uid)).masters(), /not allowed/);
  await assert.rejects(createCompositionAdapter(rpcClient(null)).masters(), /permission denied/);
});

test('draft syncs, retry creates no duplicate, offline stays queued', async () => {
  const record = newRecord(SUP, 'B-001');
  record.ingredients = [line(A1, 50, 5), line(B1, 100, 2)];
  await p.repo.save(record);

  const offline = { save: async () => { throw new Error('Network request failed'); }, listMine: async () => [] };
  assert.equal((await p.sync(offline)).offline, true);
  assert.equal(syncState(await p.get(record.id)), 'draft-local');

  assert.equal((await p.sync()).uploaded, 1);
  const synced = await p.get(record.id);
  assert.equal(syncState(synced), 'draft');
  assert.equal(synced.revision, 1);

  await p.adapter.save(toPayload(synced), 0, null);
  const rows = await query(ADMIN, 'SELECT revision, ingredient_count, total_bags, total_quantity_kg::float AS kg FROM composition_openings');
  assert.deepEqual(rows, [{ revision: 1, ingredient_count: 2, total_bags: 7, kg: 450 }], 're-sending is a no-op');
});

test('lost reply followed by more entries is recognised, not reported as a conflict', async () => {
  const record = (await p.repo.list())[0];
  await p.repo.edit(record.id, { ingredients: [...record.ingredients, line(C1, 25, 3)] });
  const lossy = { ...p.adapter, save: async (...args) => { await p.adapter.save(...args); throw new Error('Network request failed'); } };
  assert.equal((await p.sync(lossy)).offline, true);
  const queued = await p.get(record.id);
  await p.repo.edit(record.id, { ingredients: queued.ingredients.map((i) => (i.rawMaterialId === C1 ? { ...i, bags: 4 } : i)) });
  const out = await p.sync();
  assert.deepEqual([out.uploaded, out.conflicts, out.failed], [1, 0, 0]);
});

test('submit: A1 250 + B1 200 + C1 100 = 550 kg, 11 bags', async () => {
  const record = (await p.repo.list())[0];
  await p.repo.edit(record.id, { status: 'Submitted' });
  assert.equal(syncState(await p.get(record.id)), 'submit-pending');
  assert.equal((await p.sync()).uploaded, 1);
  assert.equal(await p.get(record.id), undefined, 'a submitted record leaves the phone');
  [opening] = await query(ADMIN, 'SELECT *, total_quantity_kg::float AS kg FROM composition_openings');
  assert.deepEqual([opening.status, opening.ingredient_count, opening.total_bags, opening.kg], ['Submitted', 3, 11, 550]);
  const lines = await query(ADMIN, 'SELECT raw_material_id, raw_material_name, total_kg::float AS kg, entered_by_name FROM composition_opening_ingredients ORDER BY line_no');
  assert.deepEqual(lines.map((l) => [l.raw_material_id, l.raw_material_name, l.kg, l.entered_by_name]),
    [[A1, 'A1', 250, 'Ravi'], [B1, 'B1', 200, 'Ravi'], [C1, 'C1', 100, 'Ravi']]);
});

test('server refuses invalid, incomplete, duplicate and foreign writes', async () => {
  const base = { id: makeUuid(), customer_id: CUSTOMER, production_date: '2026-12-06', batch_ref: 'V-1', status: 'Draft' };
  const ing = (over) => ({ id: makeUuid(), raw_material_id: A1, bag_weight_kg: 50, bags: 1, opening_status: 'Opened', ...over });
  const save = (uid, payload, rev = 0, reason = null) => createCompositionAdapter(rpcClient(uid)).save(payload, rev, reason);
  await assert.rejects(save(SUP, { ...base, ingredients: [ing({ bags: 0 })] }), /whole number/);
  await assert.rejects(save(SUP, { ...base, ingredients: [ing({ bags: 1.5 })] }), /whole number/);
  await assert.rejects(save(SUP, { ...base, ingredients: [ing({ bag_weight_kg: -1 })] }), /above 0/);
  await assert.rejects(save(SUP, { ...base, ingredients: [ing({ raw_material_id: OLD })] }), /active master list/);
  await assert.rejects(save(SUP, { ...base, status: 'Submitted', ingredients: [] }), /at least one/);
  await assert.rejects(save(SUP, { ...base, status: 'Submitted', ingredients: [ing({ opening_status: 'Pending' })] }), /every ingredient Opened/);
  await assert.rejects(save(SUP2, { ...base, batch_ref: 'b-001', production_date: '2026-12-05', ingredients: [] }), /already recorded/);
  await assert.rejects(save(SUP2, { ...base, id: opening.id, ingredients: [] }, opening.revision), /Only the supervisor/);
  await assert.rejects(save(STAFF, { ...base, ingredients: [] }), /not allowed/);
  assert.equal((await query(SUP2, 'SELECT * FROM composition_openings')).length, 0, 'another supervisor sees nothing');
  assert.equal((await query(STAFF, 'SELECT * FROM composition_opening_ingredients')).length, 0);
  await assert.rejects(query(SUP, `UPDATE composition_openings SET total_quantity_kg = 1`), /permission denied/);
  await assert.rejects(query(SUP, `SELECT public.co_opening_json('${opening.id}')`), /permission denied/);
});

let costingId;
const lines = () => query(ADMIN, 'SELECT id, raw_material_id, total_kg::float AS kg FROM composition_opening_ingredients WHERE opening_id = $1 ORDER BY line_no', [opening.id]);
const saveCosting = async (uid, rates, costs, requestId = makeUuid(), revision = opening.revision) => {
  const { data, error } = await rpcClient(uid).rpc('co_save_costing', { p_request_id: requestId, p_opening_id: opening.id, p_opening_revision: revision, p_rates: rates, p_costs: costs });
  if (error) throw new Error(error.message);
  return data;
};
const header = async (id) => (await query(ADMIN, 'SELECT * FROM composition_costings WHERE id = $1', [id]))[0];
const COSTS = { labour: '2200', electricity: '850', processing: '1000', packing: '500', other: '0' };

test('costing: database and CRM agree on 17,550 / 31.91 / 22,100 / 40.18', async () => {
  const ingredients = await lines();
  const rates = Object.fromEntries(ingredients.map((l, i) => [l.id, { value: ['35', '28', '32'][i] }]));
  const screen = computeCosting(ingredients.map((l) => ({ id: l.id, quantityKg: l.kg, rate: rates[l.id].value })), COSTS);
  assert.deepEqual(screen.rows.map((r) => r.amount), [8750, 5600, 3200]);

  const request = makeUuid();
  costingId = await saveCosting(ADMIN, buildRatePayload(ingredients, rates), COSTS, request);
  assert.equal(await saveCosting(ADMIN, buildRatePayload(ingredients, rates), COSTS, request), costingId, 'repeat click adds no revision');
  const h = await header(costingId);
  const n = (v) => Number(v);
  assert.deepEqual([n(h.total_quantity_kg), n(h.raw_material_cost), n(h.rm_cost_per_kg), n(h.additional_cost), n(h.total_cost), n(h.total_cost_per_kg), h.revision_no],
    [550, 17550, 31.91, 4550, 22100, 40.18, 1]);
  assert.deepEqual([screen.rawMaterialCost, screen.rawCostPerKg, screen.additionalCost, screen.totalCost, screen.costPerKg], [17550, 31.91, 4550, 22100, 40.18]);
});

test('costing: admin only, every rate required, earlier revisions never change', async () => {
  const ingredients = await lines();
  const rates = (values) => buildRatePayload(ingredients, Object.fromEntries(ingredients.map((l, i) => [l.id, { value: values[i] }])));
  await assert.rejects(saveCosting(SUP, rates(['1', '1', '1']), {}), /CRM admin/);
  await assert.rejects(saveCosting(ADMIN, rates(['35', '28', '32']).slice(1), {}), /every ingredient/);
  await assert.rejects(saveCosting(ADMIN, rates(['35', '-1', '32']), {}), /every ingredient|check/);
  assert.equal((await query(SUP, 'SELECT * FROM composition_costings')).length, 0, 'supervisors cannot read costing');

  const second = await saveCosting(ADMIN, rates(['36', '28', '32']), {});
  assert.equal((await header(second)).revision_no, 2);
  assert.equal(Number((await header(second)).raw_material_cost), 17800);
  assert.equal(Number((await header(costingId)).raw_material_cost), 17550);
  await assert.rejects(query(ADMIN, 'UPDATE composition_costing_ingredients SET rate_per_kg = 1'), /permission denied/);
  await assert.rejects(query(ADMIN, 'DELETE FROM composition_costings'), /permission denied/);
});

test('rate suggestion: latest quote on or before production date, converted to per kg', () => {
  const q = (over) => ({ id: makeUuid(), raw_material_id: A1, unit: 'Quintal', price: 3500, entry_date: '2026-12-01', status: 'Official', ...over });
  const s = suggestRate([q({}), q({ entry_date: '2026-12-09', price: 9999 }), q({ entry_date: '2026-12-03', unit: 'Bag' }),
    q({ entry_date: '2026-12-04', is_deleted: true }), q({ entry_date: '2026-11-01', price: 1 })], A1, '2026-12-05');
  assert.deepEqual([s.ratePerKg, s.effectiveDate], [35, '2026-12-01']);
  assert.equal(suggestRate([q({ entry_date: '2026-12-09' })], A1, '2026-12-05'), null);
  const [payload] = buildRatePayload([{ id: 'x' }], { x: { value: '36', suggestion: s } });
  assert.equal(payload.rate_source, 'Manual', 'an edited suggestion is recorded as manual');
});

test('correction: needs a reason, is audited, flags stale costing', async () => {
  const stale = opening.revision;
  const record = fromServer((await p.adapter.listMine()).find((r) => r.id === opening.id));
  const heavier = { ...record, ingredients: record.ingredients.map((i) => (i.rawMaterialId === C1 ? { ...i, bags: 5 } : i)) };
  await assert.rejects(p.adapter.save(toPayload(heavier), record.revision, null), /reason/);
  await p.adapter.save(toPayload(heavier), record.revision, 'Counted wrong');

  const [audit] = await query(ADMIN, `SELECT * FROM composition_opening_audit WHERE action = 'Corrected'`);
  assert.equal(audit.reason, 'Counted wrong');
  assert.deepEqual([audit.old_value.ingredients[2].bags, audit.new_value.ingredients[2].bags, audit.actor_name], [4, 5, 'Ravi']);
  const ingredients = await lines();
  await assert.rejects(saveCosting(ADMIN, buildRatePayload(ingredients, Object.fromEntries(ingredients.map((l) => [l.id, { value: '1' }]))), {}, makeUuid(), stale), /corrected while/);
  assert.equal(Number((await query(ADMIN, 'SELECT quantity_kg FROM composition_costing_ingredients WHERE costing_id = $1 AND raw_material_id = $2', [costingId, C1]))[0].quantity_kg), 100, 'saved costing keeps its quantities');
});

test('a draft changed elsewhere is a conflict until the supervisor chooses a copy', async () => {
  const record = newRecord(SUP, 'B-003');
  record.ingredients = [line(A1, 10, 2)];
  await p.repo.save(record);
  await p.sync();
  const server = fromServer((await p.adapter.listMine()).find((r) => r.id === record.id));
  await createCompositionAdapter(rpcClient(ADMIN)).save(toPayload({ ...server, remarks: 'checked by manager' }), server.revision, 'note');
  await p.repo.edit(record.id, { remarks: 'phone note' });
  assert.equal((await p.sync()).conflicts, 1);
  assert.equal(syncState(await p.get(record.id)), 'conflict');
  await keepMine({ adapter: p.adapter, repo: p.repo, id: record.id });
  assert.equal((await p.sync()).uploaded, 1);
  assert.equal((await p.get(record.id)).remarks, 'phone note');
  await useServer({ adapter: p.adapter, repo: p.repo, id: record.id });
  assert.equal((await p.get(record.id)).dirty, false);
  await p.adapter.discard(record.id, (await p.get(record.id)).revision);
  await p.sync();
});

test('draft discard, second batch stays separate, rollback removes everything', async () => {
  const record = newRecord(SUP, 'B-002');
  record.ingredients = [line(A1, 10, 1)];
  await p.repo.save(record);
  await p.sync();
  const rows = await query(ADMIN, 'SELECT batch_ref, total_quantity_kg::float AS kg FROM composition_openings WHERE status <> $$Discarded$$ ORDER BY batch_ref');
  assert.deepEqual(rows, [{ batch_ref: 'B-001', kg: 575 }, { batch_ref: 'B-002', kg: 10 }]);
  await p.adapter.discard(record.id, 1);
  await p.sync();
  assert.equal(await p.get(record.id), undefined);
  await assert.rejects(p.adapter.discard(opening.id, 99), /Only a draft|changed elsewhere/);

  await db.exec(sql('267_rollback_sprint_SL_COMPOSITION_OPENING_COSTING_02.sql'));
  const left = await db.query(`SELECT count(*)::int AS n FROM pg_class WHERE relname LIKE 'composition%' AND relkind = 'r'`);
  assert.equal(left.rows[0].n, 0);
});
