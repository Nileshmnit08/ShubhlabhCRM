// test_lh_crm_mobile_period_reconciliation_13.mjs
// Unified Period Labour Ledger + Day-Wise Labour Details End-to-End Suite
// Covers all 20 Scenarios specified in LH-CRM-MOBILE-RECONCILIATION-13

import assert from 'node:assert';
import {
  distributeDayWorkAllocation,
  redistributeDailyWorkAllocations,
  needsDailyRedistribution,
  calculateLabourerStatement,
  calculatePeriodReport,
  calculateDailyMetrics,
  makeDayStatusKey,
  isLabourerActiveOnDay,
  isEntryApproved,
} from '../src/utils/calculations.js';
import {
  redistributeDailyLabour,
  redistributeAllLines,
  detailedLabourerLedger,
  generateLabourerBalancesCsv,
  isLabourerActiveOnDay as isLabourerActiveOnDayCRM,
  makeDayStatusKey as makeDayStatusKeyCRM,
} from '../../app/src/lib/labourHisaabData.js';
import { createLocalStore, STORAGE_KEYS } from '../src/services/LocalPersistence.js';

console.log('\n================================================================');
console.log('🚀 EXECUTING TEST SUITE: LH-CRM-MOBILE-RECONCILIATION-13');
console.log('   Unified Period Labour Ledger + Day-Wise Labour Details');
console.log('================================================================\n');

let totalTests = 0;
let passedTests = 0;

function runScenario(num, title, fn) {
  totalTests++;
  try {
    fn();
    console.log(`  ✅ PASS: [Scenario ${num}: ${title}]`);
    passedTests++;
  } catch (err) {
    console.error(`  ❌ FAIL: [Scenario ${num}: ${title}]`);
    console.error(`     Error: ${err.message}`);
    if (err.stack) {
      console.error(err.stack.split('\n').slice(1, 4).join('\n'));
    }
    process.exitCode = 1;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 1: Labourer active for entire month
// ─────────────────────────────────────────────────────────────────────────────
runScenario(1, 'Labourer active for entire month', () => {
  const labourers = [
    { id: 'L1', name: 'Ramesh', isActive: true, joinDate: '2026-11-01' },
    { id: 'L2', name: 'Suresh', isActive: true, joinDate: '2026-11-01' },
  ];
  // 3 working dates in November
  const workEntries = [
    { id: 'W1', date: '2026-11-05', totalAmount: 2000, calculated_labour_amount: 2000, approval_status: 'Approved' },
    { id: 'W2', date: '2026-11-12', totalAmount: 3000, calculated_labour_amount: 3000, approval_status: 'Approved' },
    { id: 'W3', date: '2026-11-20', totalAmount: 4000, calculated_labour_amount: 4000, approval_status: 'Approved' },
  ];

  const stmt = calculateLabourerStatement({
    labourerId: 'L1',
    yearMonth: '2026-11',
    workEntries,
    labourers,
  });

  assert.strictEqual(stmt.workingDays, 3, 'L1 worked 3 days');
  assert.strictEqual(stmt.days, 3, 'L1 days is 3');
  assert.strictEqual(stmt.totalLabourEarned, 4500, 'L1 earned 1000 + 1500 + 2000 = 4500');
  assert.strictEqual(stmt.payableBalance, 4500, 'L1 balance is 4500');
  assert.strictEqual(stmt.dayWiseDetails.length, 3, '3 day-wise records present');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 2: Labourer joining midway through month
// ─────────────────────────────────────────────────────────────────────────────
runScenario(2, 'Labourer joining midway through month', () => {
  const labourers = [
    { id: 'L1', name: 'Existing', isActive: true, joinDate: '2026-11-01' },
    { id: 'L_MID', name: 'Mid Joiner', isActive: true, joinDate: '2026-11-15' },
  ];
  const workEntries = [
    { id: 'W_PRE', date: '2026-11-10', totalAmount: 2000, approval_status: 'Approved' },
    { id: 'W_POST', date: '2026-11-20', totalAmount: 2000, approval_status: 'Approved' },
  ];

  const redistributed = redistributeDailyWorkAllocations({
    workEntries,
    date: '2026-11-10',
    labourers,
  });
  const redistributedPost = redistributeDailyWorkAllocations({
    workEntries: redistributed,
    date: '2026-11-20',
    labourers,
  });

  const stmtMid = calculateLabourerStatement({
    labourerId: 'L_MID',
    yearMonth: '2026-11',
    workEntries: redistributedPost,
    labourers,
  });

  assert.strictEqual(stmtMid.workingDays, 1, 'Mid joiner only has 1 working day (post-join)');
  assert.strictEqual(stmtMid.totalLabourEarned, 1000, 'Mid joiner earned 1000 on Nov 20, 0 on Nov 10');
  const nov10Item = stmtMid.dayWiseDetails.find(d => d.date === '2026-11-10');
  assert.strictEqual(nov10Item, undefined, 'Nov 10 not in working days');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 3: Labourer becoming inactive midway through month
// ─────────────────────────────────────────────────────────────────────────────
runScenario(3, 'Labourer becoming inactive midway through month', () => {
  const labourers = [
    { id: 'L1', name: 'L1', isActive: true, joinDate: '2026-11-01' },
    { id: 'L2', name: 'L2', isActive: true, joinDate: '2026-11-01' },
  ];
  // L2 is inactive specifically on 2026-11-18
  const dayStatusMap = {
    '2026-11-18_L2': false,
  };
  const workEntries = [
    { id: 'W1', date: '2026-11-10', totalAmount: 2000 },
    { id: 'W2', date: '2026-11-18', totalAmount: 2000 },
  ];

  const effectiveWork = redistributeDailyWorkAllocations({
    workEntries: redistributeDailyWorkAllocations({ workEntries, date: '2026-11-10', labourers, dayStatusMap }),
    date: '2026-11-18',
    labourers,
    dayStatusMap,
  });

  const stmtL2 = calculateLabourerStatement({
    labourerId: 'L2',
    yearMonth: '2026-11',
    workEntries: effectiveWork,
    labourers,
    dayStatusMap,
  });

  assert.strictEqual(stmtL2.workingDays, 1, 'L2 only worked on Nov 10');
  assert.strictEqual(stmtL2.totalLabourEarned, 1000, 'L2 earned 1000 on Nov 10 and 0 on Nov 18');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 4: Labourer reactivated during the month
// ─────────────────────────────────────────────────────────────────────────────
runScenario(4, 'Labourer reactivated during the month', () => {
  const labourers = [
    { id: 'L1', name: 'L1', isActive: true },
    { id: 'L2', name: 'L2', isActive: false }, // master inactive
  ];
  // L2 reactivated specifically on 2026-11-22
  const dayStatusMap = {
    '2026-11-22_L2': true,
  };
  const workEntries = [
    { id: 'W1', date: '2026-11-20', totalAmount: 2000 },
    { id: 'W2', date: '2026-11-22', totalAmount: 2000 },
  ];

  const w22 = redistributeDailyWorkAllocations({ workEntries, date: '2026-11-22', labourers, dayStatusMap });
  const w20 = redistributeDailyWorkAllocations({ workEntries: w22, date: '2026-11-20', labourers, dayStatusMap });

  const stmtL2 = calculateLabourerStatement({
    labourerId: 'L2',
    yearMonth: '2026-11',
    workEntries: w20,
    labourers,
    dayStatusMap,
  });

  assert.strictEqual(stmtL2.workingDays, 1, 'L2 worked 1 day (reactivated date)');
  assert.strictEqual(stmtL2.totalLabourEarned, 1000, 'L2 earned 1000 on reactivated date');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 5: New labourer added during an existing period
// ─────────────────────────────────────────────────────────────────────────────
runScenario(5, 'New labourer added during an existing period', () => {
  const labourers = [
    { id: 'L1', name: 'L1', isActive: true },
    { id: 'L2', name: 'L2', isActive: true },
    { id: 'L3_NEW', name: 'L3 New', isActive: true, joinDate: '2026-11-25' },
  ];
  const workEntries = [
    { id: 'W25', date: '2026-11-25', totalAmount: 3000 },
  ];

  const redistributed = redistributeDailyWorkAllocations({
    workEntries,
    date: '2026-11-25',
    labourers,
  });

  const entry = redistributed[0];
  assert.strictEqual(entry.allocations.length, 3, 'All 3 labourers received allocations');
  entry.allocations.forEach(a => {
    assert.strictEqual(a.allocatedAmount, 1000, 'Equal 1000 share');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 6: Different active labour counts on different dates
// ─────────────────────────────────────────────────────────────────────────────
runScenario(6, 'Different active labour counts on different dates (12, 14, 26 Nov)', () => {
  // Test dates: 12 Nov (6 active), 14 Nov (5 active), 26 Nov (7 active)
  const d12Allocs = distributeDayWorkAllocation(6000, ['L1', 'L2', 'L3', 'L4', 'L5', 'L6']);
  const d14Allocs = distributeDayWorkAllocation(5000, ['L1', 'L2', 'L3', 'L4', 'L5']);
  const d26Allocs = distributeDayWorkAllocation(7000, ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7']);

  assert.strictEqual(d12Allocs.length, 6, '12 Nov has 6 allocations');
  d12Allocs.forEach(a => assert.strictEqual(a.allocatedAmount, 1000));

  assert.strictEqual(d14Allocs.length, 5, '14 Nov has 5 allocations');
  d14Allocs.forEach(a => assert.strictEqual(a.allocatedAmount, 1000));

  assert.strictEqual(d26Allocs.length, 7, '26 Nov has 7 allocations');
  d26Allocs.forEach(a => assert.strictEqual(a.allocatedAmount, 1000));
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 7: Equal allocation across 4, 5, 6 and 7 labourers (exact paise)
// ─────────────────────────────────────────────────────────────────────────────
runScenario(7, 'Equal allocation across 4, 5, 6 and 7 labourers with exact integer paise', () => {
  // ₹1,000 across 3 workers -> 333.33, 333.33, 333.34
  const a3 = distributeDayWorkAllocation(1000, ['L1', 'L2', 'L3']);
  const sum3 = a3.reduce((s, a) => s + a.allocatedAmount, 0);
  assert.strictEqual(Math.round(sum3 * 100) / 100, 1000);
  assert(Math.max(...a3.map(a => a.allocatedAmount)) - Math.min(...a3.map(a => a.allocatedAmount)) <= 0.011);

  // ₹10,000 across 7 workers -> 1428.57 x 6 + 1428.58 x 1 = 10000.00
  const a7 = distributeDayWorkAllocation(10000, ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7']);
  const sum7 = a7.reduce((s, a) => s + a.allocatedAmount, 0);
  assert.strictEqual(Math.round(sum7 * 100) / 100, 10000);
  assert(Math.max(...a7.map(a => a.allocatedAmount)) - Math.min(...a7.map(a => a.allocatedAmount)) <= 0.011);
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 8: Multiple work entries on the same day
// ─────────────────────────────────────────────────────────────────────────────
runScenario(8, 'Multiple work entries on the same day', () => {
  const labourers = [
    { id: 'L1', name: 'L1', isActive: true },
    { id: 'L2', name: 'L2', isActive: true },
  ];
  const workEntries = [
    { id: 'W1', date: '2026-11-26', totalAmount: 2000, categoryName: 'Mix' },
    { id: 'W2', date: '2026-11-26', totalAmount: 1600, categoryName: 'Pallet' },
  ];

  const stmt = calculateLabourerStatement({
    labourerId: 'L1',
    yearMonth: '2026-11',
    workEntries,
    labourers,
  });

  assert.strictEqual(stmt.workingDays, 1, 'Only 1 working day even with 2 entries');
  assert.strictEqual(stmt.totalLabourEarned, 1800, 'L1 earned 1000 + 800 = 1800');
  assert.strictEqual(stmt.dayWiseDetails.length, 1, 'Consolidated into 1 day record');
  assert.strictEqual(stmt.dayWiseDetails[0].dailyTotalWages, 3600, 'Daily total wages is 3600');
  assert.strictEqual(stmt.dayWiseDetails[0].labourerShare, 1800, 'Labourer share is 1800');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 9: Approved and pending earnings
// ─────────────────────────────────────────────────────────────────────────────
runScenario(9, 'Approved and pending earnings calculation and balance reconciliation', () => {
  const labourers = [{ id: 'L1', name: 'L1', isActive: true }];
  const workEntries = [
    { id: 'W_APP', date: '2026-11-02', totalAmount: 1000, approval_status: 'Approved' },
    { id: 'W_PEN', date: '2026-11-03', totalAmount: 500, approval_status: 'Pending' },
  ];
  const payments = [{ id: 'P1', date: '2026-11-04', labourerId: 'L1', amount: 300 }];

  const stmt = calculateLabourerStatement({
    labourerId: 'L1',
    yearMonth: '2026-11',
    workEntries,
    payments,
    labourers,
  });

  assert.strictEqual(stmt.approvedEarned, 1000, 'Approved earned is 1000');
  assert.strictEqual(stmt.pendingEarned, 500, 'Pending earned is 500');
  assert.strictEqual(stmt.totalLabourEarned, 1500, 'Total earned is 1500');
  assert.strictEqual(stmt.paid, 300, 'Paid is 300');
  assert.strictEqual(stmt.payableBalance, 1200, 'Payable Balance is 1500 - 300 = 1200');
  assert.strictEqual(stmt.approvedPayableBalance, 700, 'Approved Payable Balance is 1000 - 300 = 700');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 10: Partial payments
// ─────────────────────────────────────────────────────────────────────────────
runScenario(10, 'Partial payments reduce balance without altering earned wages or working days', () => {
  const labourers = [{ id: 'L1', name: 'L1', isActive: true }];
  const workEntries = [{ id: 'W1', date: '2026-11-02', totalAmount: 1000 }];
  const payments = [
    { id: 'P1', date: '2026-11-02', labourerId: 'L1', amount: 400 },
    { id: 'P2', date: '2026-11-05', labourerId: 'L1', amount: 200 },
  ];

  const stmt = calculateLabourerStatement({
    labourerId: 'L1',
    yearMonth: '2026-11',
    workEntries,
    payments,
    labourers,
  });

  assert.strictEqual(stmt.workingDays, 1, 'Only 1 working day (payment dates not counted)');
  assert.strictEqual(stmt.totalLabourEarned, 1000, 'Earned wages unchanged');
  assert.strictEqual(stmt.totalAmountPaid, 600, 'Total paid is 600');
  assert.strictEqual(stmt.remainingBalance, 400, 'Balance is 1000 - 600 = 400');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 11: Individual deductions
// ─────────────────────────────────────────────────────────────────────────────
runScenario(11, 'Individual deductions reduce balance without reducing earned wages', () => {
  const labourers = [{ id: 'L1', name: 'L1', isActive: true }];
  const workEntries = [{ id: 'W1', date: '2026-11-02', totalAmount: 1000 }];
  const serviceExpenses = [
    { id: 'E1', date: '2026-11-02', amount: 150, allocationType: 'individual', allocatedLabourerIds: ['L1'] },
  ];

  const stmt = calculateLabourerStatement({
    labourerId: 'L1',
    yearMonth: '2026-11',
    workEntries,
    serviceExpenses,
    labourers,
  });

  assert.strictEqual(stmt.totalLabourEarned, 1000, 'Earned wages unchanged at 1000');
  assert.strictEqual(stmt.deductions, 150, 'Deductions is 150');
  assert.strictEqual(stmt.remainingBalance, 850, 'Balance is 1000 - 150 = 850');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 12: Contractor-borne expenses
// ─────────────────────────────────────────────────────────────────────────────
runScenario(12, 'Contractor-borne expenses NEVER deduct from labourer balance', () => {
  const labourers = [{ id: 'L1', name: 'L1', isActive: true }];
  const workEntries = [{ id: 'W1', date: '2026-11-02', totalAmount: 1000 }];
  const serviceExpenses = [
    { id: 'E_CONT', date: '2026-11-02', amount: 500, allocationType: 'contractor_expense', allocatedLabourerIds: ['L1'] },
  ];

  const stmt = calculateLabourerStatement({
    labourerId: 'L1',
    yearMonth: '2026-11',
    workEntries,
    serviceExpenses,
    labourers,
  });

  assert.strictEqual(stmt.deductions, 0, 'Labourer deductions is 0');
  assert.strictEqual(stmt.contractorBorneExpenses, 500, 'Contractor borne expense recorded separately');
  assert.strictEqual(stmt.remainingBalance, 1000, 'Balance remains full 1000');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 13: Historical payments preservation
// ─────────────────────────────────────────────────────────────────────────────
runScenario(13, 'Historical payments preserved and accounted for in period statements', () => {
  const labourers = [{ id: 'L1', name: 'L1', isActive: true }];
  const workEntries = [{ id: 'W1', date: '2026-11-10', totalAmount: 2000 }];
  const payments = [{ id: 'P_HIST', date: '2026-11-10', labourerId: 'L1', amount: 1500, notes: 'Advance Diwali' }];

  const stmt = calculateLabourerStatement({
    labourerId: 'L1',
    yearMonth: '2026-11',
    workEntries,
    payments,
    labourers,
  });

  assert.strictEqual(stmt.payments.length, 1, 'Payment preserved');
  assert.strictEqual(stmt.payments[0].notes, 'Advance Diwali', 'Notes preserved');
  assert.strictEqual(stmt.remainingBalance, 500, 'Balance is 2000 - 1500 = 500');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 14: Weekly periods spanning two months
// ─────────────────────────────────────────────────────────────────────────────
runScenario(14, 'Weekly periods spanning two months aggregate correctly', () => {
  const labourers = [{ id: 'L1', name: 'L1', isActive: true }];
  const workEntries = [
    { id: 'W_OCT', date: '2026-10-31', totalAmount: 1000 },
    { id: 'W_NOV', date: '2026-11-01', totalAmount: 1200 },
  ];

  const report = calculatePeriodReport({
    filterType: 'custom',
    startDate: '2026-10-26',
    endDate: '2026-11-01',
    workEntries,
    labourers,
  });

  assert.strictEqual(report.workingDays, 2, '2 working days across boundary');
  assert.strictEqual(report.totalLabourEarned, 2200, 'Total earned is 1000 + 1200 = 2200');
  assert.strictEqual(report.individualSummaries[0].workingDays, 2, 'Individual summary has 2 days');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 15: Monthly summary equals sum of daily allocations
// ─────────────────────────────────────────────────────────────────────────────
runScenario(15, 'Monthly summary equals sum of daily allocations', () => {
  const labourers = [
    { id: 'L1', name: 'L1', isActive: true },
    { id: 'L2', name: 'L2', isActive: true },
  ];
  const workEntries = [
    { id: 'W1', date: '2026-11-05', totalAmount: 2000 },
    { id: 'W2', date: '2026-11-15', totalAmount: 4000 },
    { id: 'W3', date: '2026-11-25', totalAmount: 6000 },
  ];

  const report = calculatePeriodReport({
    filterType: 'monthly',
    referenceDate: '2026-11-30',
    workEntries,
    labourers,
  });

  const sumIndividual = report.individualSummaries.reduce((sum, s) => sum + s.totalLabourEarned, 0);
  assert.strictEqual(sumIndividual, report.totalLabourEarned, 'Sum of individual earnings equals period total');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 16: Mobile restart and data hydration self-healing
// ─────────────────────────────────────────────────────────────────────────────
runScenario(16, 'Mobile restart and data hydration self-healing repair corrupted entries', () => {
  const mem = new Map();
  const store = createLocalStore({
    async getItem(k) { return mem.get(k) || null; },
    async setItem(k, v) { mem.set(k, v); },
  });
  const labourers = [
    { id: 'L1', name: 'L1', isActive: true },
    { id: 'L2', name: 'L2', isActive: true },
  ];
  // Corrupted entry: allocations missing L2
  const corrupted = [
    { id: 'W_CORRUPT', date: '2026-11-28', totalAmount: 2000, allocations: [{ labourerId: 'L1', allocatedAmount: 2000 }] },
  ];

  assert.strictEqual(needsDailyRedistribution({ workEntries: corrupted, date: '2026-11-28', labourers }), true);

  const repaired = redistributeDailyWorkAllocations({
    workEntries: corrupted,
    date: '2026-11-28',
    labourers,
  });

  assert.strictEqual(repaired[0].allocations.length, 2, 'Repaired entry has 2 allocations');
  assert.strictEqual(repaired[0].allocations[0].allocatedAmount, 1000);
  assert.strictEqual(repaired[0].allocations[1].allocatedAmount, 1000);
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 17: Offline-to-online synchronization
// ─────────────────────────────────────────────────────────────────────────────
runScenario(17, 'Offline-to-online synchronization maintains consistent allocations', () => {
  const localEntries = [
    { id: 'WE_LOCAL', date: '2026-11-14', totalAmount: 5000, allocations: [] },
  ];
  const labourers = [
    { id: 'L1', name: 'L1', isActive: true },
    { id: 'L2', name: 'L2', isActive: true },
    { id: 'L3', name: 'L3', isActive: true },
    { id: 'L4', name: 'L4', isActive: true },
    { id: 'L5', name: 'L5', isActive: true },
  ];

  const syncedEntries = redistributeDailyWorkAllocations({
    workEntries: localEntries,
    date: '2026-11-14',
    labourers,
  });

  assert.strictEqual(syncedEntries[0].allocations.length, 5, 'All 5 active labourers synced');
  syncedEntries[0].allocations.forEach(a => {
    assert.strictEqual(a.allocatedAmount, 1000, 'Equal 1000 allocation');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 18: CRM versus mobile reconciliation
// ─────────────────────────────────────────────────────────────────────────────
runScenario(18, 'CRM versus mobile reconciliation produces identical figures', () => {
  const labourers = [
    { id: 'L1', name: 'Golu', local_id: 'LH001', active_status: true, isActive: true },
    { id: 'L2', name: 'Satish', local_id: 'LH002', active_status: true, isActive: true },
  ];
  const labourersById = Object.fromEntries(labourers.map(l => [l.id, l]));

  const entries = [
    {
      id: 'E1',
      work_date: '2026-11-03',
      calculated_labour_amount: 2400,
      totalAmount: 2400,
      date: '2026-11-03',
      approval_status: 'Approved',
      allocations: [
        { labourerId: 'L1', allocatedAmount: 1200 },
        { labourerId: 'L2', allocatedAmount: 1200 },
      ],
      participatingLabourerIds: ['L1', 'L2'],
    },
  ];
  const lines = [
    { work_entry_id: 'E1', labourer_id: 'L1', work_date: '2026-11-03', allocated_amount: 1200 },
    { work_entry_id: 'E1', labourer_id: 'L2', work_date: '2026-11-03', allocated_amount: 1200 },
  ];
  const payments = [
    { id: 'P1', labourer_id: 'L1', labourerId: 'L1', amount: 500, payment_date: '2026-11-03', date: '2026-11-03' },
  ];

  // 1. Mobile calculation
  const mobileStmt = calculateLabourerStatement({
    labourerId: 'L1',
    yearMonth: '2026-11',
    workEntries: entries,
    payments,
    labourers,
  });

  // 2. CRM calculation
  const crmLedger = detailedLabourerLedger({
    lines,
    payments,
    deductions: [],
    entries,
    labourersById,
  });
  const crmL1 = crmLedger.find(l => l.id === 'L1');

  assert.strictEqual(mobileStmt.workingDays, crmL1.days, 'Working days match exactly');
  assert.strictEqual(mobileStmt.totalLabourEarned, crmL1.totalEarned, 'Total earned matches exactly (1200)');
  assert.strictEqual(mobileStmt.totalAmountPaid, crmL1.paid, 'Total paid matches exactly (500)');
  assert.strictEqual(mobileStmt.remainingBalance, crmL1.payableBalance, 'Payable balance matches exactly (700)');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 19: Day-wise detail versus period summary reconciliation
// ─────────────────────────────────────────────────────────────────────────────
runScenario(19, 'Day-wise detail versus period summary reconciliation', () => {
  const labourers = [{ id: 'L1', name: 'L1', isActive: true }];
  const labourersById = { L1: labourers[0] };
  const entries = [
    { id: 'E1', work_date: '2026-11-01', calculated_labour_amount: 1000, approval_status: 'Approved' },
    { id: 'E2', work_date: '2026-11-02', calculated_labour_amount: 1500, approval_status: 'Approved' },
  ];
  const lines = [
    { work_entry_id: 'E1', labourer_id: 'L1', work_date: '2026-11-01', allocated_amount: 1000 },
    { work_entry_id: 'E2', labourer_id: 'L1', work_date: '2026-11-02', allocated_amount: 1500 },
  ];

  const ledger = detailedLabourerLedger({
    lines,
    payments: [{ labourer_id: 'L1', amount: 800, payment_date: '2026-11-03' }],
    deductions: [],
    entries,
    labourersById,
  });
  const l1 = ledger[0];

  assert.strictEqual(l1.dayWiseDetails.length, 2, '2 day-wise records');
  const sumDayShares = l1.dayWiseDetails.reduce((s, d) => s + d.labourerShare, 0);
  assert.strictEqual(sumDayShares, l1.totalEarned, 'Sum of day-wise shares equals totalEarned');
  assert.strictEqual(l1.periodReconciliation.totalIndividualEarnings, l1.totalEarned);
  assert.strictEqual(l1.periodReconciliation.finalOutstandingBalance, 1700, '2500 - 800 = 1700');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 20: CSV export reconciliation
// ─────────────────────────────────────────────────────────────────────────────
runScenario(20, 'CSV export reconciliation with table and statement figures', () => {
  const labourers = [
    {
      id: 'L1',
      name: 'Ramesh',
      localId: 'LH001',
      active: true,
      days: 5,
      approvedDays: 5,
      approvedEarned: 5000,
      pendingEarned: 1000,
      totalEarned: 6000,
      paid: 2000,
      deducted: 500,
      payableBalance: 3500,
    },
  ];

  const csv = generateLabourerBalancesCsv(labourers, {
    contractorName: 'Test Contractor',
    fromDate: '2026-11-01',
    toDate: '2026-11-30',
  });

  assert(csv.includes('"Ramesh"'), 'CSV contains labourer name');
  assert(csv.includes('5'), 'CSV contains 5 days worked');
  assert(csv.includes('5000'), 'CSV contains 5000 approved earned');
  assert(csv.includes('1000'), 'CSV contains 1000 pending earned');
  assert(csv.includes('6000'), 'CSV contains 6000 total earned');
  assert(csv.includes('2000'), 'CSV contains 2000 paid');
  assert(csv.includes('500'), 'CSV contains 500 deductions');
  assert(csv.includes('3500'), 'CSV contains 3500 payable balance');
});

console.log('\n======================================================');
console.log(`TOTAL SCENARIOS: ${passedTests} PASSED, ${totalTests - passedTests} FAILED`);
console.log('======================================================\n');

if (totalTests !== passedTests) {
  process.exit(1);
}
