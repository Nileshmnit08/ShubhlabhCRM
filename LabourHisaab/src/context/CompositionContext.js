// Composition openings state (SL-COMPOSITION-OPENING-COSTING-02). Kept apart from the labour
// ledger context: it shares only the sign-in and device storage.

import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { deviceStore } from '../services/deviceStorage';
import { supabase } from '../services/supabase';
import {
  COMPOSITION_MASTERS_KEY, COMPOSITION_USER_KEY, createCompositionRepo, createCompositionAdapter,
  createRecord, syncCompositions, keepMine, useServer,
} from '../services/CompositionSync';

const CompositionContext = createContext(null);
const EMPTY_MASTERS = { customers: [], raw_materials: [], user_name: null };

export function CompositionProvider({ children }) {
  const repo = useRef(null);
  if (!repo.current) repo.current = createCompositionRepo(deviceStore);
  const adapter = supabase ? createCompositionAdapter(supabase) : null;

  const [user, setUser] = useState(null);
  const [records, setRecords] = useState([]);
  const [masters, setMasters] = useState(EMPTY_MASTERS);
  const [status, setStatus] = useState({ running: false, error: null, offline: false });
  const userRef = useRef(null);
  const chain = useRef(Promise.resolve());

  const refresh = async () => {
    const all = await repo.current.list();
    setRecords(all.filter((r) => r.ownerId === userRef.current?.id));
  };

  const applyUser = async (next) => {
    userRef.current = next;
    setUser(next);
    const cached = (await deviceStore.loadList(COMPOSITION_MASTERS_KEY)) || [];
    setMasters(cached.find((m) => m.userId === next?.id) || EMPTY_MASTERS);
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
          const fresh = await adapter.masters();
          const next = { ...fresh, userId: current.id };
          await deviceStore.saveList(COMPOSITION_MASTERS_KEY, [next]);
          setMasters(next);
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
      const queued = (await repo.current.list()).some((r) => r.ownerId === userRef.current.id && r.dirty && !r.conflict);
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
    <CompositionContext.Provider value={{ user, records, masters, status, sync, save, edit, create, discard, resolveConflict }}>
      {children}
    </CompositionContext.Provider>
  );
}

export const useComposition = () => useContext(CompositionContext);
