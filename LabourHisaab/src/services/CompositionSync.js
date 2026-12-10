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

const NETWORK_ERROR = /network request failed|failed to fetch|network ?error|timed? ?out|ENOTFOUND|ECONNREFUSED|ERR_INTERNET|offline/i;

export function createRecord({ ownerId, supervisorName, customerId, customerName, productionDate, batchRef, remarks = '' }, random = Math.random) {
  return {
    id: makeUuid(random), ownerId, supervisorName, customerId, customerName, productionDate,
    batchRef: String(batchRef).trim(), remarks, status: 'Draft', serverStatus: null, revision: 0, version: 0,
    dirty: true, ingredients: [], syncError: null, conflict: false, reason: null, sentContent: null,
  };
}

/** The fields the server stores, in the shape co_save_opening expects. */
export function toPayload(record) {
  return {
    id: record.id,
    customer_id: record.customerId,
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
  return JSON.stringify([p.customer_id, p.production_date, p.batch_ref, String(p.remarks || '').trim() || null, p.status,
    p.ingredients.map((i) => [i.id, i.raw_material_id, i.bag_weight_kg, i.bags, i.opening_status, String(i.remarks || '').trim() || null])]);
}

export function fromServer(row) {
  return {
    id: row.id, ownerId: row.supervisor_id, supervisorName: row.supervisor_name, customerId: row.customer_id,
    customerName: row.customer_name, productionDate: String(row.production_date).slice(0, 10), batchRef: row.batch_ref,
    remarks: row.remarks || '', status: row.status, serverStatus: row.status, revision: row.revision, version: 0,
    dirty: false, syncError: null, conflict: false, reason: null, sentContent: null, syncedAt: row.updated_at,
    ingredients: (row.ingredients || []).map((i) => ({
      id: i.id, rawMaterialId: i.raw_material_id, rawMaterialName: i.raw_material_name,
      bagWeightKg: Number(i.bag_weight_kg), bags: Number(i.bags), openingStatus: i.opening_status,
      openedAt: i.opened_at, enteredByName: i.entered_by_name, remarks: i.remarks || '',
    })),
  };
}

/** 'draft-local' | 'draft' | 'submit-pending' | 'correction-pending' | 'submitted' | 'failed' | 'conflict'. */
export function syncState(record) {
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
  };
}

/**
 * One sync run for the signed-in user: upload every queued record, then download the user's
 * records so corrections made elsewhere appear. adapter: save(payload, baseRevision, reason),
 * listMine(). Returns { uploaded, failed, conflicts, offline }.
 */
export async function syncCompositions({ adapter, repo, userId, now = () => new Date().toISOString() }) {
  const result = { uploaded: 0, failed: 0, conflicts: 0, offline: false };
  const queued = (await repo.list()).filter((r) => r.ownerId === userId && r.dirty && !r.conflict);
  const patch = (id, fn) => repo.update((all) => all.map((r) => (r.id === id ? fn(r) : r)));

  for (const record of queued) {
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
      await patch(record.id, (r) => (r.version === record.version
        ? { ...fromServer(row), version: r.version, syncedAt: now() }
        : { ...r, revision: row.revision, serverStatus: row.status, sentContent: content }));
      result.uploaded += 1;
    } catch (e) {
      const message = e?.message || String(e);
      if (NETWORK_ERROR.test(message)) {
        result.offline = true;
        await patch(record.id, (r) => ({ ...r, syncError: 'offline' }));
        break; // no point trying the rest now
      }
      if (e?.code === '40001') {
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
      const rows = await adapter.listMine();
      await repo.update((all) => {
        const byId = new Map(all.map((r) => [r.id, r]));
        for (const row of rows) {
          const local = byId.get(row.id);
          if (local?.dirty) continue; // a pending change on this phone is kept
          if (row.status === 'Discarded') byId.delete(row.id);
          else byId.set(row.id, { ...fromServer(row), version: local?.version || 0 });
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
  if (!server) throw new Error('सर्वर पर यह रिकॉर्ड नहीं मिला (Record not found on the server).');
  await repo.update((all) => all.map((r) => (r.id === id
    ? { ...r, revision: server.revision, serverStatus: server.status, conflict: false, syncError: null,
      status: server.status === 'Submitted' ? 'Submitted' : r.status, reason: reason || r.reason, version: r.version + 1 }
    : r)));
}

/** Conflict: replace this phone's version with the server copy. */
export async function useServer({ adapter, repo, id }) {
  const server = (await adapter.listMine()).find((x) => x.id === id);
  if (!server) throw new Error('सर्वर पर यह रिकॉर्ड नहीं मिला (Record not found on the server).');
  await repo.update((all) => (server.status === 'Discarded'
    ? all.filter((r) => r.id !== id)
    : all.map((r) => (r.id === id ? fromServer(server) : r))));
}

export function createCompositionAdapter(client) {
  const call = async (name, args) => {
    const { data, error } = await client.rpc(name, args);
    if (error) {
      // PGRST202: the function is not on the server (proposal 267 not applied).
      const message = error.code === 'PGRST202'
        ? 'क्लाउड डेटाबेस में यह सुविधा अभी चालू नहीं है (migration 267 not applied).'
        : error.message;
      throw Object.assign(new Error(message), { code: error.code });
    }
    return data;
  };
  return {
    masters: () => call('co_masters'),
    save: (payload, baseRevision, reason) => call('co_save_opening', { p_opening: payload, p_base_revision: baseRevision || 0, p_reason: reason || null }),
    discard: (id, baseRevision) => call('co_discard_opening', { p_id: id, p_base_revision: baseRevision }),
    listMine: () => call('co_list_my_openings'),
  };
}
