/**
 * test_lh_report_active_labour_count_fix_10.mjs
 *
 * Micro-Sprint LH-REPORT-LABOUR-COUNT-FIX-10
 * Correct Daily, Weekly and Monthly Active Labour Counts
 *
 * Requirements:
 * TEST 1: Daily report counts only active labourers on selected date (3 active out of 10 registered).
 * TEST 2: Daily report respects joinDate (labourer joining tomorrow has 0 count today).
 * TEST 3: Daily report reflects day-specific deactivation (deactivated on date -> excluded).
 * TEST 4: Daily report reflects day-specific reactivation (reactivated on date -> included).
 * TEST 5: Weekly report counts unique active labourers across the week (not simply last day).
 * TEST 6: Weekly report calculates total labour-days correctly (sum of daily active counts).
 * TEST 7: Monthly report counts unique active labourers across the month.
 * TEST 8: Monthly report calculates total labour-days correctly across working days.
 * TEST 9: Zero-activity period shows 0 totalLabourers and 0 totalLabourDays.
 * TEST 10: Multi-day rollup entries scale labour-days correctly by workingDays.
 * TEST 11: Wage distribution and financial totals remain penny-perfect.
 * TEST 12: Historical October 2026 fixture remains exact (26 days, 6 active, ₹1,68,240 wages).
 */

import assert from 'assert';
import {
  calculatePeriodReport,
  calculateLabourerStatement,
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

console.log('\n=== RUNNING LH-REPORT-LABOUR-COUNT-FIX-10 TEST SUITE ===\n');

// Base fixtures
const baseLabourers = [
  { id: 'L1', name: 'Ramesh', isActive: true, joinDate: '2026-10-01' },
  { id: 'L2', name: 'Suresh', isActive: true, joinDate: '2026-10-01' },
  { id: 'L3', name: 'Mahesh', isActive: true, joinDate: '2026-10-01' },
  { id: 'L4', name: 'Dinesh', isActive: false, joinDate: '2026-10-01' },
  { id: 'L5', name: 'Ganesh', isActive: false, joinDate: '2026-10-01' },
  { id: 'L6', name: 'Mukesh', isActive: false, joinDate: '2026-10-01' },
  { id: 'L7', name: 'Naresh', isActive: false, joinDate: '2026-10-01' },
  { id: 'L8', name: 'Rajesh', isActive: false, joinDate: '2026-10-01' },
  { id: 'L9', name: 'Kamlesh', isActive: false, joinDate: '2026-10-01' },
  { id: 'L10', name: 'Virendra', isActive: false, joinDate: '2026-10-01' },
];

// TEST 1: Daily report on 2026-11-28 with 3 active labourers out of 10 registered
runTest('TEST 1: Daily report counts only active labourers on selected date (3 active out of 10 registered)', () => {
  const workEntries = [
    {
      id: 'WE_1',
      date: '2026-11-28',
      totalAmount: 5995.35,
      participatingLabourerIds: ['L1', 'L2', 'L3'],
      allocations: [
        { labourerId: 'L1', allocatedAmount: 1998.45 },
        { labourerId: 'L2', allocatedAmount: 1998.45 },
        { labourerId: 'L3', allocatedAmount: 1998.45 },
      ],
    },
  ];

  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-28',
    workEntries,
    labourers: baseLabourers,
    dayStatusMap: {},
  });

  assert.strictEqual(report.totalLabourers, 3, `Expected 3 active labourers, got ${report.totalLabourers}`);
  assert.strictEqual(report.individualSummaries.length, 10, 'All 10 registered labourers in summary');
  assert.strictEqual(report.labourersWorked, 3, '3 labourers worked');
  assert.strictEqual(report.totalLabourEarned, 5995.35, 'Total wages ₹5995.35');
});

// TEST 2: Daily report respects joinDate (labourer joining tomorrow has 0 count today)
runTest('TEST 2: Daily report respects joinDate (future joining labourer excluded)', () => {
  const labourersWithNewJoiner = [
    ...baseLabourers.slice(0, 3), // L1, L2, L3 active
    { id: 'L11', name: 'Newbie', isActive: true, joinDate: '2026-11-29' }, // Joins tomorrow
  ];

  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-28',
    workEntries: [],
    labourers: labourersWithNewJoiner,
    dayStatusMap: {},
  });

  // On 2026-11-28, L11 should NOT be active because joinDate is 2026-11-29
  assert.strictEqual(report.totalLabourers, 3, `Expected 3 active labourers on 28th, got ${report.totalLabourers}`);

  // On 2026-11-29, L11 should be active
  const reportTomorrow = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-29',
    workEntries: [],
    labourers: labourersWithNewJoiner,
    dayStatusMap: {},
  });
  assert.strictEqual(reportTomorrow.totalLabourers, 4, `Expected 4 active labourers on 29th, got ${reportTomorrow.totalLabourers}`);
});

// TEST 3: Daily report reflects day-specific deactivation
runTest('TEST 3: Daily report reflects day-specific deactivation (deactivated on date -> excluded)', () => {
  // Deactivate L3 on 2026-11-28
  const dayStatusMap = {
    '2026-11-28_L3': false,
  };

  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-28',
    workEntries: [],
    labourers: baseLabourers,
    dayStatusMap,
  });

  // L1, L2 active, L3 deactivated for today
  assert.strictEqual(report.totalLabourers, 2, `Expected 2 active labourers, got ${report.totalLabourers}`);
});

// TEST 4: Daily report reflects day-specific reactivation
runTest('TEST 4: Daily report reflects day-specific reactivation (reactivated on date -> included)', () => {
  // Reactivate L4 on 2026-11-28
  const dayStatusMap = {
    '2026-11-28_L4': true,
  };

  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-28',
    workEntries: [],
    labourers: baseLabourers,
    dayStatusMap,
  });

  // L1, L2, L3 active + L4 reactivated today = 4
  assert.strictEqual(report.totalLabourers, 4, `Expected 4 active labourers, got ${report.totalLabourers}`);
});

// TEST 5: Weekly report counts unique active labourers across the week (not simply last day)
runTest('TEST 5: Weekly report counts unique active labourers across the week (not simply last day)', () => {
  // Week: 2026-11-23 to 2026-11-29
  // Mon (23rd): L1, L2 active (2)
  // Tue (24th): L1, L3 active (2) - L2 deactivated for day
  // Wed (25th): L4 reactivated, L1 deactivated -> L3, L4 active (2)
  // Overall distinct labourers active during week: L1, L2, L3, L4 = 4 unique labourers
  const workEntries = [
    { id: 'W1', date: '2026-11-23', totalAmount: 1000 },
    { id: 'W2', date: '2026-11-24', totalAmount: 1000 },
    { id: 'W3', date: '2026-11-25', totalAmount: 1000 },
  ];

  const dayStatusMap = {
    '2026-11-23_L3': false, // only L1, L2
    '2026-11-24_L2': false, // only L1, L3
    '2026-11-25_L1': false,
    '2026-11-25_L2': false,
    '2026-11-25_L4': true,  // L3, L4 active
  };

  const report = calculatePeriodReport({
    filterType: 'weekly',
    startDate: '2026-11-23',
    endDate: '2026-11-29',
    referenceDate: '2026-11-29',
    workEntries,
    labourers: baseLabourers,
    dayStatusMap,
  });

  // Union of active on working days: {L1, L2} U {L1, L3} U {L3, L4} = {L1, L2, L3, L4} => 4
  assert.strictEqual(report.totalLabourers, 4, `Expected 4 unique labourers in week, got ${report.totalLabourers}`);
});

// TEST 6: Weekly report calculates total labour-days correctly (sum of daily active counts)
runTest('TEST 6: Weekly report calculates total labour-days correctly (sum of daily active counts)', () => {
  // Using same scenario as TEST 5:
  // Mon: 2 active (L1, L2)
  // Tue: 2 active (L1, L3)
  // Wed: 2 active (L3, L4)
  // Total labour-days = 2 + 2 + 2 = 6
  const workEntries = [
    { id: 'W1', date: '2026-11-23', totalAmount: 1000 },
    { id: 'W2', date: '2026-11-24', totalAmount: 1000 },
    { id: 'W3', date: '2026-11-25', totalAmount: 1000 },
  ];

  const dayStatusMap = {
    '2026-11-23_L3': false,
    '2026-11-24_L2': false,
    '2026-11-25_L1': false,
    '2026-11-25_L2': false,
    '2026-11-25_L4': true,
  };

  const report = calculatePeriodReport({
    filterType: 'weekly',
    startDate: '2026-11-23',
    endDate: '2026-11-29',
    referenceDate: '2026-11-29',
    workEntries,
    labourers: baseLabourers,
    dayStatusMap,
  });

  assert.strictEqual(report.totalLabourDays, 6, `Expected 6 labour-days, got ${report.totalLabourDays}`);
  assert.strictEqual(report.workingDays, 3, '3 working days');
});

// TEST 7: Monthly report counts unique active labourers across the month
runTest('TEST 7: Monthly report counts unique active labourers across the month', () => {
  // Month: 2026-11
  // 5 working days with different subsets of labourers
  const workEntries = [
    { id: 'WM1', date: '2026-11-01', totalAmount: 2000 },
    { id: 'WM2', date: '2026-11-02', totalAmount: 2000 },
    { id: 'WM3', date: '2026-11-03', totalAmount: 2000 },
  ];

  // L1, L2, L3 are base active
  // On 2026-11-02, L4 is reactivated
  // On 2026-11-03, L5 is reactivated
  const dayStatusMap = {
    '2026-11-02_L4': true,
    '2026-11-03_L5': true,
  };

  const report = calculatePeriodReport({
    filterType: 'monthly',
    referenceDate: '2026-11-15',
    workEntries,
    labourers: baseLabourers,
    dayStatusMap,
  });

  // Unique labourers active: L1, L2, L3 on Nov 1; L1, L2, L3, L4 on Nov 2; L1, L2, L3, L5 on Nov 3
  // Union = {L1, L2, L3, L4, L5} => 5
  assert.strictEqual(report.totalLabourers, 5, `Expected 5 unique active labourers in month, got ${report.totalLabourers}`);
});

// TEST 8: Monthly report calculates total labour-days correctly across working days
runTest('TEST 8: Monthly report calculates total labour-days correctly across working days', () => {
  // Nov 1: 3 active (L1, L2, L3)
  // Nov 2: 4 active (L1, L2, L3, L4)
  // Nov 3: 4 active (L1, L2, L3, L5)
  // Total labour-days = 3 + 4 + 4 = 11
  const workEntries = [
    { id: 'WM1', date: '2026-11-01', totalAmount: 2000 },
    { id: 'WM2', date: '2026-11-02', totalAmount: 2000 },
    { id: 'WM3', date: '2026-11-03', totalAmount: 2000 },
  ];

  const dayStatusMap = {
    '2026-11-02_L4': true,
    '2026-11-03_L5': true,
  };

  const report = calculatePeriodReport({
    filterType: 'monthly',
    referenceDate: '2026-11-15',
    workEntries,
    labourers: baseLabourers,
    dayStatusMap,
  });

  assert.strictEqual(report.totalLabourDays, 11, `Expected 11 labour-days, got ${report.totalLabourDays}`);
  assert.strictEqual(report.workingDays, 3, '3 working days');
});

// TEST 9: Zero-activity period shows 0 totalLabourers and 0 totalLabourDays
runTest('TEST 9: Zero-activity period shows 0 totalLabourers and 0 totalLabourDays', () => {
  const report = calculatePeriodReport({
    filterType: 'monthly',
    referenceDate: '2026-12-01',
    workEntries: [],
    labourers: baseLabourers,
    dayStatusMap: {},
  });

  assert.strictEqual(report.totalLabourers, 0, 'Zero-activity monthly report must have 0 totalLabourers');
  assert.strictEqual(report.totalLabourDays, 0, 'Zero-activity monthly report must have 0 totalLabourDays');
  assert.strictEqual(report.workingDays, 0, 'Zero-activity monthly report must have 0 workingDays');
});

// TEST 10: Multi-day rollup entries scale labour-days correctly by workingDays
runTest('TEST 10: Multi-day rollup entries scale labour-days correctly by workingDays', () => {
  // A rollup entry covering 10 working days with 6 active labourers
  const rollupLabourers = [
    { id: 'R1', name: 'R1', isActive: true },
    { id: 'R2', name: 'R2', isActive: true },
    { id: 'R3', name: 'R3', isActive: true },
    { id: 'R4', name: 'R4', isActive: true },
    { id: 'R5', name: 'R5', isActive: true },
    { id: 'R6', name: 'R6', isActive: true },
    { id: 'R7', name: 'R7', isActive: false },
  ];

  const workEntries = [
    {
      id: 'WE_ROLLUP_1',
      date: '2026-10-31',
      isRollup: true,
      workingDays: 10,
      totalAmount: 50000,
    },
  ];

  const report = calculatePeriodReport({
    filterType: 'monthly',
    referenceDate: '2026-10-31',
    workEntries,
    labourers: rollupLabourers,
    dayStatusMap: {},
  });

  assert.strictEqual(report.workingDays, 10, '10 working days from rollup');
  assert.strictEqual(report.totalLabourers, 6, '6 active labourers');
  // 6 active labourers * 10 working days = 60 labour-days
  assert.strictEqual(report.totalLabourDays, 60, `Expected 60 labour-days, got ${report.totalLabourDays}`);
});

// TEST 11: Wage distribution and financial totals remain penny-perfect
runTest('TEST 11: Wage distribution and financial totals remain penny-perfect', () => {
  const workEntries = [
    {
      id: 'W_DIV',
      date: '2026-11-28',
      totalAmount: 1000,
      participatingLabourerIds: ['L1', 'L2', 'L3'],
      allocations: [
        { labourerId: 'L1', allocatedAmount: 333.34 },
        { labourerId: 'L2', allocatedAmount: 333.33 },
        { labourerId: 'L3', allocatedAmount: 333.33 },
      ],
    },
  ];

  const payments = [
    { id: 'P1', date: '2026-11-28', labourerId: 'L1', amount: 300 },
  ];

  const serviceExpenses = [
    { id: 'E1', date: '2026-11-28', amount: 30, allocationType: 'contractor_expense' },
  ];

  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-28',
    workEntries,
    payments,
    serviceExpenses,
    labourers: baseLabourers,
    dayStatusMap: {},
  });

  assert.strictEqual(report.totalLabourEarned, 1000, 'Total earned is ₹1000');
  assert.strictEqual(report.totalPaymentsMade, 300, 'Total payments is ₹300');
  assert.strictEqual(report.contractorExpenses, 30, 'Contractor expense is ₹30');
  assert.strictEqual(report.allocatedDeductions, 0, 'Allocated deduction is ₹0');
  assert.strictEqual(report.totalRemainingBalance, 700, 'Remaining balance is ₹700 (1000 - 300)');
  assert.strictEqual(report.totalLabourers, 3, '3 active labourers');
});

// TEST 12: Historical October 2026 fixture remains exact (26 days, 6 active, ₹1,68,240 wages)
runTest('TEST 12: Historical October 2026 fixture remains exact (26 days, 6 active, ₹1,68,240 wages)', () => {
  const octLabourers = [
    { id: 'LAB_01', name: 'रामेश्वर यादव', isActive: true, joinDate: '2026-10-01' },
    { id: 'LAB_02', name: 'सुरेश कुमार', isActive: true, joinDate: '2026-10-01' },
    { id: 'LAB_03', name: 'दिनेश पाल', isActive: true, joinDate: '2026-10-01' },
    { id: 'LAB_04', name: 'महेश वर्मा', isActive: true, joinDate: '2026-10-01' },
    { id: 'LAB_05', name: 'कमलेश साहू', isActive: true, joinDate: '2026-10-01' },
    { id: 'LAB_06', name: 'सुनील यादव', isActive: true, joinDate: '2026-10-01' },
    { id: 'LAB_07', name: 'पप्पू कुमार', isActive: false, joinDate: '2026-10-01' },
    { id: 'LAB_08', name: 'राकेश वर्मा', isActive: false, joinDate: '2026-10-01' },
    { id: 'LAB_09', name: 'विनोद पासवान', isActive: false, joinDate: '2026-10-01' },
    { id: 'LAB_10', name: 'राजेंद्र सिंह', isActive: false, joinDate: '2026-10-01' },
  ];

  const octWorkEntries = [
    {
      id: 'WE_OCT_01',
      date: '2026-10-31',
      isRollup: true,
      workingDays: 26,
      totalAmount: 168240,
      totalWeightKg: 42060,
      totalBags: 841,
      totalBatches: 21,
    },
  ];

  const octPayments = [
    { id: 'PAY_OCT_01', date: '2026-10-31', amount: 152000 },
  ];

  const octExpenses = [
    { id: 'EXP_OCT_01', date: '2026-10-31', amount: 16180, allocationType: 'split_all' },
    { id: 'EXP_OCT_02', date: '2026-10-31', amount: 2420, allocationType: 'contractor_expense' },
  ];

  const report = calculatePeriodReport({
    filterType: 'monthly',
    referenceDate: '2026-10-31',
    workEntries: octWorkEntries,
    payments: octPayments,
    serviceExpenses: octExpenses,
    labourers: octLabourers,
    dayStatusMap: {},
  });

  assert.strictEqual(report.workingDays, 26, '26 working days');
  assert.strictEqual(report.totalLabourEarned, 168240, 'Total wages ₹1,68,240');
  assert.strictEqual(report.totalPaymentsMade, 152000, 'Total payments ₹1,52,000');
  assert.strictEqual(report.allocatedDeductions, 16180, 'Deductions ₹16,180');
  assert.strictEqual(report.contractorExpenses, 2420, 'Contractor expenses ₹2,420');
  assert.strictEqual(report.totalRemainingBalance, 60, 'Outstanding ₹60 (168240 - 152000 - 16180)');
  assert.strictEqual(report.totalLabourers, 6, '6 active labourers');
  // 6 active labourers * 26 working days = 156 labour-days
  assert.strictEqual(report.totalLabourDays, 156, '156 total labour-days');
});

console.log(`\n=== RESULTS: ${passed} PASSED, ${failed} FAILED ===\n`);
if (failed > 0) {
  process.exit(1);
}
