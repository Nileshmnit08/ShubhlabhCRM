/**
 * Proposal 270 (brand, mesh / product type, Molasses grade) on a throw-away PostgreSQL (PGlite) with
 * 267 to 270 applied, driven by the real phone sync module and the real CRM filter helpers.
 * Never connects to Supabase.
 *
 *   PGLITE=file:///<dir>/node_modules/@electric-sql/pglite/dist/index.js node --test supabase/tests/270_composition_brand_mesh_e2e.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createRecord, createBrandRequest, createCompositionRepo, createCompositionAdapter, syncCompositions, sendMaterial, toPayload, fromServer,
} from '../../LabourHisaab/src/services/CompositionSync.js';
import { classificationError, pickMeshType, submitError, DEFAULT_MESH_TYPES } from '../../LabourHisaab/src/utils/composition.js';
import { makeUuid } from '../../LabourHisaab/src/services/CloudSync.js';
import { applyOpeningFilters } from '../../app/src/lib/compositionCosting.js';

const { PGlite } = await import(process.env.PGLITE || '@electric-sql/pglite');
const sql = (file) => readFileSync(new URL(`../proposals/${file}`, import.meta.url), 'utf8');

const ADMIN = '00000000-0000-4000-8000-00000000000a';
const SUP = '00000000-0000-4000-8000-000000000001';
const OUTSIDER = '00000000-0000-4000-8000-000000000009';
const [C1, C2] = [1, 2].map((n) => `10000000-0000-4000-8000-00000000000${n}`);
const A1 = '20000000-0000-4000-8000-000000000001';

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
  INSERT INTO auth.users VALUES ('${ADMIN}','admin@x.test'), ('${SUP}','sup@x.test'), ('${OUTSIDER}','out@x.test');
  INSERT INTO public.app_users VALUES ('${ADMIN}','admin@x.test','Admin',true,'Manager'), ('${SUP}','sup@x.test','Operator',true,'Ravi'), ('${OUTSIDER}','out@x.test','Operator',true,'Other');
  INSERT INTO public.lh_operators VALUES ('${SUP}', true);
  INSERT INTO public.crm_parties VALUES ('${C1}', 'Sharma Dairy', 'Jaipur'), ('${C2}', 'Verma Farm', 'Kota');
  INSERT INTO public.raw_materials (id, name_en, name_hi, code) VALUES ('${A1}','A1','ए1','RM-001');
`);
const MIGRATIONS = ['267_sprint_SL_COMPOSITION_OPENING_COSTING_02', '268_sprint_SL_COMPOSITION_ADD_RAW_MATERIAL', '269_sprint_LH_COMPOSITION_ROLE_ACCESS_01'];
for (const n of MIGRATIONS) await db.exec(sql(`${n}.sql`));

let queue = Promise.resolve();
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
const stored = async (id) => (await db.query('SELECT to_jsonb(o) AS r FROM composition_openings o WHERE id = $1', [id])).rows[0]?.r;

const memory = () => {
  const data = new Map();
  return { loadList: async (k) => structuredClone(data.get(k) ?? null), saveList: async (k, v) => { data.set(k, structuredClone(v)); } };
};
const phone = (uid) => {
  const repo = createCompositionRepo(memory());
  const adapter = createCompositionAdapter(rpcClient(uid));
  return { repo, adapter, sync: (a = adapter) => syncCompositions({ adapter: a, repo, userId: uid }), get: async (id) => (await repo.list()).find((r) => r.id === id) };
};
const line = () => ({ id: makeUuid(), rawMaterialId: A1, bagWeightKg: 50, bags: 2, openingStatus: 'Opened', openedAt: new Date().toISOString() });
const newRecord = (batchRef, extra = {}) => ({
  ...createRecord({ ownerId: SUP, supervisorName: 'Ravi', customerId: C1, customerName: 'Sharma Dairy', productionDate: '2026-12-09', batchRef, ...extra }),
  ingredients: [line()],
});

const p = phone(SUP);
const admin = createCompositionAdapter(rpcClient(ADMIN));
const brands = {};
let legacyId;

test('a record submitted before 270 survives the migration unclassified', async () => {
  const record = newRecord('OLD-1');
  legacyId = record.id;
  await p.repo.save({ ...record, status: 'Submitted' });
  assert.equal((await p.sync()).uploaded, 1);

  const file = '270_sprint_LH_COMPOSITION_BRAND_MESH_MASTER_01.sql';
  await db.exec(sql(file));
  await db.exec(sql(file)); // safe to run again

  const row = await stored(legacyId);
  assert.deepEqual([row.brand_id, row.mesh_type, row.molasses_grade, row.status], [null, null, null, 'Submitted']);
});

test('brands: supervisors add through the function, duplicates are refused, outsiders are not allowed', async () => {
  const create = (uid, name, id = makeUuid()) => createCompositionAdapter(rpcClient(uid)).createBrand(id, name, null);
  const request = makeUuid();
  const first = await create(SUP, '  Gold   Feed ', request);
  assert.deepEqual([first.outcome, first.brand.name], ['created', 'Gold Feed']);
  assert.deepEqual(await create(SUP, 'Gold Feed', request), first, 'retry of the same request');
  for (const same of ['gold feed', 'GOLDFEED', 'Gold  Feed']) {
    assert.deepEqual([(await create(SUP, same)).outcome, (await create(SUP, same)).brand.id], ['exists', first.brand.id]);
  }
  brands.gold = first.brand.id;
  brands.silver = (await create(SUP, 'Silver')).brand.id;
  await assert.rejects(create(OUTSIDER, 'Mine'), (e) => e.code === '42501');
  await assert.rejects(create(SUP, '   '), /required/);

  // The table itself is admin only.
  assert.deepEqual(await query(SUP, 'SELECT * FROM brands'), []);
  await assert.rejects(query(SUP, `INSERT INTO brands (name) VALUES ('x')`), /row-level security/);
  assert.equal((await query(SUP, `UPDATE brands SET name = 'x' RETURNING id`)).length, 0);
  await assert.rejects(query(ADMIN, `INSERT INTO brands (name) VALUES ('GOLD FEED')`), /duplicate key/);
  await assert.rejects(query(ADMIN, 'DELETE FROM brands'), /permission denied/);
  const [row] = await query(ADMIN, 'SELECT * FROM brands WHERE id = $1', [brands.gold]);
  assert.deepEqual([row.created_by, row.created_by_name, row.active], [SUP, 'Ravi', true]);

  await query(ADMIN, `UPDATE brands SET active = false WHERE id = $1`, [brands.silver]);
  assert.equal((await create(SUP, 'silver')).outcome, 'inactive');
  assert.deepEqual((await p.adapter.masters()).brands.map((b) => b.name), ['Gold Feed']);
  await query(ADMIN, `UPDATE brands SET active = true WHERE id = $1`, [brands.silver]);
});

test('masters carries the three types with Low, Medium, High only for Molasses', async () => {
  const { mesh_types: types } = await p.adapter.masters();
  assert.deepEqual(types, DEFAULT_MESH_TYPES, 'the built-in fallback matches the database');
});

test('type picker and phone validation', () => {
  const [molasses, powder] = DEFAULT_MESH_TYPES;
  assert.deepEqual(pickMeshType({ molassesGrade: 'HIGH' }, powder), { meshType: 'DRY_POWDER_MESH', meshTypeName: 'Dry Powder Mesh', molassesGrade: null });
  assert.equal(pickMeshType({ molassesGrade: 'HIGH' }, molasses).molassesGrade, 'HIGH');
  assert.match(classificationError({}), /brand/);
  assert.match(classificationError({ brandId: 'b' }), /mesh/);
  assert.match(classificationError({ brandId: 'b', meshType: 'MOLASSES' }), /grade/);
  assert.equal(classificationError({ brandId: 'b', meshType: 'PELLET_MESH' }), null);
  assert.equal(submitError(newRecord('x'), { classify: false }), null);
});

test('submit needs brand, type and (for Molasses) a grade, also at the database', async () => {
  const send = (record) => p.adapter.save({ ...toPayload(record), status: 'Submitted' }, null, null);
  await assert.rejects(send(newRecord('N-1')), /choose the brand/);
  await assert.rejects(send(newRecord('N-2', { brandId: brands.gold })), /choose the brand/);
  await assert.rejects(send(newRecord('N-3', { brandId: brands.gold, meshType: 'MOLASSES' })), /Choose the grade/);
  await assert.rejects(send(newRecord('N-4', { brandId: brands.gold, meshType: 'MOLASSES', molassesGrade: 'EXTREME' })), /Unknown grade/);
  await assert.rejects(send(newRecord('N-5', { brandId: makeUuid(), meshType: 'PELLET_MESH' })), /not in the active brand list/);
  await assert.rejects(send(newRecord('N-6', { brandId: brands.gold, meshType: 'SOMETHING' })), /Unknown mesh/);
});

const made = {};
test('classification is stored with each record, and a grade is dropped for ungraded types', async () => {
  const rows = [
    ['M-LOW', { brandId: brands.gold, meshType: 'MOLASSES', molassesGrade: 'LOW' }],
    ['M-HIGH', { brandId: brands.silver, meshType: 'MOLASSES', molassesGrade: 'HIGH' }],
    ['POWDER', { brandId: brands.gold, meshType: 'DRY_POWDER_MESH', molassesGrade: 'HIGH' }],
    ['PELLET', { brandId: brands.silver, meshType: 'PELLET_MESH', customerId: C2, customerName: 'Verma Farm', productionDate: '2026-11-01' }],
  ];
  for (const [batch, extra] of rows) {
    const record = newRecord(batch, extra);
    made[batch] = record.id;
    await p.repo.save({ ...record, status: 'Submitted' });
  }
  const out = await p.sync();
  assert.deepEqual([out.uploaded, out.failed], [4, 0]);
  const low = await stored(made['M-LOW']);
  assert.deepEqual([low.brand_id, low.brand_name, low.mesh_type, low.mesh_type_name, low.molasses_grade],
    [brands.gold, 'Gold Feed', 'MOLASSES', 'Molasses', 'LOW']);
  assert.equal((await stored(made.POWDER)).molasses_grade, null);
  assert.deepEqual(await p.repo.list(), [], 'submitted records still leave the phone');
});

test('a brand added offline is created once and the record follows its real id', async () => {
  const q = phone(SUP);
  const entry = createBrandRequest({ ownerId: SUP, name: 'Kisan Special' });
  await q.repo.updateMaterials(() => [entry]);
  const record = newRecord('OFF-1', { brandId: entry.tempId, brandName: entry.name, meshType: 'PELLET_MESH' });
  await q.repo.save({ ...record, status: 'Submitted' });

  const down = async () => { throw new Error('Network request failed'); };
  assert.equal((await q.sync({ ...q.adapter, createBrand: down, save: down })).offline, true);
  assert.equal(await stored(record.id), undefined);

  // The reply is lost after the server created the brand: the retry must not make a second one.
  await q.sync({ ...q.adapter, createBrand: async (...args) => { await q.adapter.createBrand(...args); throw new Error('Network request failed'); } });
  await q.sync();
  const [{ n, id }] = (await db.query(`SELECT count(*)::int AS n, min(id::text) AS id FROM brands WHERE name = 'Kisan Special'`)).rows;
  assert.equal(n, 1);
  const row = await stored(record.id);
  assert.deepEqual([row.brand_id, row.brand_name, row.status], [id, 'Kisan Special', 'Submitted']);
  assert.equal((await sendMaterial(q.adapter, createBrandRequest({ ownerId: SUP, name: 'kisan special' }))).material.id, id);
});

test('renaming or switching off a brand leaves history alone', async () => {
  await query(ADMIN, `UPDATE brands SET name = 'Gold Feed Plus', active = false WHERE id = $1`, [brands.gold]);
  assert.equal((await stored(made['M-LOW'])).brand_name, 'Gold Feed');

  const record = fromServer({ ...(await stored(made['M-LOW'])), ingredients: await query(ADMIN, 'SELECT * FROM composition_opening_ingredients WHERE opening_id = $1', [made['M-LOW']]) });
  const saved = await admin.save(toPayload({ ...record, remarks: 'checked' }), record.revision, 'note');
  assert.deepEqual([saved.brand_id, saved.brand_name], [brands.gold, 'Gold Feed']);

  // A phone that does not know about brands keeps the stored values.
  const { brand_id, mesh_type, molasses_grade, ...old } = toPayload({ ...record, remarks: 'older app' });
  await admin.save(old, saved.revision, 'older app');
  const row = await stored(made['M-LOW']);
  assert.deepEqual([row.brand_id, row.mesh_type, row.molasses_grade], [brands.gold, 'MOLASSES', 'LOW']);
  await query(ADMIN, `UPDATE brands SET active = true WHERE id = $1`, [brands.gold]);
});

test('an admin can correct an unclassified old record, with or without classifying it', async () => {
  const lines = await query(ADMIN, 'SELECT * FROM composition_opening_ingredients WHERE opening_id = $1', [legacyId]);
  const record = fromServer({ ...(await stored(legacyId)), ingredients: lines });
  const saved = await admin.save(toPayload({ ...record, remarks: 'old' }), record.revision, 'remark');
  assert.deepEqual([saved.brand_id, saved.mesh_type], [null, null]);
  await assert.rejects(admin.save(toPayload({ ...record, meshType: 'MOLASSES' }), saved.revision, 'classify'), /Choose the grade/);
});

test('CRM filters combine, and grade applies only to Molasses', async () => {
  // The filter helper drives a query builder; this one turns it into SQL against the same tables.
  const search = async (filters) => {
    const where = [`status <> 'Discarded'`];
    const params = [];
    const add = (column, op, value) => { params.push(value); where.push(`${column} ${op} $${params.length}`); return builder; };
    const builder = {
      eq: (c, v) => add(c, '=', v), gte: (c, v) => add(c, '>=', v), lte: (c, v) => add(c, '<=', v), ilike: (c, v) => add(c, 'ILIKE', v),
    };
    applyOpeningFilters(builder, filters);
    const rows = await query(ADMIN, `SELECT batch_ref FROM composition_openings WHERE ${where.join(' AND ')}`, params);
    return rows.map((r) => r.batch_ref).sort();
  };
  assert.equal((await search({})).length, 6);
  assert.deepEqual(await search({ customerId: C2 }), ['PELLET']);
  assert.deepEqual(await search({ brandId: brands.gold }), ['M-LOW', 'POWDER']);
  assert.deepEqual(await search({ meshType: 'MOLASSES' }), ['M-HIGH', 'M-LOW']);
  assert.deepEqual(await search({ meshType: 'MOLASSES', grade: 'HIGH' }), ['M-HIGH']);
  assert.deepEqual(await search({ meshType: 'PELLET_MESH', grade: 'HIGH' }), ['OFF-1', 'PELLET'], 'a leftover grade is ignored');
  assert.deepEqual(await search({ brandId: brands.silver, customerId: C1, meshType: 'MOLASSES' }), ['M-HIGH']);
  assert.deepEqual(await search({ dateFrom: '2026-11-01', dateTo: '2026-11-30' }), ['PELLET']);
  assert.deepEqual(await search({ batch: 'm-', dateFrom: '2026-12-01' }), ['M-HIGH', 'M-LOW']);
  assert.equal((await search({ grade: 'LOW' })).length, 6, 'grade without Molasses does nothing');
});

test('a saved costing keeps the classification it was made with', async () => {
  const row = await stored(made['M-HIGH']);
  const lines = await query(ADMIN, 'SELECT * FROM composition_opening_ingredients WHERE opening_id = $1', [row.id]);
  const { data, error } = await rpcClient(ADMIN).rpc('co_save_costing', {
    p_request_id: makeUuid(), p_opening_id: row.id, p_opening_revision: row.revision,
    p_rates: lines.map((l) => ({ opening_ingredient_id: l.id, rate_per_kg: 30 })), p_costs: {},
  });
  assert.equal(error, null);
  const [costing] = await query(ADMIN, 'SELECT brand_id, brand_name, mesh_type, molasses_grade FROM composition_costings WHERE id = $1', [data]);
  assert.deepEqual(costing, { brand_id: brands.silver, brand_name: 'Silver', mesh_type: 'MOLASSES', molasses_grade: 'HIGH' });
});

test('supervisors still cannot read submitted records or their classification', async () => {
  assert.deepEqual(await query(SUP, 'SELECT * FROM composition_openings'), []);
  assert.deepEqual(await query(SUP, 'SELECT * FROM composition_costings'), []);
});

test('verify script agrees; rollback keeps the data', async () => {
  const verify = async (n) => (await db.query(sql(`${n}.sql`.replace('_sprint_', '_verify_sprint_')))).rows.filter((r) => !r.ok);
  const V270 = '270_sprint_LH_COMPOSITION_BRAND_MESH_MASTER_01';
  assert.deepEqual(await verify(V270), []);
  assert.deepEqual(await verify(MIGRATIONS[2]), [], '269 access rules are intact');
  const total = async () => (await db.query('SELECT count(*)::int AS n, count(brand_id)::int AS b FROM composition_openings')).rows[0];
  const before = await total();
  await db.exec(sql(V270.replace('270_', '270_rollback_') + '.sql'));
  assert.ok((await verify(V270)).length > 0);
  assert.deepEqual(await verify(MIGRATIONS[2]), []);
  assert.deepEqual(await total(), before);
  await db.exec(sql(`${V270}.sql`));
  assert.deepEqual(await verify(V270), []);
});
