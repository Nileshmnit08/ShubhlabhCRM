// Composition openings: device records and their upload (SL-COMPOSITION-OPENING-COSTING-02).
// Pure module: storage and the database calls are injected, like CloudSync.
//
// Guarantees
//  - A record is saved on the phone before anything is sent; failed uploads stay queued.
//  - Ids are created on the phone, so retrying never creates a second record.
//  - A change made while an upload is running stays queued.
//  - A record changed elsewhere is never overwritten silently: it is marked as a conflict and
//    the supervisor chooses which copy to keep.

import { makeUuid } from './CloudSync.js';

export const COMPOSITION_KEY = '@labourhisaab/v1/composition_openings';
export const COMPOSITION_MASTERS_KEY = '@labourhisaab/v1/composition_masters';
export const COMPOSITION_USER_KEY = '@labourhisaab/v1/composition_user';
export const COMPOSITION_MATERIALS_KEY = '@labourhisaab/v1/composition_new_materials';

const NETWORK_ERROR = /network request failed|failed to fetch|network ?error|timed? ?out|ENOTFOUND|ECONNREFUSED|ERR_INTERNET|offline/i;

// ── New raw materials ───────────────────────────────────────────────────────
// A material added on the phone has a 'tmp-' id until the server returns the master id. A record
// that still holds a 'tmp-' id is never uploaded.

export const isTempId = (id) => String(id || '').startsWith('tmp-');

/** Names are the same material if they differ only in case or spaces (as co_create_material does). */
export const materialKey = (text) => String(text || '').replace(/\s+/g, '').toLowerCase();

/** An existing row with this name or code, or null. */
export function findMaterial(rows, { name, code }) {
  const byName = materialKey(name);
  const byCode = materialKey(code);
  return (byName && rows.find((r) => materialKey(r.name) === byName || materialKey(r.name_hi) === byName))
    || (byCode && rows.find((r) => materialKey(r.code) === byCode))
    || null;
}

export function createMaterialRequest({ ownerId, name, code, category, bagWeightKg, remarks }, random = Math.random) {
  return {
    tempId: `tmp-${makeUuid(random)}`, requestId: makeUuid(random), ownerId,
    name: String(name).trim().replace(/\s+/g, ' '), code: String(code || '').trim().toUpperCase(),
    category: category || null, bagWeightKg: bagWeightKg || null, remarks: String(remarks || '').trim(),
    status: 'pending', serverId: null, error: null,
  };
}

/** A brand added on the phone: same queue as new materials, marked kind 'brand'. */
export function createBrandRequest({ ownerId, name, description }, random = Math.random) {
  return {
    kind: 'brand', tempId: `tmp-${makeUuid(random)}`, requestId: makeUuid(random), ownerId,
    name: String(name).trim().replace(/\s+/g, ' '), description: String(description || '').trim(),
    status: 'pending', serverId: null, error: null,
  };
}

const materialPayload = (m) => ({
  name: m.name, code: m.code || null, category: m.category, default_bag_weight_kg: m.bagWeightKg, remarks: m.remarks || null,
});

/** The device entry after the server answered. */
export function applyMaterialResult(entry, { outcome, material }, at) {
  if (outcome === 'created' || outcome === 'exists') {
    return {
      ...entry, status: 'synced', serverId: material.id, name: material.name, code: material.code,
      bagWeightKg: material.default_bag_weight_kg ?? entry.bagWeightKg, outcome, error: null, syncedAt: at,
    };
  }
  const error = outcome === 'inactive'
    ? `"${material.name}" पहले से है पर बंद (inactive) है — CRM admin से चालू करवाएं.`
    : `कोड ${material.code} पहले से "${material.name}" का है (Code already used).`;
  return { ...entry, status: 'failed', error };
}

/** Create a queued material or brand: { outcome, material: the master row }. */
export const sendMaterial = async (adapter, entry) => {
  if (entry.kind !== 'brand') return adapter.createMaterial(entry.requestId, materialPayload(entry));
  const out = await adapter.createBrand(entry.requestId, entry.name, entry.description || null);
  return { outcome: out.outcome, material: out.brand };
};

/** Point every ingredient (and brand) that still holds a temporary id at its master record. */
export function remapMaterials(records, materials) {
  const done = new Map(materials.filter((m) => m.status === 'synced').map((m) => [m.tempId, m]));
  return records.map((r) => {
    const brand = done.get(r.brandId);
    if (!brand && !r.ingredients.some((i) => done.has(i.rawMaterialId))) return r;
    return {
      ...r,
      ...(brand ? { brandId: brand.serverId, brandName: brand.name } : null),
      ingredients: r.ingredients.map((i) => {
        const m = done.get(i.rawMaterialId);
        return m ? { ...i, rawMaterialId: m.serverId, rawMaterialName: m.name } : i;
      }),
    };
  });
}

/** Upload the user's new materials, then update the ingredient lines that use them. */
export async function syncMaterials({ adapter, repo, userId, now = () => new Date().toISOString() }) {
  const result = { materials: 0, offline: false };
  const mine = (await repo.listMaterials()).filter((m) => m.ownerId === userId && m.status !== 'synced');
  const used = new Set((await repo.list()).flatMap((r) => [r.brandId, ...r.ingredients.map((i) => i.rawMaterialId)]));
  const patch = (tempId, fn) => repo.updateMaterials((all) => all.map((m) => (m.tempId === tempId ? fn(m) : m)));

  for (const entry of mine) {
    // A refused material that no ingredient uses any more is dropped, not retried for ever.
    if (entry.status === 'failed' && !used.has(entry.tempId)) {
      await repo.updateMaterials((all) => all.filter((m) => m.tempId !== entry.tempId));
      continue;
    }
    try {
      const out = await sendMaterial(adapter, entry);
      await patch(entry.tempId, (m) => applyMaterialResult(m, out, now()));
      result.materials += 1;
    } catch (e) {
      const message = e?.message || String(e);
      if (isNetworkError(e)) { result.offline = true; break; }
      await patch(entry.tempId, (m) => ({ ...m, status: 'failed', error: message }));
    }
  }
  const materials = await repo.listMaterials();
  await repo.update((all) => remapMaterials(all, materials));
  return result;
}

export const isNetworkError = (e) => NETWORK_ERROR.test(e?.message || String(e));

export function createRecord({
  ownerId, supervisorName, customerId, customerName, productionDate, batchRef, remarks = '',
  brandId = null, brandName = '', meshType = null, meshTypeName = '', molassesGrade = null,
}, random = Math.random) {
  return {
    id: makeUuid(random), ownerId, supervisorName, customerId, customerName, productionDate,
    brandId, brandName, meshType, meshTypeName, molassesGrade,
    batchRef: String(batchRef).trim(), remarks, status: 'Draft', serverStatus: null, revision: 0, version: 0,
    dirty: true, ingredients: [], syncError: null, conflict: false, reason: null, sentContent: null,
  };
}

/** The fields the server stores, in the shape co_save_opening expects. */
export function toPayload(record) {
  return {
    id: record.id,
    customer_id: record.customerId,
    brand_id: record.brandId || null,
    mesh_type: record.meshType || null,
    molasses_grade: record.molassesGrade || null,
    production_date: record.productionDate,
    batch_ref: String(record.batchRef || '').trim(),
    remarks: record.remarks || null,
    status: record.status,
    ingredients: record.ingredients.map((i) => ({
      id: i.id,
      raw_material_id: i.rawMaterialId,
      bag_weight_kg: Number(i.bagWeightKg),
      bags: Number(i.bags),
      opening_status: i.openingStatus,
      opened_at: i.openedAt || null,
      remarks: i.remarks || null,
    })),
  };
}

/** Comparable text of a record's content (independent of timestamps). */
export function contentKey(record) {
  const p = toPayload(record);
  return JSON.stringify([p.customer_id, p.brand_id, p.mesh_type, p.molasses_grade, p.production_date, p.batch_ref, String(p.remarks || '').trim() || null, p.status,
    p.ingredients.map((i) => [i.id, i.raw_material_id, i.bag_weight_kg, i.bags, i.opening_status, String(i.remarks || '').trim() || null])]);
}

export function fromServer(row) {
  return {
    id: row.id, ownerId: row.supervisor_id, supervisorName: row.supervisor_name, customerId: row.customer_id,
    customerName: row.customer_name, productionDate: String(row.production_date).slice(0, 10), batchRef: row.batch_ref,
    remarks: row.remarks || '', status: row.status, serverStatus: row.status, revision: row.revision, version: 0,
    dirty: false, syncError: null, conflict: false, reason: null, sentContent: null, syncedAt: row.updated_at,
    submittedAt: row.submitted_at || null,
    brandId: row.brand_id || null, brandName: row.brand_name || '', meshType: row.mesh_type || null,
    meshTypeName: row.mesh_type_name || '', molassesGrade: row.molasses_grade || null,
    ingredients: (row.ingredients || []).map((i) => ({
      id: i.id, rawMaterialId: i.raw_material_id, rawMaterialName: i.raw_material_name,
      bagWeightKg: Number(i.bag_weight_kg), bags: Number(i.bags), openingStatus: i.opening_status,
      openedAt: i.opened_at, enteredByName: i.entered_by_name, remarks: i.remarks || '',
    })),
  };
}

// ── Data entry only ─────────────────────────────────────────────────────────
// A submitted record leaves the phone once the server has it. Until then it is locked. The server
// (proposal 269) is what stops a non-admin reading it again; this keeps the phone from holding it.

/** May the entry screens show this device record? */
export function canOpen(record) {
  const state = syncState(record);
  return !record.locked && (record.status !== 'Submitted' || state === 'failed' || state === 'conflict');
}

/** 'locked' | 'draft-local' | 'draft' | 'submit-pending' | 'correction-pending' | 'submitted' | 'failed' | 'conflict'. */
export function syncState(record) {
  if (record.locked) return 'locked';
  if (record.conflict) return 'conflict';
  if (record.dirty && record.syncError && record.syncError !== 'offline') return 'failed';
  if (record.dirty && record.status === 'Submitted') return record.serverStatus === 'Submitted' ? 'correction-pending' : 'submit-pending';
  if (record.dirty) return 'draft-local';
  return record.status === 'Submitted' ? 'submitted' : 'draft';
}

/** Device records. Every read-modify-write runs under one lock. */
export function createCompositionRepo(localStore) {
  let lock = Promise.resolve();
  const locked = (fn) => {
    const run = lock.then(fn);
    lock = run.catch(() => {});
    return run;
  };
  const read = async () => (await localStore.loadList(COMPOSITION_KEY)) || [];
  const update = (fn) => locked(async () => {
    const next = fn(await read());
    await localStore.saveList(COMPOSITION_KEY, next);
    return next;
  });

  return {
    list: () => locked(read),
    update,
    /**
     * Store a whole record (a new one, or a correction). Its revision is the one the supervisor
     * was looking at, so a newer server copy is reported as a conflict, never overwritten.
     */
    save(record) {
      return update((all) => {
        const current = all.find((r) => r.id === record.id);
        const next = {
          ...record,
          sentContent: current ? current.sentContent : record.sentContent,
          version: (current ? current.version : 0) + 1,
          dirty: true, syncError: null, conflict: current ? current.conflict : false,
        };
        return current ? all.map((r) => (r.id === record.id ? next : r)) : [next, ...all];
      });
    },
    /**
     * Change some fields of the stored record. A record not yet submitted on the server drops
     * back to Draft when edited, unless the change is itself the submission.
     */
    edit: (id, changes) => update((all) => all.map((r) => (r.id === id
      ? { ...r, status: 'Draft', ...changes, version: r.version + 1, dirty: true, syncError: null }
      : r))),

    remove: (id) => update((all) => all.filter((r) => r.id !== id)),

    /** Drop submitted records already on the server (also those kept by earlier app versions). */
    purgeSubmitted: () => update((all) => all.filter((r) => r.dirty || r.status !== 'Submitted')),

    listMaterials: () => locked(async () => (await localStore.loadList(COMPOSITION_MATERIALS_KEY)) || []),
    updateMaterials: (fn) => locked(async () => {
      const next = fn((await localStore.loadList(COMPOSITION_MATERIALS_KEY)) || []);
      await localStore.saveList(COMPOSITION_MATERIALS_KEY, next);
      return next;
    }),
  };
}

/**
 * One sync run for the signed-in user: upload every queued record, then download the user's
 * drafts. A record the server has accepted as submitted is removed from the phone. New raw
 * materials go first. adapter:
 * createMaterial(requestId, material), save(payload, baseRevision, reason), listMine().
 * Returns { uploaded, failed, conflicts, offline, materials, submittedIds }.
 */
export async function syncCompositions({ adapter, repo, userId, now = () => new Date().toISOString() }) {
  const result = { uploaded: 0, failed: 0, conflicts: 0, offline: false, materials: 0, submittedIds: [] };
  Object.assign(result, await syncMaterials({ adapter, repo, userId, now }));
  if (result.offline) return result;
  const materials = await repo.listMaterials();
  await repo.purgeSubmitted();
  const queued = (await repo.list()).filter((r) => r.ownerId === userId && r.dirty && !r.conflict && !r.locked);
  const patch = (id, fn) => repo.update((all) => all.map((r) => (r.id === id ? fn(r) : r)));

  for (const record of queued) {
    const line = record.ingredients.find((i) => isTempId(i.rawMaterialId));
    const unresolved = isTempId(record.brandId) ? { id: record.brandId, label: `नया ब्रांड "${record.brandName}"` }
      : line && { id: line.rawMaterialId, label: `नया माल "${line.rawMaterialName}"` };
    if (unresolved) {
      const material = materials.find((m) => m.tempId === unresolved.id);
      if (!material || material.status === 'failed') {
        const message = `${unresolved.label} CRM में सेव नहीं हुआ: ${material?.error || 'दोबारा चुनें (select it again).'}`;
        result.failed += 1;
        await patch(record.id, (r) => ({ ...r, syncError: message }));
      }
      continue; // held until the material has its master id
    }
    const content = contentKey(record);
    const previousSent = record.sentContent;
    // Remembered before sending: if the reply is lost, the next run can recognise its own upload.
    await patch(record.id, (r) => ({ ...r, sentContent: content }));
    try {
      let row;
      try {
        row = await adapter.save(toPayload(record), record.revision, record.reason);
      } catch (e) {
        if (e.code !== '40001') throw e;
        const server = (await adapter.listMine()).find((x) => x.id === record.id);
        if (!server || !previousSent || contentKey(fromServer(server)) !== previousSent) throw e;
        row = await adapter.save(toPayload(record), server.revision, record.reason);
      }
      if (row.status !== 'Draft') {
        await repo.remove(record.id);
        result.submittedIds.push(record.id);
      } else {
        await patch(record.id, (r) => (r.version === record.version
          ? { ...fromServer(row), version: r.version, syncedAt: now() }
          : { ...r, revision: row.revision, serverStatus: row.status, sentContent: content }));
      }
      result.uploaded += 1;
    } catch (e) {
      const message = e?.message || String(e);
      if (NETWORK_ERROR.test(message)) {
        result.offline = true;
        await patch(record.id, (r) => ({ ...r, syncError: 'offline' }));
        break; // no point trying the rest now
      }
      if (e?.code === 'CO001') {
        // Submitted from elsewhere. The unsent entries stay on the phone, unreadable.
        result.failed += 1;
        await patch(record.id, (r) => ({ ...r, locked: true, syncError: null }));
      } else if (e?.code === '40001') {
        result.conflicts += 1;
        await patch(record.id, (r) => ({ ...r, conflict: true, syncError: message }));
      } else {
        result.failed += 1;
        // A refused upload changed nothing on the server.
        await patch(record.id, (r) => ({ ...r, syncError: message, sentContent: previousSent }));
      }
    }
  }

  if (!result.offline) {
    try {
      // A server without 269 also returns submitted records: they are not stored.
      const rows = (await adapter.listMine()).filter((row) => row.status === 'Draft');
      await repo.update((all) => {
        const byId = new Map(all.map((r) => [r.id, r]));
        const listed = new Set(rows.map((row) => row.id));
        // A synced draft the server no longer lists was submitted or discarded elsewhere.
        for (const r of all) if (r.ownerId === userId && !r.dirty && r.revision > 0 && !listed.has(r.id)) byId.delete(r.id);
        for (const row of rows) {
          const local = byId.get(row.id);
          if (local?.dirty) continue; // a pending change on this phone is kept
          byId.set(row.id, { ...fromServer(row), version: local?.version || 0 });
        }
        return [...byId.values()].sort((a, b) => b.productionDate.localeCompare(a.productionDate));
      });
    } catch (e) {
      result.offline = NETWORK_ERROR.test(e?.message || String(e));
      if (!result.offline) throw e;
    }
  }
  return result;
}

/** Conflict: keep this phone's version (uploaded over the latest server revision, and logged). */
export async function keepMine({ adapter, repo, id, reason }) {
  const server = (await adapter.listMine()).find((x) => x.id === id);
  if (!server) { await lockRecord(repo, id); return; }
  await repo.update((all) => all.map((r) => (r.id === id
    ? { ...r, revision: server.revision, serverStatus: server.status, conflict: false, syncError: null,
      status: server.status === 'Submitted' ? 'Submitted' : r.status, reason: reason || r.reason, version: r.version + 1 }
    : r)));
}

/** Conflict: replace this phone's version with the server copy. */
export async function useServer({ adapter, repo, id }) {
  const server = (await adapter.listMine()).find((x) => x.id === id);
  if (!server) { await repo.remove(id); return; } // submitted or discarded elsewhere
  await repo.update((all) => all.map((r) => (r.id === id ? fromServer(server) : r)));
}

// The server no longer offers this record to this user: it was submitted or discarded elsewhere.
const lockRecord = (repo, id) => repo.update((all) => all.map((r) => (r.id === id ? { ...r, locked: true, conflict: false, syncError: null } : r)));

export const ADMIN_PAGE_SIZE = 50;
const ADMIN_COLUMNS = 'id,customer_name,production_date,batch_ref,status,supervisor_name,ingredient_count,total_bags,total_quantity_kg,submitted_at,brand_name,mesh_type_name,molasses_grade';
const likeText = (text) => `%${String(text).trim().replace(/[\\%_]/g, '\\$&')}%`;

export function createCompositionAdapter(client) {
  const checked = async (query) => {
    const { data, error } = await query;
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
    return data;
  };
  const call = async (name, args) => {
    const { data, error } = await client.rpc(name, args);
    if (error) {
      // PGRST202: the function is not on the server (proposal 267 not applied).
      const message = error.code === 'PGRST202'
        ? `क्लाउड डेटाबेस में यह सुविधा अभी चालू नहीं है (migration ${{ co_create_material: 268, co_create_brand: 270 }[name] || 267} not applied).`
        : error.message;
      throw Object.assign(new Error(message), { code: error.code });
    }
    return data;
  };
  return {
    masters: () => call('co_masters'),
    createMaterial: (requestId, material) => call('co_create_material', { p_request_id: requestId, p_material: material }),
    createBrand: (requestId, name, description) => call('co_create_brand', { p_request_id: requestId, p_name: name, p_description: description }),
    save: (payload, baseRevision, reason) => call('co_save_opening', { p_opening: payload, p_base_revision: baseRevision || 0, p_reason: reason || null }),
    discard: (id, baseRevision) => call('co_discard_opening', { p_id: id, p_base_revision: baseRevision }),
    listMine: () => call('co_list_my_openings'),

    // Admin views. Plain table reads: row level security gives other users only their own drafts.
    search({ customer, batch, date, offset = 0 } = {}) {
      let query = client.from('composition_openings').select(ADMIN_COLUMNS).neq('status', 'Discarded');
      if (customer?.trim()) query = query.ilike('customer_name', likeText(customer));
      if (batch?.trim()) query = query.ilike('batch_ref', likeText(batch));
      if (date) query = query.eq('production_date', date);
      return checked(query.order('production_date', { ascending: false }).order('created_at', { ascending: false })
        .range(offset, offset + ADMIN_PAGE_SIZE - 1));
    },
    async get(id) {
      const row = await checked(client.from('composition_openings').select('*, composition_opening_ingredients(*)').eq('id', id).single());
      const ingredients = [...(row.composition_opening_ingredients || [])].sort((a, b) => a.line_no - b.line_no);
      return fromServer({ ...row, ingredients });
    },
  };
}
