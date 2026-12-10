// Composition openings state (SL-COMPOSITION-OPENING-COSTING-02). Kept apart from the labour
// ledger context: it shares only the sign-in and device storage.

import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { deviceStore } from '../services/deviceStorage';
import { supabase } from '../services/supabase';
import {
  COMPOSITION_MASTERS_KEY, COMPOSITION_USER_KEY, createCompositionRepo, createCompositionAdapter,
  createRecord, syncCompositions, keepMine, useServer,
  createMaterialRequest, createBrandRequest, sendMaterial, applyMaterialResult, isNetworkError,
  toPayload, fromServer, remapMaterials, isTempId,
} from '../services/CompositionSync';
import { DEFAULT_MESH_TYPES } from '../utils/composition';

const CompositionContext = createContext(null);
const EMPTY_MASTERS = { customers: [], raw_materials: [], categories: [], user_name: null };

export function CompositionProvider({ children }) {
  const repo = useRef(null);
  if (!repo.current) repo.current = createCompositionRepo(deviceStore);
  const adapter = supabase ? createCompositionAdapter(supabase) : null;

  const [user, setUser] = useState(null);
  const [records, setRecords] = useState([]);
  const [masters, setMasters] = useState(EMPTY_MASTERS);
  const [newMaterials, setNewMaterials] = useState([]);
  const [status, setStatus] = useState({ running: false, error: null, offline: false });
  const userRef = useRef(null);
  const chain = useRef(Promise.resolve());

  const refresh = async () => {
    const all = await repo.current.list();
    setRecords(all.filter((r) => r.ownerId === userRef.current?.id));
    const added = await repo.current.listMaterials();
    setNewMaterials(added.filter((m) => m.ownerId === userRef.current?.id));
  };

  const applyUser = async (next) => {
    userRef.current = next;
    setUser(next);
    const cached = (await deviceStore.loadList(COMPOSITION_MASTERS_KEY)) || [];
    setMasters(cached.find((m) => m.userId === next?.id) || EMPTY_MASTERS);
    await repo.current.purgeSubmitted();
    await refresh();
  };

  // One run at a time; a call during a run is queued after it.
  const sync = () => {
    const run = chain.current.then(async () => {
      const current = userRef.current;
      if (!adapter || !current) return null;
      setStatus((s) => ({ ...s, running: true }));
      let error = null;
      let offline = false;
      try {
        try {
          const startedAt = new Date().toISOString();
          const fresh = await adapter.masters();
          const next = { ...fresh, userId: current.id };
          await deviceStore.saveList(COMPOSITION_MASTERS_KEY, [next]);
          setMasters(next);
          // The downloaded list is now the authority for materials synced before it.
          const listed = new Set([...fresh.raw_materials, ...(fresh.brands || [])].map((m) => m.id));
          await repo.current.updateMaterials((all) => all.map((m) => (m.status === 'synced' && (listed.has(m.serverId) || m.syncedAt < startedAt)
            ? { ...m, listed: true } : m)));
        } catch (e) {
          error = e.message; // cached lists stay usable
        }
        const out = await syncCompositions({ adapter, repo: repo.current, userId: current.id });
        offline = out.offline;
        if (offline) error = null;
        return out;
      } catch (e) {
        error = e?.message || String(e);
        return null;
      } finally {
        await refresh();
        setStatus({ running: false, error, offline });
      }
    });
    chain.current = run.catch(() => {});
    return run;
  };

  useEffect(() => {
    let active = true;
    const remember = async (sessionUser) => {
      const next = { id: sessionUser.id, email: sessionUser.email };
      await deviceStore.saveList(COMPOSITION_USER_KEY, [next]);
      await applyUser(next);
      sync();
    };
    (async () => {
      // The last signed-in user can keep entering drafts offline.
      const last = ((await deviceStore.loadList(COMPOSITION_USER_KEY)) || [])[0] || null;
      const { data } = supabase ? await supabase.auth.getSession() : { data: null };
      if (!active) return;
      if (data?.session?.user) await remember(data.session.user);
      else await applyUser(last);
    })().catch((e) => setStatus({ running: false, error: e.message, offline: false }));

    const sub = supabase?.auth.onAuthStateChange((event, session) => {
      // Deferred: supabase calls must not run inside this callback.
      setTimeout(() => {
        if (!active) return;
        if (event === 'SIGNED_OUT') {
          deviceStore.saveList(COMPOSITION_USER_KEY, []).then(() => applyUser(null));
        } else if (event === 'SIGNED_IN' && session?.user && session.user.id !== userRef.current?.id) {
          remember(session.user);
        }
      }, 0);
    });
    return () => { active = false; sub?.data?.subscription?.unsubscribe?.(); };
  }, []);

  // Retry queued uploads when the app returns to the foreground and every 30 s.
  useEffect(() => {
    const retry = async () => {
      if (AppState.currentState !== 'active' || !userRef.current) return;
      const queued = (await repo.current.list()).some((r) => r.ownerId === userRef.current.id && r.dirty && !r.conflict)
        || (await repo.current.listMaterials()).some((m) => m.ownerId === userRef.current.id && m.status === 'pending');
      if (queued) sync();
    };
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') retry(); });
    const timer = setInterval(retry, 30000);
    return () => { sub.remove(); clearInterval(timer); };
  }, []);

  const save = async (record) => {
    await repo.current.save(record);
    await refresh();
  };

  const edit = async (id, changes) => {
    await repo.current.edit(id, changes);
    await refresh();
  };

  const create = async (header) => {
    const record = createRecord({ ...header, ownerId: user.id, supervisorName: masters.user_name || user.email });
    await save(record);
    return record.id;
  };

  /**
   * Add a material to the CRM master. Online: { outcome: 'created' | 'exists' | 'inactive' |
   * 'code_taken', material }. No network: kept on the phone, outcome 'pending'.
   */
  const addMaterial = (input) => addMaster(createMaterialRequest({ ...input, ownerId: user.id }));
  /** The same for a brand: 'created' | 'exists' | 'inactive' | 'pending'. */
  const addBrand = (input) => addMaster(createBrandRequest({ ...input, ownerId: user.id }));

  const addMaster = async (request) => {
    let entry = request;
    let outcome = 'pending';
    let material = null;
    if (adapter) {
      try {
        const out = await sendMaterial(adapter, request);
        if (out.outcome !== 'created' && out.outcome !== 'exists') return out;
        entry = applyMaterialResult(request, out, new Date().toISOString());
        ({ outcome, material } = out);
      } catch (e) {
        if (!isNetworkError(e)) throw e;
      }
    }
    await repo.current.updateMaterials((all) => [...all, entry]);
    await refresh();
    return {
      outcome,
      material: material || { id: entry.tempId, name: entry.name, code: entry.code, default_bag_weight_kg: entry.bagWeightKg },
    };
  };

  // A downloaded master list plus the entries added here that it does not contain yet.
  const withAdded = (listed, kind) => [
    ...listed,
    ...newMaterials
      .filter((m) => (m.kind || 'material') === kind
        && (m.status === 'pending' || (m.status === 'synced' && !m.listed && !listed.some((x) => x.id === m.serverId))))
      .map((m) => ({
        id: m.serverId || m.tempId, name: m.name, code: m.code, default_bag_weight_kg: m.bagWeightKg,
        note: m.status === 'pending' ? 'Pending Sync' : null,
      })),
  ];
  const materialRows = withAdded(masters.raw_materials, 'material');
  const brandRows = withAdded(masters.brands || [], 'brand');
  const meshTypes = masters.mesh_types?.length ? masters.mesh_types : DEFAULT_MESH_TYPES;

  // Admin only (the server enforces it). Online, and never written to this phone.
  const online = () => {
    if (!adapter) throw new Error('Cloud is not set up.');
    return adapter;
  };
  const adminSearch = (filters) => online().search(filters);
  const adminGet = (openingId) => online().get(openingId);
  /** A correction by an admin: sent at once, with its reason, and logged by the server. */
  const adminSave = async (record, reason) => {
    const [ready] = remapMaterials([record], await repo.current.listMaterials());
    if (isTempId(ready.brandId) || ready.ingredients.some((i) => isTempId(i.rawMaterialId))) {
      throw new Error('नया माल / ब्रांड अभी CRM में नहीं पहुंचा। पहले सिंक करें (Sync it first).');
    }
    return fromServer(await online().save(toPayload(ready), ready.revision, reason));
  };

  // Removes a locked entry from the list; the submitted record on the server is untouched.
  const dismiss = async (record) => {
    await repo.current.remove(record.id);
    await refresh();
  };

  const discard = async (record) => {
    if (record.revision > 0) {
      if (!adapter) throw new Error('Cloud is not set up.');
      await adapter.discard(record.id, record.revision);
    }
    await repo.current.remove(record.id);
    await refresh();
  };

  const resolveConflict = async (id, choice, reason) => {
    if (!adapter) return;
    await (choice === 'mine' ? keepMine : useServer)({ adapter, repo: repo.current, id, reason });
    await refresh();
    await sync();
  };

  return (
    <CompositionContext.Provider value={{ user, records, masters, materialRows, newMaterials, status, sync, save, edit, create, discard, resolveConflict, addMaterial, isAdmin: masters.is_admin === true, adminSearch, adminGet, adminSave, dismiss, addBrand, brandRows, meshTypes }}>
      {children}
    </CompositionContext.Provider>
  );
}

export const useComposition = () => useContext(CompositionContext);
