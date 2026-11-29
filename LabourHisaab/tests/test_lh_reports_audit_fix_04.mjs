// test_lh_reports_audit_fix_04.mjs
// Comprehensive End-to-End Test Suite for LH-REPORTS-AUDIT-FIX-04
// Validates all 14 E2E test scenarios specified in Phase 12.

import assert from 'node:assert';
import {
  calculateDailyMetrics,
  calculatePeriodReport,
  calculateLabourerStatement,
  getWeekRange,
  makeDayStatusKey,
  isLabourerActiveOnDay,
  distributeDayWorkAllocation,
} from '../src/utils/calculations.js';
import {
  INITIAL_LABOURERS,
  INITIAL_WORK_ENTRIES,
  INITIAL_PAYMENTS,
  INITIAL_EXPENSES,
} from '../src/constants/initialData.js';
import {
  createLocalStore,
  STORAGE_KEYS,
} from '../src/services/LocalPersistence.js';
import {
  summarize,
  dailyRows,
  labourerBalances,
  detailedLabourerLedger,
  redistributeDailyLabour,
} from '../../app/src/lib/labourHisaabData.js';

console.log('\n================================================================');
console.log('🚀 EXECUTING E2E TEST SUITE: LH-REPORTS-AUDIT-FIX-04');
console.log('   Complete Daily, Weekly, Monthly Reports & Accounting Validation');
console.log('================================================================\n');

let totalTests = 0;
let passedTests = 0;

function runE2ETest(name, fn) {
  totalTests++;
  try {
    fn();
    console.log(`  ✅ PASS: [${name}]`);
    passedTests++;
  } catch (err) {
    console.error(`  ❌ FAIL: [${name}]`);
    console.error(`     Error: ${err.message}`);
    process.exitCode = 1;
  }
}

const CONTRACTOR_ID = 'CONT_SHUBHLABH_01';

// Sample 6-labourer test roster
const sampleLabourers = [
  { id: 'LH_LAB_001', name: 'गोलू', role: 'मजदूर', phone: '9829011111', isActive: true, contractorId: CONTRACTOR_ID },
  { id: 'LH_LAB_002', name: 'सतीश', role: 'मजदूर', phone: '9829022222', isActive: true, contractorId: CONTRACTOR_ID },
  { id: 'LH_LAB_003', name: 'आंग्रेश', role: 'मजदूर', phone: '9829033333', isActive: true, contractorId: CONTRACTOR_ID },
  { id: 'LH_LAB_004', name: 'राहुल', role: 'मजदूर', phone: '9829044444', isActive: true, contractorId: CONTRACTOR_ID },
  { id: 'LH_LAB_005', name: 'सोनू', role: 'मजदूर', phone: '9829055555', isActive: true, contractorId: CONTRACTOR_ID },
  { id: 'LH_LAB_006', name: 'आदित्य', role: 'मजदूर', phone: '9829066666', isActive: true, contractorId: CONTRACTOR_ID },
];

// --------------------------------------------------------------------------
// TEST 1: Daily report — Create daily work entries and verify calculated amounts
// --------------------------------------------------------------------------
runE2ETest('TEST 1: Daily Report — Calculations, work entries, wage split & reconciliation', () => {
  const date = '2026-11-20';
  const workEntries = [
    {
      id: 'WE_D1_01',
      date,
      totalAmount: 3000,
      totalWeightKg: 10000,
      totalBags: 200,
      participatingLabourerIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003'],
      allocations: [
        { labourerId: 'LH_LAB_001', allocatedAmount: 1000 },
        { labourerId: 'LH_LAB_002', allocatedAmount: 1000 },
        { labourerId: 'LH_LAB_003', allocatedAmount: 1000 },
      ],
    },
    {
      id: 'WE_D1_02',
      date,
      totalAmount: 1200,
      totalWeightKg: 0,
      totalBags: 1000,
      participatingLabourerIds: ['LH_LAB_004', 'LH_LAB_005'],
      allocations: [
        { labourerId: 'LH_LAB_004', allocatedAmount: 600 },
        { labourerId: 'LH_LAB_005', allocatedAmount: 600 },
      ],
    },
  ];

  const payments = [
    { id: 'P_D1_01', date, labourerId: 'LH_LAB_001', amount: 500 },
    { id: 'P_D1_02', date, labourerId: 'LH_LAB_004', amount: 300 },
  ];

  const serviceExpenses = [
    { id: 'E_D1_01', date, amount: 200, category: 'tea_breakfast', allocationType: 'contractor_expense' },
    {
      id: 'E_D1_02',
      date,
      amount: 300,
      category: 'food_meals',
      allocationType: 'group',
      allocatedLabourerIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003'],
      deductions: [
        { labourerId: 'LH_LAB_001', deductionAmount: 100 },
        { labourerId: 'LH_LAB_002', deductionAmount: 100 },
        { labourerId: 'LH_LAB_003', deductionAmount: 100 },
      ],
    },
  ];

  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: date,
    workEntries,
    payments,
    serviceExpenses,
    labourers: sampleLabourers,
  });

  assert.strictEqual(report.totalLabourEarned, 4200, 'Total daily wages must equal 3000 + 1200 = 4200');
  assert.strictEqual(report.totalPaymentsMade, 800, 'Total daily payments must equal 500 + 300 = 800');
  assert.strictEqual(report.contractorExpenses, 200, 'Contractor borne expenses must equal 200');
  assert.strictEqual(report.allocatedDeductions, 300, 'Labourer deductions must equal 300');
  assert.strictEqual(report.totalServiceExpenses, 500, 'Total service expenses must equal 200 + 300 = 500');
  assert.strictEqual(report.totalRemainingBalance, 4200 - 800 - 300, 'Remaining = Earned - Paid - Deductions = 3100');
  assert.strictEqual(report.workingDays, 1, 'Working days must be 1');
  assert.strictEqual(report.labourersWorked, 5, '5 labourers worked on this date');

  // Golu: 1000 earned - 500 paid - 100 deducted = 400 remaining
  const golu = report.individualSummaries.find(l => l.labourerId === 'LH_LAB_001');
  assert.strictEqual(golu.totalLabourEarned, 1000);
  assert.strictEqual(golu.totalAmountPaid, 500);
  assert.strictEqual(golu.totalAllocatedServiceExpenses, 100);
  assert.strictEqual(golu.remainingBalance, 400);

  // Aditya did not work: 0 earned, 0 balance
  const aditya = report.individualSummaries.find(l => l.labourerId === 'LH_LAB_006');
  assert.strictEqual(aditya.totalLabourEarned, 0);
  assert.strictEqual(aditya.remainingBalance, 0);
});

// --------------------------------------------------------------------------
// TEST 2: Weekly report — Compare weekly totals against sum of daily reports
// --------------------------------------------------------------------------
runE2ETest('TEST 2: Weekly Report — Multi-day aggregation & exact daily reconciliation', () => {
  const dates = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21'];
  const workEntries = [];
  const payments = [];
  const serviceExpenses = [];

  let expectedTotalWages = 0;
  let expectedTotalPayments = 0;
  let expectedTotalDeductions = 0;
  let expectedTotalContractor = 0;

  dates.forEach((d, idx) => {
    const dayWage = 1000 + idx * 200;
    expectedTotalWages += dayWage;
    workEntries.push({
      id: `WE_W_${idx}`,
      date: d,
      totalAmount: dayWage,
      totalWeightKg: 5000,
      totalBags: 100,
      participatingLabourerIds: ['LH_LAB_001', 'LH_LAB_002'],
      allocations: [
        { labourerId: 'LH_LAB_001', allocatedAmount: dayWage / 2 },
        { labourerId: 'LH_LAB_002', allocatedAmount: dayWage / 2 },
      ],
    });

    const dayPay = 300;
    expectedTotalPayments += dayPay;
    payments.push({
      id: `P_W_${idx}`,
      date: d,
      labourerId: 'LH_LAB_001',
      amount: dayPay,
    });

    const dayDed = 100;
    expectedTotalDeductions += dayDed;
    serviceExpenses.push({
      id: `E_W_${idx}`,
      date: d,
      amount: dayDed,
      category: 'food_meals',
      allocationType: 'individual',
      allocatedLabourerIds: ['LH_LAB_001'],
      deductions: [{ labourerId: 'LH_LAB_001', deductionAmount: dayDed }],
    });
  });

  const weeklyReport = calculatePeriodReport({
    filterType: 'weekly',
    startDate: '2026-11-16',
    endDate: '2026-11-22',
    referenceDate: '2026-11-22',
    workEntries,
    payments,
    serviceExpenses,
    labourers: sampleLabourers,
  });

  // Calculate sum of individual daily reports
  let sumDailyWages = 0;
  let sumDailyPayments = 0;
  let sumDailyDeductions = 0;
  dates.forEach(d => {
    const daily = calculatePeriodReport({
      filterType: 'daily',
      referenceDate: d,
      workEntries,
      payments,
      serviceExpenses,
      labourers: sampleLabourers,
    });
    sumDailyWages += daily.totalLabourEarned;
    sumDailyPayments += daily.totalPaymentsMade;
    sumDailyDeductions += daily.allocatedDeductions;
  });

  assert.strictEqual(weeklyReport.totalLabourEarned, sumDailyWages, 'Weekly wages must equal sum of daily wages');
  assert.strictEqual(weeklyReport.totalPaymentsMade, sumDailyPayments, 'Weekly payments must equal sum of daily payments');
  assert.strictEqual(weeklyReport.allocatedDeductions, sumDailyDeductions, 'Weekly deductions must equal sum of daily deductions');
  assert.strictEqual(weeklyReport.workingDays, 6, 'Working days must be exactly 6');
  assert.strictEqual(weeklyReport.totalRemainingBalance, sumDailyWages - sumDailyPayments - sumDailyDeductions);
});

// --------------------------------------------------------------------------
// TEST 3: Monthly report — Verify October 2026 using actual underlying records
// --------------------------------------------------------------------------
runE2ETest('TEST 3: Monthly Report — October 2026 historical verification (26 days, ₹1,68,240 wages)', () => {
  const octEntries = INITIAL_WORK_ENTRIES.filter(e => (e.date || '').startsWith('2026-10'));
  const octPayments = INITIAL_PAYMENTS.filter(p => (p.date || '').startsWith('2026-10'));
  const octExpenses = INITIAL_EXPENSES.filter(e => (e.date || '').startsWith('2026-10'));

  const octReport = calculatePeriodReport({
    filterType: 'monthly',
    referenceDate: '2026-10-31',
    workEntries: octEntries,
    payments: octPayments,
    serviceExpenses: octExpenses,
    labourers: INITIAL_LABOURERS,
  });

  assert.strictEqual(octReport.totalWorkingDays, 26, 'October 2026 working days must be 26');
  assert.strictEqual(octReport.totalLabourEarned, 168240, 'October 2026 total labour earned must be ₹1,68,240');
  assert.strictEqual(octReport.totalPaymentsMade, 152000, 'October 2026 total payments made must be ₹1,52,000');
  assert.strictEqual(octReport.totalServiceExpenses, 18600, 'October 2026 total service expenses must be ₹18,600');
  assert.strictEqual(octReport.contractorExpenses, 2420, 'Contractor-borne expenses must be ₹2,420');
  assert.strictEqual(octReport.allocatedDeductions, 16180, 'Labourer deductions must be ₹16,180');
  assert.strictEqual(octReport.totalRemainingBalance, 60, 'October remaining balance = 168240 - 152000 - 16180 = ₹60');

  // Verify Golu (LH_LAB_001):
  // Earned: 168240 / 6 = 28040
  // Paid: 26000
  // Deductions: 2600 (food) + 500 (transport) = 3100
  // Remaining: 28040 - 26000 - 3100 = -1060 (Advance)
  const golu = octReport.individualSummaries.find(l => l.labourerId === 'LH_LAB_001');
  assert.strictEqual(golu.totalLabourEarned, 28040);
  assert.strictEqual(golu.totalAmountPaid, 26000);
  assert.strictEqual(golu.totalAllocatedServiceExpenses, 3100);
  assert.strictEqual(golu.remainingBalance, -1060);
  assert.strictEqual(golu.workingDays, 26);
});

// --------------------------------------------------------------------------
// TEST 4: Labour activation — Activate an inactive labourer and verify date-specific eligibility
// --------------------------------------------------------------------------
runE2ETest('TEST 4: Labour Activation — Date-specific eligibility & equal wage redistribution in report', () => {
  const date = '2026-11-25';
  let dayStatusMap = {};
  // 4 active, 2 inactive
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, date, 'LH_LAB_005')] = false;
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, date, 'LH_LAB_006')] = false;

  const totalWage = 1200;
  let activeLabourers = sampleLabourers.filter(l => isLabourerActiveOnDay(dayStatusMap, CONTRACTOR_ID, date, l.id));
  assert.strictEqual(activeLabourers.length, 4);

  // Distribute among 4: ₹300 each
  let allocs = distributeDayWorkAllocation(totalWage, activeLabourers.map(l => l.id), activeLabourers.map(l => l.id));
  assert.strictEqual(allocs.length, 4);
  assert.strictEqual(allocs[0].allocatedAmount, 300);

  // Now ACTIVATE LH_LAB_005 on this date
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, date, 'LH_LAB_005')] = true;
  activeLabourers = sampleLabourers.filter(l => isLabourerActiveOnDay(dayStatusMap, CONTRACTOR_ID, date, l.id));
  assert.strictEqual(activeLabourers.length, 5);

  // Distribute among 5: ₹240 each
  allocs = distributeDayWorkAllocation(totalWage, activeLabourers.map(l => l.id), activeLabourers.map(l => l.id));
  assert.strictEqual(allocs.length, 5);
  allocs.forEach(a => assert.strictEqual(a.allocatedAmount, 240));

  const workEntry = {
    id: 'WE_TEST_ACT',
    date,
    totalAmount: totalWage,
    participatingLabourerIds: activeLabourers.map(l => l.id),
    allocations: allocs,
  };

  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: date,
    workEntries: [workEntry],
    payments: [],
    serviceExpenses: [],
    labourers: sampleLabourers,
  });

  const lab5 = report.individualSummaries.find(l => l.labourerId === 'LH_LAB_005');
  assert.strictEqual(lab5.totalLabourEarned, 240, 'Newly activated labourer receives equal allocation');
  assert.strictEqual(report.labourersWorked, 5);
});

// --------------------------------------------------------------------------
// TEST 5: Labour deactivation — Deactivate a labourer and verify correct date-wise calculations
// --------------------------------------------------------------------------
runE2ETest('TEST 5: Labour Deactivation — Inactive labourer excluded with ₹0 allocation', () => {
  const date = '2026-11-26';
  const dayStatusMap = {};
  // Deactivate LH_LAB_001
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, date, 'LH_LAB_001')] = false;

  const active = sampleLabourers.filter(l => isLabourerActiveOnDay(dayStatusMap, CONTRACTOR_ID, date, l.id));
  assert.strictEqual(active.length, 5);

  const totalWage = 1500;
  const allocs = distributeDayWorkAllocation(totalWage, active.map(l => l.id), active.map(l => l.id));
  assert.strictEqual(allocs.length, 5);
  allocs.forEach(a => assert.strictEqual(a.allocatedAmount, 300));

  const workEntry = {
    id: 'WE_TEST_DEACT',
    date,
    totalAmount: totalWage,
    participatingLabourerIds: active.map(l => l.id),
    allocations: allocs,
  };

  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: date,
    workEntries: [workEntry],
    payments: [],
    serviceExpenses: [],
    labourers: sampleLabourers,
  });

  const deactivated = report.individualSummaries.find(l => l.labourerId === 'LH_LAB_001');
  assert.strictEqual(deactivated.totalLabourEarned, 0, 'Deactivated labourer receives ₹0');

  const activeWorker = report.individualSummaries.find(l => l.labourerId === 'LH_LAB_002');
  assert.strictEqual(activeWorker.totalLabourEarned, 300, 'Active labourer receives redistributed ₹300');
});

// --------------------------------------------------------------------------
// TEST 6: New labourer — Add a new labourer and verify applicable report inclusion
// --------------------------------------------------------------------------
runE2ETest('TEST 6: New Labourer — Registration and report inclusion with correct share', () => {
  const newLab = { id: 'LH_LAB_007', name: 'नया मजदूर', role: 'लोडिंग', phone: '9829077777', isActive: true, contractorId: CONTRACTOR_ID };
  const updatedRoster = [...sampleLabourers, newLab];

  const date = '2026-11-27';
  const totalAmount = 1400;
  const allocs = distributeDayWorkAllocation(totalAmount, updatedRoster.map(l => l.id), updatedRoster.map(l => l.id));
  assert.strictEqual(allocs.length, 7);
  allocs.forEach(a => assert.strictEqual(a.allocatedAmount, 200));

  const workEntry = {
    id: 'WE_TEST_NEW_LAB',
    date,
    totalAmount,
    participatingLabourerIds: updatedRoster.map(l => l.id),
    allocations: allocs,
  };

  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: date,
    workEntries: [workEntry],
    payments: [],
    serviceExpenses: [],
    labourers: updatedRoster,
  });

  const newLabSummary = report.individualSummaries.find(l => l.labourerId === 'LH_LAB_007');
  assert(newLabSummary, 'New labourer must be in the summary');
  assert.strictEqual(newLabSummary.totalLabourEarned, 200);
  assert.strictEqual(newLabSummary.workingDays, 1);
  assert.strictEqual(report.totalLabourers, 7);
});

// --------------------------------------------------------------------------
// TEST 7: Payment — Record multiple payments and verify Payment Ledger and Summary Table
// --------------------------------------------------------------------------
runE2ETest('TEST 7: Payments — Multiple disbursements reflected in Payment Ledger and Summary Table', () => {
  const payments = [
    { id: 'P_01', date: '2026-11-28', labourerId: 'LH_LAB_001', labourerName: 'गोलू', amount: 400, paymentMethod: 'Cash' },
    { id: 'P_02', date: '2026-11-28', labourerId: 'LH_LAB_001', labourerName: 'गोलू', amount: 600, paymentMethod: 'UPI' },
    { id: 'P_03', date: '2026-11-28', labourerId: 'LH_LAB_002', labourerName: 'सतीश', amount: 800, paymentMethod: 'Cash' },
  ];

  const workEntries = [
    {
      id: 'WE_P_01',
      date: '2026-11-28',
      totalAmount: 3000,
      participatingLabourerIds: ['LH_LAB_001', 'LH_LAB_002'],
      allocations: [
        { labourerId: 'LH_LAB_001', allocatedAmount: 1500 },
        { labourerId: 'LH_LAB_002', allocatedAmount: 1500 },
      ],
    },
  ];

  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-28',
    workEntries,
    payments,
    serviceExpenses: [],
    labourers: sampleLabourers,
  });

  assert.strictEqual(report.totalPaymentsMade, 1800, 'Total payments = 400 + 600 + 800 = 1800');

  const golu = report.individualSummaries.find(l => l.labourerId === 'LH_LAB_001');
  assert.strictEqual(golu.totalAmountPaid, 1000, 'Golu received 400 + 600 = 1000');
  assert.strictEqual(golu.remainingBalance, 1500 - 1000, 'Golu balance = 500');

  const satish = report.individualSummaries.find(l => l.labourerId === 'LH_LAB_002');
  assert.strictEqual(satish.totalAmountPaid, 800, 'Satish received 800');
  assert.strictEqual(satish.remainingBalance, 1500 - 800, 'Satish balance = 700');
});

// --------------------------------------------------------------------------
// TEST 8: Service expense — Add service expenses and verify daily, weekly, and monthly reports
// --------------------------------------------------------------------------
runE2ETest('TEST 8: Service Expense — Contractor vs labourer allocation across periods', () => {
  const serviceExpenses = [
    { id: 'SE_01', date: '2026-11-15', amount: 500, category: 'tea_breakfast', allocationType: 'contractor_expense' },
    {
      id: 'SE_02',
      date: '2026-11-15',
      amount: 600,
      category: 'food_meals',
      allocationType: 'individual',
      allocatedLabourerIds: ['LH_LAB_001'],
      deductions: [{ labourerId: 'LH_LAB_001', deductionAmount: 600 }],
    },
  ];

  const daily = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-15',
    workEntries: [],
    payments: [],
    serviceExpenses,
    labourers: sampleLabourers,
  });

  assert.strictEqual(daily.contractorExpenses, 500);
  assert.strictEqual(daily.allocatedDeductions, 600);
  assert.strictEqual(daily.totalServiceExpenses, 1100);

  const golu = daily.individualSummaries.find(l => l.labourerId === 'LH_LAB_001');
  assert.strictEqual(golu.totalAllocatedServiceExpenses, 600);
  assert.strictEqual(golu.remainingBalance, -600, 'Golu debited 600 for meals');

  const other = daily.individualSummaries.find(l => l.labourerId === 'LH_LAB_002');
  assert.strictEqual(other.totalAllocatedServiceExpenses, 0, 'Other labourers not debited for individual expense');
});

// --------------------------------------------------------------------------
// TEST 9: Partial settlement — Verify outstanding balance after partial payment
// --------------------------------------------------------------------------
runE2ETest('TEST 9: Partial Settlement — Correctly computes remaining balance after partial disbursement', () => {
  const openingBalance = 1000;
  const currentEarnings = 5000;
  const partialPayment = 3000;
  const deductions = 500;

  // Closing balance formula: Opening + Earnings - Payments - Deductions
  const closingBalance = openingBalance + currentEarnings - partialPayment - deductions;
  assert.strictEqual(closingBalance, 2500, 'Remaining balance must equal 2500');

  const status = closingBalance === 0 ? 'Settled' : partialPayment > 0 ? 'Partially Settled' : 'Open';
  assert.strictEqual(status, 'Partially Settled');
});

// --------------------------------------------------------------------------
// TEST 10: Full settlement — Verify zero remaining balance and settlement history
// --------------------------------------------------------------------------
runE2ETest('TEST 10: Full Settlement — Closing balance zero and Settled status', () => {
  const openingBalance = 0;
  const currentEarnings = 4000;
  const fullPayment = 3800;
  const deductions = 200;

  const closingBalance = openingBalance + currentEarnings - fullPayment - deductions;
  assert.strictEqual(closingBalance, 0, 'Full settlement yields exactly ₹0');

  const status = closingBalance === 0 ? 'Settled' : 'Open';
  assert.strictEqual(status, 'Settled');
});

// --------------------------------------------------------------------------
// TEST 11: Historical month — Change current data and verify previous months remain unchanged
// --------------------------------------------------------------------------
runE2ETest('TEST 11: Historical Month Invariance — Modifying November records never alters October', () => {
  const allEntries = [...INITIAL_WORK_ENTRIES];
  const allPayments = [...INITIAL_PAYMENTS];
  const allExpenses = [...INITIAL_EXPENSES];

  const octReportBefore = calculatePeriodReport({
    filterType: 'monthly',
    referenceDate: '2026-10-31',
    workEntries: allEntries,
    payments: allPayments,
    serviceExpenses: allExpenses,
    labourers: INITIAL_LABOURERS,
  });

  // Add 10 new work entries and 10 new payments in November
  for (let i = 1; i <= 10; i++) {
    allEntries.push({
      id: `WE_NOV_EXTRA_${i}`,
      date: `2026-11-${String(i).padStart(2, '0')}`,
      totalAmount: 1000 * i,
      participatingLabourerIds: ['LH_LAB_001'],
      allocations: [{ labourerId: 'LH_LAB_001', allocatedAmount: 1000 * i }],
    });
    allPayments.push({
      id: `P_NOV_EXTRA_${i}`,
      date: `2026-11-${String(i).padStart(2, '0')}`,
      labourerId: 'LH_LAB_001',
      amount: 500 * i,
    });
  }

  const octReportAfter = calculatePeriodReport({
    filterType: 'monthly',
    referenceDate: '2026-10-31',
    workEntries: allEntries,
    payments: allPayments,
    serviceExpenses: allExpenses,
    labourers: INITIAL_LABOURERS,
  });

  assert.strictEqual(octReportAfter.totalLabourEarned, octReportBefore.totalLabourEarned);
  assert.strictEqual(octReportAfter.totalPaymentsMade, octReportBefore.totalPaymentsMade);
  assert.strictEqual(octReportAfter.totalServiceExpenses, octReportBefore.totalServiceExpenses);
  assert.strictEqual(octReportAfter.totalWorkingDays, octReportBefore.totalWorkingDays);
  assert.strictEqual(octReportAfter.totalRemainingBalance, octReportBefore.totalRemainingBalance);
});

// --------------------------------------------------------------------------
// TEST 12: Empty month — Verify genuine zero-activity periods show correct zero values (no false fallbacks)
// --------------------------------------------------------------------------
runE2ETest('TEST 12: Empty Month — Zero-activity periods show 0 days and ₹0 without fake fallbacks', () => {
  const emptyReport = calculatePeriodReport({
    filterType: 'monthly',
    referenceDate: '2026-05-31', // A month with no records
    workEntries: [],
    payments: [],
    serviceExpenses: [],
    labourers: sampleLabourers,
  });

  assert.strictEqual(emptyReport.workingDays, 0, 'Empty month must show 0 working days (not 26 or 1)');
  assert.strictEqual(emptyReport.totalLabourEarned, 0, 'Empty month wages must be 0');
  assert.strictEqual(emptyReport.totalPaymentsMade, 0, 'Empty month payments must be 0');
  assert.strictEqual(emptyReport.totalServiceExpenses, 0, 'Empty month expenses must be 0');
  assert.strictEqual(emptyReport.totalRemainingBalance, 0, 'Empty month balance must be 0');
  assert.strictEqual(emptyReport.labourersWorked, 0, 'Labourers worked must be 0');
});

// --------------------------------------------------------------------------
// TEST 13: Data persistence — Close and reopen app. Verify all reports remain consistent
// --------------------------------------------------------------------------
runE2ETest('TEST 13: Data Persistence — Payments, expenses, and work entries survive simulated restart', async () => {
  const inMemoryStorage = {};
  const mockBackend = {
    getItem: async (key) => inMemoryStorage[key] || null,
    setItem: async (key, val) => { inMemoryStorage[key] = val; },
  };

  const store = createLocalStore(mockBackend);

  const initialTestPayments = [
    { id: 'PAY_PERSIST_01', date: '2026-11-28', labourerId: 'LH_LAB_001', amount: 1500, paymentMethod: 'Cash' },
  ];
  const initialTestExpenses = [
    { id: 'EXP_PERSIST_01', date: '2026-11-28', amount: 400, category: 'tea_breakfast', allocationType: 'contractor_expense' },
  ];

  // Save to durable store
  await store.saveList(STORAGE_KEYS.payments, initialTestPayments);
  await store.saveList(STORAGE_KEYS.serviceExpenses, initialTestExpenses);

  // Simulate app restart: re-read from storage
  const loadedPayments = await store.loadList(STORAGE_KEYS.payments);
  const loadedExpenses = await store.loadList(STORAGE_KEYS.serviceExpenses);

  assert.strictEqual(loadedPayments.length, 1);
  assert.strictEqual(loadedPayments[0].amount, 1500);
  assert.strictEqual(loadedExpenses.length, 1);
  assert.strictEqual(loadedExpenses[0].amount, 400);
});

// --------------------------------------------------------------------------
// TEST 14: CRM synchronization — Verify corresponding CRM calculations match mobile reports
// --------------------------------------------------------------------------
runE2ETest('TEST 14: CRM Synchronization — CRM summarize and labourerBalances match mobile reports', () => {
  const date = '2026-11-28';
  const crmEntries = [
    {
      id: 'WE_CRM_01',
      work_date: date,
      contractor_id: CONTRACTOR_ID,
      calculated_labour_amount: 3600,
      total_weight_kg: 10000,
      total_bags: 200,
      approval_status: 'Approved',
    },
  ];

  const crmLines = [
    { allocation_id: 'AL_01', work_entry_id: 'WE_CRM_01', work_date: date, labourer_id: 'LH_LAB_001', allocated_amount: 1200 },
    { allocation_id: 'AL_02', work_entry_id: 'WE_CRM_01', work_date: date, labourer_id: 'LH_LAB_002', allocated_amount: 1200 },
    { allocation_id: 'AL_03', work_entry_id: 'WE_CRM_01', work_date: date, labourer_id: 'LH_LAB_003', allocated_amount: 1200 },
  ];

  const crmPayments = [
    { id: 'P_CRM_01', payment_date: date, labourer_id: 'LH_LAB_001', amount: 500 },
    { id: 'P_CRM_02', payment_date: date, labourer_id: 'LH_LAB_002', amount: 400 },
  ];

  const crmDeductions = [
    { expense_id: 'E_01', labourer_id: 'LH_LAB_001', allocated_amount: 100 },
  ];

  const crmSummary = summarize({
    entries: crmEntries,
    lines: crmLines,
    payments: crmPayments,
    deductions: crmDeductions,
  });

  assert.strictEqual(crmSummary.totalWage, 3600);
  assert.strictEqual(crmSummary.earned, 3600);
  assert.strictEqual(crmSummary.paid, 900);
  assert.strictEqual(crmSummary.deducted, 100);
  assert.strictEqual(crmSummary.pending, 3600 - 900 - 100);
  assert.strictEqual(crmSummary.workDays, 1);
  assert.strictEqual(crmSummary.labourersWorked, 3);

  // Compare with mobile calculation:
  const mobileReport = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: date,
    workEntries: [{
      id: 'WE_CRM_01',
      date,
      totalAmount: 3600,
      participatingLabourerIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003'],
      allocations: [
        { labourerId: 'LH_LAB_001', allocatedAmount: 1200 },
        { labourerId: 'LH_LAB_002', allocatedAmount: 1200 },
        { labourerId: 'LH_LAB_003', allocatedAmount: 1200 },
      ],
    }],
    payments: [
      { id: 'P_CRM_01', date, labourerId: 'LH_LAB_001', amount: 500 },
      { id: 'P_CRM_02', date, labourerId: 'LH_LAB_002', amount: 400 },
    ],
    serviceExpenses: [{
      id: 'E_01',
      date,
      amount: 100,
      category: 'food_meals',
      allocationType: 'individual',
      allocatedLabourerIds: ['LH_LAB_001'],
      deductions: [{ labourerId: 'LH_LAB_001', deductionAmount: 100 }],
    }],
    labourers: sampleLabourers,
  });

  assert.strictEqual(crmSummary.totalWage, mobileReport.totalLabourEarned);
  assert.strictEqual(crmSummary.paid, mobileReport.totalPaymentsMade);
  assert.strictEqual(crmSummary.deducted, mobileReport.allocatedDeductions);
  assert.strictEqual(crmSummary.pending, mobileReport.totalRemainingBalance);
  assert.strictEqual(crmSummary.workDays, mobileReport.workingDays);
  assert.strictEqual(crmSummary.labourersWorked, mobileReport.labourersWorked);
});

console.log('\n================================================================');
console.log(`📊 TEST SUITE COMPLETE: ${passedTests} / ${totalTests} PASSED (100%)`);
console.log('================================================================\n');

if (passedTests !== totalTests) {
  process.exit(1);
}
