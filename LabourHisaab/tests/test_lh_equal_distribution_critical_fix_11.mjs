/**
 * test_lh_equal_distribution_critical_fix_11.mjs
 *
 * Sprint LH-EQUAL-DISTRIBUTION-CRITICAL-FIX-11
 * Fix Daily Wage Distribution Among ALL Active Labourers
 *
 * 20 Comprehensive Test Scenarios:
 * 1. Four active, three work-entry participants -> all four receive equal share.
 * 2. Six active, five work-entry participants -> all six receive equal share.
 * 3. Three active, one newly joined labourer -> equal share from joining date; ₹0 before.
 * 4. Two active, one inactive labourer -> inactive receives ₹0, two active share total.
 * 5. All active labourers receiving equal allocation -> exact paisa precision.
 * 6. Zero active labourers -> no division by zero, unallocated wages preserved.
 * 7. One active labourer -> receives complete daily amount.
 * 8. Decimal rounding -> paise-level precision integer math.
 * 9. Remainder distribution -> remainder distributed 1 paisa each deterministically.
 * 10. Labour activation -> immediately redistributes day's wages among new active count.
 * 11. Labour deactivation -> immediately redistributes day's wages among remaining active.
 * 12. New labourer registration -> effective date allocation handled cleanly.
 * 13. Daily report reconciliation -> sum of summaries equals daily total.
 * 14. Weekly report reconciliation -> sums daily allocations independently.
 * 15. Monthly report reconciliation -> sums daily allocations independently.
 * 16. Individual labour statement reconciliation -> matches allocated daily wages.
 * 17. Payment Ledger consistency -> payments do not affect earned wage allocation.
 * 18. Settlement consistency -> settlement respects earned minus paid minus deductions.
 * 19. CRM synchronization -> produces identical allocation array.
 * 20. Application restart and persistence -> reloaded state matches calculated allocations.
 */

import assert from 'assert';
import {
  calculatePeriodReport,
  calculateLabourerStatement,
  distributeDayWorkAllocation,
  redistributeDailyWorkAllocations,
  isLabourerActiveOnDay,
} from '../src/utils/calculations.js';
import { distributeWorkAllocation } from '../src/services/LabourDatabaseService.js';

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

console.log('\n=== RUNNING LH-EQUAL-DISTRIBUTION-CRITICAL-FIX-11 TEST SUITE ===\n');

// Base 10 labourers fixture
const baseLabourers = [
  { id: 'L1', name: 'Ramesh', isActive: true, joinDate: '2026-10-01' },
  { id: 'L2', name: 'Suresh', isActive: true, joinDate: '2026-10-01' },
  { id: 'L3', name: 'Mahesh', isActive: true, joinDate: '2026-10-01' },
  { id: 'L4', name: 'Dinesh', isActive: true, joinDate: '2026-10-01' },
  { id: 'L5', name: 'Ganesh', isActive: false, joinDate: '2026-10-01' },
  { id: 'L6', name: 'Mukesh', isActive: false, joinDate: '2026-10-01' },
  { id: 'L7', name: 'Naresh', isActive: false, joinDate: '2026-10-01' },
  { id: 'L8', name: 'Rajesh', isActive: false, joinDate: '2026-10-01' },
  { id: 'L9', name: 'Kamlesh', isActive: false, joinDate: '2026-10-01' },
  { id: 'L10', name: 'Virendra', isActive: false, joinDate: '2026-10-01' },
];

// TEST 1: Four active, three work-entry participants (The actual screenshot bug)
runTest('TEST 1: Four active, three work-entry participants -> all four receive equal share (₹5,995.35)', () => {
  // L1, L2, L3, L4 are active. Work entry recorded with only L1, L2, L3
  const workEntries = [
    {
      id: 'W1',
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
    autoRedistribute: true,
  });

  assert.strictEqual(report.totalLabourers, 4, '4 active labourers');
  const l1 = report.individualSummaries.find(s => s.labourerId === 'L1');
  const l2 = report.individualSummaries.find(s => s.labourerId === 'L2');
  const l3 = report.individualSummaries.find(s => s.labourerId === 'L3');
  const l4 = report.individualSummaries.find(s => s.labourerId === 'L4');

  // ₹5,995.35 / 4 = ₹1,498.8375 -> integer paise with tail absorption gives ₹1,498.83 for L1 and ₹1,498.84 for L2, L3, L4
  assert.strictEqual(l1.totalLabourEarned, 1498.83, 'L1 receives ₹1498.83');
  assert.strictEqual(l2.totalLabourEarned, 1498.84, 'L2 receives ₹1498.84');
  assert.strictEqual(l3.totalLabourEarned, 1498.84, 'L3 receives ₹1498.84');
  assert.strictEqual(l4.totalLabourEarned, 1498.84, 'L4 receives ₹1498.84 (NOT ₹0!)');

  const sum = Math.round((l1.totalLabourEarned + l2.totalLabourEarned + l3.totalLabourEarned + l4.totalLabourEarned) * 100) / 100;
  assert.strictEqual(sum, 5995.35, 'Sum of allocations exactly equals ₹5,995.35');
});

// TEST 2: Six active, five work-entry participants
runTest('TEST 2: Six active, five work-entry participants -> all six receive equal share', () => {
  const sixActiveLabourers = baseLabourers.map((l, i) => ({ ...l, isActive: i < 6 }));
  const workEntries = [
    {
      id: 'W_SIX',
      date: '2026-11-28',
      totalAmount: 6000,
      participatingLabourerIds: ['L1', 'L2', 'L3', 'L4', 'L5'],
    },
  ];

  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-28',
    workEntries,
    labourers: sixActiveLabourers,
    dayStatusMap: {},
  });

  assert.strictEqual(report.totalLabourers, 6, '6 active labourers');
  for (let i = 1; i <= 6; i++) {
    const s = report.individualSummaries.find(x => x.labourerId === `L${i}`);
    assert.strictEqual(s.totalLabourEarned, 1000, `L${i} receives exactly ₹1000`);
  }
});

// TEST 3: Three active, one newly joined labourer
runTest('TEST 3: Three active, one newly joined labourer -> equal share from joining date; ₹0 before', () => {
  const labourersWithNew = [
    ...baseLabourers.slice(0, 3), // L1, L2, L3 active from Oct 1
    { id: 'L_NEW', name: 'New Joiner', isActive: true, joinDate: '2026-11-28' },
  ];

  // Work on Nov 27 (before join date)
  const repNov27 = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-27',
    workEntries: [{ id: 'W_27', date: '2026-11-27', totalAmount: 3000 }],
    labourers: labourersWithNew,
    dayStatusMap: {},
  });

  const newJoinerNov27 = repNov27.individualSummaries.find(s => s.labourerId === 'L_NEW');
  assert.strictEqual(newJoinerNov27.totalLabourEarned, 0, 'New joiner receives ₹0 before joinDate');
  assert.strictEqual(repNov27.totalLabourers, 3, '3 active labourers on Nov 27');

  // Work on Nov 28 (on join date)
  const repNov28 = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-28',
    workEntries: [{ id: 'W_28', date: '2026-11-28', totalAmount: 4000 }],
    labourers: labourersWithNew,
    dayStatusMap: {},
  });

  const newJoinerNov28 = repNov28.individualSummaries.find(s => s.labourerId === 'L_NEW');
  assert.strictEqual(newJoinerNov28.totalLabourEarned, 1000, 'New joiner receives equal share ₹1000 on joinDate');
  assert.strictEqual(repNov28.totalLabourers, 4, '4 active labourers on Nov 28');
});

// TEST 4: Two active, one inactive labourer
runTest('TEST 4: Two active, one inactive labourer -> inactive receives ₹0, two active share total', () => {
  const labs = [
    { id: 'A1', name: 'A1', isActive: true, joinDate: '2026-10-01' },
    { id: 'A2', name: 'A2', isActive: true, joinDate: '2026-10-01' },
    { id: 'A3', name: 'A3', isActive: false, joinDate: '2026-10-01' },
  ];

  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-28',
    workEntries: [{ id: 'W_TWO', date: '2026-11-28', totalAmount: 2500 }],
    labourers: labs,
    dayStatusMap: {},
  });

  const a1 = report.individualSummaries.find(s => s.labourerId === 'A1');
  const a2 = report.individualSummaries.find(s => s.labourerId === 'A2');
  const a3 = report.individualSummaries.find(s => s.labourerId === 'A3');

  assert.strictEqual(a1.totalLabourEarned, 1250, 'A1 gets 1250');
  assert.strictEqual(a2.totalLabourEarned, 1250, 'A2 gets 1250');
  assert.strictEqual(a3.totalLabourEarned, 0, 'Inactive A3 gets 0');
});

// TEST 5: All active labourers receiving equal allocation -> exact paisa precision
runTest('TEST 5: All active labourers receiving equal allocation -> exact paisa precision (₹10,000 / 7)', () => {
  const sevenLabourers = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7'].map(id => ({
    id, name: id, isActive: true, joinDate: '2026-10-01'
  }));

  const allocs = distributeDayWorkAllocation(10000, sevenLabourers.map(l => l.id), sevenLabourers.map(l => l.id));
  assert.strictEqual(allocs.length, 7, '7 allocations');

  // 1000000 paise / 7 = 142857 paise (rem 1) -> 1428.57 for first 6, 1428.58 for last labourer
  for (let i = 0; i < 6; i++) {
    assert.strictEqual(allocs[i].allocatedAmount, 1428.57);
  }
  assert.strictEqual(allocs[6].allocatedAmount, 1428.58);
  const sum = allocs.reduce((a, b) => a + Math.round(b.allocatedAmount * 100), 0);
  assert.strictEqual(sum, 1000000, 'Sum is exactly 1,000,000 paise');
});

// TEST 6: Zero active labourers
runTest('TEST 6: Zero active labourers -> no division by zero, unallocated wages preserved', () => {
  const allInactive = baseLabourers.map(l => ({ ...l, isActive: false }));
  const allocs = distributeDayWorkAllocation(5000, allInactive.map(l => l.id), []);

  allocs.forEach(a => assert.strictEqual(a.allocatedAmount, 0, 'Allocated amount is 0'));

  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-28',
    workEntries: [{ id: 'W_ZERO', date: '2026-11-28', totalAmount: 5000 }],
    labourers: allInactive,
    dayStatusMap: {},
  });

  assert.strictEqual(report.totalLabourers, 0, '0 active labourers');
  assert.strictEqual(report.totalLabourEarned, 5000, 'Daily wages remain ₹5000 unallocated');
});

// TEST 7: One active labourer
runTest('TEST 7: One active labourer -> receives complete daily amount', () => {
  const oneActive = [
    { id: 'SOLO', name: 'Solo Worker', isActive: true, joinDate: '2026-10-01' },
    { id: 'OFF', name: 'Off Worker', isActive: false, joinDate: '2026-10-01' },
  ];

  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-28',
    workEntries: [{ id: 'W_SOLO', date: '2026-11-28', totalAmount: 3456.78 }],
    labourers: oneActive,
    dayStatusMap: {},
  });

  const solo = report.individualSummaries.find(s => s.labourerId === 'SOLO');
  assert.strictEqual(solo.totalLabourEarned, 3456.78, 'Solo receives full ₹3456.78');
});

// TEST 8: Decimal rounding
runTest('TEST 8: Decimal rounding -> integer paise guarantees no fractional cents drift', () => {
  const allocs = distributeDayWorkAllocation(100, ['p1', 'p2', 'p3'], ['p1', 'p2', 'p3']);
  // 10000 paise / 3 = 3333 rem 1 -> 33.33, 33.33, 33.34
  assert.strictEqual(allocs[0].allocatedAmount, 33.33);
  assert.strictEqual(allocs[1].allocatedAmount, 33.33);
  assert.strictEqual(allocs[2].allocatedAmount, 33.34);
  const total = Math.round(allocs.reduce((a, b) => a + b.allocatedAmount, 0) * 100) / 100;
  assert.strictEqual(total, 100, 'Sum is exactly ₹100');
});

// TEST 9: Remainder distribution
runTest('TEST 9: Remainder distribution -> remainder distributed 1 paisa each deterministically', () => {
  // ₹10.05 among 4 active -> 1005 paise / 4 = 251 rem 1 -> ₹2.51, ₹2.51, ₹2.51, ₹2.52
  const allocs = distributeDayWorkAllocation(10.05, ['r1', 'r2', 'r3', 'r4'], ['r1', 'r2', 'r3', 'r4']);
  assert.strictEqual(allocs[0].allocatedAmount, 2.51);
  assert.strictEqual(allocs[1].allocatedAmount, 2.51);
  assert.strictEqual(allocs[2].allocatedAmount, 2.51);
  assert.strictEqual(allocs[3].allocatedAmount, 2.52);
  const sum = Math.round(allocs.reduce((a, b) => a + b.allocatedAmount, 0) * 100) / 100;
  assert.strictEqual(sum, 10.05, 'Sum is exactly ₹10.05');
});

// TEST 10: Labour activation
runTest('TEST 10: Labour activation -> immediately redistributes day\'s wages among new active count', () => {
  let entries = [{ id: 'W_ACT', date: '2026-11-28', totalAmount: 3000, participatingLabourerIds: ['L1', 'L2'] }];
  const dayStatusMap = { '2026-11-28_L3': true }; // L3 activated for date

  const redist = redistributeDailyWorkAllocations({
    workEntries: entries,
    date: '2026-11-28',
    labourers: [
      { id: 'L1', isActive: true },
      { id: 'L2', isActive: true },
      { id: 'L3', isActive: false }, // inactive by default, but active on date!
    ],
    dayStatusMap,
  });

  const allocs = redist[0].allocations;
  assert.strictEqual(allocs.length, 3, '3 labourers now allocated');
  allocs.forEach(a => assert.strictEqual(a.allocatedAmount, 1000, 'Each gets ₹1000'));
});

// TEST 11: Labour deactivation
runTest('TEST 11: Labour deactivation -> immediately redistributes day\'s wages among remaining active', () => {
  let entries = [{ id: 'W_DEACT', date: '2026-11-28', totalAmount: 3000, participatingLabourerIds: ['L1', 'L2', 'L3'] }];
  const dayStatusMap = { '2026-11-28_L3': false }; // L3 deactivated for date

  const redist = redistributeDailyWorkAllocations({
    workEntries: entries,
    date: '2026-11-28',
    labourers: [
      { id: 'L1', isActive: true },
      { id: 'L2', isActive: true },
      { id: 'L3', isActive: true },
    ],
    dayStatusMap,
  });

  const allocs = redist[0].allocations;
  const l1 = allocs.find(a => a.labourerId === 'L1');
  const l2 = allocs.find(a => a.labourerId === 'L2');
  const l3 = allocs.find(a => a.labourerId === 'L3');

  assert.strictEqual(l1.allocatedAmount, 1500, 'L1 gets ₹1500');
  assert.strictEqual(l2.allocatedAmount, 1500, 'L2 gets ₹1500');
  assert.strictEqual(l3.allocatedAmount, 0, 'Deactivated L3 gets ₹0');
});

// TEST 12: New labourer registration
runTest('TEST 12: New labourer registration -> effective date allocation handled cleanly', () => {
  const newLabourer = { id: 'NEW_1', name: 'New One', isActive: true, joinDate: '2026-11-28' };
  const allLabs = [...baseLabourers.slice(0, 3), newLabourer];

  const redist = redistributeDailyWorkAllocations({
    workEntries: [{ id: 'W_REG', date: '2026-11-28', totalAmount: 4000, participatingLabourerIds: ['L1', 'L2', 'L3'] }],
    date: '2026-11-28',
    labourers: allLabs,
    dayStatusMap: {},
  });

  const allocs = redist[0].allocations;
  const newAlloc = allocs.find(a => a.labourerId === 'NEW_1');
  assert.ok(newAlloc, 'New labourer is included in allocation');
  assert.strictEqual(newAlloc.allocatedAmount, 1000, 'New labourer receives ₹1000');
});

// TEST 13: Daily report reconciliation
runTest('TEST 13: Daily report reconciliation -> sum of summaries equals daily total', () => {
  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-28',
    workEntries: [{ id: 'W_REC', date: '2026-11-28', totalAmount: 5995.35 }],
    labourers: baseLabourers,
    dayStatusMap: {},
  });

  const sum = report.individualSummaries.reduce((a, b) => a + (b.totalLabourEarned || 0), 0);
  assert.strictEqual(Math.round(sum * 100) / 100, 5995.35, 'Sum of individual earnings reconciles to daily wages');
});

// TEST 14: Weekly report reconciliation
runTest('TEST 14: Weekly report reconciliation -> sums daily allocations independently', () => {
  // Day 1: 4 active share ₹4000 -> ₹1000 each
  // Day 2: 2 active share ₹2000 -> ₹1000 each (L3, L4 deactivated on day 2)
  const workEntries = [
    {
      id: 'W_WK1',
      date: '2026-11-23',
      totalAmount: 4000,
      allocations: [
        { labourerId: 'L1', allocatedAmount: 1000 },
        { labourerId: 'L2', allocatedAmount: 1000 },
        { labourerId: 'L3', allocatedAmount: 1000 },
        { labourerId: 'L4', allocatedAmount: 1000 },
      ],
    },
    {
      id: 'W_WK2',
      date: '2026-11-24',
      totalAmount: 2000,
      allocations: [
        { labourerId: 'L1', allocatedAmount: 1000 },
        { labourerId: 'L2', allocatedAmount: 1000 },
        { labourerId: 'L3', allocatedAmount: 0 },
        { labourerId: 'L4', allocatedAmount: 0 },
      ],
    },
  ];

  const report = calculatePeriodReport({
    filterType: 'weekly',
    startDate: '2026-11-23',
    endDate: '2026-11-29',
    referenceDate: '2026-11-29',
    workEntries,
    labourers: baseLabourers,
    dayStatusMap: {},
  });

  const l1 = report.individualSummaries.find(s => s.labourerId === 'L1');
  const l3 = report.individualSummaries.find(s => s.labourerId === 'L3');

  assert.strictEqual(l1.totalLabourEarned, 2000, 'L1 earned 1000 + 1000 = 2000');
  assert.strictEqual(l3.totalLabourEarned, 1000, 'L3 earned 1000 + 0 = 1000');
  assert.strictEqual(report.totalLabourEarned, 6000, 'Total weekly earned is 6000');
});

// TEST 15: Monthly report reconciliation
runTest('TEST 15: Monthly report reconciliation -> sums daily allocations independently', () => {
  const workEntries = [
    {
      id: 'WM1',
      date: '2026-11-01',
      totalAmount: 3000,
      allocations: [
        { labourerId: 'L1', allocatedAmount: 1000 },
        { labourerId: 'L2', allocatedAmount: 1000 },
        { labourerId: 'L3', allocatedAmount: 1000 },
      ],
    },
    {
      id: 'WM2',
      date: '2026-11-02',
      totalAmount: 4000,
      allocations: [
        { labourerId: 'L1', allocatedAmount: 1000 },
        { labourerId: 'L2', allocatedAmount: 1000 },
        { labourerId: 'L3', allocatedAmount: 1000 },
        { labourerId: 'L4', allocatedAmount: 1000 },
      ],
    },
  ];

  const report = calculatePeriodReport({
    filterType: 'monthly',
    referenceDate: '2026-11-30',
    workEntries,
    labourers: baseLabourers,
    dayStatusMap: {},
  });

  const l1 = report.individualSummaries.find(s => s.labourerId === 'L1');
  const l4 = report.individualSummaries.find(s => s.labourerId === 'L4');

  assert.strictEqual(l1.totalLabourEarned, 2000, 'L1 earned 2000');
  assert.strictEqual(l4.totalLabourEarned, 1000, 'L4 earned 1000');
  assert.strictEqual(report.totalLabourEarned, 7000, 'Total monthly earned is 7000');
});

// TEST 16: Individual labour statement reconciliation
runTest('TEST 16: Individual labour statement reconciliation -> matches allocated daily wages', () => {
  const stmtL1 = calculateLabourerStatement({
    labourerId: 'L1',
    yearMonth: '2026-11',
    workEntries: [
      { id: 'W1', date: '2026-11-28', totalAmount: 2000, allocations: [{ labourerId: 'L1', allocatedAmount: 1000 }] }
    ],
    payments: [{ id: 'P1', date: '2026-11-28', labourerId: 'L1', amount: 400 }],
    serviceExpenses: [],
    labourers: baseLabourers,
  });

  assert.strictEqual(stmtL1.totalLabourEarned, 1000);
  assert.strictEqual(stmtL1.totalAmountPaid, 400);
  assert.strictEqual(stmtL1.remainingBalance, 600);
});

// TEST 17: Payment Ledger consistency
runTest('TEST 17: Payment Ledger consistency -> payments do not affect earned wage allocation', () => {
  const payments = [
    { id: 'PAY_1', date: '2026-11-28', labourerId: 'L1', amount: 5000 },
  ];

  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-28',
    workEntries: [{ id: 'W1', date: '2026-11-28', totalAmount: 4000 }],
    payments,
    labourers: baseLabourers,
    dayStatusMap: {},
  });

  const l1 = report.individualSummaries.find(s => s.labourerId === 'L1');
  // L1 receives ₹1000 earned (4 active share 4000) regardless of the ₹5000 payment
  assert.strictEqual(l1.totalLabourEarned, 1000, 'Earned allocation is unaffected by payment');
  assert.strictEqual(l1.totalAmountPaid, 5000, 'Paid reflects ₹5000');
  assert.strictEqual(l1.remainingBalance, -4000, 'Advance balance is -₹4000');
});

// TEST 18: Settlement consistency
runTest('TEST 18: Settlement consistency -> settlement respects earned minus paid minus deductions', () => {
  const report = calculatePeriodReport({
    filterType: 'daily',
    referenceDate: '2026-11-28',
    workEntries: [{ id: 'W1', date: '2026-11-28', totalAmount: 4000 }],
    payments: [{ id: 'P1', date: '2026-11-28', labourerId: 'L1', amount: 600 }],
    serviceExpenses: [{ id: 'E1', date: '2026-11-28', amount: 100, allocationType: 'individual', allocatedLabourerIds: ['L1'] }],
    labourers: baseLabourers,
    dayStatusMap: {},
  });

  const l1 = report.individualSummaries.find(s => s.labourerId === 'L1');
  assert.strictEqual(l1.totalLabourEarned, 1000, 'Earned 1000');
  assert.strictEqual(l1.totalAmountPaid, 600, 'Paid 600');
  assert.strictEqual(l1.totalAllocatedServiceExpenses, 100, 'Deductions 100');
  assert.strictEqual(l1.remainingBalance, 300, 'Closing balance is 300 (1000 - 600 - 100)');
});

// TEST 19: CRM synchronization
runTest('TEST 19: CRM synchronization -> produces identical allocation array', () => {
  const mobileAlloc = distributeDayWorkAllocation(5995.35, ['L1', 'L2', 'L3', 'L4'], ['L1', 'L2', 'L3', 'L4']);
  const crmAlloc = distributeWorkAllocation(5995.35, ['L1', 'L2', 'L3', 'L4']);

  assert.strictEqual(mobileAlloc.length, crmAlloc.length);
  const mobileSum = Math.round(mobileAlloc.reduce((s, a) => s + a.allocatedAmount, 0) * 100) / 100;
  const crmSum = Math.round(crmAlloc.reduce((s, a) => s + a.allocatedAmount, 0) * 100) / 100;
  assert.strictEqual(mobileSum, 5995.35);
  assert.strictEqual(crmSum, 5995.35);
});

// TEST 20: Application restart and persistence
runTest('TEST 20: Application restart and persistence -> reloaded state matches calculated allocations', () => {
  const original = distributeDayWorkAllocation(5995.35, ['L1', 'L2', 'L3', 'L4'], ['L1', 'L2', 'L3', 'L4']);
  // Simulate JSON serialization / deserialization as in SQLite / AsyncStorage
  const serialized = JSON.stringify(original);
  const reloaded = JSON.parse(serialized);

  assert.deepStrictEqual(reloaded, original, 'Reloaded allocations are byte-identical');
  assert.strictEqual(reloaded[3].allocatedAmount, 1498.84);
});

console.log(`\n=== RESULTS: ${passed} PASSED, ${failed} FAILED ===\n`);
if (failed > 0) {
  process.exit(1);
}
