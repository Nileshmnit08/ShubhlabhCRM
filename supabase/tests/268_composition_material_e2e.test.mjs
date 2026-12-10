/**
 * Proposal 268 (add a raw material from the phone) on a throw-away PostgreSQL (PGlite), driven by
 * the real phone sync module. Never connects to Supabase.
 *
 *   PGLITE=file:///<dir>/node_modules/@electric-sql/pglite/dist/index.js node --test supabase/tests/268_composition_material_e2e.test.mjs
 *
 * The tables it depends on are minimal stand-ins; raw_materials has the columns of 107/108.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createRecord, createCompositionRepo, createCompositionAdapter, createMaterialRequest, sendMaterial, syncCompositions, syncState,
} from '../../LabourHisaab/src/services/CompositionSync.js';
import { makeUuid } from '../../LabourHisaab/src/services/CloudSync.js';

const { PGlite } = await import(process.env.PGLITE || '@electric-sql/pglite');
const sql = (file) => readFileSync(new URL(`../proposals/${file}`, import.meta.url), 'utf8');

const ADMIN = '00000000-0000-4000-8000-00000000000a';
const SUP = '00000000-0000-4000-8000-000000000001';
const STAFF = '00000000-0000-4000-8000-000000000003';
const BUYER = '00000000-0000-4000-8000-000000000004';
const CUSTOMER = '10000000-0000-4000-8000-000000000001';
const MAIZE = '20000000-0000-4000-8000-000000000001';
const OLD = '20000000-0000-4000-8000-000000000002';
const KG = 'b3b3bb21-e37f-431f-bc83-6f9fb19ff391';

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
  INSERT INTO auth.users VALUES ('${ADMIN}','admin@x.test'), ('${SUP}','sup@x.test'), ('${STAFF}','staff@x.test'), ('${BUYER}','buyer@x.test');
  INSERT INTO public.app_users VALUES ('${ADMIN}','admin@x.test','Admin',true,'Manager'), ('${SUP}','sup@x.test','Operator',true,'Ravi'),
    ('${STAFF}','staff@x.test','Operator',true,'Staff'), ('${BUYER}','buyer@x.test','Buyer',true,'Buyer');
  INSERT INTO public.lh_operators VALUES ('${SUP}', true), ('${BUYER}', true);
  INSERT INTO public.crm_parties VALUES ('${CUSTOMER}', 'Sharma Dairy', 'Jaipur');
  INSERT INTO public.rm_units VALUES ('${KG}', 'Kg');
  INSERT INTO public.raw_materials (id, name_en, name_hi, code, category) VALUES ('${MAIZE}','Maize','मक्का','RM-015','Grains');
  INSERT INTO public.raw_materials (id, name_en, name_hi, code, active) VALUES ('${OLD}','Old Cake','पुरानी खली','RM-099',false);
`);
await db.exec(sql('267_sprint_SL_COMPOSITION_OPENING_COSTING_02.sql'));
await db.exec(sql('268_sprint_SL_COMPOSITION_ADD_RAW_MATERIAL.sql'));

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
const rows = async (text, params) => (await db.query(text, params)).rows;
const count = async () => (await rows('SELECT count(*)::int AS n FROM raw_materials'))[0].n;

const memory = () => {
  const data = new Map();
  return { loadList: async (k) => structuredClone(data.get(k) ?? null), saveList: async (k, v) => { data.set(k, structuredClone(v)); } };
};
const repo = createCompositionRepo(memory());
const adapter = createCompositionAdapter(rpcClient(SUP));
const sync = (a = adapter) => syncCompositions({ adapter: a, repo, userId: SUP });
const add = (input, a = adapter) => sendMaterial(a, createMaterialRequest({ ownerId: SUP, ...input }));
const offline = {
  createMaterial: async () => { throw new Error('Network request failed'); },
  save: async () => { throw new Error('Network request failed'); },
  listMine: async () => { throw new Error('Network request failed'); },
};
const line = (rawMaterialId, rawMaterialName, bagWeightKg, bags) => ({ id: makeUuid(), rawMaterialId, rawMaterialName, bagWeightKg, bags, openingStatus: 'Opened', openedAt: new Date().toISOString() });
const newRecord = (batchRef, ingredients) => ({
  ...createRecord({ ownerId: SUP, supervisorName: 'Ravi', customerId: CUSTOMER, customerName: 'Sharma Dairy', productionDate: '2026-12-08', batchRef }),
  ingredients,
});

test('a new material goes into the existing master with code, unit and creator, and is offered at once', async () => {
  const out = await add({ name: '  Rice   DDGS Premium ', category: 'Grains', bagWeightKg: 50, remarks: 'from mill' });
  assert.equal(out.outcome, 'created');
  assert.deepEqual([out.material.name, out.material.code, Number(out.material.default_bag_weight_kg)], ['Rice DDGS Premium', 'RM-100', 50]);
  const [row] = await rows('SELECT * FROM raw_materials WHERE id = $1', [out.material.id]);
  assert.deepEqual([row.default_unit, row.default_unit_id, row.daily_tracking_required, row.active, row.created_by, row.created_by_name],
    ['Kg', KG, false, true, SUP, 'Ravi']);
  assert.ok(row.created_at);
  const masters = await adapter.masters();
  assert.ok(masters.raw_materials.some((m) => m.id === out.material.id && Number(m.default_bag_weight_kg) === 50));
  assert.deepEqual(masters.categories, ['Grains']);
});

test('duplicates by case, spacing, Hindi name or code are not created', async () => {
  const before = await count();
  for (const name of ['maize', '  MAIZE ', 'M aize', 'मक्का', 'riceddgs  premium']) {
    const out = await add({ name });
    assert.equal(out.outcome, 'exists', name);
    assert.ok(out.material.id);
  }
  assert.equal((await add({ name: 'old cake' })).outcome, 'inactive');
  const taken = await add({ name: 'Something Else', code: 'rm-015' });
  assert.deepEqual([taken.outcome, taken.material.id], ['code_taken', MAIZE]);
  assert.equal(await count(), before);
});

test('permissions and validation are enforced by the server', async () => {
  const before = await count();
  for (const uid of [STAFF, BUYER]) await assert.rejects(add({ name: 'Nope' }, createCompositionAdapter(rpcClient(uid))), /not allowed/);
  await assert.rejects(add({ name: 'Nope' }, createCompositionAdapter(rpcClient(null))), /permission denied/);
  await assert.rejects(add({ name: '   ' }), /name is required/);
  await assert.rejects(add({ name: 'Nope', bagWeightKg: -5 }), /bag weight/);
  assert.equal(await count(), before);
});

test('offline: stays pending, then one master record, ingredient re-pointed, record uploaded', async () => {
  const pending = createMaterialRequest({ ownerId: SUP, name: 'Chana Churi', bagWeightKg: 50 });
  await repo.updateMaterials((all) => [...all, pending]);
  const record = newRecord('N-1', [line(pending.tempId, 'Chana Churi', 50, 5)]);
  await repo.save(record);
  const before = await count();

  assert.equal((await sync(offline)).offline, true);
  assert.equal((await repo.listMaterials())[0].status, 'pending');
  assert.equal((await repo.list())[0].ingredients[0].rawMaterialId, pending.tempId);

  // The server saves the material but the reply is lost.
  const lossy = { ...adapter, createMaterial: async (...args) => { await adapter.createMaterial(...args); throw new Error('Network request failed'); } };
  assert.equal((await sync(lossy)).offline, true);

  const out = await sync();
  assert.deepEqual([out.materials, out.uploaded, out.failed], [1, 1, 0]);
  assert.equal(await count(), before + 1, 'retry created no duplicate');
  const [entry] = await repo.listMaterials();
  assert.equal(entry.status, 'synced');
  const [local] = await repo.list();
  assert.equal(local.ingredients[0].rawMaterialId, entry.serverId);
  assert.equal(syncState(local), 'draft');
  const [saved] = await rows('SELECT raw_material_id, total_kg::float AS kg FROM composition_opening_ingredients');
  assert.deepEqual([saved.raw_material_id, saved.kg], [entry.serverId, 250]);
});

test('a refused material holds its record, never sends the temporary id, and recovers when changed', async () => {
  const pending = createMaterialRequest({ ownerId: SUP, name: 'Old Cake' });
  await repo.updateMaterials((all) => [...all, pending]);
  const record = newRecord('N-2', [line(pending.tempId, 'Old Cake', 40, 2)]);
  await repo.save(record);
  const out = await sync();
  assert.deepEqual([out.uploaded, out.failed], [0, 1]);
  const held = (await repo.list()).find((r) => r.id === record.id);
  assert.equal(syncState(held), 'failed');
  assert.match(held.syncError, /inactive/);
  assert.equal((await rows('SELECT count(*)::int AS n FROM composition_openings WHERE id = $1', [record.id]))[0].n, 0);

  await repo.save({ ...held, ingredients: [line(MAIZE, 'Maize', 40, 2)] });
  assert.equal((await sync()).uploaded, 1);
  await sync();
  assert.ok(!(await repo.listMaterials()).some((m) => m.tempId === pending.tempId), 'unused refused material is dropped');
});

test('server without 268: the phone says so, keeps the material, and saves it once 268 is applied', async () => {
  await db.exec(sql('268_rollback_sprint_SL_COMPOSITION_ADD_RAW_MATERIAL.sql'));
  const verify = async () => (await db.query(sql('268_verify_sprint_SL_COMPOSITION_ADD_RAW_MATERIAL.sql'))).rows;
  const failing = (await verify()).filter((r) => !r.ok).map((r) => r.check);
  assert.ok(failing.includes('function co_create_material(uuid, jsonb)') && failing.includes('column raw_materials.created_by'));

  // PostgREST answers PGRST202 for a function it does not have.
  const without268 = createCompositionAdapter({ rpc: async (name, args) => (name === 'co_create_material'
    ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } } : rpcClient(SUP).rpc(name, args)) });
  const pending = createMaterialRequest({ ownerId: SUP, name: 'Chola Chilka' });
  await repo.updateMaterials((all) => [...all, pending]);
  await repo.save(newRecord('N-3', [line(pending.tempId, 'Chola Chilka', 40, 3)]));
  await sync(without268);
  const held = (await repo.listMaterials()).find((m) => m.tempId === pending.tempId);
  assert.equal(held.status, 'failed');
  assert.match(held.error, /migration 268 not applied/);

  await db.exec(sql('268_sprint_SL_COMPOSITION_ADD_RAW_MATERIAL.sql'));
  await db.exec(sql('268_sprint_SL_COMPOSITION_ADD_RAW_MATERIAL.sql')); // safe to run again
  assert.deepEqual((await verify()).filter((r) => !r.ok), []);
  const out = await sync();
  assert.deepEqual([out.materials, out.uploaded, out.failed], [1, 1, 0]);
  const [saved] = await rows(`SELECT m.id, m.code FROM raw_materials m WHERE name_en = 'Chola Chilka'`);
  assert.match(saved.code, /^RM-\d{3,}$/);
  assert.equal((await rows('SELECT count(*)::int AS n FROM composition_opening_ingredients WHERE raw_material_id = $1', [saved.id]))[0].n, 1);
});

test('earlier openings keep their ids; the 268 rollback leaves 267 working and materials in place', async () => {
  const before = await rows('SELECT id, raw_material_id, raw_material_name FROM composition_opening_ingredients ORDER BY id');
  const total = await count();
  await db.exec(sql('268_rollback_sprint_SL_COMPOSITION_ADD_RAW_MATERIAL.sql'));
  assert.deepEqual(await rows('SELECT id, raw_material_id, raw_material_name FROM composition_opening_ingredients ORDER BY id'), before);
  assert.equal(await count(), total);
  assert.ok((await adapter.masters()).raw_materials.length > 1);
  await assert.rejects(add({ name: 'After rollback' }), /does not exist/);
});
