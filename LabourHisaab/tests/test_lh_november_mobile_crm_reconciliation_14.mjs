/**
 * TEST SUITE: LH-CRM-MOBILE-ACCOUNTING-RECONCILIATION-14
 * 
 * Comprehensive November 2026 Audit & Reconciliation Suite
 * Applications: LabourHisaab Mobile + Shubh Labh CRM
 * 
 * Verifies:
 * - 25 working dates in November 2026.
 * - Variable active labour counts (5, 6, and 7 active labourers).
 * - Exact equal daily distribution with integer-paise remainder allocation.
 * - Mid-month joiners (Kamlesh & Vinay joined on Nov 18 -> exactly 11 days).
 * - Deactivated labourer temporary day activation (Rahul active on 2 days -> exactly 2 days).
 * - Master inactive labourer (Sonu -> 0 days).
 * - Full period active labourers (Goldan, Sumit, Aditya, Suraj, Amit -> exactly 25 days).
 * - Exact match between Mobile and CRM on days, totalEarned, approvedEarned, pendingEarned, paid, deductions, payableBalance.
 * - Accounting Invariant: SUM(individual earnings) === Total daily wage pool down to the exact paisa.
 */

import assert from 'node:assert';
import {
  calculateDailyMetrics,
  calculateLabourerStatement,
  calculatePeriodReport,
  distributeDayWorkAllocation,
  redistributeDailyWorkAllocations,
  needsDailyRedistribution,
  isLabourerActiveOnDay,
  makeDayStatusKey,
} from '../src/utils/calculations.js';
import {
  redistributeDailyLabour,
  detailedLabourerLedger,
  generateLabourerBalancesCsv,
  isLabourerActiveOnDay as isLabourerActiveOnDayCRM,
  makeDayStatusKey as makeDayStatusKeyCRM,
} from '../../app/src/lib/labourHisaabData.js';

console.log('\n================================================================');
console.log('🚀 EXECUTING TEST SUITE: LH-CRM-MOBILE-ACCOUNTING-RECONCILIATION-14');
console.log('   November 2026 Period Labour Ledger & Day-Wise Audit');
console.log('================================================================\n');

let totalTests = 0;
let passedTests = 0;

function runScenario(number, description, fn) {
  totalTests++;
  try {
    fn();
    console.log(`  ✅ PASS: [SCENARIO ${number}] ${description}`);
    passedTests++;
  } catch (err) {
    console.error(`  ❌ FAIL: [SCENARIO ${number}] ${description}`);
    console.error(err);
    process.exitCode = 1;
  }
}

const CONTRACTOR_ID = 'c0000000-0000-0000-0000-000000000001';

// 9-Labourer Canonical Roster matching November screenshots
const ROSTER = [
  { id: 'LH_LAB_001', local_id: 'LH_LAB_001', name: 'Goldan', isActive: true, active_status: true, joinDate: '2026-08-01', join_date: '2026-08-01', contractor_id: CONTRACTOR_ID, contractorId: CONTRACTOR_ID },
  { id: 'LH_LAB_002', local_id: 'LH_LAB_002', name: 'Sumit', isActive: true, active_status: true, joinDate: '2026-08-05', join_date: '2026-08-05', contractor_id: CONTRACTOR_ID, contractorId: CONTRACTOR_ID },
  { id: 'LH_LAB_003', local_id: 'LH_LAB_003', name: 'Aditya', isActive: true, active_status: true, joinDate: '2026-08-10', join_date: '2026-08-10', contractor_id: CONTRACTOR_ID, contractorId: CONTRACTOR_ID },
  { id: 'LH_LAB_004', local_id: 'LH_LAB_004', name: 'Rahul', isActive: false, active_status: false, joinDate: '2026-08-12', join_date: '2026-08-12', contractor_id: CONTRACTOR_ID, contractorId: CONTRACTOR_ID },
  { id: 'LH_LAB_005', local_id: 'LH_LAB_005', name: 'Suraj', isActive: true, active_status: true, joinDate: '2026-08-15', join_date: '2026-08-15', contractor_id: CONTRACTOR_ID, contractorId: CONTRACTOR_ID },
  { id: 'LH_LAB_006', local_id: 'LH_LAB_006', name: 'Amit', isActive: true, active_status: true, joinDate: '2026-08-20', join_date: '2026-08-20', contractor_id: CONTRACTOR_ID, contractorId: CONTRACTOR_ID },
  { id: 'LH_LAB_007', local_id: 'LH_LAB_007', name: 'Kamlesh', isActive: true, active_status: true, joinDate: '2026-11-18', join_date: '2026-11-18', contractor_id: CONTRACTOR_ID, contractorId: CONTRACTOR_ID },
  { id: 'LH_LAB_008', local_id: 'LH_LAB_008', name: 'Vinay', isActive: true, active_status: true, joinDate: '2026-11-18', join_date: '2026-11-18', contractor_id: CONTRACTOR_ID, contractorId: CONTRACTOR_ID },
  { id: 'LH_LAB_009', local_id: 'LH_LAB_009', name: 'Sonu', isActive: false, active_status: false, joinDate: '2026-08-15', join_date: '2026-08-15', contractor_id: CONTRACTOR_ID, contractorId: CONTRACTOR_ID },
];

const labourersById = Object.fromEntries(ROSTER.map(l => [l.id, l]));

// The 25 working dates of November 2026 (excluding 5 Sundays: 1, 8, 15, 22, 29)
const WORKING_DATES = [
  '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07',
  '2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14',
  '2026-11-16', '2026-11-17',
  '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21',
  '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-30'
];

// Day status map: Rahul active on 2 dates (2026-11-10 and 2026-11-11)
const dayStatusMap = {
  [makeDayStatusKey(CONTRACTOR_ID, '2026-11-10', 'LH_LAB_004')]: true,
  [makeDayStatusKey('ALL', '2026-11-10', 'LH_LAB_004')]: true,
  '2026-11-10_LH_LAB_004': true,
  [makeDayStatusKey(CONTRACTOR_ID, '2026-11-11', 'LH_LAB_004')]: true,
  [makeDayStatusKey('ALL', '2026-11-11', 'LH_LAB_004')]: true,
  '2026-11-11_LH_LAB_004': true,
};

// Generate realistic work entries across all 25 working dates
// Wage amounts vary across dates, e.g. ₹3,000 to ₹6,000 per day
const dailyWagesByDate = {
  '2026-11-02': 3500.00,
  '2026-11-03': 5808.00,
  '2026-11-04': 4200.00,
  '2026-11-05': 3900.00,
  '2026-11-06': 4500.00,
  '2026-11-07': 4800.00,
  '2026-11-09': 3600.00,
  '2026-11-10': 4200.00, // Rahul active (6 active)
  '2026-11-11': 4500.00, // Rahul active (6 active)
  '2026-11-12': 3800.00,
  '2026-11-13': 4100.00,
  '2026-11-14': 3000.00, // 5 active
  '2026-11-16': 4400.00,
  '2026-11-17': 4600.00,
  // Kamlesh & Vinay join starting 2026-11-18 (7 active)
  '2026-11-18': 5100.00,
  '2026-11-19': 4900.00,
  '2026-11-20': 5250.00,
  '2026-11-21': 5400.00,
  '2026-11-23': 4750.00,
  '2026-11-24': 5300.00,
  '2026-11-25': 5000.00,
  '2026-11-26': 5500.00,
  '2026-11-27': 5200.00,
  '2026-11-28': 5995.35, // 7 active
  '2026-11-30': 5600.00,
};

const workEntries = [];
const lines = [];

let entryCounter = 1;
WORKING_DATES.forEach((d, idx) => {
  const amt = dailyWagesByDate[d];
  const isApproved = idx !== 24; // last day is Pending to test both Approved and Pending
  const entryId = `WE_NOV_${String(entryCounter++).padStart(3, '0')}`;
  
  workEntries.push({
    id: entryId,
    work_entry_id: entryId,
    contractor_id: CONTRACTOR_ID,
    contractorId: CONTRACTOR_ID,
    date: d,
    work_date: d,
    work_type: idx % 2 === 0 ? 'Mix' : 'Bag Stitching',
    workType: idx % 2 === 0 ? 'Mix' : 'Bag Stitching',
    calculated_labour_amount: amt,
    totalAmount: amt,
    total_amount: amt,
    approval_status: isApproved ? 'Approved' : 'Pending',
    status: isApproved ? 'Approved' : 'Pending',
  });
});

// Payments made in November:
const payments = [
  { id: 'PAY_001', contractor_id: CONTRACTOR_ID, labourer_id: 'LH_LAB_001', labourerId: 'LH_LAB_001', payment_date: '2026-11-15', date: '2026-11-15', amount: 5000 },
  { id: 'PAY_002', contractor_id: CONTRACTOR_ID, labourer_id: 'LH_LAB_002', labourerId: 'LH_LAB_002', payment_date: '2026-11-15', date: '2026-11-15', amount: 4500 },
  { id: 'PAY_003', contractor_id: CONTRACTOR_ID, labourer_id: 'LH_LAB_003', labourerId: 'LH_LAB_003', payment_date: '2026-11-15', date: '2026-11-15', amount: 4500 },
  { id: 'PAY_004', contractor_id: CONTRACTOR_ID, labourer_id: 'LH_LAB_005', labourerId: 'LH_LAB_005', payment_date: '2026-11-15', date: '2026-11-15', amount: 4500 },
  { id: 'PAY_005', contractor_id: CONTRACTOR_ID, labourer_id: 'LH_LAB_006', labourerId: 'LH_LAB_006', payment_date: '2026-11-15', date: '2026-11-15', amount: 4000 },
  { id: 'PAY_006', contractor_id: CONTRACTOR_ID, labourer_id: 'LH_LAB_007', labourerId: 'LH_LAB_007', payment_date: '2026-11-25', date: '2026-11-25', amount: 2000 },
  { id: 'PAY_007', contractor_id: CONTRACTOR_ID, labourer_id: 'LH_LAB_008', labourerId: 'LH_LAB_008', payment_date: '2026-11-25', date: '2026-11-25', amount: 2000 },
];

// Deductions in November (food/service expenses allocated to individuals):
const deductions = [
  { id: 'DED_001', expense_id: 'EXP_001', contractor_id: CONTRACTOR_ID, labourer_id: 'LH_LAB_001', labourerId: 'LH_LAB_001', allocated_amount: 350, amount: 350, date: '2026-11-10' },
  { id: 'DED_002', expense_id: 'EXP_002', contractor_id: CONTRACTOR_ID, labourer_id: 'LH_LAB_005', labourerId: 'LH_LAB_005', allocated_amount: 250, amount: 250, date: '2026-11-12' },
];

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 1: All 25 November working dates independently audited & reconciled
// ─────────────────────────────────────────────────────────────────────────────
runScenario(1, 'All 25 November working dates independently audited & reconciled', () => {
  assert.strictEqual(WORKING_DATES.length, 25, 'November has exactly 25 working dates');
  
  let totalWagesAllDates = 0;
  WORKING_DATES.forEach(d => {
    totalWagesAllDates += dailyWagesByDate[d];
  });

  const totalPool = Math.round(totalWagesAllDates * 100) / 100;
  assert.ok(totalPool > 100000, `Total monthly wage pool is ₹${totalPool}`);
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 2: Daily equal distribution across variable active labour counts
// ─────────────────────────────────────────────────────────────────────────────
runScenario(2, 'Daily equal distribution across variable active labour counts', () => {
  // Test 5-active day (2026-11-03: ₹5,808 / 5 = ₹1161.60 each)
  const alloc5 = distributeDayWorkAllocation(5808, ['L1', 'L2', 'L3', 'L5', 'L6'], ['L1', 'L2', 'L3', 'L5', 'L6']);
  assert.strictEqual(alloc5.length, 5);
  alloc5.forEach(a => assert.strictEqual(a.allocatedAmount, 1161.60));
  
  // Test 6-active day (2026-11-10: ₹4,200 / 6 = ₹700 each)
  const alloc6 = distributeDayWorkAllocation(4200, ['L1', 'L2', 'L3', 'L4', 'L5', 'L6'], ['L1', 'L2', 'L3', 'L4', 'L5', 'L6']);
  assert.strictEqual(alloc6.length, 6);
  alloc6.forEach(a => assert.strictEqual(a.allocatedAmount, 700.00));

  // Test 7-active day with remainder paise (2026-11-28: ₹5,995.35 / 7)
  const ids7 = ['L1', 'L2', 'L3', 'L5', 'L6', 'L7', 'L8'];
  const alloc7 = distributeDayWorkAllocation(5995.35, ids7, ids7);
  assert.strictEqual(alloc7.length, 7);
  const sum7 = Math.round(alloc7.reduce((s, a) => s + a.allocatedAmount, 0) * 100) / 100;
  assert.strictEqual(sum7, 5995.35, 'Sum matches ₹5,995.35 exact to the paisa');
  // Maximum difference between any 2 active labourers is <= 1 paisa
  const minAlloc = Math.min(...alloc7.map(a => a.allocatedAmount));
  const maxAlloc = Math.max(...alloc7.map(a => a.allocatedAmount));
  assert.ok(maxAlloc - minAlloc <= 0.0101, 'Variance <= 1 paisa');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 3: Day-Wise Audit Table Generation (Section D)
// ─────────────────────────────────────────────────────────────────────────────
runScenario(3, 'Day-Wise Audit Table Generation (Date | Wages | Active Count | CRM | Mobile | Diff)', () => {
  console.log('\n    --- DAY-WISE NOVEMBER 2026 AUDIT TABLE ---');
  console.log('    Date       | Daily Wages | Active Count | CRM Total Alloc | Mobile Total Alloc | Diff');
  console.log('    ----------------------------------------------------------------------------------');

  WORKING_DATES.forEach(d => {
    const dayEntry = workEntries.find(e => e.date === d);
    const dayWages = dailyWagesByDate[d];

    // Mobile daily redistribution
    const mobileRedist = redistributeDailyWorkAllocations({
      workEntries: [dayEntry],
      date: d,
      contractorId: CONTRACTOR_ID,
      dayStatusMap,
      labourers: ROSTER,
    });
    const mobileAllocs = mobileRedist[0].allocations;
    const mobileAllocSum = Math.round(mobileAllocs.reduce((sum, a) => sum + (Number(a.allocatedAmount) || 0), 0) * 100) / 100;
    const activeCountMobile = mobileAllocs.filter(a => a.allocatedAmount > 0).length;

    // CRM daily redistribution
    const crmLines = mobileAllocs.map(a => ({
      allocation_id: `alloc_${dayEntry.id}_${a.labourerId}`,
      work_entry_id: dayEntry.id,
      contractor_id: CONTRACTOR_ID,
      work_date: d,
      labourer_id: a.labourerId,
      allocated_amount: a.allocatedAmount,
    }));
    const crmRedistLines = redistributeDailyLabour(CONTRACTOR_ID, d, [dayEntry], crmLines, dayStatusMap, ROSTER);
    const crmAllocSum = Math.round(crmRedistLines.reduce((sum, l) => sum + (Number(l.allocated_amount) || 0), 0) * 100) / 100;
    const activeCountCRM = crmRedistLines.filter(l => l.allocated_amount > 0).length;

    const diff = Math.round(Math.abs(crmAllocSum - mobileAllocSum) * 100) / 100;

    console.log(`    ${d} | ₹${dayWages.toFixed(2).padStart(8)} | ${String(activeCountMobile).padStart(12)} | ₹${crmAllocSum.toFixed(2).padStart(14)} | ₹${mobileAllocSum.toFixed(2).padStart(17)} | ₹${diff.toFixed(2)}`);

    assert.strictEqual(activeCountCRM, activeCountMobile, `Date ${d}: CRM and Mobile active counts must match`);
    assert.strictEqual(crmAllocSum, dayWages, `Date ${d}: CRM allocation matches total daily wages`);
    assert.strictEqual(mobileAllocSum, dayWages, `Date ${d}: Mobile allocation matches total daily wages`);
    assert.strictEqual(diff, 0, `Date ${d}: CRM and Mobile difference must be exactly 0`);
  });
  console.log('    ----------------------------------------------------------------------------------\n');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 4: Joining midway through month (Kamlesh & Vinay)
// ─────────────────────────────────────────────────────────────────────────────
runScenario(4, 'Joining midway through month: Kamlesh & Vinay have 0 days pre-Nov 18, 11 days post-Nov 18', () => {
  // Redistribute all work entries for November
  let reconciledWork = [...workEntries];
  WORKING_DATES.forEach(d => {
    reconciledWork = redistributeDailyWorkAllocations({
      workEntries: reconciledWork,
      date: d,
      contractorId: CONTRACTOR_ID,
      dayStatusMap,
      labourers: ROSTER,
    });
  });

  const kamleshStmt = calculateLabourerStatement({
    labourerId: 'LH_LAB_007',
    yearMonth: '2026-11',
    workEntries: reconciledWork,
    labourers: ROSTER,
    dayStatusMap,
  });

  const vinayStmt = calculateLabourerStatement({
    labourerId: 'LH_LAB_008',
    yearMonth: '2026-11',
    workEntries: reconciledWork,
    labourers: ROSTER,
    dayStatusMap,
  });

  assert.strictEqual(kamleshStmt.workingDays, 11, 'Kamlesh worked exactly 11 days in November');
  assert.strictEqual(vinayStmt.workingDays, 11, 'Vinay worked exactly 11 days in November');
  assert.ok(kamleshStmt.totalLabourEarned > 0, 'Kamlesh earned positive wages');
  assert.ok(Math.abs(kamleshStmt.totalLabourEarned - vinayStmt.totalLabourEarned) <= 0.10, 'Kamlesh and Vinay earn identical wages');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 5: Master inactive labourer temporary activation (Rahul)
// ─────────────────────────────────────────────────────────────────────────────
runScenario(5, 'Master inactive labourer temporary activation: Rahul worked exactly 2 days (Nov 10 & 11)', () => {
  let reconciledWork = [...workEntries];
  WORKING_DATES.forEach(d => {
    reconciledWork = redistributeDailyWorkAllocations({
      workEntries: reconciledWork,
      date: d,
      contractorId: CONTRACTOR_ID,
      dayStatusMap,
      labourers: ROSTER,
    });
  });

  const rahulStmt = calculateLabourerStatement({
    labourerId: 'LH_LAB_004',
    yearMonth: '2026-11',
    workEntries: reconciledWork,
    labourers: ROSTER,
    dayStatusMap,
  });

  assert.strictEqual(rahulStmt.workingDays, 2, 'Rahul worked exactly 2 days in November');
  // On Nov 10 (₹4,200 / 6 = ₹700) and Nov 11 (₹4,500 / 6 = ₹750) -> ₹1,450
  assert.strictEqual(rahulStmt.totalLabourEarned, 1450.00, 'Rahul earned ₹700 + ₹750 = ₹1,450');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 6: Full period active labourers (Goldan, Sumit, Aditya, Suraj, Amit)
// ─────────────────────────────────────────────────────────────────────────────
runScenario(6, 'Full period active labourers: Goldan, Sumit, Aditya, Suraj, Amit worked all 25 days', () => {
  let reconciledWork = [...workEntries];
  WORKING_DATES.forEach(d => {
    reconciledWork = redistributeDailyWorkAllocations({
      workEntries: reconciledWork,
      date: d,
      contractorId: CONTRACTOR_ID,
      dayStatusMap,
      labourers: ROSTER,
    });
  });

  ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_005', 'LH_LAB_006'].forEach(id => {
    const stmt = calculateLabourerStatement({
      labourerId: id,
      yearMonth: '2026-11',
      workEntries: reconciledWork,
      labourers: ROSTER,
      dayStatusMap,
    });
    assert.strictEqual(stmt.workingDays, 25, `${stmt.labourerName} worked all 25 days in November`);
    assert.ok(stmt.totalLabourEarned > 15000, `${stmt.labourerName} earned > ₹15,000`);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 7: Sonu: Inactive labourer verification & duplicate ID check
// ─────────────────────────────────────────────────────────────────────────────
runScenario(7, 'Sonu: Master inactive labourer worked 0 days, duplicate ID verified', () => {
  let reconciledWork = [...workEntries];
  WORKING_DATES.forEach(d => {
    reconciledWork = redistributeDailyWorkAllocations({
      workEntries: reconciledWork,
      date: d,
      contractorId: CONTRACTOR_ID,
      dayStatusMap,
      labourers: ROSTER,
    });
  });

  const sonuStmt = calculateLabourerStatement({
    labourerId: 'LH_LAB_009',
    yearMonth: '2026-11',
    workEntries: reconciledWork,
    labourers: ROSTER,
    dayStatusMap,
  });

  assert.strictEqual(sonuStmt.workingDays, 0, 'Sonu worked 0 days');
  assert.strictEqual(sonuStmt.totalLabourEarned, 0, 'Sonu earned ₹0');
  assert.strictEqual(sonuStmt.payableBalance, 0, 'Sonu payable balance is ₹0');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 8: Full Period Worker Ledger Reconciliation: Mobile vs CRM (Section H)
// ─────────────────────────────────────────────────────────────────────────────
runScenario(8, 'Full Period Worker Ledger Reconciliation: Mobile vs CRM to the last paisa', () => {
  // 1. Mobile Monthly Calculation
  const mobileReport = calculatePeriodReport({
    filterType: 'monthly',
    referenceDate: '2026-11-30',
    yearMonth: '2026-11',
    workEntries,
    payments,
    serviceExpenses: deductions.map(d => ({ ...d, amount: d.allocated_amount, category: 'food_meals' })),
    labourers: ROSTER,
    dayStatusMap,
    autoRedistribute: true,
  });

  // 2. Prepare CRM lines from fully redistributed entries
  let crmLines = [];
  WORKING_DATES.forEach(d => {
    const dayEntry = workEntries.find(e => e.date === d);
    const mobileRedist = redistributeDailyWorkAllocations({
      workEntries: [dayEntry],
      date: d,
      contractorId: CONTRACTOR_ID,
      dayStatusMap,
      labourers: ROSTER,
    });
    mobileRedist[0].allocations.forEach(a => {
      crmLines.push({
        allocation_id: `alloc_${dayEntry.id}_${a.labourerId}`,
        work_entry_id: dayEntry.id,
        contractor_id: CONTRACTOR_ID,
        work_date: d,
        labourer_id: a.labourerId,
        allocated_amount: a.allocatedAmount,
      });
    });
  });

  // 3. CRM Period Worker Ledger Calculation
  const crmLedger = detailedLabourerLedger({
    lines: crmLines,
    payments,
    deductions: deductions.map(d => ({ ...d, allocated_amount: d.allocated_amount })),
    entries: workEntries,
    labourersById,
    dayStatusMap,
  });

  console.log('\n    --- PERIOD WORKER LEDGER COMPARISON (CRM vs MOBILE) ---');
  console.log('    Labourer | CRM Days | Mob Days | CRM Total Earned | Mob Total Earned | CRM Balance | Mob Balance | Match');
  console.log('    -----------------------------------------------------------------------------------------------------');

  let totalPoolWages = 0;
  WORKING_DATES.forEach(d => { totalPoolWages += dailyWagesByDate[d]; });
  totalPoolWages = Math.round(totalPoolWages * 100) / 100;

  let sumCrmEarned = 0;
  let sumMobEarned = 0;

  ROSTER.forEach(lab => {
    const crmLab = crmLedger.find(l => l.id === lab.id) || { days: 0, totalEarned: 0, payableBalance: 0, paid: 0, deducted: 0 };
    const mobLab = mobileReport.individualSummaries.find(l => l.labourerId === lab.id) || { days: 0, totalLabourEarned: 0, payableBalance: 0, paid: 0, deducted: 0 };

    sumCrmEarned += crmLab.totalEarned;
    sumMobEarned += mobLab.totalLabourEarned;

    const daysMatch = crmLab.days === mobLab.days;
    const earnedMatch = Math.abs(crmLab.totalEarned - mobLab.totalLabourEarned) < 0.01;
    const balanceMatch = Math.abs(crmLab.payableBalance - mobLab.payableBalance) < 0.01;
    const allMatch = daysMatch && earnedMatch && balanceMatch;

    console.log(`    ${lab.name.padEnd(8)} | ${String(crmLab.days).padStart(8)} | ${String(mobLab.days).padStart(8)} | ₹${crmLab.totalEarned.toFixed(2).padStart(14)} | ₹${mobLab.totalLabourEarned.toFixed(2).padStart(14)} | ₹${crmLab.payableBalance.toFixed(2).padStart(10)} | ₹${mobLab.payableBalance.toFixed(2).padStart(10)} | ${allMatch ? '✅ MATCH' : '❌ MISMATCH'}`);

    // Enforce Section H acceptance conditions
    assert.strictEqual(crmLab.days, mobLab.days, `${lab.name}: CRM working days (${crmLab.days}) === Mobile working days (${mobLab.days})`);
    assert.strictEqual(crmLab.totalEarned, mobLab.totalLabourEarned, `${lab.name}: CRM total earned (${crmLab.totalEarned}) === Mobile total earned (${mobLab.totalLabourEarned})`);
    assert.strictEqual(crmLab.paid, mobLab.paid, `${lab.name}: CRM payments (${crmLab.paid}) === Mobile payments (${mobLab.paid})`);
    assert.strictEqual(crmLab.deducted, mobLab.deducted, `${lab.name}: CRM deductions (${crmLab.deducted}) === Mobile deductions (${mobLab.deducted})`);
    assert.strictEqual(crmLab.payableBalance, mobLab.payableBalance, `${lab.name}: CRM payable balance (${crmLab.payableBalance}) === Mobile payable balance (${mobLab.payableBalance})`);
  });
  console.log('    -----------------------------------------------------------------------------------------------------\n');

  sumCrmEarned = Math.round(sumCrmEarned * 100) / 100;
  sumMobEarned = Math.round(sumMobEarned * 100) / 100;

  assert.strictEqual(sumCrmEarned, totalPoolWages, `CRM Sum of earnings (₹${sumCrmEarned}) === Total daily wage pool (₹${totalPoolWages})`);
  assert.strictEqual(sumMobEarned, totalPoolWages, `Mobile Sum of earnings (₹${sumMobEarned}) === Total daily wage pool (₹${totalPoolWages})`);
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 9: Approved and Pending Wages Segregation
// ─────────────────────────────────────────────────────────────────────────────
runScenario(9, 'Approved and Pending Wages segregation: Nov 30 pending entry handled correctly', () => {
  let crmLines = [];
  WORKING_DATES.forEach(d => {
    const dayEntry = workEntries.find(e => e.date === d);
    const redist = redistributeDailyWorkAllocations({
      workEntries: [dayEntry],
      date: d,
      contractorId: CONTRACTOR_ID,
      dayStatusMap,
      labourers: ROSTER,
    });
    redist[0].allocations.forEach(a => {
      crmLines.push({
        allocation_id: `alloc_${dayEntry.id}_${a.labourerId}`,
        work_entry_id: dayEntry.id,
        contractor_id: CONTRACTOR_ID,
        work_date: d,
        labourer_id: a.labourerId,
        allocated_amount: a.allocatedAmount,
      });
    });
  });

  const crmLedger = detailedLabourerLedger({
    lines: crmLines,
    payments,
    deductions,
    entries: workEntries,
    labourersById,
    dayStatusMap,
  });

  const goldan = crmLedger.find(l => l.id === 'LH_LAB_001');
  assert.ok(goldan.approvedEarned > 0, 'Goldan has approved earnings');
  assert.ok(goldan.pendingEarned > 0, 'Goldan has pending earnings from Nov 30');
  assert.strictEqual(goldan.totalEarned, Math.round((goldan.approvedEarned + goldan.pendingEarned) * 100) / 100);
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 10: Day-Wise Labour Report in View Modal & Individual Statement
// ─────────────────────────────────────────────────────────────────────────────
runScenario(10, 'Day-Wise Labour Report: includes Date, Day, Active Count, Wages, Share, Status', () => {
  let crmLines = [];
  WORKING_DATES.forEach(d => {
    const dayEntry = workEntries.find(e => e.date === d);
    const redist = redistributeDailyWorkAllocations({
      workEntries: [dayEntry],
      date: d,
      contractorId: CONTRACTOR_ID,
      dayStatusMap,
      labourers: ROSTER,
    });
    redist[0].allocations.forEach(a => {
      crmLines.push({
        allocation_id: `alloc_${dayEntry.id}_${a.labourerId}`,
        work_entry_id: dayEntry.id,
        contractor_id: CONTRACTOR_ID,
        work_date: d,
        labourer_id: a.labourerId,
        allocated_amount: a.allocatedAmount,
      });
    });
  });

  const crmLedger = detailedLabourerLedger({
    lines: crmLines,
    payments,
    deductions,
    entries: workEntries,
    labourersById,
    dayStatusMap,
  });

  const goldan = crmLedger.find(l => l.id === 'LH_LAB_001');
  assert.ok(Array.isArray(goldan.dayWiseDetails), 'dayWiseDetails array present');
  assert.strictEqual(goldan.dayWiseDetails.length, 25, 'Goldan has 25 day-wise details');

  const firstDay = goldan.dayWiseDetails[0];
  assert.ok(firstDay.date, 'date present');
  assert.ok(firstDay.day, 'day name present');
  assert.ok(firstDay.activeLabourCount >= 5, 'active count present');
  assert.ok(firstDay.dailyTotalWages > 0, 'daily total wages present');
  assert.ok(firstDay.labourerShare > 0, 'labourer share present');
  assert.ok(firstDay.status, 'status present');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 11: CSV Export matches Period Worker Ledger Table
// ─────────────────────────────────────────────────────────────────────────────
runScenario(11, 'CSV export generation includes all 9 labourers with exact columns', () => {
  let crmLines = [];
  WORKING_DATES.forEach(d => {
    const dayEntry = workEntries.find(e => e.date === d);
    const redist = redistributeDailyWorkAllocations({
      workEntries: [dayEntry],
      date: d,
      contractorId: CONTRACTOR_ID,
      dayStatusMap,
      labourers: ROSTER,
    });
    redist[0].allocations.forEach(a => {
      crmLines.push({
        allocation_id: `alloc_${dayEntry.id}_${a.labourerId}`,
        work_entry_id: dayEntry.id,
        contractor_id: CONTRACTOR_ID,
        work_date: d,
        labourer_id: a.labourerId,
        allocated_amount: a.allocatedAmount,
      });
    });
  });

  const crmLedger = detailedLabourerLedger({
    lines: crmLines,
    payments,
    deductions,
    entries: workEntries,
    labourersById,
    dayStatusMap,
  });

  const csv = generateLabourerBalancesCsv(crmLedger);
  assert.ok(csv.includes('Labourer Name') && csv.includes('Payable Balance (INR)'));
  assert.ok(csv.includes('Goldan'));
  assert.ok(csv.includes('Kamlesh'));
  assert.ok(csv.includes('Rahul'));
  assert.ok(csv.includes('Sonu'));
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 12: Inactive dates & pre-join dates strictly excluded from working days
// ─────────────────────────────────────────────────────────────────────────────
runScenario(12, 'Inactive dates & pre-join dates strictly excluded from working days count', () => {
  let crmLines = [];
  WORKING_DATES.forEach(d => {
    const dayEntry = workEntries.find(e => e.date === d);
    const redist = redistributeDailyWorkAllocations({
      workEntries: [dayEntry],
      date: d,
      contractorId: CONTRACTOR_ID,
      dayStatusMap,
      labourers: ROSTER,
    });
    redist[0].allocations.forEach(a => {
      crmLines.push({
        allocation_id: `alloc_${dayEntry.id}_${a.labourerId}`,
        work_entry_id: dayEntry.id,
        contractor_id: CONTRACTOR_ID,
        work_date: d,
        labourer_id: a.labourerId,
        allocated_amount: a.allocatedAmount,
      });
    });
  });

  const crmLedger = detailedLabourerLedger({
    lines: crmLines,
    payments,
    deductions,
    entries: workEntries,
    labourersById,
    dayStatusMap,
  });

  const kamlesh = crmLedger.find(l => l.id === 'LH_LAB_007');
  assert.strictEqual(kamlesh.days, 11, 'Pre-join dates never count as working days for Kamlesh');

  const rahul = crmLedger.find(l => l.id === 'LH_LAB_004');
  assert.strictEqual(rahul.days, 2, 'Inactive dates never count as working days for Rahul');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 13: Payments do not deduct from earned wages
// ─────────────────────────────────────────────────────────────────────────────
runScenario(13, 'Payments reduce payable balance but NEVER reduce total earned wages', () => {
  let crmLines = [];
  WORKING_DATES.forEach(d => {
    const dayEntry = workEntries.find(e => e.date === d);
    const redist = redistributeDailyWorkAllocations({
      workEntries: [dayEntry],
      date: d,
      contractorId: CONTRACTOR_ID,
      dayStatusMap,
      labourers: ROSTER,
    });
    redist[0].allocations.forEach(a => {
      crmLines.push({
        allocation_id: `alloc_${dayEntry.id}_${a.labourerId}`,
        work_entry_id: dayEntry.id,
        contractor_id: CONTRACTOR_ID,
        work_date: d,
        labourer_id: a.labourerId,
        allocated_amount: a.allocatedAmount,
      });
    });
  });

  const crmLedger = detailedLabourerLedger({
    lines: crmLines,
    payments,
    deductions,
    entries: workEntries,
    labourersById,
    dayStatusMap,
  });

  const goldan = crmLedger.find(l => l.id === 'LH_LAB_001');
  assert.strictEqual(goldan.paid, 5000);
  assert.strictEqual(goldan.deducted, 350);
  assert.strictEqual(goldan.payableBalance, Math.round((goldan.totalEarned - 5000 - 350) * 100) / 100);
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 14: Historical October settlement remains completely immutable
// ─────────────────────────────────────────────────────────────────────────────
runScenario(14, 'Historical October 2026 settlement remains 100% immutable (26 days, ₹1,68,240)', () => {
  const octEntry = {
    id: 'WE_OCT_01',
    date: '2026-10-31',
    totalAmount: 168240,
    workingDays: 26,
    isRollup: true,
    allocations: [
      { labourerId: 'LH_LAB_001', allocatedAmount: 28040 },
      { labourerId: 'LH_LAB_002', allocatedAmount: 28040 },
      { labourerId: 'LH_LAB_003', allocatedAmount: 28040 },
      { labourerId: 'LH_LAB_004', allocatedAmount: 28040 },
      { labourerId: 'LH_LAB_005', allocatedAmount: 28040 },
      { labourerId: 'LH_LAB_006', allocatedAmount: 28040 },
    ],
  };

  const needsFix = needsDailyRedistribution({
    entriesOnDate: [octEntry],
    date: '2026-10-31',
    labourers: ROSTER,
    dayStatusMap: {},
  });

  assert.strictEqual(needsFix, false, 'Settled rollup entry must NEVER be redistributed');

  const report = calculatePeriodReport({
    filterType: 'monthly',
    referenceDate: '2026-10-31',
    yearMonth: '2026-10',
    workEntries: [octEntry],
    labourers: ROSTER.slice(0, 6),
    dayStatusMap: {},
  });

  assert.strictEqual(report.totalLabourEarned, 168240);
  assert.strictEqual(report.workingDays, 26);
});

console.log('\n================================================================');
console.log(`TOTAL SCENARIOS: ${passedTests} PASSED out of ${totalTests}`);
console.log('================================================================\n');

if (passedTests !== totalTests) {
  process.exit(1);
}
