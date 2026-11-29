// test_lh_daily_labour_engine_02.mjs
// Comprehensive End-to-End Test Suite for LH-DAILY-LABOUR-ENGINE-02
// Validates all 10 E2E test scenarios specified in Phase 8.

import assert from 'node:assert';
import {
  calculateDailyMetrics,
  calculateLabourerStatement,
  makeDayStatusKey,
  isLabourerActiveOnDay,
  distributeDayWorkAllocation,
  redistributeDailyWorkAllocations,
  distinctWorkingLabourerIds,
} from '../src/utils/calculations.js';
import {
  redistributeDailyLabour,
  isLabourerActiveOnDay as isLabourerActiveOnDayCRM,
  makeDayStatusKey as makeDayStatusKeyCRM,
} from '../../app/src/lib/labourHisaabData.js';

console.log('\n================================================================');
console.log('🚀 EXECUTING E2E TEST SUITE: LH-DAILY-LABOUR-ENGINE-02 (PHASE 8)');
console.log('================================================================\n');

let totalTests = 0;
let passedTests = 0;

function runE2ETest(name, fn) {
  totalTests++;
  try {
    fn();
    console.log(`  ✅ PASS: [TEST ${totalTests}] ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`  ❌ FAIL: [TEST ${totalTests}] ${name}`);
    console.error(`     Error: ${err.message}`);
    process.exitCode = 1;
  }
}

// Working date for tests
const WORKING_DATE = '2026-11-28';
const CONTRACTOR_ID = 'CONT_SHUBHLABH_01';

// Setup base labourers (6 initial labourers)
let labourers = [
  { id: 'LH_LAB_001', name: 'Ramesh Kumar', role: 'Pallet Operator', isActive: true, contractorId: CONTRACTOR_ID },
  { id: 'LH_LAB_002', name: 'Suresh Yadav', role: 'Mix Operator', isActive: true, contractorId: CONTRACTOR_ID },
  { id: 'LH_LAB_003', name: 'Dinesh Gurjar', role: 'Bag Stitching', isActive: true, contractorId: CONTRACTOR_ID },
  { id: 'LH_LAB_004', name: 'Mukesh Meena', role: 'General Work', isActive: true, contractorId: CONTRACTOR_ID },
  { id: 'LH_LAB_005', name: 'Radheshyam', role: 'Unloading', isActive: true, contractorId: CONTRACTOR_ID },
  { id: 'LH_LAB_006', name: 'Kamlesh Saini', role: 'Loading', isActive: true, contractorId: CONTRACTOR_ID },
];

let dayStatusMap = {};
let workEntries = [
  {
    id: 'WE_20261128_01',
    date: WORKING_DATE,
    contractorId: CONTRACTOR_ID,
    categoryName: 'Pallet Work',
    totalAmount: 1500, // ₹1,500 total daily wage
    participatingLabourerIds: labourers.map(l => l.id),
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// TEST 1: Initial employee count
// ─────────────────────────────────────────────────────────────────────────────
runE2ETest('TEST 1: Initial employee count (6 labourers, all 6 active, Home Page shows 6)', () => {
  // Activate all 6 for WORKING_DATE
  labourers.forEach(l => {
    dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, WORKING_DATE, l.id)] = true;
  });

  workEntries = redistributeDailyWorkAllocations({
    workEntries,
    date: WORKING_DATE,
    contractorId: CONTRACTOR_ID,
    dayStatusMap,
    labourers,
  });

  const m = calculateDailyMetrics({
    date: WORKING_DATE,
    workEntries,
    labourers,
    dayStatusMap,
    contractorId: CONTRACTOR_ID,
  });

  assert.strictEqual(labourers.length, 6, 'Total registered labourers is 6');
  assert.strictEqual(m.activeLabourersCount, 6, 'Home Page displays active count of 6');
  assert.strictEqual(m.todayLabourEarned, 1500, 'Total daily wages generated is ₹1,500');
  assert.strictEqual(m.perLabourerAllocation, 250, 'Equal per-labourer allocation is ₹250 (1500 / 6)');

  // Verify allocations on work entry
  const allocs = workEntries[0].allocations;
  assert.strictEqual(allocs.length, 6);
  allocs.forEach(a => {
    assert.strictEqual(a.allocatedAmount, 250, 'Each labourer gets ₹250');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// TEST 2: Deactivate one
// ─────────────────────────────────────────────────────────────────────────────
runE2ETest('TEST 2: Deactivate one (Home Page shows 5, total wages divided equally among 5)', () => {
  // Deactivate Kamlesh (LH_LAB_006) for WORKING_DATE
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, WORKING_DATE, 'LH_LAB_006')] = false;

  workEntries = redistributeDailyWorkAllocations({
    workEntries,
    date: WORKING_DATE,
    contractorId: CONTRACTOR_ID,
    dayStatusMap,
    labourers,
  });

  const m = calculateDailyMetrics({
    date: WORKING_DATE,
    workEntries,
    labourers,
    dayStatusMap,
    contractorId: CONTRACTOR_ID,
  });

  assert.strictEqual(m.activeLabourersCount, 5, 'Home Page displays active count of 5');
  assert.strictEqual(m.inactiveLabourersCount, 1, 'Inactive count is 1');
  assert.strictEqual(m.todayLabourEarned, 1500, 'Total daily wages remains ₹1,500');
  assert.strictEqual(m.perLabourerAllocation, 300, 'Equal per-labourer allocation is ₹300 (1500 / 5)');

  // Inactive receives ₹0, remaining 5 receive ₹300
  const allocs = workEntries[0].allocations;
  const l6Alloc = allocs.find(a => a.labourerId === 'LH_LAB_006');
  assert.strictEqual(l6Alloc.allocatedAmount, 0, 'Inactive labourer receives ₹0');

  const activeAllocs = allocs.filter(a => a.labourerId !== 'LH_LAB_006');
  assert.strictEqual(activeAllocs.length, 5);
  activeAllocs.forEach(a => {
    assert.strictEqual(a.allocatedAmount, 300, 'Each active labourer receives ₹300');
  });

  const totalAllocated = allocs.reduce((sum, a) => sum + a.allocatedAmount, 0);
  assert.strictEqual(totalAllocated, 1500, 'Sum of allocations reconciles strictly to ₹1,500');
});

// ─────────────────────────────────────────────────────────────────────────────
// TEST 3: Deactivate another
// ─────────────────────────────────────────────────────────────────────────────
runE2ETest('TEST 3: Deactivate another (Home Page shows 4, equal allocations among 4)', () => {
  // Deactivate Radheshyam (LH_LAB_005) for WORKING_DATE
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, WORKING_DATE, 'LH_LAB_005')] = false;

  workEntries = redistributeDailyWorkAllocations({
    workEntries,
    date: WORKING_DATE,
    contractorId: CONTRACTOR_ID,
    dayStatusMap,
    labourers,
  });

  const m = calculateDailyMetrics({
    date: WORKING_DATE,
    workEntries,
    labourers,
    dayStatusMap,
    contractorId: CONTRACTOR_ID,
  });

  assert.strictEqual(m.activeLabourersCount, 4, 'Home Page displays active count of 4');
  assert.strictEqual(m.inactiveLabourersCount, 2, 'Inactive count is 2');
  assert.strictEqual(m.perLabourerAllocation, 375, 'Equal per-labourer allocation is ₹375 (1500 / 4)');

  const allocs = workEntries[0].allocations;
  const l5Alloc = allocs.find(a => a.labourerId === 'LH_LAB_005');
  const l6Alloc = allocs.find(a => a.labourerId === 'LH_LAB_006');
  assert.strictEqual(l5Alloc.allocatedAmount, 0);
  assert.strictEqual(l6Alloc.allocatedAmount, 0);

  const activeAllocs = allocs.filter(a => a.allocatedAmount > 0);
  assert.strictEqual(activeAllocs.length, 4);
  activeAllocs.forEach(a => {
    assert.strictEqual(a.allocatedAmount, 375, 'Each of the 4 active labourers receives ₹375');
  });

  const totalAllocated = allocs.reduce((sum, a) => sum + a.allocatedAmount, 0);
  assert.strictEqual(totalAllocated, 1500);
});

// ─────────────────────────────────────────────────────────────────────────────
// TEST 4: Reactivate labourer
// ─────────────────────────────────────────────────────────────────────────────
runE2ETest('TEST 4: Reactivate labourer (Home Page shows 5, recalculate allocations among 5)', () => {
  // Reactivate Radheshyam (LH_LAB_005) for WORKING_DATE
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, WORKING_DATE, 'LH_LAB_005')] = true;

  workEntries = redistributeDailyWorkAllocations({
    workEntries,
    date: WORKING_DATE,
    contractorId: CONTRACTOR_ID,
    dayStatusMap,
    labourers,
  });

  const m = calculateDailyMetrics({
    date: WORKING_DATE,
    workEntries,
    labourers,
    dayStatusMap,
    contractorId: CONTRACTOR_ID,
  });

  assert.strictEqual(m.activeLabourersCount, 5, 'Home Page displays active count of 5');
  assert.strictEqual(m.inactiveLabourersCount, 1, 'Inactive count is 1 (only LH_LAB_006)');
  assert.strictEqual(m.perLabourerAllocation, 300, 'Equal per-labourer allocation is ₹300 (1500 / 5)');

  const allocs = workEntries[0].allocations;
  const l5Alloc = allocs.find(a => a.labourerId === 'LH_LAB_005');
  assert.strictEqual(l5Alloc.allocatedAmount, 300, 'Reactivated labourer receives ₹300');

  const l6Alloc = allocs.find(a => a.labourerId === 'LH_LAB_006');
  assert.strictEqual(l6Alloc.allocatedAmount, 0, 'LH_LAB_006 remains inactive with ₹0');
});

// ─────────────────────────────────────────────────────────────────────────────
// TEST 5: Add a new labourer
// ─────────────────────────────────────────────────────────────────────────────
runE2ETest('TEST 5: Add a new labourer (7th labourer added, active count is 6, new receives equal allocation)', () => {
  // Add 7th labourer on WORKING_DATE
  const newLab = {
    id: 'LH_LAB_007',
    name: 'Vikram Singh',
    role: 'General Work',
    joinDate: WORKING_DATE,
    isActive: true,
    contractorId: CONTRACTOR_ID,
  };
  labourers.push(newLab);
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, WORKING_DATE, 'LH_LAB_007')] = true;

  // Reshuffle day's work entries including the new labourer
  workEntries = redistributeDailyWorkAllocations({
    workEntries: workEntries.map(e => ({
      ...e,
      participatingLabourerIds: [...e.participatingLabourerIds, 'LH_LAB_007'],
    })),
    date: WORKING_DATE,
    contractorId: CONTRACTOR_ID,
    dayStatusMap,
    labourers,
  });

  const m = calculateDailyMetrics({
    date: WORKING_DATE,
    workEntries,
    labourers,
    dayStatusMap,
    contractorId: CONTRACTOR_ID,
  });

  assert.strictEqual(labourers.length, 7, 'Total registered labourers is 7');
  assert.strictEqual(m.activeLabourersCount, 6, 'Active count is 6 (5 existing + 1 new)');
  assert.strictEqual(m.inactiveLabourersCount, 1, 'Inactive count is 1 (LH_LAB_006)');
  assert.strictEqual(m.perLabourerAllocation, 250, 'Equal per-labourer allocation is ₹250 (1500 / 6)');

  const allocs = workEntries[0].allocations;
  const newLabAlloc = allocs.find(a => a.labourerId === 'LH_LAB_007');
  assert.strictEqual(newLabAlloc.allocatedAmount, 250, 'New active labourer receives equal ₹250 allocation');
  assert.strictEqual(allocs.reduce((s, a) => s + a.allocatedAmount, 0), 1500);
});

// ─────────────────────────────────────────────────────────────────────────────
// TEST 6: All inactive
// ─────────────────────────────────────────────────────────────────────────────
runE2ETest('TEST 6: All inactive (active count is 0, no division-by-zero, total remains unallocated)', () => {
  // Mark all 7 labourers as inactive for WORKING_DATE
  labourers.forEach(l => {
    dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, WORKING_DATE, l.id)] = false;
  });

  workEntries = redistributeDailyWorkAllocations({
    workEntries,
    date: WORKING_DATE,
    contractorId: CONTRACTOR_ID,
    dayStatusMap,
    labourers,
  });

  const m = calculateDailyMetrics({
    date: WORKING_DATE,
    workEntries,
    labourers,
    dayStatusMap,
    contractorId: CONTRACTOR_ID,
  });

  assert.strictEqual(m.activeLabourersCount, 0, 'Active count is zero');
  assert.strictEqual(m.inactiveLabourersCount, 7, 'All 7 labourers are inactive');
  assert.strictEqual(m.workingLabourersCount, 0, 'Working labourers count is zero');
  assert.strictEqual(m.todayLabourEarned, 0, 'Today labour earned is ₹0');
  assert.strictEqual(m.perLabourerAllocation, 0, 'Per-labourer allocation is ₹0 without division-by-zero');
  assert.strictEqual(m.unallocatedAmount, 1500, 'Total ₹1,500 daily allocation is retained as unallocated');

  // Verify allocations array
  const allocs = workEntries[0].allocations;
  assert.ok(allocs.every(a => a.allocatedAmount === 0), 'Every labourer receives ₹0 allocation');
});

// ─────────────────────────────────────────────────────────────────────────────
// TEST 7: Reactivate after all inactive
// ─────────────────────────────────────────────────────────────────────────────
runE2ETest('TEST 7: Reactivate after all inactive (reactivate two, total equally divided between two)', () => {
  // Reactivate L1 and L2
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, WORKING_DATE, 'LH_LAB_001')] = true;
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, WORKING_DATE, 'LH_LAB_002')] = true;

  workEntries = redistributeDailyWorkAllocations({
    workEntries,
    date: WORKING_DATE,
    contractorId: CONTRACTOR_ID,
    dayStatusMap,
    labourers,
  });

  const m = calculateDailyMetrics({
    date: WORKING_DATE,
    workEntries,
    labourers,
    dayStatusMap,
    contractorId: CONTRACTOR_ID,
  });

  assert.strictEqual(m.activeLabourersCount, 2, 'Active count is 2');
  assert.strictEqual(m.inactiveLabourersCount, 5, 'Inactive count is 5');
  assert.strictEqual(m.todayLabourEarned, 1500, 'Total daily wages is ₹1,500');
  assert.strictEqual(m.perLabourerAllocation, 750, 'Equal per-labourer allocation is ₹750 (1500 / 2)');
  assert.strictEqual(m.unallocatedAmount, 0, 'Unallocated amount returns to ₹0');

  const allocs = workEntries[0].allocations;
  const l1Alloc = allocs.find(a => a.labourerId === 'LH_LAB_001');
  const l2Alloc = allocs.find(a => a.labourerId === 'LH_LAB_002');
  assert.strictEqual(l1Alloc.allocatedAmount, 750, 'L1 receives ₹750');
  assert.strictEqual(l2Alloc.allocatedAmount, 750, 'L2 receives ₹750');
});

// ─────────────────────────────────────────────────────────────────────────────
// TEST 8: Historical date
// ─────────────────────────────────────────────────────────────────────────────
runE2ETest('TEST 8: Historical date (change status for previous date, verify only that date recalculated)', () => {
  const PREV_DATE = '2026-11-20';
  const prevEntry = {
    id: 'WE_PREV_01',
    date: PREV_DATE,
    contractorId: CONTRACTOR_ID,
    totalAmount: 2000,
    participatingLabourerIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_004'],
    allocations: [
      { labourerId: 'LH_LAB_001', allocatedAmount: 500 },
      { labourerId: 'LH_LAB_002', allocatedAmount: 500 },
      { labourerId: 'LH_LAB_003', allocatedAmount: 500 },
      { labourerId: 'LH_LAB_004', allocatedAmount: 500 },
    ],
  };

  const combinedEntries = [...workEntries, prevEntry];

  // Deactivate L4 on PREV_DATE only
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, PREV_DATE, 'LH_LAB_004')] = false;

  const recalculated = redistributeDailyWorkAllocations({
    workEntries: combinedEntries,
    date: PREV_DATE,
    contractorId: CONTRACTOR_ID,
    dayStatusMap,
    labourers,
  });

  // Verify PREV_DATE: L4 gets ₹0, L1/L2/L3 get ₹666.66 + remainder
  const prevRecalc = recalculated.find(e => e.id === 'WE_PREV_01');
  const p4Alloc = prevRecalc.allocations.find(a => a.labourerId === 'LH_LAB_004');
  assert.strictEqual(p4Alloc.allocatedAmount, 0, 'L4 inactive on previous date receives ₹0');

  const pSum = prevRecalc.allocations.reduce((s, a) => s + a.allocatedAmount, 0);
  assert.strictEqual(Math.round(pSum * 100) / 100, 2000);

  // Verify WORKING_DATE is completely UNTOUCHED
  const currRecalc = recalculated.find(e => e.id === 'WE_20261128_01');
  const c1Alloc = currRecalc.allocations.find(a => a.labourerId === 'LH_LAB_001');
  const c2Alloc = currRecalc.allocations.find(a => a.labourerId === 'LH_LAB_002');
  assert.strictEqual(c1Alloc.allocatedAmount, 750, 'WORKING_DATE L1 allocation remains ₹750');
  assert.strictEqual(c2Alloc.allocatedAmount, 750, 'WORKING_DATE L2 allocation remains ₹750');
});

// ─────────────────────────────────────────────────────────────────────────────
// TEST 9: Payment consistency
// ─────────────────────────────────────────────────────────────────────────────
runE2ETest('TEST 9: Payment consistency (paid, unpaid and outstanding balances preserved during recalculation)', () => {
  const payments = [
    { id: 'PAY_1', date: WORKING_DATE, labourerId: 'LH_LAB_001', amount: 500 },
  ];
  const expenses = [
    { id: 'EXP_1', date: WORKING_DATE, amount: 100, allocationType: 'individual', allocatedLabourerIds: ['LH_LAB_001'] },
  ];

  // Statement for LH_LAB_001 on WORKING_DATE (month 2026-11)
  const stmt = calculateLabourerStatement({
    labourerId: 'LH_LAB_001',
    yearMonth: '2026-11',
    workEntries,
    payments,
    serviceExpenses: expenses,
    labourers,
  });

  // Total earned: 750
  // Total paid: 500
  // Deductions: 100
  // Remaining balance = 750 - 500 - 100 = 150
  assert.strictEqual(stmt.totalLabourEarned, 750, 'Earned matches exact equal allocation');
  assert.strictEqual(stmt.totalAmountPaid, 500, 'Paid amount is preserved');
  assert.strictEqual(stmt.totalAllocatedServiceExpenses, 100, 'Deductions preserved');
  assert.strictEqual(stmt.remainingBalance, 150, 'Outstanding balance is ₹150');

  // Verify running recalculation again produces identical idempotent results
  const recalcAgain = redistributeDailyWorkAllocations({
    workEntries,
    date: WORKING_DATE,
    contractorId: CONTRACTOR_ID,
    dayStatusMap,
    labourers,
  });
  const stmtAgain = calculateLabourerStatement({
    labourerId: 'LH_LAB_001',
    yearMonth: '2026-11',
    workEntries: recalcAgain,
    payments,
    serviceExpenses: expenses,
    labourers,
  });
  assert.strictEqual(stmtAgain.totalLabourEarned, 750, 'Idempotent recalculation does not duplicate earnings');
  assert.strictEqual(stmtAgain.remainingBalance, 150, 'Balance is strictly identical');
});

// ─────────────────────────────────────────────────────────────────────────────
// TEST 10: Persistence and CRM
// ─────────────────────────────────────────────────────────────────────────────
runE2ETest('TEST 10: Persistence and CRM (mock reload retains counts and calculations; CRM produces identical results)', () => {
  // Simulate saving dayStatusMap to JSON storage and reloading
  const serialized = JSON.stringify(dayStatusMap);
  const reloadedMap = JSON.parse(serialized);

  // Check reload preserves status lookup
  assert.strictEqual(
    isLabourerActiveOnDay(reloadedMap, CONTRACTOR_ID, WORKING_DATE, 'LH_LAB_001'),
    true,
    'L1 is active after reload'
  );
  assert.strictEqual(
    isLabourerActiveOnDay(reloadedMap, CONTRACTOR_ID, WORKING_DATE, 'LH_LAB_006'),
    false,
    'L6 is inactive after reload'
  );

  // Check CRM calculation function (redistributeDailyLabour) produces identical result
  const crmEntries = [
    {
      id: 'entry-1',
      work_date: WORKING_DATE,
      contractor_id: CONTRACTOR_ID,
      calculated_labour_amount: 1500,
    },
  ];
  const crmLines = [
    { work_entry_id: 'entry-1', contractor_id: CONTRACTOR_ID, labourer_id: 'LH_LAB_001', allocated_amount: 0 },
    { work_entry_id: 'entry-1', contractor_id: CONTRACTOR_ID, labourer_id: 'LH_LAB_002', allocated_amount: 0 },
    { work_entry_id: 'entry-1', contractor_id: CONTRACTOR_ID, labourer_id: 'LH_LAB_006', allocated_amount: 0 },
  ];

  const crmStatusMap = {
    [makeDayStatusKeyCRM(CONTRACTOR_ID, WORKING_DATE, 'LH_LAB_001')]: true,
    [makeDayStatusKeyCRM(CONTRACTOR_ID, WORKING_DATE, 'LH_LAB_002')]: true,
    [makeDayStatusKeyCRM(CONTRACTOR_ID, WORKING_DATE, 'LH_LAB_006')]: false,
  };

  const crmUpdatedLines = redistributeDailyLabour({
    workDate: WORKING_DATE,
    contractorId: CONTRACTOR_ID,
    entries: crmEntries,
    lines: crmLines,
    dayStatusMap: crmStatusMap,
  });

  const crmL1 = crmUpdatedLines.find(l => l.labourer_id === 'LH_LAB_001');
  const crmL2 = crmUpdatedLines.find(l => l.labourer_id === 'LH_LAB_002');
  const crmL6 = crmUpdatedLines.find(l => l.labourer_id === 'LH_LAB_006');

  assert.strictEqual(crmL1.allocated_amount, 750, 'CRM allocates ₹750 to L1');
  assert.strictEqual(crmL2.allocated_amount, 750, 'CRM allocates ₹750 to L2');
  assert.strictEqual(crmL6.allocated_amount, 0, 'CRM allocates ₹0 to L6');
});

console.log('\n================================================================');
console.log(`📊 PHASE 8 E2E TEST SUMMARY: ${passedTests}/${totalTests} TESTS PASSED`);
console.log('================================================================\n');

if (passedTests === totalTests) {
  console.log('🎉 ALL 10 E2E TEST SCENARIOS VALIDATED SUCCESSFULLY!');
} else {
  console.error('⚠️ SOME TESTS FAILED.');
  process.exit(1);
}
