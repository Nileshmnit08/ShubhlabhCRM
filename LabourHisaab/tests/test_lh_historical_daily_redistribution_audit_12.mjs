/**
 * TEST SUITE: LH-HISTORICAL-DAILY-REDISTRIBUTION-AUDIT-12
 * 
 * Complete Historical Daily Wage Distribution Audit & Correction
 * Application: LabourHisaab Mobile + Shubh Labh CRM
 * Scope: November 2026 historical daily allocations (12, 13, 14, 26, 27, 28 Nov and whole month)
 * 
 * Test Scenarios:
 * 1. 14 November Defect: 5 active labourers present, previously divided among 4 -> all 5 receive equal share
 * 2. 12 & 13 November Defects: Recipient-list mismatch -> all active labourers receive equal share
 * 3. 28 November Defect: 7 active labourers present, previously divided among 3 -> all 7 receive equal share
 * 4. 27 November Defect: 7 active labourers present, previously 6 received allocations -> all 7 receive equal share
 * 5. 26 November Defect: 7 active labourers present, previously unequal (Vinay ₹518 vs Kamlesh ₹530) -> all 7 receive equal share
 * 6. New labourer joining mid-month: ₹0 before joinDate, equal share starting on joinDate
 * 7. Historical labourer deactivation & activation on date D: strictly isolated to date D
 * 8. Multiple work entries on one date: all entries distribute across all active labourers, sum equals total daily wages
 * 9. Exact integer paise distribution: 3 labourers sharing ₹1,000, 7 labourers sharing ₹10,000
 * 10. Already-paid labourers: payments do not reduce earned wages, remaining balance = earned - paid - deductions
 * 11. Settled historical dates (October 2026): 26 days, 6 active, ₹1,68,240 wages remain completely immutable
 * 12. Zero active labourers: ₹0 allocated, no divide-by-zero, 100% wages retained as unallocated
 * 13. Durable persistence self-healing: corrupted entries in storage are healed and saved with equal allocations
 * 14. Weekly report reconciliation: sums daily equal allocations independently
 * 15. Monthly report reconciliation: sums daily equal allocations independently across all November dates
 * 16. Accounting invariants: sum of individual earnings = total daily wages; contractor expenses never deduct from labourer
 */

import assert from 'assert';
import {
  calculateDailyMetrics,
  calculateLabourerStatement,
  calculatePeriodReport,
  distributeDayWorkAllocation,
  redistributeDailyWorkAllocations,
  needsDailyRedistribution,
  isLabourerActiveOnDay,
} from '../src/utils/calculations.js';

let passed = 0;
let failed = 0;

function runTest(name, fn) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${name}: ${err.message}`);
    failed++;
  }
}

console.log('\n=== RUNNING LH-HISTORICAL-DAILY-REDISTRIBUTION-AUDIT-12 TEST SUITE ===\n');

// Standard 9-Labourer Roster matching physical device & November fixtures
const NOVEMBER_ROSTER = [
  { id: 'LH_LAB_001', name: 'Goldan', isActive: true, joinDate: '2026-08-01' },
  { id: 'LH_LAB_002', name: 'Sumit', isActive: true, joinDate: '2026-08-05' },
  { id: 'LH_LAB_003', name: 'Aditya', isActive: true, joinDate: '2026-08-10' },
  { id: 'LH_LAB_004', name: 'राहुल', isActive: false, joinDate: '2026-08-12' }, // Deactivated
  { id: 'LH_LAB_005', name: 'Suraj', isActive: true, joinDate: '2026-08-15' },
  { id: 'LH_LAB_006', name: 'Amit', isActive: true, joinDate: '2026-08-20' },
  { id: 'LH_LAB_007', name: 'Kamlesh', isActive: true, joinDate: '2026-09-01' },
  { id: 'LH_LAB_008', name: 'Vinay', isActive: true, joinDate: '2026-09-01' },
  { id: 'LH_LAB_009', name: 'सोनू', isActive: false, joinDate: '2026-08-15' }, // Deactivated
];

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 1: 14 November Defect — 5 active labourers, 4 previous recipients
// ─────────────────────────────────────────────────────────────────────────────
runTest('SCENARIO 1: 14 Nov Defect — 5 active labourers, missing 5th recipient resolved', () => {
  const date = '2026-11-14';
  const fiveLabourers = NOVEMBER_ROSTER.slice(0, 5).map(l => ({ ...l, isActive: true }));
  // Previously saved entry allocated ₹3,000 among only 4 labourers (L1..L4 @ ₹750 each, L5 omitted)
  const defectiveEntry = {
    id: 'WE_NOV_14',
    date,
    totalAmount: 3000,
    participatingLabourerIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_004'],
    allocations: [
      { labourerId: 'LH_LAB_001', allocatedAmount: 750 },
      { labourerId: 'LH_LAB_002', allocatedAmount: 750 },
      { labourerId: 'LH_LAB_003', allocatedAmount: 750 },
      { labourerId: 'LH_LAB_004', allocatedAmount: 750 },
    ],
  };

  // Check detection
  const needsFix = needsDailyRedistribution({
    entriesOnDate: [defectiveEntry],
    date,
    labourers: fiveLabourers,
    dayStatusMap: {},
  });
  assert.strictEqual(needsFix, true, '14 Nov defect must be detected by needsDailyRedistribution');

  // Redistribute
  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: date,
    workEntries: [defectiveEntry],
    labourers: fiveLabourers,
    dayStatusMap: {},
    autoRedistribute: true,
  });

  assert.strictEqual(report.totalLabourers, 5, '14 Nov active count is 5');
  assert.strictEqual(report.totalLabourEarned, 3000, 'Total daily wages is 3000');
  
  // All 5 labourers must receive exactly ₹600 each
  fiveLabourers.forEach(l => {
    const summary = report.individualSummaries.find(s => s.labourerId === l.id);
    assert.ok(summary, `Labourer ${l.name} must have a summary`);
    assert.strictEqual(summary.totalLabourEarned, 600, `${l.name} receives exact equal share of ₹600`);
  });

  const sumEarnings = report.individualSummaries.reduce((sum, s) => sum + s.totalLabourEarned, 0);
  assert.strictEqual(Math.round(sumEarnings * 100) / 100, 3000, 'Sum of individual allocations matches ₹3,000');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 2: 12 & 13 November Defects — Recipient-list mismatch resolved
// ─────────────────────────────────────────────────────────────────────────────
runTest('SCENARIO 2: 12 & 13 Nov Defects — Recipient-list mismatch resolved with equal shares', () => {
  ['2026-11-12', '2026-11-13'].forEach(date => {
    const fiveLabourers = NOVEMBER_ROSTER.slice(0, 5).map(l => ({ ...l, isActive: true }));
    const defectiveEntry = {
      id: `WE_${date}`,
      date,
      totalAmount: 2500,
      participatingLabourerIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003'],
      allocations: [
        { labourerId: 'LH_LAB_001', allocatedAmount: 833.33 },
        { labourerId: 'LH_LAB_002', allocatedAmount: 833.33 },
        { labourerId: 'LH_LAB_003', allocatedAmount: 833.34 },
      ],
    };

    const report = calculatePeriodReport({
      filterType: 'daily',
      referenceDate: date,
      workEntries: [defectiveEntry],
      labourers: fiveLabourers,
      dayStatusMap: {},
      autoRedistribute: true,
    });

    assert.strictEqual(report.totalLabourers, 5, `${date} active count is 5`);
    fiveLabourers.forEach(l => {
      const summary = report.individualSummaries.find(s => s.labourerId === l.id);
      assert.strictEqual(summary.totalLabourEarned, 500, `${l.name} receives equal share ₹500 on ${date}`);
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 3: 28 November Defect — 7 active labourers, only 3 previous recipients
// ─────────────────────────────────────────────────────────────────────────────
runTest('SCENARIO 3: 28 Nov Defect — 7 active labourers, all 4 missing recipients included', () => {
  const date = '2026-11-28';
  // 7 active labourers (Goldan, Sumit, Aditya, Suraj, Amit, Kamlesh, Vinay)
  const activeLabourers = NOVEMBER_ROSTER.filter(l => l.isActive);
  assert.strictEqual(activeLabourers.length, 7, '7 active labourers in roster');

  const defectiveEntry = {
    id: 'WE_NOV_28',
    date,
    totalAmount: 5995.35,
    participatingLabourerIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003'],
    allocations: [
      { labourerId: 'LH_LAB_001', allocatedAmount: 1998.45 },
      { labourerId: 'LH_LAB_002', allocatedAmount: 1998.45 },
      { labourerId: 'LH_LAB_003', allocatedAmount: 1998.45 },
    ],
  };

  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: date,
    workEntries: [defectiveEntry],
    labourers: NOVEMBER_ROSTER,
    dayStatusMap: {},
    autoRedistribute: true,
  });

  assert.strictEqual(report.totalLabourers, 7, '28 Nov active count is 7');
  
  // 5995.35 / 7 = 856.47857...
  // 599535 paise / 7 = 85647 rem 6 paise
  // 1 gets ₹856.47, 6 get ₹856.48
  // Max difference <= 0.01
  const earnings = activeLabourers.map(l => {
    const s = report.individualSummaries.find(x => x.labourerId === l.id);
    return s.totalLabourEarned;
  });

  const minE = Math.min(...earnings);
  const maxE = Math.max(...earnings);
  assert.ok(maxE - minE <= 0.01, `Max difference across 7 labourers is <= ₹0.01 (min=${minE}, max=${maxE})`);

  // Deactivated labourers Rahul and Sonu receive ₹0
  const rahul = report.individualSummaries.find(s => s.labourerId === 'LH_LAB_004');
  const sonu = report.individualSummaries.find(s => s.labourerId === 'LH_LAB_009');
  assert.strictEqual(rahul.totalLabourEarned, 0, 'Inactive Rahul gets ₹0');
  assert.strictEqual(sonu.totalLabourEarned, 0, 'Inactive Sonu gets ₹0');

  const sumTotal = report.individualSummaries.reduce((sum, s) => sum + s.totalLabourEarned, 0);
  assert.strictEqual(Math.round(sumTotal * 100) / 100, 5995.35, 'Sum exactly equals ₹5,995.35');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 4: 27 November Defect — 7 active labourers, only 6 previously allocated
// ─────────────────────────────────────────────────────────────────────────────
runTest('SCENARIO 4: 27 Nov Defect — 7 active labourers, 1 missing recipient restored', () => {
  const date = '2026-11-27';
  const activeLabourers = NOVEMBER_ROSTER.filter(l => l.isActive);

  // 6 allocated ₹600 each, 7th labourer Vinay omitted
  const defectiveEntry = {
    id: 'WE_NOV_27',
    date,
    totalAmount: 3600,
    participatingLabourerIds: activeLabourers.slice(0, 6).map(l => l.id),
    allocations: activeLabourers.slice(0, 6).map(l => ({ labourerId: l.id, allocatedAmount: 600 })),
  };

  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: date,
    workEntries: [defectiveEntry],
    labourers: NOVEMBER_ROSTER,
    dayStatusMap: {},
    autoRedistribute: true,
  });

  assert.strictEqual(report.totalLabourers, 7, '27 Nov active count is 7');

  // 3600 / 7 = 514.2857...
  // 360000 / 7 = 51428 rem 4
  // 3 get 514.28, 4 get 514.29
  activeLabourers.forEach(l => {
    const s = report.individualSummaries.find(x => x.labourerId === l.id);
    assert.ok(s.totalLabourEarned >= 514.28 && s.totalLabourEarned <= 514.29, `${l.name} earns equal share: ₹${s.totalLabourEarned}`);
  });

  const sumTotal = report.individualSummaries.reduce((sum, s) => sum + s.totalLabourEarned, 0);
  assert.strictEqual(Math.round(sumTotal * 100) / 100, 3600, 'Sum equals ₹3,600');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 5: 26 November Defect — 7 active, unequal allocations (Vinay ₹518 vs Kamlesh ₹530)
// ─────────────────────────────────────────────────────────────────────────────
runTest('SCENARIO 5: 26 Nov Defect — Unequal allocations healed to equal shares', () => {
  const date = '2026-11-26';
  const activeLabourers = NOVEMBER_ROSTER.filter(l => l.isActive);
  const totalAmount = 3670;

  // Corrupted allocations where Kamlesh got 530 and Vinay got 518
  const corruptedEntry = {
    id: 'WE_NOV_26',
    date,
    totalAmount,
    participatingLabourerIds: activeLabourers.map(l => l.id),
    allocations: [
      { labourerId: 'LH_LAB_001', allocatedAmount: 524 },
      { labourerId: 'LH_LAB_002', allocatedAmount: 524 },
      { labourerId: 'LH_LAB_003', allocatedAmount: 524 },
      { labourerId: 'LH_LAB_005', allocatedAmount: 525 },
      { labourerId: 'LH_LAB_006', allocatedAmount: 525 },
      { labourerId: 'LH_LAB_007', allocatedAmount: 530 }, // Kamlesh ₹530
      { labourerId: 'LH_LAB_008', allocatedAmount: 518 }, // Vinay ₹518
    ],
  };

  // Detection
  const needsFix = needsDailyRedistribution({
    entriesOnDate: [corruptedEntry],
    date,
    labourers: NOVEMBER_ROSTER,
    dayStatusMap: {},
  });
  assert.strictEqual(needsFix, true, 'Unequal allocations must be detected');

  // Redistribution
  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: date,
    workEntries: [corruptedEntry],
    labourers: NOVEMBER_ROSTER,
    dayStatusMap: {},
    autoRedistribute: true,
  });

  const kamlesh = report.individualSummaries.find(s => s.labourerId === 'LH_LAB_007');
  const vinay = report.individualSummaries.find(s => s.labourerId === 'LH_LAB_008');

  // 3670 / 7 = 524.2857...
  // 367000 / 7 = 52428 rem 4
  // 3 get 524.28, 4 get 524.29
  assert.ok(Math.abs(kamlesh.totalLabourEarned - vinay.totalLabourEarned) <= 0.01, `Kamlesh (${kamlesh.totalLabourEarned}) and Vinay (${vinay.totalLabourEarned}) differ by <= ₹0.01`);
  assert.strictEqual(report.totalLabourEarned, 3670, 'Total daily wages equals ₹3,670');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 6: New Labourer Joining Mid-Month
// ─────────────────────────────────────────────────────────────────────────────
runTest('SCENARIO 6: Mid-month joining labourer protected with ₹0 prior, allocated from joinDate', () => {
  const midMonthRoster = [
    { id: 'L1', name: 'Existing', isActive: true, joinDate: '2026-11-01' },
    { id: 'L_NEW', name: 'New Joiner', isActive: true, joinDate: '2026-11-15' },
  ];

  const workEntries = [
    { id: 'W_PRE', date: '2026-11-10', totalAmount: 2000 },
    { id: 'W_POST', date: '2026-11-15', totalAmount: 2000 },
  ];

  // Prior date: Nov 10
  const reportPre = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-10',
    workEntries,
    labourers: midMonthRoster,
    dayStatusMap: {},
    autoRedistribute: true,
  });
  assert.strictEqual(reportPre.totalLabourers, 1, 'Only 1 active labourer before joinDate');
  const lNewPre = reportPre.individualSummaries.find(s => s.labourerId === 'L_NEW');
  assert.strictEqual(lNewPre.totalLabourEarned, 0, 'New joiner earns ₹0 on Nov 10');

  // Joining date: Nov 15
  const reportPost = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-15',
    workEntries,
    labourers: midMonthRoster,
    dayStatusMap: {},
    autoRedistribute: true,
  });
  assert.strictEqual(reportPost.totalLabourers, 2, '2 active labourers on joinDate');
  const lNewPost = reportPost.individualSummaries.find(s => s.labourerId === 'L_NEW');
  assert.strictEqual(lNewPost.totalLabourEarned, 1000, 'New joiner earns equal share ₹1000 on Nov 15');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 7: Historical Deactivation & Activation
// ─────────────────────────────────────────────────────────────────────────────
runTest('SCENARIO 7: Date-specific deactivation strictly isolates to selected date', () => {
  const threeLabourers = [
    { id: 'L1', name: 'L1', isActive: true, joinDate: '2026-11-01' },
    { id: 'L2', name: 'L2', isActive: true, joinDate: '2026-11-01' },
    { id: 'L3', name: 'L3', isActive: true, joinDate: '2026-11-01' },
  ];

  // Deactivate L3 only on Nov 20
  const dayStatusMap = {
    '2026-11-20_L3': false,
  };

  const workNov20 = [{ id: 'W20', date: '2026-11-20', totalAmount: 3000 }];
  const workNov21 = [{ id: 'W21', date: '2026-11-21', totalAmount: 3000 }];

  // Nov 20: 2 active (L1, L2 share 3000 -> 1500 each, L3 gets 0)
  const rep20 = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-20',
    workEntries: [...workNov20, ...workNov21],
    labourers: threeLabourers,
    dayStatusMap,
    autoRedistribute: true,
  });
  assert.strictEqual(rep20.totalLabourers, 2);
  assert.strictEqual(rep20.individualSummaries.find(s => s.labourerId === 'L3').totalLabourEarned, 0);
  assert.strictEqual(rep20.individualSummaries.find(s => s.labourerId === 'L1').totalLabourEarned, 1500);

  // Nov 21: untouched -> all 3 active (1000 each)
  const rep21 = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-21',
    workEntries: [...workNov20, ...workNov21],
    labourers: threeLabourers,
    dayStatusMap,
    autoRedistribute: true,
  });
  assert.strictEqual(rep21.totalLabourers, 3);
  assert.strictEqual(rep21.individualSummaries.find(s => s.labourerId === 'L3').totalLabourEarned, 1000);
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 8: Multiple Work Entries on One Date
// ─────────────────────────────────────────────────────────────────────────────
runTest('SCENARIO 8: Multiple work entries on same date distribute equally among all active', () => {
  const date = '2026-11-26';
  const activeLabourers = NOVEMBER_ROSTER.filter(l => l.isActive);
  const entries = [
    { id: 'W1', date, totalAmount: 1000 },
    { id: 'W2', date, totalAmount: 2670 },
  ];

  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: date,
    workEntries: entries,
    labourers: NOVEMBER_ROSTER,
    dayStatusMap: {},
    autoRedistribute: true,
  });

  assert.strictEqual(report.totalLabourEarned, 3670);
  const earnings = activeLabourers.map(l => report.individualSummaries.find(s => s.labourerId === l.id).totalLabourEarned);
  const minE = Math.min(...earnings);
  const maxE = Math.max(...earnings);
  assert.ok(maxE - minE <= 0.02, `Difference across two entries is <= 2 paise (max=${maxE}, min=${minE})`);
  const sumE = earnings.reduce((sum, v) => sum + v, 0);
  assert.strictEqual(Math.round(sumE * 100) / 100, 3670);
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 9: Exact Integer Paise Distribution
// ─────────────────────────────────────────────────────────────────────────────
runTest('SCENARIO 9: Exact integer paise remainder distribution for odd divisions', () => {
  // 3 labourers sharing ₹1,000
  const alloc3 = distributeDayWorkAllocation(1000, ['L1', 'L2', 'L3'], ['L1', 'L2', 'L3']);
  assert.strictEqual(alloc3[0].allocatedAmount, 333.33);
  assert.strictEqual(alloc3[1].allocatedAmount, 333.33);
  assert.strictEqual(alloc3[2].allocatedAmount, 333.34);
  const sum3 = alloc3.reduce((s, a) => s + a.allocatedAmount, 0);
  assert.strictEqual(Math.round(sum3 * 100) / 100, 1000);

  // 7 labourers sharing ₹10,000
  const ids7 = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  const alloc7 = distributeDayWorkAllocation(10000, ids7, ids7);
  assert.strictEqual(alloc7.length, 7);
  const sum7 = alloc7.reduce((s, a) => s + a.allocatedAmount, 0);
  assert.strictEqual(Math.round(sum7 * 100) / 100, 10000);
  const amounts = alloc7.map(a => a.allocatedAmount);
  assert.ok(Math.max(...amounts) - Math.min(...amounts) <= 0.01);
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 10: Already-Paid Labourers Consistency
// ─────────────────────────────────────────────────────────────────────────────
runTest('SCENARIO 10: Already-paid labourers preserve earned wages, balance = earned - paid', () => {
  const date = '2026-11-28';
  const labourers = [{ id: 'L1', name: 'L1', isActive: true, joinDate: '2026-11-01' }];
  const workEntries = [{ id: 'W1', date, totalAmount: 2000 }];
  const payments = [{ id: 'P1', date, labourerId: 'L1', amount: 500 }];

  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: date,
    workEntries,
    payments,
    labourers,
    dayStatusMap: {},
    autoRedistribute: true,
  });

  const l1 = report.individualSummaries[0];
  assert.strictEqual(l1.totalLabourEarned, 2000, 'Earned wages unaffected by payment');
  assert.strictEqual(l1.totalAmountPaid, 500, 'Payment recorded correctly');
  assert.strictEqual(l1.remainingBalance, 1500, 'Remaining balance = 2000 - 500 = 1500');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 11: Settled Historical Dates (October 2026) Immutable
// ─────────────────────────────────────────────────────────────────────────────
runTest('SCENARIO 11: Settled October 2026 rollup entry is immutable and never altered', () => {
  const octRoster = NOVEMBER_ROSTER.slice(0, 6).map(l => ({ ...l, isActive: true }));
  const octEntry = {
    id: 'WE_OCT_01',
    date: '2026-10-31',
    totalAmount: 168240,
    workingDays: 26,
    isRollup: true,
    allocations: octRoster.map(l => ({ labourerId: l.id, allocatedAmount: 28040 })),
  };

  const report = calculatePeriodReport({
    filterType: 'monthly',
    referenceDate: '2026-10-31',
    workEntries: [octEntry],
    labourers: octRoster,
    dayStatusMap: {},
    autoRedistribute: true,
  });

  assert.strictEqual(report.totalWorkingDays, 26, '26 working days in October 2026');
  assert.strictEqual(report.totalLabourEarned, 168240, '₹1,68,240 wages in October 2026');
  assert.strictEqual(report.totalLabourers, 6, '6 active labourers in October 2026');
  report.individualSummaries.forEach(s => {
    assert.strictEqual(s.totalLabourEarned, 28040, `${s.labourerName} gets ₹28,040 exact`);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 12: Zero Active Labourers
// ─────────────────────────────────────────────────────────────────────────────
runTest('SCENARIO 12: Zero active labourers -> no division by zero, 100% wages unallocated', () => {
  const date = '2026-11-20';
  const inactiveRoster = NOVEMBER_ROSTER.map(l => ({ ...l, isActive: false }));
  const entry = { id: 'W_ZERO', date, totalAmount: 4500 };

  const metrics = calculateDailyMetrics({
    date,
    workEntries: [entry],
    labourers: inactiveRoster,
    dayStatusMap: {},
  });

  assert.strictEqual(metrics.activeLabourersCount, 0, '0 active labourers');
  assert.strictEqual(metrics.todayLabourEarned, 0, 'Today labour earned is 0');
  assert.strictEqual(metrics.unallocatedAmount, 4500, 'Unallocated wages = 4500');
  assert.strictEqual(metrics.perLabourerAllocation, 0, 'Per labourer allocation is 0');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 13: Durable Persistence Self-Healing
// ─────────────────────────────────────────────────────────────────────────────
runTest('SCENARIO 13: Durable storage auto-healing reconciles corrupted entries', () => {
  const date = '2026-11-28';
  const activeLabourers = NOVEMBER_ROSTER.filter(l => l.isActive);
  const corruptedList = [
    {
      id: 'WE_1',
      date,
      totalAmount: 3500,
      participatingLabourerIds: ['LH_LAB_001', 'LH_LAB_002'], // only 2 out of 7
      allocations: [
        { labourerId: 'LH_LAB_001', allocatedAmount: 1750 },
        { labourerId: 'LH_LAB_002', allocatedAmount: 1750 },
      ],
    },
  ];

  assert.strictEqual(needsDailyRedistribution({
    entriesOnDate: corruptedList,
    date,
    labourers: NOVEMBER_ROSTER,
    dayStatusMap: {},
  }), true, 'Corrupted entry detected');

  const healed = redistributeDailyWorkAllocations({
    workEntries: corruptedList,
    date,
    labourers: NOVEMBER_ROSTER,
    dayStatusMap: {},
  });

  assert.strictEqual(healed.length, 1);
  const healedAllocs = healed[0].allocations;
  assert.strictEqual(healedAllocs.filter(a => a.allocatedAmount > 0).length, 7, 'All 7 active labourers allocated');
  const sumHealed = healedAllocs.reduce((s, a) => s + a.allocatedAmount, 0);
  assert.strictEqual(Math.round(sumHealed * 100) / 100, 3500, 'Healed sum equals 3500');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 14: Weekly Report Reconciliation
// ─────────────────────────────────────────────────────────────────────────────
runTest('SCENARIO 14: Weekly report sums independent daily equal allocations', () => {
  // Day 1: 5 active share 2500 -> 500 each
  // Day 2: 7 active share 3500 -> 500 each
  const activeLabourers = NOVEMBER_ROSTER.filter(l => l.isActive);
  const entries = [
    {
      id: 'W_DAY1',
      date: '2026-11-23',
      totalAmount: 2500,
      allocations: activeLabourers.slice(0, 5).map(l => ({ labourerId: l.id, allocatedAmount: 500 })),
    },
    {
      id: 'W_DAY2',
      date: '2026-11-24',
      totalAmount: 3500,
      allocations: activeLabourers.map(l => ({ labourerId: l.id, allocatedAmount: 500 })),
    },
  ];

  const report = calculatePeriodReport({
    filterType: 'weekly',
    startDate: '2026-11-23',
    endDate: '2026-11-29',
    referenceDate: '2026-11-29',
    workEntries: entries,
    labourers: NOVEMBER_ROSTER,
    dayStatusMap: {},
  });

  assert.strictEqual(report.totalLabourEarned, 6000, 'Total weekly earned is 6000');
  const l1 = report.individualSummaries.find(s => s.labourerId === 'LH_LAB_001');
  assert.strictEqual(l1.totalLabourEarned, 1000, 'L1 earned 500 + 500 = 1000');
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 15: Monthly Report Reconciliation (November 2026 Full Month)
// ─────────────────────────────────────────────────────────────────────────────
runTest('SCENARIO 15: Monthly report reconciles all November 2026 working dates', () => {
  const activeLabourers = NOVEMBER_ROSTER.filter(l => l.isActive);
  const novEntries = [
    { id: 'W_12', date: '2026-11-12', totalAmount: 2100 },
    { id: 'W_13', date: '2026-11-13', totalAmount: 2800 },
    { id: 'W_14', date: '2026-11-14', totalAmount: 3500 },
    { id: 'W_26', date: '2026-11-26', totalAmount: 3670 },
    { id: 'W_27', date: '2026-11-27', totalAmount: 3600 },
    { id: 'W_28', date: '2026-11-28', totalAmount: 5995.35 },
  ];

  const totalExpected = 2100 + 2800 + 3500 + 3670 + 3600 + 5995.35; // 21,665.35

  const report = calculatePeriodReport({
    filterType: 'monthly',
    referenceDate: '2026-11-30',
    workEntries: novEntries,
    labourers: NOVEMBER_ROSTER,
    dayStatusMap: {},
    autoRedistribute: true,
  });

  assert.strictEqual(report.totalLabourEarned, Math.round(totalExpected * 100) / 100, 'Total monthly wages match');
  assert.strictEqual(report.totalWorkingDays, 6, '6 distinct working days');
  assert.strictEqual(report.totalLabourers, 7, '7 unique active labourers in month');

  // Verify sum of individual earnings matches total monthly wages
  const sumEarnings = report.individualSummaries.reduce((sum, s) => sum + s.totalLabourEarned, 0);
  assert.strictEqual(Math.round(sumEarnings * 100) / 100, Math.round(totalExpected * 100) / 100);
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO 16: Accounting Invariants Enforcement
// ─────────────────────────────────────────────────────────────────────────────
runTest('SCENARIO 16: Accounting invariants enforced across daily, ledger, and statements', () => {
  const date = '2026-11-28';
  const activeLabourers = NOVEMBER_ROSTER.filter(l => l.isActive);
  const totalAmount = 5995.35;
  const workEntry = { id: 'W_INV', date, totalAmount };

  // Contractor expense of ₹500
  const expenses = [
    { id: 'EXP_1', date, amount: 500, allocationType: 'contractor_expense' },
  ];

  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: date,
    workEntries: [workEntry],
    serviceExpenses: expenses,
    labourers: NOVEMBER_ROSTER,
    dayStatusMap: {},
    autoRedistribute: true,
  });

  // Invariant A & B: Individual earnings sum to total daily wages
  const totalEarnedSum = report.individualSummaries.reduce((s, x) => s + x.totalLabourEarned, 0);
  assert.strictEqual(Math.round(totalEarnedSum * 100) / 100, totalAmount, 'Invariant: Individual earnings sum to total daily wages');

  // Invariant G: Contractor expense is never deducted from labourers
  assert.strictEqual(report.contractorExpenses, 500, 'Contractor expense recorded as 500');
  assert.strictEqual(report.allocatedDeductions, 0, 'Allocated labourer deductions is 0');
  report.individualSummaries.forEach(s => {
    assert.strictEqual(s.totalAllocatedServiceExpenses, 0, `${s.labourerName} has 0 deduction for contractor expense`);
    assert.strictEqual(s.remainingBalance, s.totalLabourEarned, 'Remaining balance equals total earned when no payments/deductions');
  });
});

console.log(`\n======================================================`);
console.log(`SUMMARY: ${passed} PASSED, ${failed} FAILED`);
console.log(`======================================================\n`);

if (failed > 0) {
  process.exit(1);
} else {
  console.log('🎉 ALL 16 AUDIT SCENARIOS VALIDATED SUCCESSFULLY!');
  process.exit(0);
}
