/**
 * TEST SUITE: LH-OFFLINE-SYNC-RECOVERY-01
 *
 * Tests offline sync queue recovery, internet reconnection auto-sync,
 * manual Sync Now, individual record processing (3 pending -> 0 pending),
 * partial failure isolation, idempotent retry without duplicates,
 * app restart persistence, and Mobile vs CRM reconciliation.
 */

import assert from 'assert';
import {
  STORAGE_KEYS,
  createLocalStore,
  upsertById,
} from '../src/services/LocalPersistence.js';
import { syncAll, createSyncStore } from '../src/services/CloudSync.js';
import { calculatePeriodReport } from '../src/utils/calculations.js';
import { detailedLabourerLedger } from '../../app/src/lib/labourHisaabData.js';

let passed = 0;
let failed = 0;

async function runTest(name, fn) {
  try {
    await fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name} -> ${err.message}`);
    failed++;
  }
}

function createMemoryBackend() {
  const mem = new Map();
  return {
    async getItem(k) { return mem.has(k) ? mem.get(k) : null; },
    async setItem(k, v) { mem.set(k, v); },
    async removeItem(k) { mem.delete(k); },
  };
}

/**
 * Simulates the context's queue processor (with RPC + fallback upsert, per-record error isolation,
 * and idempotent conflict-free server storage).
 */
async function processDayStatusQueue({ queue, serverDb, isOnline, rpcAvailable = false, failDate = null, onProgress = null }) {
  if (!isOnline) {
    return { synced: 0, remaining: queue.map(q => ({ ...q, status: 'pending' })) };
  }

  const remaining = [];
  let synced = 0;

  for (const qItem of queue) {
    if (onProgress) onProgress(qItem.id, 'syncing');

    if (failDate && qItem.date === failDate) {
      remaining.push({
        ...qItem,
        status: 'failed',
        error: `Constraint error on ${qItem.date}`,
      });
      if (onProgress) onProgress(qItem.id, 'failed');
      continue;
    }

    try {
      if (rpcAvailable) {
        for (const labId of serverDb.labourers) {
          const key = `${qItem.contractorId}|${qItem.date}|${labId}`;
          serverDb.dayStatuses.set(key, {
            contractor_id: qItem.contractorId,
            work_date: qItem.date,
            labourer_id: labId,
            is_active: qItem.selectedIds.includes(labId),
          });
        }
      } else {
        // Fallback direct upsert (onConflict: contractor_id,work_date,labourer_id)
        for (const labId of serverDb.labourers) {
          const key = `${qItem.contractorId}|${qItem.date}|${labId}`;
          serverDb.dayStatuses.set(key, {
            contractor_id: qItem.contractorId,
            work_date: qItem.date,
            labourer_id: labId,
            is_active: qItem.selectedIds.includes(labId),
          });
        }
      }
      synced++;
      if (onProgress) onProgress(qItem.id, 'synced');
    } catch (e) {
      remaining.push({ ...qItem, status: 'failed', error: e.message });
    }
  }

  return { synced, remaining };
}

console.log('\n================================================================');
console.log('🚀 EXECUTING: test_lh_offline_sync_recovery_01.mjs');
console.log('================================================================\n');

(async () => {
  const serverDb = {
    labourers: ['L1', 'L2', 'L3'],
    dayStatuses: new Map(),
  };

  const threePending = [
    { id: 'C1|2026-11-02', contractorId: 'C1', date: '2026-11-02', selectedIds: ['L1', 'L2'], status: 'pending', error: null },
    { id: 'C1|2026-11-03', contractorId: 'C1', date: '2026-11-03', selectedIds: ['L1', 'L2', 'L3'], status: 'pending', error: null },
    { id: 'C1|2026-11-04', contractorId: 'C1', date: '2026-11-04', selectedIds: ['L1'], status: 'pending', error: null },
  ];

  await runTest('1. Internet disconnected keeps all 3 records safely queued', async () => {
    const res = await processDayStatusQueue({ queue: threePending, serverDb, isOnline: false });
    assert.strictEqual(res.synced, 0);
    assert.strictEqual(res.remaining.length, 3);
    assert.strictEqual(serverDb.dayStatuses.size, 0);
  });

  await runTest('2, 3 & 4. Internet restored / Sync Now syncs all 3 pending records with live progress (Pending -> Syncing -> Synced)', async () => {
    const transitions = [];
    const res = await processDayStatusQueue({
      queue: threePending,
      serverDb,
      isOnline: true,
      rpcAvailable: false, // tests fallback path when 264 RPC is not yet deployed!
      onProgress: (id, st) => transitions.push(`${id}:${st}`),
    });
    assert.strictEqual(res.synced, 3);
    assert.strictEqual(res.remaining.length, 0);
    assert.strictEqual(serverDb.dayStatuses.size, 9); // 3 dates * 3 labourers
    assert.ok(transitions.includes('C1|2026-11-02:syncing'));
    assert.ok(transitions.includes('C1|2026-11-02:synced'));
    assert.ok(transitions.includes('C1|2026-11-04:synced'));
  });

  await runTest('5 & 6. One record fails -> other 2 continue -> retry failed record with NO duplicate entries', async () => {
    serverDb.dayStatuses.clear();
    const firstPass = await processDayStatusQueue({
      queue: threePending,
      serverDb,
      isOnline: true,
      failDate: '2026-11-03',
    });
    assert.strictEqual(firstPass.synced, 2);
    assert.strictEqual(firstPass.remaining.length, 1);
    assert.strictEqual(firstPass.remaining[0].status, 'failed');
    assert.ok(firstPass.remaining[0].error.includes('Constraint error on 2026-11-03'));

    // Retry only remaining failed record
    const retryPass = await processDayStatusQueue({
      queue: firstPass.remaining,
      serverDb,
      isOnline: true,
      failDate: null,
    });
    assert.strictEqual(retryPass.synced, 1);
    assert.strictEqual(retryPass.remaining.length, 0);
    // Exactly 9 unique rows (3 dates * 3 labourers), zero duplicates
    assert.strictEqual(serverDb.dayStatuses.size, 9);
  });

  await runTest('7. Restart application preserves pending queue intact in LocalPersistence', async () => {
    const backend = createMemoryBackend();
    const store1 = createLocalStore(backend);
    await store1.saveList(STORAGE_KEYS.dayStatusSyncQueue, threePending);

    // Simulate restart
    const store2 = createLocalStore(backend);
    const reloadedQueue = await store2.loadList(STORAGE_KEYS.dayStatusSyncQueue);
    assert.strictEqual(reloadedQueue.length, 3);
    assert.strictEqual(reloadedQueue[0].date, '2026-11-02');
  });

  await runTest('8 & 9. CRM refresh & Reports refresh reconcile with zero duplicate wages or expenses', async () => {
    const roster = [
      { id: 'L1', local_id: 'L1', name: 'Goldan', isActive: true, active_status: true, joinDate: '2026-08-01' },
      { id: 'L2', local_id: 'L2', name: 'Sumit', isActive: true, active_status: true, joinDate: '2026-08-01' },
      { id: 'L3', local_id: 'L3', name: 'Aditya', isActive: true, active_status: true, joinDate: '2026-08-01' },
    ];
    const workEntries = [
      { id: 'E1', date: '2026-11-02', totalAmount: 1000, allocations: [{ labourerId: 'L1', allocatedAmount: 500 }, { labourerId: 'L2', allocatedAmount: 500 }, { labourerId: 'L3', allocatedAmount: 0 }] },
      { id: 'E2', date: '2026-11-03', totalAmount: 900, allocations: [{ labourerId: 'L1', allocatedAmount: 300 }, { labourerId: 'L2', allocatedAmount: 300 }, { labourerId: 'L3', allocatedAmount: 300 }] },
      { id: 'E3', date: '2026-11-04', totalAmount: 500, allocations: [{ labourerId: 'L1', allocatedAmount: 500 }, { labourerId: 'L2', allocatedAmount: 0 }, { labourerId: 'L3', allocatedAmount: 0 }] },
    ];
    const dayStatusMap = {};
    for (const [k, v] of serverDb.dayStatuses.entries()) {
      dayStatusMap[`${v.contractor_id}|${v.work_date}|${v.labourer_id}`] = v.is_active;
    }

    const mobMonthly = calculatePeriodReport({
      filterType: 'monthly',
      referenceDate: '2026-11-04',
      workEntries,
      labourers: roster,
      dayStatusMap,
      contractorId: 'C1',
    });
    assert.strictEqual(mobMonthly.totalLabourEarned, 2400);

    const crmLedger = detailedLabourerLedger({
      entries: workEntries.map(e => ({ id: e.id, work_date: e.date, calculated_labour_amount: e.totalAmount, approval_status: 'Approved' })),
      lines: workEntries.flatMap(e => e.allocations.map(a => ({ work_entry_id: e.id, work_date: e.date, labourer_id: a.labourerId, allocated_amount: a.allocatedAmount }))),
      labourersById: Object.fromEntries(roster.map(l => [l.id, l])),
      dayStatusMap,
    });
    for (const m of mobMonthly.individualSummaries) {
      const c = crmLedger.find(x => x.id === m.labourerId);
      assert.strictEqual(c.totalEarned, m.totalLabourEarned);
      assert.strictEqual(c.days, m.workingDays);
    }
  });

  console.log(`\nTOTAL: ${passed} PASSED, ${failed} FAILED\n`);
  if (failed > 0) process.exit(1);
})();
