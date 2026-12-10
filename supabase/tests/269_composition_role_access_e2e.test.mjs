/**
 * Proposal 269 (data entry only for non-admins) on a throw-away PostgreSQL (PGlite) with 267, 268
 * and 269 applied, driven by the real phone sync module. Never connects to Supabase.
 *
 *   PGLITE=file:///<dir>/node_modules/@electric-sql/pglite/dist/index.js node --test supabase/tests/269_composition_role_access_e2e.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createRecord, createCompositionRepo, createCompositionAdapter, syncCompositions, syncState, canOpen, toPayload, fromServer,
} from '../../LabourHisaab/src/services/CompositionSync.js';
import { makeUuid } from '../../LabourHisaab/src/services/CloudSync.js';

const { PGlite } = await import(process.env.PGLITE || '@electric-sql/pglite');
const sql = (file) => readFileSync(new URL(`../proposals/${file}`, import.meta.url), 'utf8');

const ADMIN = '00000000-0000-4000-8000-00000000000a';
const SUP = '00000000-0000-4000-8000-000000000001';
const SUP2 = '00000000-0000-4000-8000-000000000002';
const CUSTOMER = '10000000-0000-4000-8000-000000000001';
const [A1, B1] = [1, 2].map((n) => `20000000-0000-4000-8000-00000000000${n}`);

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
  INSERT INTO auth.users VALUES ('${ADMIN}','admin@x.test'), ('${SUP}','sup@x.test'), ('${SUP2}','sup2@x.test');
  INSERT INTO public.app_users VALUES ('${ADMIN}','admin@x.test','Admin',true,'Manager'), ('${SUP}','sup@x.test','Operator',true,'Ravi'), ('${SUP2}','sup2@x.test','Operator',true,'Sunil');
  INSERT INTO public.lh_operators VALUES ('${SUP}', true), ('${SUP2}', true);
  INSERT INTO public.crm_parties VALUES ('${CUSTOMER}', 'Sharma Dairy', 'Jaipur');
  INSERT INTO public.raw_materials (id, name_en, name_hi, code) VALUES ('${A1}','A1','ए1','RM-001'), ('${B1}','B1','बी1','RM-002');
`);
for (const n of ['267_sprint_SL_COMPOSITION_OPENING_COSTING_02', '268_sprint_SL_COMPOSITION_ADD_RAW_MATERIAL', '269_sprint_LH_COMPOSITION_ROLE_ACCESS_01']) {
  await db.exec(sql(`${n}.sql`));
}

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
const total = async (table) => (await db.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;

const memory = () => {
  const data = new Map();
  return { loadList: async (k) => structuredClone(data.get(k) ?? null), saveList: async (k, v) => { data.set(k, structuredClone(v)); } };
};
const phone = (uid) => {
  const repo = createCompositionRepo(memory());
  const adapter = createCompositionAdapter(rpcClient(uid));
  return { repo, adapter, sync: (a = adapter) => syncCompositions({ adapter: a, repo, userId: uid }), get: async (id) => (await repo.list()).find((r) => r.id === id) };
};
const line = (rawMaterialId, bagWeightKg, bags) => ({ id: makeUuid(), rawMaterialId, bagWeightKg, bags, openingStatus: 'Opened', openedAt: new Date().toISOString() });
const newRecord = (batchRef) => ({
  ...createRecord({ ownerId: SUP, supervisorName: 'Ravi', customerId: CUSTOMER, customerName: 'Sharma Dairy', productionDate: '2026-12-09', batchRef }),
  ingredients: [line(A1, 50, 5), line(B1, 100, 2)],
});
const READS = ['composition_openings', 'composition_opening_ingredients', 'composition_opening_audit'];
const seenBy = async (uid) => Promise.all(READS.map(async (t) => (await query(uid, `SELECT * FROM ${t}`)).length));

const p = phone(SUP);
const second = phone(SUP); // the same supervisor signed in on another phone
let id;

test('masters says who is admin', async () => {
  assert.equal((await p.adapter.masters()).is_admin, false);
  assert.equal((await createCompositionAdapter(rpcClient(ADMIN)).masters()).is_admin, true);
});

test('a supervisor reads their own draft; another supervisor does not', async () => {
  const record = newRecord('R-1');
  id = record.id;
  await p.repo.save(record);
  await p.sync();
  await second.sync();
  assert.deepEqual(await seenBy(SUP), [1, 2, 0], 'audit is admin only, even for a draft');
  assert.deepEqual(await seenBy(SUP2), [0, 0, 0]);
  assert.equal((await second.get(id)).ingredients.length, 2);
});

test('submit: receipt without formulation, record leaves the phone, nothing readable afterwards', async () => {
  await second.repo.edit(id, { remarks: 'unsent edit on the other phone' });
  await p.repo.edit(id, { status: 'Submitted' });
  assert.equal(canOpen(await p.get(id)), false, 'locked while waiting to upload');

  // The server accepts it but the reply is lost; the retry must not fail or expose anything.
  const lossy = { ...p.adapter, save: async (...args) => { await p.adapter.save(...args); throw new Error('Network request failed'); } };
  assert.equal((await p.sync(lossy)).offline, true);
  let receipt;
  const out = await p.sync({ ...p.adapter, save: async (...args) => { receipt = await p.adapter.save(...args); return receipt; } });
  assert.deepEqual([out.uploaded, out.submittedIds], [1, [id]]);
  assert.deepEqual(receipt.ingredients, []);
  assert.ok(!('total_quantity_kg' in receipt) && !('total_bags' in receipt) && !('ingredient_count' in receipt));
  assert.deepEqual(await p.repo.list(), []);

  assert.deepEqual(await seenBy(SUP), [0, 0, 0]);
  assert.deepEqual(await p.adapter.listMine(), []);
});

test('direct API attempts on a submitted record are refused', async () => {
  const [row] = await query(ADMIN, 'SELECT * FROM composition_openings WHERE id = $1', [id]);
  const guess = { id, customer_id: CUSTOMER, production_date: '2026-12-09', batch_ref: 'R-1', status: 'Submitted',
    ingredients: [{ id: makeUuid(), raw_material_id: A1, bag_weight_kg: 1, bags: 1, opening_status: 'Opened' }] };
  await assert.rejects(p.adapter.save(guess, row.revision, 'let me in'), (e) => e.code === 'CO001');
  await assert.rejects(p.adapter.discard(id, row.revision), /Only a draft/);
  for (const text of ['UPDATE composition_openings SET remarks = $$x$$', 'DELETE FROM composition_opening_ingredients', 'DELETE FROM composition_openings']) {
    await assert.rejects(query(SUP, text), /permission denied/);
  }
  for (const fn of ['co_opening_reply', 'co_opening_json', 'co_opening_content']) {
    await assert.rejects(query(SUP, `SELECT public.${fn}('${id}')`), /permission denied/);
  }
  assert.equal(await total('composition_opening_ingredients'), 2, 'nothing was changed');
});

test('another phone with unsent edits is locked, not shown the server copy', async () => {
  const out = await second.sync();
  assert.deepEqual([out.uploaded, out.failed, out.conflicts], [0, 1, 0]);
  const local = await second.get(id);
  assert.equal(syncState(local), 'locked');
  assert.equal(canOpen(local), false);
  assert.equal(local.remarks, 'unsent edit on the other phone', 'kept, not lost');
});

test('records an earlier app version kept are removed from the phone', async () => {
  const old = phone(SUP);
  await old.repo.update(() => [
    { ...newRecord('OLD-1'), status: 'Submitted', serverStatus: 'Submitted', revision: 2, dirty: false },
    { ...newRecord('OLD-2'), status: 'Draft', serverStatus: 'Draft', revision: 1, dirty: false },
  ]);
  await old.sync();
  assert.deepEqual(await old.repo.list(), []);
});

test('admin sees everything, corrects with an audited reason, and costing still works', async () => {
  const admin = createCompositionAdapter(rpcClient(ADMIN));
  const [header] = await query(ADMIN, 'SELECT *, total_quantity_kg::float AS kg FROM composition_openings WHERE id = $1', [id]);
  assert.deepEqual([header.customer_name, header.batch_ref, header.supervisor_name, header.status, header.total_bags, header.kg],
    ['Sharma Dairy', 'R-1', 'Ravi', 'Submitted', 7, 450]);
  assert.ok(header.submitted_at);
  const lines = await query(ADMIN, 'SELECT * FROM composition_opening_ingredients WHERE opening_id = $1 ORDER BY line_no', [id]);
  assert.deepEqual(lines.map((l) => [l.raw_material_name, Number(l.bag_weight_kg), l.bags]), [['A1', 50, 5], ['B1', 100, 2]]);

  // to_jsonb gives dates as text, as the API does.
  const [{ r: apiRow }] = await query(ADMIN, 'SELECT to_jsonb(o) AS r FROM composition_openings o WHERE id = $1', [id]);
  const record = fromServer({ ...apiRow, ingredients: lines });
  const corrected = { ...record, ingredients: record.ingredients.map((i, n) => (n ? i : { ...i, bags: 6 })) };
  await assert.rejects(admin.save(toPayload(corrected), record.revision, null), /reason/);
  const saved = await admin.save(toPayload(corrected), record.revision, 'Counted wrong');
  assert.equal(saved.ingredients[0].bags, 6, 'admin gets the full record back');
  const [audit] = await query(ADMIN, `SELECT * FROM composition_opening_audit WHERE action = 'Corrected'`);
  assert.equal(audit.reason, 'Counted wrong');

  const { data, error } = await rpcClient(ADMIN).rpc('co_save_costing', {
    p_request_id: makeUuid(), p_opening_id: id, p_opening_revision: saved.revision,
    p_rates: lines.map((l) => ({ opening_ingredient_id: l.id, rate_per_kg: 30 })), p_costs: {},
  });
  assert.equal(error, null);
  assert.equal((await query(ADMIN, 'SELECT * FROM composition_costing_ingredients WHERE costing_id = $1', [data])).length, 2);
});

test('admin search and detail read the tables the way row level security expects', async () => {
  const calls = [];
  const result = (data) => {
    const chain = new Proxy({}, {
      get: (_, name) => (name === 'then'
        ? (resolve) => resolve({ data, error: null })
        : (...args) => { calls.push([name, ...args]); return chain; }),
    });
    return { from: (table) => { calls.push(['from', table]); return chain; } };
  };
  await createCompositionAdapter(result([])).search({ customer: 'Sha_ma', batch: 'R', date: '2026-12-09' });
  assert.deepEqual(calls.filter(([n]) => ['from', 'neq', 'ilike', 'eq', 'range'].includes(n)),
    [['from', 'composition_openings'], ['neq', 'status', 'Discarded'], ['ilike', 'customer_name', '%Sha\\_ma%'],
      ['ilike', 'batch_ref', '%R%'], ['eq', 'production_date', '2026-12-09'], ['range', 0, 49]]);
  const detail = await createCompositionAdapter(result({
    id: 'x', production_date: '2026-12-09', status: 'Submitted', submitted_at: 't',
    composition_opening_ingredients: [{ id: 'b', line_no: 2 }, { id: 'a', line_no: 1 }],
  })).get('x');
  assert.deepEqual([detail.ingredients.map((i) => i.id), detail.submittedAt], [['a', 'b'], 't']);
});

test('verify script agrees; rollback restores the wider access without losing data', async () => {
  const verify = async () => (await db.query(sql('269_verify_sprint_LH_COMPOSITION_ROLE_ACCESS_01.sql'))).rows.filter((r) => !r.ok);
  assert.deepEqual(await verify(), []);
  const before = await Promise.all(READS.map(total));
  await db.exec(sql('269_rollback_sprint_LH_COMPOSITION_ROLE_ACCESS_01.sql'));
  assert.ok((await verify()).length > 0);
  assert.deepEqual(await Promise.all(READS.map(total)), before);
  assert.equal((await seenBy(SUP))[0], 1);
  await db.exec(sql('269_sprint_LH_COMPOSITION_ROLE_ACCESS_01.sql'));
  await db.exec(sql('269_sprint_LH_COMPOSITION_ROLE_ACCESS_01.sql')); // safe to run again
  assert.deepEqual(await verify(), []);
});
