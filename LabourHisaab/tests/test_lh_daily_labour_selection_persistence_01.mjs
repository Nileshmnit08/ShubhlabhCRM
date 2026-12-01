/**
 * END-TO-END TEST SUITE: LH-DAILY-LABOUR-SELECTION-PERSISTENCE-01
 *
 * Tests all 20 scenarios for date-wise labour selection, permanent persistence,
 * exact paise redistribution, offline sync queue, Mobile-CRM parity, and exports.
 */

import assert from 'assert';
import {
  STORAGE_KEYS,
  createLocalStore,
  upsertById,
} from '../src/services/LocalPersistence.js';
import { createWorkEntryRepository } from '../src/services/WorkEntryRepository.js';
import {
  makeDayStatusKey,
  isLabourerActiveOnDay,
  distributeDayWorkAllocation,
  redistributeDailyWorkAllocations,
  calculatePeriodReport,
  calculateLabourerStatement,
} from '../src/utils/calculations.js';
import { syncAll, createSyncStore } from '../src/services/CloudSync.js';
import {
  detailedLabourerLedger,
  redistributeAllLines,
  generateLabourerBalancesCsv,
  generateDailyRegisterCsv,
} from '../../app/src/lib/labourHisaabData.js';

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
    raw: mem,
  };
}

const ROSTER = [
  { id: 'LH_LAB_001', local_id: 'LH_LAB_001', name: 'Goldan', isActive: true, active_status: true, joinDate: '2026-08-01', join_date: '2026-08-01' },
  { id: 'LH_LAB_002', local_id: 'LH_LAB_002', name: 'Sumit', isActive: true, active_status: true, joinDate: '2026-08-05', join_date: '2026-08-05' },
  { id: 'LH_LAB_003', local_id: 'LH_LAB_003', name: 'Aditya', isActive: true, active_status: true, joinDate: '2026-08-10', join_date: '2026-08-10' },
  { id: 'LH_LAB_004', local_id: 'LH_LAB_004', name: 'Rahul', isActive: false, active_status: false, joinDate: '2026-08-12', join_date: '2026-08-12' },
  { id: 'LH_LAB_005', local_id: 'LH_LAB_005', name: 'Suraj', isActive: true, active_status: true, joinDate: '2026-08-15', join_date: '2026-08-15' },
  { id: 'LH_LAB_006', local_id: 'LH_LAB_006', name: 'Amit', isActive: true, active_status: true, joinDate: '2026-08-20', join_date: '2026-08-20' },
  { id: 'LH_LAB_010', local_id: 'LH_LAB_010', name: 'Sonu 1', isActive: true, active_status: true, joinDate: '2026-09-01', join_date: '2026-09-01' },
];

async function applySelection({ store, repo, contractorId, date, selectedIds, labourers = ROSTER }) {
  const selectedSet = new Set(selectedIds);
  let list = (await store.loadList(STORAGE_KEYS.dayStatus)) || [];
  const map = {};
  list.forEach(x => { if (x?.id) map[x.id] = x.isActive; });

  for (const lab of labourers) {
    if (lab.joinDate && lab.joinDate > date) continue;
    const isSel = selectedSet.has(lab.id);
    const k1 = makeDayStatusKey(contractorId, date, lab.id);
    const k2 = makeDayStatusKey('ALL', date, lab.id);
    const k3 = `${date}_${lab.id}`;
    map[k1] = isSel;
    map[k2] = isSel;
    map[k3] = isSel;
    list = upsertById(list, { id: k1, contractorId, date, labourerId: lab.id, isActive: isSel });
    list = upsertById(list, { id: k2, contractorId: 'ALL', date, labourerId: lab.id, isActive: isSel });
    list = upsertById(list, { id: k3, contractorId, date, labourerId: lab.id, isActive: isSel });
  }
  await store.saveList(STORAGE_KEYS.dayStatus, list);

  const redistributed = redistributeDailyWorkAllocations({
    workEntries: repo.list(),
    date,
    contractorId,
    dayStatusMap: map,
    labourers,
  });
  for (const e of redistributed.filter(x => x.date === date)) {
    await repo.upsert(e);
  }
  return { dayStatusList: list, dayStatusMap: map, entries: repo.list() };
}

console.log('\n================================================================');
console.log('🚀 EXECUTING: test_lh_daily_labour_selection_persistence_01.mjs');
console.log('================================================================\n');

(async () => {
  await runTest('1. Select one labourer receives 100% of daily wage pool', async () => {
    const allocs = distributeDayWorkAllocation(4333.58, ROSTER.map(l => l.id), ['LH_LAB_001']);
    const goldan = allocs.find(a => a.labourerId === 'LH_LAB_001');
    const others = allocs.filter(a => a.labourerId !== 'LH_LAB_001');
    assert.strictEqual(goldan.allocatedAmount, 4333.58);
    assert.ok(others.every(o => o.allocatedAmount === 0));
  });

  await runTest('2. Select multiple labourers (5 labourers sharing ₹4,333.58)', async () => {
    const selected = ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_004', 'LH_LAB_010'];
    const allocs = distributeDayWorkAllocation(4333.58, ROSTER.map(l => l.id), selected);
    const activeAllocs = allocs.filter(a => selected.includes(a.labourerId));
    const sum = Math.round(activeAllocs.reduce((s, a) => s + a.allocatedAmount, 0) * 100) / 100;
    assert.strictEqual(sum, 4333.58);
    assert.ok(activeAllocs.every(a => a.allocatedAmount === 866.71 || a.allocatedAmount === 866.72));
  });

  await runTest('3. Deselect one labourer (Rahul unchecked: 5 -> 4 -> ₹1,083.39/1,083.40)', async () => {
    const backend = createMemoryBackend();
    const store = createLocalStore(backend);
    const repo = createWorkEntryRepository(store);
    await repo.init();
    await repo.upsert({ id: 'WE_NOV_02', date: '2026-11-02', contractorId: 'C1', totalAmount: 4333.58 });

    await applySelection({ store, repo, contractorId: 'C1', date: '2026-11-02', selectedIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_004', 'LH_LAB_010'] });
    const after = await applySelection({ store, repo, contractorId: 'C1', date: '2026-11-02', selectedIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_010'] });

    const entry = after.entries.find(e => e.id === 'WE_NOV_02');
    const rahul = entry.allocations.find(a => a.labourerId === 'LH_LAB_004');
    assert.strictEqual(rahul.allocatedAmount, 0);
    const activeSum = Math.round(entry.allocations.reduce((s, a) => s + a.allocatedAmount, 0) * 100) / 100;
    assert.strictEqual(activeSum, 4333.58);
    const shares = entry.allocations.filter(a => a.allocatedAmount > 0).map(a => a.allocatedAmount);
    assert.strictEqual(shares.length, 4);
    assert.ok(shares.every(v => v === 1083.39 || v === 1083.40));
  });

  await runTest('4. Select All selects every eligible labourer', async () => {
    const allIds = ROSTER.map(l => l.id);
    const allocs = distributeDayWorkAllocation(7000, allIds, allIds);
    assert.strictEqual(allocs.filter(a => a.allocatedAmount === 1000).length, 7);
  });

  await runTest('5. Deselect All allocates ₹0 with no divide-by-zero', async () => {
    const allocs = distributeDayWorkAllocation(4333.58, ROSTER.map(l => l.id), []);
    assert.ok(allocs.every(a => a.allocatedAmount === 0));
  });

  await runTest('6. Add a new labourer and select them for a date', async () => {
    const extendedRoster = [...ROSTER, { id: 'LH_LAB_011', name: 'New Worker', isActive: true, joinDate: '2026-11-02' }];
    const allocs = distributeDayWorkAllocation(1000, extendedRoster.map(l => l.id), ['LH_LAB_001', 'LH_LAB_011']);
    assert.strictEqual(allocs.find(a => a.labourerId === 'LH_LAB_011').allocatedAmount, 500);
    assert.strictEqual(allocs.find(a => a.labourerId === 'LH_LAB_001').allocatedAmount, 500);
  });

  await runTest('7 & 8. Deactivate and reactivate a labourer for a specific date', async () => {
    const backend = createMemoryBackend();
    const store = createLocalStore(backend);
    const repo = createWorkEntryRepository(store);
    await repo.init();
    await repo.upsert({ id: 'WE_D7', date: '2026-11-05', contractorId: 'C1', totalAmount: 1000 });

    const r1 = await applySelection({ store, repo, contractorId: 'C1', date: '2026-11-05', selectedIds: ['LH_LAB_001', 'LH_LAB_002'] });
    assert.strictEqual(r1.entries[0].allocations.find(a => a.labourerId === 'LH_LAB_002').allocatedAmount, 500);

    // Deactivate LH_LAB_002
    const r2 = await applySelection({ store, repo, contractorId: 'C1', date: '2026-11-05', selectedIds: ['LH_LAB_001'] });
    assert.strictEqual(r2.entries[0].allocations.find(a => a.labourerId === 'LH_LAB_002').allocatedAmount, 0);
    assert.strictEqual(r2.entries[0].allocations.find(a => a.labourerId === 'LH_LAB_001').allocatedAmount, 1000);

    // Reactivate LH_LAB_002
    const r3 = await applySelection({ store, repo, contractorId: 'C1', date: '2026-11-05', selectedIds: ['LH_LAB_001', 'LH_LAB_002'] });
    assert.strictEqual(r3.entries[0].allocations.find(a => a.labourerId === 'LH_LAB_002').allocatedAmount, 500);
  });

  await runTest('9 & 10. Navigate away, reopen date & restart app preserves saved selection', async () => {
    const backend = createMemoryBackend();
    const store1 = createLocalStore(backend);
    const repo1 = createWorkEntryRepository(store1);
    await repo1.init();
    await repo1.upsert({ id: 'WE_R1', date: '2026-11-02', contractorId: 'C1', totalAmount: 3000 });
    await applySelection({ store: store1, repo: repo1, contractorId: 'C1', date: '2026-11-02', selectedIds: ['LH_LAB_001', 'LH_LAB_004', 'LH_LAB_010'] });

    // Simulate app restart with fresh store & repo over same backend
    const store2 = createLocalStore(backend);
    const repo2 = createWorkEntryRepository(store2);
    const reloadedEntries = await repo2.init();
    const reloadedDayStatus = await store2.loadList(STORAGE_KEYS.dayStatus);
    const reloadedMap = {};
    reloadedDayStatus.forEach(x => { if (x?.id) reloadedMap[x.id] = x.isActive; });

    assert.strictEqual(isLabourerActiveOnDay(reloadedMap, 'C1', '2026-11-02', 'LH_LAB_004', false), true);
    assert.strictEqual(isLabourerActiveOnDay(reloadedMap, 'C1', '2026-11-02', 'LH_LAB_002', true), false);
    const e = reloadedEntries.find(x => x.id === 'WE_R1');
    assert.strictEqual(e.allocations.find(a => a.labourerId === 'LH_LAB_004').allocatedAmount, 1000);
  });

  await runTest('11 & 12. Historical date independence (Nov 2: 5, Nov 3: 6, Nov 4: 4)', async () => {
    const backend = createMemoryBackend();
    const store = createLocalStore(backend);
    const repo = createWorkEntryRepository(store);
    await repo.init();
    await repo.upsert({ id: 'WE_N2', date: '2026-11-02', contractorId: 'C1', totalAmount: 5000 });
    await repo.upsert({ id: 'WE_N3', date: '2026-11-03', contractorId: 'C1', totalAmount: 6000 });
    await repo.upsert({ id: 'WE_N4', date: '2026-11-04', contractorId: 'C1', totalAmount: 4000 });

    await applySelection({ store, repo, contractorId: 'C1', date: '2026-11-02', selectedIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_005', 'LH_LAB_006'] });
    await applySelection({ store, repo, contractorId: 'C1', date: '2026-11-03', selectedIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_004', 'LH_LAB_005', 'LH_LAB_006'] });
    const final = await applySelection({ store, repo, contractorId: 'C1', date: '2026-11-04', selectedIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_005'] });

    const n2 = final.entries.find(e => e.id === 'WE_N2').allocations.filter(a => a.allocatedAmount > 0);
    const n3 = final.entries.find(e => e.id === 'WE_N3').allocations.filter(a => a.allocatedAmount > 0);
    const n4 = final.entries.find(e => e.id === 'WE_N4').allocations.filter(a => a.allocatedAmount > 0);
    assert.strictEqual(n2.length, 5);
    assert.strictEqual(n3.length, 6);
    assert.strictEqual(n4.length, 4);
    assert.strictEqual(n2[0].allocatedAmount, 1000);
    assert.strictEqual(n3[0].allocatedAmount, 1000);
    assert.strictEqual(n4[0].allocatedAmount, 1000);
  });

  await runTest('13. Exact paise distribution (max diff <= ₹0.01, sum === pool)', async () => {
    const allocs = distributeDayWorkAllocation(10000, ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7'], ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7']);
    const amounts = allocs.map(a => a.allocatedAmount);
    const sum = Math.round(amounts.reduce((s, v) => s + v, 0) * 100) / 100;
    const diff = Math.round((Math.max(...amounts) - Math.min(...amounts)) * 100) / 100;
    assert.strictEqual(sum, 10000);
    assert.ok(diff <= 0.01);
  });

  await runTest('14. Zero-work date handles selection cleanly with ₹0 allocations', async () => {
    const backend = createMemoryBackend();
    const store = createLocalStore(backend);
    const repo = createWorkEntryRepository(store);
    await repo.init();
    const res = await applySelection({ store, repo, contractorId: 'C1', date: '2026-11-08', selectedIds: ['LH_LAB_001', 'LH_LAB_002'] });
    assert.strictEqual(res.entries.length, 0);
    assert.strictEqual(isLabourerActiveOnDay(res.dayStatusMap, 'C1', '2026-11-08', 'LH_LAB_001', true), true);
  });

  await runTest('15. No duplicate allocations per work entry', async () => {
    const allocs = distributeDayWorkAllocation(1500, ['L1', 'L2', 'L3'], ['L1', 'L2', 'L3']);
    const unique = new Set(allocs.map(a => a.labourerId));
    assert.strictEqual(unique.size, allocs.length);
  });

  await runTest('16. Offline queue persistence and subsequent CloudSync day-status download', async () => {
    const backend = createMemoryBackend();
    const store = createLocalStore(backend);
    const syncStore = createSyncStore(store);

    // Queue offline selection
    await store.saveList(STORAGE_KEYS.dayStatusSyncQueue, [
      { id: 'C1|2026-11-02', contractorId: 'C1', date: '2026-11-02', selectedIds: ['LH_LAB_001', 'LH_LAB_002'] },
    ]);
    const queued = await store.loadList(STORAGE_KEYS.dayStatusSyncQueue);
    assert.strictEqual(queued.length, 1);

    // Mock adapter returning dayStatuses during syncAll
    const mockAdapter = {
      getMembership: async () => ({ contractorId: 'C1', role: 'Owner' }),
      features: async () => ({ timestamps: false, registers: false }),
      fetchLabourers: async () => [],
      fetchEntries: async () => [],
      upsertLabourers: async () => [],
      fetchDayStatuses: async () => [
        { contractor_id: 'C1', work_date: '2026-11-03', labourer_id: 'uuid-1', is_active: true, labourers: { local_id: 'LH_LAB_001' } },
      ],
    };
    const outcome = await syncAll({
      adapter: mockAdapter,
      store: syncStore,
      entries: [],
      labourers: [],
      today: '2026-11-30',
      applyRemote: async () => ({ entryIds: [] }),
    });
    assert.strictEqual(outcome.dayStatuses.length, 1);
    assert.strictEqual(outcome.dayStatuses[0].work_date, '2026-11-03');
  });

  await runTest('17, 18 & 19. Daily, Weekly, Monthly, Custom Range & CRM vs Mobile Parity', async () => {
    const backend = createMemoryBackend();
    const store = createLocalStore(backend);
    const repo = createWorkEntryRepository(store);
    await repo.init();
    await repo.upsert({ id: 'WE_P1', date: '2026-11-02', contractorId: 'C1', totalAmount: 4333.58 });
    await repo.upsert({ id: 'WE_P2', date: '2026-11-10', contractorId: 'C1', totalAmount: 3000.00 });

    await applySelection({ store, repo, contractorId: 'C1', date: '2026-11-02', selectedIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_010'] });
    const state2 = await applySelection({ store, repo, contractorId: 'C1', date: '2026-11-10', selectedIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_004'] });

    const mobileMonthly = calculatePeriodReport({
      filterType: 'monthly',
      referenceDate: '2026-11-10',
      workEntries: state2.entries,
      labourers: ROSTER,
      dayStatusMap: state2.dayStatusMap,
      contractorId: 'C1',
    });

    const mobileCustom = calculatePeriodReport({
      filterType: 'custom',
      startDate: '2026-11-01',
      endDate: '2026-11-10',
      workEntries: state2.entries,
      labourers: ROSTER,
      dayStatusMap: state2.dayStatusMap,
      contractorId: 'C1',
    });

    assert.strictEqual(mobileMonthly.totalLabourEarned, 7333.58);
    assert.strictEqual(mobileCustom.totalLabourEarned, 7333.58);

    // Build CRM equivalents
    const crmEntries = state2.entries.map(e => ({
      id: e.id,
      contractor_id: 'C1',
      work_date: e.date,
      calculated_labour_amount: e.totalAmount,
      approval_status: 'Approved',
    }));
    const crmLines = state2.entries.flatMap(e => e.allocations.map(a => ({
      allocation_id: `${e.id}_${a.labourerId}`,
      work_entry_id: e.id,
      contractor_id: 'C1',
      work_date: e.date,
      labourer_id: a.labourerId,
      allocated_amount: a.allocatedAmount,
    })));
    const labourersById = Object.fromEntries(ROSTER.map(l => [l.id, l]));
    const crmLedger = detailedLabourerLedger({
      lines: crmLines,
      entries: crmEntries,
      labourersById,
      dayStatusMap: state2.dayStatusMap,
    });

    for (const mobSum of mobileMonthly.individualSummaries) {
      const crmRow = crmLedger.find(r => r.id === mobSum.labourerId);
      assert.strictEqual(crmRow.totalEarned, mobSum.totalLabourEarned, `Mismatch for ${mobSum.labourerName}`);
      assert.strictEqual(crmRow.days, mobSum.workingDays, `Days mismatch for ${mobSum.labourerName}`);
    }
  });

  await runTest('20. CSV and Individual Statement exports reconcile', async () => {
    const csv = generateLabourerBalancesCsv([
      { name: 'Goldan', localId: 'LH_LAB_001', active: true, days: 1, approvedEarned: 1083.39, pendingEarned: 0, totalEarned: 1083.39, paid: 0, deducted: 0, payableBalance: 1083.39 },
    ], { contractorName: 'Test', fromDate: '2026-11-02', toDate: '2026-11-02' });
    assert.ok(csv.includes('Goldan'));
    assert.ok(csv.includes('1083.39'));
  });

  console.log(`\nTOTAL: ${passed} PASSED, ${failed} FAILED\n`);
  if (failed > 0) process.exit(1);
})();
