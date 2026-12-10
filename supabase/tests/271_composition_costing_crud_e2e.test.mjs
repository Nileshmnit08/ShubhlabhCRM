/**
 * Proposal 271 (add / edit / delete raw materials in a costing) on a throw-away PostgreSQL (PGlite)
 * with 267 to 271 applied, driven by the CRM page's own helpers. Never connects to Supabase.
 *
 *   PGLITE=file:///<dir>/node_modules/@electric-sql/pglite/dist/index.js node --test supabase/tests/271_composition_costing_crud_e2e.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  buildWorkingLines, buildLinePayload, computeCosting, savedLine,
} from '../../app/src/lib/compositionCosting.js';

const { PGlite } = await import(process.env.PGLITE || '@electric-sql/pglite');
const sql = (file) => readFileSync(new URL(`../proposals/${file}`, import.meta.url), 'utf8');

const ADMIN = '00000000-0000-4000-8000-00000000000a';
const SUP = '00000000-0000-4000-8000-000000000001';
const CUSTOMER = '10000000-0000-4000-8000-000000000001';
const [A1, B1, C1, D1, OFF] = [1, 2, 3, 4, 5].map((n) => `20000000-0000-4000-8000-00000000000${n}`);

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
  CREATE TABLE public.rm_units (id uuid PRIMARY KEY, unit_name text NOT NULL);
  CREATE TABLE public.raw_materials (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name_en varchar(255) NOT NULL, name_hi varchar(255) NOT NULL,
    code varchar(50), category varchar(100), default_unit varchar(50), default_unit_id uuid, notes text,
    daily_tracking_required boolean DEFAULT true, active boolean DEFAULT true, display_order int DEFAULT 0, created_at timestamptz DEFAULT now());
  ALTER TABLE public.raw_materials ENABLE ROW LEVEL SECURITY;
  CREATE TABLE public.lh_operators (user_id uuid PRIMARY KEY, is_active boolean DEFAULT true);
  INSERT INTO auth.users VALUES ('${ADMIN}','admin@x.test'), ('${SUP}','sup@x.test');
  INSERT INTO public.app_users VALUES ('${ADMIN}','admin@x.test','Admin',true,'Manager'), ('${SUP}','sup@x.test','Operator',true,'Ravi');
  INSERT INTO public.lh_operators VALUES ('${SUP}', true);
  INSERT INTO public.crm_parties VALUES ('${CUSTOMER}', 'Sharma Dairy', 'Jaipur');
  INSERT INTO public.raw_materials (id, name_en, name_hi, code, active) VALUES
    ('${A1}','A1','ए1','RM-001',true), ('${B1}','B1','बी1','RM-002',true), ('${C1}','C1','सी1','RM-003',true),
    ('${D1}','D1','डी1','RM-004',true), ('${OFF}','Old','पुराना','RM-005',false);
`);
const NAMES = ['267_sprint_SL_COMPOSITION_OPENING_COSTING_02', '268_sprint_SL_COMPOSITION_ADD_RAW_MATERIAL',
  '269_sprint_LH_COMPOSITION_ROLE_ACCESS_01', '270_sprint_LH_COMPOSITION_BRAND_MESH_MASTER_01'];
for (const n of NAMES) await db.exec(sql(`${n}.sql`));
const N271 = 'sprint_CRM_COMPOSITION_COSTING_RAW_MATERIAL_CRUD_01.sql';

let queue = Promise.resolve();
const as = (uid, fn) => {
  const run = queue.then(async () => {
    await db.exec(`SET test.uid = '${uid}'; SET ROLE authenticated;`);
    try { return await fn(); } finally { await db.exec('RESET ROLE; RESET test.uid;'); }
  });
  queue = run.catch(() => {});
  return run;
};
const query = (uid, text, params) => as(uid, () => db.query(text, params)).then((r) => r.rows);
const rpc = (uid, name, args) => {
  const keys = Object.keys(args);
  const values = keys.map((k) => (args[k] !== null && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]));
  return query(uid, `SELECT public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) AS r`, values).then((r) => r[0].r);
};
const json = async (text) => (await db.query(`SELECT to_jsonb(t) AS r FROM (${text}) t`)).rows.map((r) => r.r);

const openingId = randomUUID();
const COSTS = { labour: '2200', electricity: '850', processing: '1000', packing: '500', other: '0' };
const openingRows = () => json(`SELECT * FROM composition_opening_ingredients WHERE opening_id = '${openingId}' ORDER BY line_no`);
const revisions = async () => {
  const list = await json(`SELECT * FROM composition_costings WHERE opening_id = '${openingId}' ORDER BY revision_no DESC`);
  for (const c of list) c.composition_costing_ingredients = await json(`SELECT * FROM composition_costing_ingredients WHERE costing_id = '${c.id}' ORDER BY line_no`);
  return list;
};
// Exactly what the page does: build the working copy, change it, send it.
const working = async () => buildWorkingLines(await openingRows(), (await revisions())[0]).lines;
const save = async (lines, { reason = null, base, uid = ADMIN, request = randomUUID(), costs = COSTS } = {}) => {
  const [o] = await json(`SELECT revision FROM composition_openings WHERE id = '${openingId}'`);
  return rpc(uid, 'co_save_costing_lines', {
    p_request_id: request, p_opening_id: openingId, p_opening_revision: o.revision,
    p_base_revision_no: base ?? ((await revisions())[0]?.revision_no || 0), p_lines: buildLinePayload(lines), p_costs: costs, p_reason: reason,
  });
};
const audit = (rev) => json(`SELECT * FROM composition_costing_audit WHERE revision_no = ${rev} ORDER BY id`);
const snapshot = async () => JSON.stringify([await openingRows(), await json('SELECT * FROM composition_openings'), await json('SELECT * FROM raw_materials ORDER BY id')]);

let original;
const line = (material, name, bags, weight, rate) => ({
  key: randomUUID(), openingIngredientId: null, materialId: material, name, bags: String(bags), bagWeightKg: String(weight),
  quantityKg: String(bags * weight), rate: String(rate), remarks: '', original: null,
});

test('setup: a submitted opening, and a costing saved before 271 stays readable', async () => {
  const brand = await rpc(SUP, 'co_create_brand', { p_request_id: randomUUID(), p_name: 'Gold', p_description: null });
  const ingredient = (raw_material_id, bag_weight_kg, bags) => ({ id: randomUUID(), raw_material_id, bag_weight_kg, bags, opening_status: 'Opened' });
  await rpc(SUP, 'co_save_opening', { p_opening: {
    id: openingId, customer_id: CUSTOMER, production_date: '2026-12-09', batch_ref: 'B-1', status: 'Submitted', brand_id: brand.brand.id,
    mesh_type: 'PELLET_MESH', ingredients: [ingredient(A1, 50, 5), ingredient(B1, 100, 2), ingredient(C1, 25, 4)],
  } });
  const rows = await openingRows();
  await rpc(ADMIN, 'co_save_costing', { p_request_id: randomUUID(), p_opening_id: openingId, p_opening_revision: 1,
    p_rates: rows.map((r, n) => ({ opening_ingredient_id: r.id, rate_per_kg: [35, 28, 32][n] })), p_costs: COSTS });
  await db.exec(sql(`271_${N271}`));
  await db.exec(sql(`271_${N271}`)); // safe to run again
  original = await snapshot();
  const [first] = await revisions();
  assert.deepEqual([Number(first.total_cost), Number(first.total_cost_per_kg), first.removed_lines], [22100, 40.18, []]);
});

test('only an admin can save; clients cannot write the tables', async () => {
  const lines = await working();
  await assert.rejects(save(lines, { uid: SUP }), /Only a CRM admin/);
  for (const text of ['UPDATE composition_costing_ingredients SET bags = 1', 'DELETE FROM composition_costings',
    `UPDATE composition_costing_audit SET reason = 'x'`]) {
    await assert.rejects(query(ADMIN, text), /permission denied/);
  }
  assert.deepEqual(await query(SUP, 'SELECT * FROM composition_costing_audit'), []);
});

test('edit: bags, weight, material and rate; a reason is required; earlier revision unchanged', async () => {
  const before = JSON.stringify((await revisions())[0]);
  const lines = await working();
  Object.assign(lines[0], { bags: '4', bagWeightKg: '45', quantityKg: '180', rate: '36', remarks: 'recounted' });
  Object.assign(lines[1], { materialId: D1, name: 'D1', rate: '10' });
  await assert.rejects(save(lines), /Give a reason/);
  await save(lines, { reason: 'Recounted at the mixer' });

  const [now, first] = await revisions();
  assert.equal(JSON.stringify(first), before, 'revision 1 is untouched');
  const [a, b, c] = now.composition_costing_ingredients;
  assert.deepEqual([a.bags, Number(a.quantity_kg), Number(a.amount), a.adjustment, a.original_bags, Number(a.original_quantity_kg), a.remarks],
    [4, 180, 6480, 'Edited', 5, 250, 'recounted']);
  assert.deepEqual([b.raw_material_name, b.original_material_name, b.adjustment, c.adjustment], ['D1', 'B1', 'Edited', 'Original']);
  assert.deepEqual([now.revision_no, now.total_bags, Number(now.total_quantity_kg), Number(now.raw_material_cost), Number(now.additional_cost), Number(now.total_cost)],
    [2, 10, 480, 11680, 4550, 16230]);
  const shown = computeCosting(lines.map((l) => ({ id: l.key, quantityKg: l.quantityKg, rate: l.rate })), COSTS);
  assert.deepEqual([shown.rawMaterialCost, shown.rawCostPerKg, shown.totalCost, shown.costPerKg],
    [Number(now.raw_material_cost), Number(now.rm_cost_per_kg), Number(now.total_cost), Number(now.total_cost_per_kg)]);

  const log = await audit(2);
  assert.deepEqual(log.map((l) => l.action), ['Edited', 'Edited']);
  const changedA = log.find((l) => l.old_value.raw_material_name === 'A1');
  assert.deepEqual([changedA.old_value.bags, changedA.new_value.bags, Number(changedA.old_value.rate_per_kg), Number(changedA.new_value.rate_per_kg),
    Number(changedA.old_value.amount), Number(changedA.new_value.amount), changedA.actor_name, changedA.reason],
  [5, 4, 35, 36, 8750, 6480, 'Manager', 'Recounted at the mixer']);
});

test('reopening gives the saved values back', async () => {
  const lines = await working();
  assert.deepEqual(lines.map((l) => [l.name, l.bags, l.bagWeightKg, l.quantityKg, l.rate]),
    [['A1', '4', '45', '180', '36'], ['D1', '2', '100', '200', '10'], ['C1', '4', '25', '100', '32']]);
});

test('add and delete: only the costing changes', async () => {
  const lines = (await working()).filter((l) => l.name !== 'C1');
  const added = line(C1, 'C1', 2, 10, 50);
  lines.push({ ...added, quantityKg: '19.5' });
  await save(lines, { reason: 'Premix replaced' });
  const [now] = await revisions();
  assert.deepEqual(now.composition_costing_ingredients.map((i) => [i.raw_material_name, i.adjustment, i.quantity_manual]),
    [['A1', 'Edited', false], ['D1', 'Edited', false], ['C1', 'Added', true]]);
  assert.deepEqual(now.removed_lines.map((r) => [r.raw_material_name, r.bags]), [['C1', 4]]);
  assert.deepEqual([now.ingredient_count, now.total_bags, Number(now.total_quantity_kg), Number(now.raw_material_cost), Number(now.labour_cost)],
    [3, 8, 399.5, 9455, 2200]);
  assert.deepEqual((await audit(3)).map((l) => l.action).sort(), ['Added', 'Deleted']);

  const again = buildWorkingLines(await openingRows(), now);
  assert.deepEqual([again.lines.length, again.removed.map((r) => r.name), again.notCarried], [3, ['C1'], []]);
  assert.equal(again.lines[2].original, null);
  assert.equal(savedLine(now.composition_costing_ingredients[2]).key, added.key);
  assert.equal(await snapshot(), original, 'opening records and raw material master are untouched');
});

test('rate-only change needs no reason but is still logged', async () => {
  const lines = await working();
  lines[0].rate = '37';
  await save(lines);
  assert.deepEqual((await audit(4)).map((l) => [l.action, Number(l.new_value.rate_per_kg)]), [['Edited', 37]]);
});

test('refused: stale revision, empty or bad lines, inactive material, foreign opening line', async () => {
  const lines = await working();
  await assert.rejects(save(lines, { base: 3 }), (e) => e.code === '40001');
  await assert.rejects(save([], { reason: 'x' }), /between 1 and 200/);
  const bad = async (patch, message) => assert.rejects(save([{ ...lines[0], ...patch }, ...lines.slice(1)], { reason: 'x' }), message);
  await bad({ bags: '0' }, /whole number/);
  await bad({ bags: '1.5' }, /whole number/);
  await bad({ quantityKg: '0' }, /quantity must be above 0/);
  await bad({ rate: '-1' }, /rate/);
  await bad({ materialId: OFF }, /not in the active master/);
  await bad({ openingIngredientId: randomUUID() }, /not an ingredient/);
  await assert.rejects(save([lines[0], lines[0]], { reason: 'x' }), /listed twice/);
  assert.equal((await revisions()).length, 4);

  const request = randomUUID();
  const id = await save(lines, { request });
  assert.equal(await save(lines, { request }), id, 'a repeated click makes one revision');
  assert.equal((await revisions()).length, 5);
});

test('a master rename or deactivation does not change a line already on the costing', async () => {
  await db.exec(`UPDATE raw_materials SET name_en = 'D1 new', active = false WHERE id = '${D1}'`);
  const lines = await working();
  lines[1].bags = '3';
  lines[1].quantityKg = '300';
  await save(lines, { reason: 'one more bag' });
  assert.equal((await revisions())[0].composition_costing_ingredients[1].raw_material_name, 'D1');
  await db.exec(`UPDATE raw_materials SET name_en = 'D1', active = true WHERE id = '${D1}'`);
});

test('verify scripts agree; rollback keeps every revision', async () => {
  const failed = async (file) => (await db.query(sql(file))).rows.filter((r) => !r.ok);
  const verify = `271_verify_${N271}`;
  assert.deepEqual(await failed(verify), []);
  assert.deepEqual(await failed('269_verify_sprint_LH_COMPOSITION_ROLE_ACCESS_01.sql'), []);
  assert.deepEqual(await failed('270_verify_sprint_LH_COMPOSITION_BRAND_MESH_MASTER_01.sql'), []);
  const count = async () => (await db.query('SELECT (SELECT count(*) FROM composition_costings)::int AS c, (SELECT count(*) FROM composition_costing_audit)::int AS a')).rows[0];
  const before = await count();
  await db.exec(sql(`271_rollback_${N271}`));
  assert.ok((await failed(verify)).length > 0);
  assert.deepEqual(await count(), before);
  await db.exec(sql(`271_${N271}`));
  assert.deepEqual(await failed(verify), []);
});
