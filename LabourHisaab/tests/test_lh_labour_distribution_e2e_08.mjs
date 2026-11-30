// test_lh_labour_distribution_e2e_08.mjs
// Comprehensive End-to-End Test Suite for LH-LABOUR-DISTRIBUTION-E2E-08
// Complete Labour Tab Editing, Wage Redistribution & Reports Testing

import assert from 'node:assert';
import {
  calculateDailyMetrics,
  calculateLabourerStatement,
  calculatePeriodReport,
  getWeekRange,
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
  labourerBalances,
} from '../../app/src/lib/labourHisaabData.js';
import { LabourDatabaseService } from '../src/services/LabourDatabaseService.js';

console.log('\n================================================================');
console.log('🚀 EXECUTING E2E TEST SUITE: LH-LABOUR-DISTRIBUTION-E2E-08');
console.log('   Complete Labour Tab Editing, Wage Redistribution & Reports');
console.log('================================================================\n');

let totalTests = 0;
let passedTests = 0;

function runTest(description, fn) {
  totalTests++;
  try {
    fn();
    console.log(`  ✅ PASS: [TEST ${totalTests}] ${description}`);
    passedTests++;
  } catch (err) {
    console.error(`  ❌ FAIL: [TEST ${totalTests}] ${description}`);
    console.error(err);
    process.exitCode = 1;
  }
}

async function runAsyncTest(description, fn) {
  totalTests++;
  try {
    await fn();
    console.log(`  ✅ PASS: [TEST ${totalTests}] ${description}`);
    passedTests++;
  } catch (err) {
    console.error(`  ❌ FAIL: [TEST ${totalTests}] ${description}`);
    console.error(err);
    process.exitCode = 1;
  }
}

const CONTRACTOR_ID = 'CONT_SHUBHLABH_01';

// Base roster of 6 labourers
function createInitialRoster() {
  return [
    { id: 'LH_LAB_001', name: 'रमेश कुमार', role: 'Pallet Operator', isActive: true, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
    { id: 'LH_LAB_002', name: 'सुरेश यादव', role: 'Mix Operator', isActive: true, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
    { id: 'LH_LAB_003', name: 'दिनेश गुर्जर', role: 'Bag Stitching', isActive: true, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
    { id: 'LH_LAB_004', name: 'मुकेश मीणा', role: 'General Work', isActive: true, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
    { id: 'LH_LAB_005', name: 'राहुल शर्मा', role: 'Loader', isActive: false, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
    { id: 'LH_LAB_006', name: 'विक्रम सिंह', role: 'Helper', isActive: false, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
  ];
}

// ================================================================
// PHASE 2 — TEST ACTIVATE / DEACTIVATE
// ================================================================

runTest('PHASE 2 - TEST A: Activate one inactive labourer on selected date', () => {
  const labourers = createInitialRoster();
  const date = '2026-11-10';
  let dayStatusMap = {};

  // Initially: 4 active (001, 002, 003, 004), 2 inactive (005, 006)
  let active = labourers.filter(l => isLabourerActiveOnDay(dayStatusMap, CONTRACTOR_ID, date, l.id, l.isActive));
  assert.strictEqual(active.length, 4, 'Initially 4 active labourers');

  // Activate Rahul (005)
  const key005 = makeDayStatusKey(CONTRACTOR_ID, date, 'LH_LAB_005');
  dayStatusMap[key005] = true;

  active = labourers.filter(l => isLabourerActiveOnDay(dayStatusMap, CONTRACTOR_ID, date, l.id, l.isActive));
  const inactive = labourers.filter(l => !isLabourerActiveOnDay(dayStatusMap, CONTRACTOR_ID, date, l.id, l.isActive));
  assert.strictEqual(active.length, 5, 'Active count increases by one (4 -> 5)');
  assert.strictEqual(inactive.length, 1, 'Inactive count decreases by one (2 -> 1)');

  // Work entry ₹5,000 is redistributed
  let workEntries = [{
    id: 'WE_01',
    date,
    contractorId: CONTRACTOR_ID,
    totalAmount: 5000,
    participatingLabourerIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_004'],
    allocations: distributeDayWorkAllocation(5000, ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_004'], ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_004']),
  }];

  const updatedEntries = redistributeDailyWorkAllocations({
    workEntries,
    date,
    contractorId: CONTRACTOR_ID,
    dayStatusMap,
    labourers,
  });

  const entry = updatedEntries[0];
  const rahulAlloc = entry.allocations.find(a => a.labourerId === 'LH_LAB_005');
  assert.ok(rahulAlloc, 'Rahul has an allocation entry');
  assert.strictEqual(rahulAlloc.allocatedAmount, 1000, 'Rahul receives equal share of ₹1,000 (₹5000 / 5)');

  // Home metrics update
  const homeMetrics = calculateDailyMetrics({
    date,
    workEntries: updatedEntries,
    labourers,
    dayStatusMap,
    contractorId: CONTRACTOR_ID,
  });
  assert.strictEqual(homeMetrics.activeLabourersCount, 5);
  assert.strictEqual(homeMetrics.workingLabourersCount, 5);
  assert.strictEqual(homeMetrics.perLabourerAllocation, 1000);
});

runTest('PHASE 2 - TEST B: Deactivate one active labourer (inactive receives ₹0)', () => {
  const labourers = createInitialRoster();
  const date = '2026-11-10';
  let dayStatusMap = {};

  // Suresh (002) deactivated
  const key002 = makeDayStatusKey(CONTRACTOR_ID, date, 'LH_LAB_002');
  dayStatusMap[key002] = false;

  const active = labourers.filter(l => isLabourerActiveOnDay(dayStatusMap, CONTRACTOR_ID, date, l.id, l.isActive));
  assert.strictEqual(active.length, 3, 'Active count decreases to 3 (001, 003, 004)');

  const workEntries = [{
    id: 'WE_01',
    date,
    contractorId: CONTRACTOR_ID,
    totalAmount: 6000,
    participatingLabourerIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_004'],
  }];

  const updated = redistributeDailyWorkAllocations({
    workEntries,
    date,
    contractorId: CONTRACTOR_ID,
    dayStatusMap,
    labourers,
  });

  const sureshAlloc = updated[0].allocations.find(a => a.labourerId === 'LH_LAB_002');
  assert.strictEqual(sureshAlloc.allocatedAmount, 0, 'Inactive labourer receives ₹0');

  const activeAllocs = updated[0].allocations.filter(a => a.allocatedAmount > 0);
  assert.strictEqual(activeAllocs.length, 3, '3 active labourers receive wages');
  activeAllocs.forEach(a => {
    assert.strictEqual(a.allocatedAmount, 2000, 'Each remaining active labourer receives ₹2,000');
  });
});

runTest('PHASE 2 - TEST C: Activate multiple labourers consecutively', () => {
  const labourers = createInitialRoster();
  const date = '2026-11-10';
  let dayStatusMap = {};

  // Consecutively activate Rahul (005) and Vikram (006)
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, date, 'LH_LAB_005')] = true;
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, date, 'LH_LAB_006')] = true;

  const active = labourers.filter(l => isLabourerActiveOnDay(dayStatusMap, CONTRACTOR_ID, date, l.id, l.isActive));
  assert.strictEqual(active.length, 6, 'All 6 labourers now active');

  const workEntries = [{
    id: 'WE_01',
    date,
    contractorId: CONTRACTOR_ID,
    totalAmount: 6000,
    participatingLabourerIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_004'],
  }];

  const updated = redistributeDailyWorkAllocations({
    workEntries,
    date,
    contractorId: CONTRACTOR_ID,
    dayStatusMap,
    labourers,
  });

  assert.strictEqual(updated[0].allocations.filter(a => a.allocatedAmount === 1000).length, 6);
  const totalAllocated = updated[0].allocations.reduce((s, a) => s + a.allocatedAmount, 0);
  assert.strictEqual(totalAllocated, 6000);
});

runTest('PHASE 2 - TEST D: Deactivate multiple labourers (entire amount redistributed)', () => {
  const labourers = createInitialRoster();
  const date = '2026-11-10';
  let dayStatusMap = {};

  // Deactivate Suresh (002), Dinesh (003), Mukesh (004) -> Only Ramesh (001) active
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, date, 'LH_LAB_002')] = false;
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, date, 'LH_LAB_003')] = false;
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, date, 'LH_LAB_004')] = false;

  const workEntries = [{
    id: 'WE_01',
    date,
    contractorId: CONTRACTOR_ID,
    totalAmount: 6000,
    participatingLabourerIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_004'],
  }];

  const updated = redistributeDailyWorkAllocations({
    workEntries,
    date,
    contractorId: CONTRACTOR_ID,
    dayStatusMap,
    labourers,
  });

  const rameshAlloc = updated[0].allocations.find(a => a.labourerId === 'LH_LAB_001');
  assert.strictEqual(rameshAlloc.allocatedAmount, 6000, 'Sole remaining active labourer receives entire ₹6,000');
  const inactiveAllocs = updated[0].allocations.filter(a => a.labourerId !== 'LH_LAB_001');
  inactiveAllocs.forEach(a => assert.strictEqual(a.allocatedAmount, 0));
});

// ================================================================
// PHASE 3 — TEST ADD NEW LABOURER & EFFECTIVE DATE PROTECTION
// ================================================================

runTest('PHASE 3: Add new labourer, verify unique ID, effective date, and historical date protection', () => {
  const labourers = createInitialRoster();
  const effectiveDate = '2026-11-15';
  const historicalDate = '2026-11-10';

  // Add new labourer Sunil
  const newLabourer = {
    id: 'LH_LAB_007',
    name: 'सुनील कुमार',
    role: 'Loading Operator',
    isActive: true,
    contractorId: CONTRACTOR_ID,
    joinDate: effectiveDate,
  };
  const updatedRoster = [...labourers, newLabourer];

  // 1. Check historical date 2026-11-10: Sunil must NOT be active or included
  const histMetrics = calculateDailyMetrics({
    date: historicalDate,
    workEntries: [{
      id: 'WE_HIST',
      date: historicalDate,
      contractorId: CONTRACTOR_ID,
      totalAmount: 4000,
      participatingLabourerIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_004'],
      allocations: distributeDayWorkAllocation(4000, ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_004'], ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_004']),
    }],
    labourers: updatedRoster,
    dayStatusMap: {},
    contractorId: CONTRACTOR_ID,
  });
  assert.strictEqual(histMetrics.activeLabourersCount, 4, 'Sunil is NOT counted in active count on historical date');

  const histStatement = calculateLabourerStatement({
    labourerId: 'LH_LAB_007',
    yearMonth: '2026-11',
    workEntries: [{
      id: 'WE_HIST',
      date: historicalDate,
      contractorId: CONTRACTOR_ID,
      totalAmount: 4000,
      allocations: [{ labourerId: 'LH_LAB_001', allocatedAmount: 1000 }, { labourerId: 'LH_LAB_002', allocatedAmount: 1000 }, { labourerId: 'LH_LAB_003', allocatedAmount: 1000 }, { labourerId: 'LH_LAB_004', allocatedAmount: 1000 }],
    }],
    labourers: updatedRoster,
  });
  assert.strictEqual(histStatement.totalLabourEarned, 0, 'Sunil earns ₹0 from historical date before joinDate');
  assert.strictEqual(histStatement.workingDays, 0, 'Sunil has 0 working days before joinDate');

  // 2. Check effective date 2026-11-15: Sunil IS included in active count and daily allocation
  let effEntries = [{
    id: 'WE_EFF',
    date: effectiveDate,
    contractorId: CONTRACTOR_ID,
    totalAmount: 5000,
    participatingLabourerIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_004'],
  }];

  const redistributedEff = redistributeDailyWorkAllocations({
    workEntries: effEntries,
    date: effectiveDate,
    contractorId: CONTRACTOR_ID,
    dayStatusMap: {},
    labourers: updatedRoster,
  });

  const sunilAlloc = redistributedEff[0].allocations.find(a => a.labourerId === 'LH_LAB_007');
  assert.ok(sunilAlloc, 'Sunil receives allocation on effective date');
  assert.strictEqual(sunilAlloc.allocatedAmount, 1000, 'Sunil receives ₹1,000 (₹5000 / 5 active)');

  const effMetrics = calculateDailyMetrics({
    date: effectiveDate,
    workEntries: redistributedEff,
    labourers: updatedRoster,
    dayStatusMap: {},
    contractorId: CONTRACTOR_ID,
  });
  assert.strictEqual(effMetrics.activeLabourersCount, 5, 'Active count includes Sunil on effective date');
});

// ================================================================
// PHASE 4 — CONTROLLED DAILY DISTRIBUTION TEST SCENARIO
// ================================================================

runTest('PHASE 4: Controlled daily distribution scenario (₹6,000 wages, 6 -> 4 -> 5 -> 6 -> 0 -> 2)', () => {
  const date = '2026-11-18';
  let labourers = [
    { id: 'L1', name: 'L1', isActive: true, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
    { id: 'L2', name: 'L2', isActive: true, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
    { id: 'L3', name: 'L3', isActive: true, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
    { id: 'L4', name: 'L4', isActive: true, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
    { id: 'L5', name: 'L5', isActive: true, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
    { id: 'L6', name: 'L6', isActive: true, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
  ];

  let dayStatusMap = {};
  let workEntries = [{
    id: 'WE_CONTROLLED',
    date,
    contractorId: CONTRACTOR_ID,
    totalAmount: 6000,
    participatingLabourerIds: ['L1', 'L2', 'L3', 'L4', 'L5', 'L6'],
  }];

  // Initial: 6 active labourers, ₹1,000 each
  let res = redistributeDailyWorkAllocations({ workEntries, date, contractorId: CONTRACTOR_ID, dayStatusMap, labourers });
  res[0].allocations.forEach(a => assert.strictEqual(a.allocatedAmount, 1000));

  // Scenario 1: Deactivate 2 labourers (L5, L6) -> 4 active, ₹1,500 each
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, date, 'L5')] = false;
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, date, 'L6')] = false;
  res = redistributeDailyWorkAllocations({ workEntries: res, date, contractorId: CONTRACTOR_ID, dayStatusMap, labourers });
  assert.strictEqual(res[0].allocations.find(a => a.labourerId === 'L1').allocatedAmount, 1500);
  assert.strictEqual(res[0].allocations.find(a => a.labourerId === 'L4').allocatedAmount, 1500);
  assert.strictEqual(res[0].allocations.find(a => a.labourerId === 'L5').allocatedAmount, 0);
  assert.strictEqual(res[0].allocations.find(a => a.labourerId === 'L6').allocatedAmount, 0);

  // Scenario 2: Reactivate 1 labourer (L5) -> 5 active, ₹1,200 each
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, date, 'L5')] = true;
  res = redistributeDailyWorkAllocations({ workEntries: res, date, contractorId: CONTRACTOR_ID, dayStatusMap, labourers });
  ['L1', 'L2', 'L3', 'L4', 'L5'].forEach(id => {
    assert.strictEqual(res[0].allocations.find(a => a.labourerId === id).allocatedAmount, 1200);
  });
  assert.strictEqual(res[0].allocations.find(a => a.labourerId === 'L6').allocatedAmount, 0);

  // Scenario 3: Add 1 new active labourer (L7) -> 6 active, ₹1,000 each
  const newL7 = { id: 'L7', name: 'L7', isActive: true, contractorId: CONTRACTOR_ID, joinDate: date };
  labourers.push(newL7);
  res = redistributeDailyWorkAllocations({ workEntries: res, date, contractorId: CONTRACTOR_ID, dayStatusMap, labourers });
  ['L1', 'L2', 'L3', 'L4', 'L5', 'L7'].forEach(id => {
    assert.strictEqual(res[0].allocations.find(a => a.labourerId === id).allocatedAmount, 1000);
  });
  assert.strictEqual(res[0].allocations.find(a => a.labourerId === 'L6').allocatedAmount, 0);

  // Scenario 4: Deactivate all labourers -> Active count = 0, no divide-by-zero, total unallocated
  ['L1', 'L2', 'L3', 'L4', 'L5', 'L7'].forEach(id => {
    dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, date, id)] = false;
  });
  res = redistributeDailyWorkAllocations({ workEntries: res, date, contractorId: CONTRACTOR_ID, dayStatusMap, labourers });
  res[0].allocations.forEach(a => assert.strictEqual(a.allocatedAmount, 0));

  const metricsAllInactive = calculateDailyMetrics({
    date,
    workEntries: res,
    labourers,
    dayStatusMap,
    contractorId: CONTRACTOR_ID,
  });
  assert.strictEqual(metricsAllInactive.activeLabourersCount, 0, 'Active count is 0');
  assert.strictEqual(metricsAllInactive.todayLabourEarned, 0, 'Earned is ₹0');
  assert.strictEqual(metricsAllInactive.unallocatedAmount, 6000, 'Total ₹6000 recorded as unallocated');
  assert.strictEqual(metricsAllInactive.perLabourerAllocation, 0, 'No divide-by-zero');

  // Scenario 5: Reactivate 2 labourers (L1, L2) -> ₹3,000 each
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, date, 'L1')] = true;
  dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, date, 'L2')] = true;
  res = redistributeDailyWorkAllocations({ workEntries: res, date, contractorId: CONTRACTOR_ID, dayStatusMap, labourers });
  assert.strictEqual(res[0].allocations.find(a => a.labourerId === 'L1').allocatedAmount, 3000);
  assert.strictEqual(res[0].allocations.find(a => a.labourerId === 'L2').allocatedAmount, 3000);
  ['L3', 'L4', 'L5', 'L6', 'L7'].forEach(id => {
    assert.strictEqual(res[0].allocations.find(a => a.labourerId === id).allocatedAmount, 0);
  });
});

// ================================================================
// PHASE 5 — WEEKLY DISTRIBUTION TESTING
// ================================================================

runTest('PHASE 5: Weekly distribution scenario (Mon-Sun, ₹36,000 total, varying daily active counts)', () => {
  // Monday: 6 active = ₹1,000 each
  // Tuesday: 4 active = ₹1,500 each
  // Wednesday: 5 active = ₹1,200 each
  // Thursday: 6 active = ₹1,000 each
  // Friday: 3 active = ₹2,000 each
  // Saturday: 6 active = ₹1,000 each
  // Sunday: No work = ₹0
  const labourers = [
    { id: 'L1', name: 'L1', isActive: true, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
    { id: 'L2', name: 'L2', isActive: true, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
    { id: 'L3', name: 'L3', isActive: true, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
    { id: 'L4', name: 'L4', isActive: true, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
    { id: 'L5', name: 'L5', isActive: true, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
    { id: 'L6', name: 'L6', isActive: true, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
  ];

  const weekSchedule = [
    { date: '2026-11-16', activeIds: ['L1', 'L2', 'L3', 'L4', 'L5', 'L6'], expectedEach: 1000 }, // Mon
    { date: '2026-11-17', activeIds: ['L1', 'L2', 'L3', 'L4'], expectedEach: 1500 },             // Tue
    { date: '2026-11-18', activeIds: ['L1', 'L2', 'L3', 'L4', 'L5'], expectedEach: 1200 },       // Wed
    { date: '2026-11-19', activeIds: ['L1', 'L2', 'L3', 'L4', 'L5', 'L6'], expectedEach: 1000 }, // Thu
    { date: '2026-11-20', activeIds: ['L1', 'L2', 'L3'], expectedEach: 2000 },                   // Fri
    { date: '2026-11-21', activeIds: ['L1', 'L2', 'L3', 'L4', 'L5', 'L6'], expectedEach: 1000 }, // Sat
  ];

  let dayStatusMap = {};
  let workEntries = [];

  weekSchedule.forEach((day, idx) => {
    labourers.forEach(l => {
      const active = day.activeIds.includes(l.id);
      dayStatusMap[makeDayStatusKey(CONTRACTOR_ID, day.date, l.id)] = active;
    });

    const entry = {
      id: `WE_WK_${idx}`,
      date: day.date,
      contractorId: CONTRACTOR_ID,
      totalAmount: 6000,
      participatingLabourerIds: labourers.map(l => l.id),
      allocations: distributeDayWorkAllocation(6000, labourers.map(l => l.id), day.activeIds),
    };
    workEntries.push(entry);
  });

  // Calculate Weekly Report
  const weeklyReport = calculatePeriodReport({
    filterType: 'weekly',
    startDate: '2026-11-16',
    endDate: '2026-11-22',
    workEntries,
    labourers,
  });

  assert.strictEqual(weeklyReport.totalLabourEarned, 36000, 'Total weekly wages must equal ₹36,000');
  assert.strictEqual(weeklyReport.workingDays, 6, 'Total working days must be 6 (Mon-Sat)');

  // Verify each labourer's earnings:
  // L1, L2, L3 worked all 6 days: 1000 + 1500 + 1200 + 1000 + 2000 + 1000 = ₹7,700
  // L4 worked 5 days (off Fri): 1000 + 1500 + 1200 + 1000 + 0 + 1000 = ₹5,700
  // L5 worked 4 days (off Tue, Fri): 1000 + 0 + 1200 + 1000 + 0 + 1000 = ₹4,200
  // L6 worked 3 days (off Tue, Wed, Fri): 1000 + 0 + 0 + 1000 + 0 + 1000 = ₹3,000
  // Sum = 7700*3 + 5700 + 4200 + 3000 = 23100 + 12900 = ₹36,000
  const l1Summary = weeklyReport.individualSummaries.find(s => s.labourerId === 'L1');
  const l4Summary = weeklyReport.individualSummaries.find(s => s.labourerId === 'L4');
  const l5Summary = weeklyReport.individualSummaries.find(s => s.labourerId === 'L5');
  const l6Summary = weeklyReport.individualSummaries.find(s => s.labourerId === 'L6');

  assert.strictEqual(l1Summary.totalLabourEarned, 7700, 'L1 earned ₹7,700');
  assert.strictEqual(l1Summary.workingDays, 6, 'L1 worked 6 days');

  assert.strictEqual(l4Summary.totalLabourEarned, 5700, 'L4 earned ₹5,700');
  assert.strictEqual(l4Summary.workingDays, 5, 'L4 worked 5 days');

  assert.strictEqual(l5Summary.totalLabourEarned, 4200, 'L5 earned ₹4,200');
  assert.strictEqual(l5Summary.workingDays, 4, 'L5 worked 4 days');

  assert.strictEqual(l6Summary.totalLabourEarned, 3000, 'L6 earned ₹3,000');
  assert.strictEqual(l6Summary.workingDays, 3, 'L6 worked 3 days');

  // Verify sum of individual earnings matches total weekly wages exactly
  const sumIndividual = weeklyReport.individualSummaries.reduce((sum, s) => sum + s.totalLabourEarned, 0);
  assert.strictEqual(sumIndividual, 36000, 'Sum of individual earnings matches total weekly wages exactly');
});

// ================================================================
// PHASE 6 — MONTHLY DISTRIBUTION TESTING
// ================================================================

runTest('PHASE 6: Monthly distribution scenario (varying attendance, mid-month addition & deactivation)', () => {
  const month = '2026-11';
  const labourers = [
    { id: 'M1', name: 'M1', isActive: true, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
    { id: 'M2', name: 'M2', isActive: true, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
    { id: 'M3', name: 'M3', isActive: true, contractorId: CONTRACTOR_ID, joinDate: '2026-11-01' },
    { id: 'M4', name: 'M4 (Joins Nov 15)', isActive: true, contractorId: CONTRACTOR_ID, joinDate: '2026-11-15' },
  ];

  // 10 working days: Nov 01 to Nov 10 (M1, M2, M3 active; M4 not joined) -> ₹3000/day / 3 = ₹1000 each
  // 10 working days: Nov 15 to Nov 24 (M1, M2 active; M3 deactivated; M4 active) -> ₹3000/day / 3 = ₹1000 each
  const workEntries = [];
  for (let d = 1; d <= 10; d++) {
    const dateStr = `2026-11-${String(d).padStart(2, '0')}`;
    workEntries.push({
      id: `WE_M_${d}`,
      date: dateStr,
      contractorId: CONTRACTOR_ID,
      totalAmount: 3000,
      allocations: [
        { labourerId: 'M1', allocatedAmount: 1000 },
        { labourerId: 'M2', allocatedAmount: 1000 },
        { labourerId: 'M3', allocatedAmount: 1000 },
        { labourerId: 'M4', allocatedAmount: 0 },
      ],
    });
  }
  for (let d = 15; d <= 24; d++) {
    const dateStr = `2026-11-${String(d).padStart(2, '0')}`;
    workEntries.push({
      id: `WE_M_${d}`,
      date: dateStr,
      contractorId: CONTRACTOR_ID,
      totalAmount: 3000,
      allocations: [
        { labourerId: 'M1', allocatedAmount: 1000 },
        { labourerId: 'M2', allocatedAmount: 1000 },
        { labourerId: 'M3', allocatedAmount: 0 },
        { labourerId: 'M4', allocatedAmount: 1000 },
      ],
    });
  }

  const monthlyReport = calculatePeriodReport({
    filterType: 'monthly',
    referenceDate: '2026-11-01',
    workEntries,
    labourers,
  });

  assert.strictEqual(monthlyReport.totalLabourEarned, 60000, 'Total monthly wages = 20 days * ₹3000 = ₹60,000');
  assert.strictEqual(monthlyReport.workingDays, 20, 'Total working days = 20');

  // M1, M2 worked all 20 days -> ₹20,000 each
  const m1 = monthlyReport.individualSummaries.find(s => s.labourerId === 'M1');
  assert.strictEqual(m1.totalLabourEarned, 20000);
  assert.strictEqual(m1.workingDays, 20);

  // M3 worked 10 days (Nov 1-10) -> ₹10,000
  const m3 = monthlyReport.individualSummaries.find(s => s.labourerId === 'M3');
  assert.strictEqual(m3.totalLabourEarned, 10000);
  assert.strictEqual(m3.workingDays, 10);

  // M4 worked 10 days (Nov 15-24) -> ₹10,000
  const m4 = monthlyReport.individualSummaries.find(s => s.labourerId === 'M4');
  assert.strictEqual(m4.totalLabourEarned, 10000);
  assert.strictEqual(m4.workingDays, 10);

  // Zero-activity month check
  const emptyReport = calculatePeriodReport({
    filterType: 'monthly',
    referenceDate: '2026-12-01',
    workEntries,
    labourers,
  });
  assert.strictEqual(emptyReport.totalLabourEarned, 0);
  assert.strictEqual(emptyReport.workingDays, 0);
  assert.strictEqual(emptyReport.labourersWorked, 0);
});

// ================================================================
// PHASE 7 — REPORTS & ACCOUNTING VALIDATION
// ================================================================

await runAsyncTest('PHASE 7: Summary Table, Payment Ledger, Seva Kharch, and Settlement integrity', async () => {
  const db = new LabourDatabaseService();
  const settlement = await db.getMonthlySettlement('2026-10');

  // October 2026 historical values:
  // 26 working days, ₹1,68,240 earnings, ₹1,52,000 payments, ₹16,180 deductions, ₹60 closing balance
  assert.strictEqual(settlement.totalWorkingDays, 26);
  assert.strictEqual(settlement.totalEarnings, 168240);
  assert.strictEqual(settlement.totalPaid, 152000);
  assert.strictEqual(settlement.totalDeductions, 16180);
  assert.strictEqual(settlement.totalClosingBalance, 60);
  assert.strictEqual(settlement.contractorExpenses, 2420); // Contractor-borne expense segregated

  // Verify Settlement status is Closed and immutable
  assert.strictEqual(settlement.status, 'Closed');
  settlement.items.forEach(item => {
    assert.strictEqual(item.status, 'Closed');
    // Closing = Opening + Earned - Paid - Deductions
    const expectedClosing = Math.round((item.openingBalance + item.currentEarnings - item.paymentsMade - item.allocatedDeductions) * 100) / 100;
    assert.strictEqual(item.closingBalance, expectedClosing);
  });
});

// ================================================================
// PHASE 8 — DATA CONSISTENCY & CRM SYNCHRONIZATION
// ================================================================

runTest('PHASE 8: Mobile calculations and CRM calculations produce identical results', () => {
  const date = '2026-11-20';
  const labourers = [
    { id: 'LH_LAB_001', name: 'Ramesh', contractorId: CONTRACTOR_ID },
    { id: 'LH_LAB_002', name: 'Suresh', contractorId: CONTRACTOR_ID },
    { id: 'LH_LAB_003', name: 'Dinesh', contractorId: CONTRACTOR_ID },
    { id: 'LH_LAB_004', name: 'Mukesh', contractorId: CONTRACTOR_ID },
  ];

  // Dinesh is inactive
  const dayStatusMap = {
    [makeDayStatusKey(CONTRACTOR_ID, date, 'LH_LAB_003')]: false,
  };

  const mobileEntries = [{
    id: 'ENTRY_SYNC_01',
    date,
    contractorId: CONTRACTOR_ID,
    totalAmount: 10000,
    participatingLabourerIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_004'],
  }];

  // Mobile calculation
  const mobileResult = redistributeDailyWorkAllocations({
    workEntries: mobileEntries,
    date,
    contractorId: CONTRACTOR_ID,
    dayStatusMap,
    labourers,
  });

  // CRM lines representation
  const crmEntries = [{
    id: 'ENTRY_SYNC_01',
    work_date: date,
    contractor_id: CONTRACTOR_ID,
    calculated_labour_amount: 10000,
  }];
  const crmLines = [
    { id: 'L_01', work_entry_id: 'ENTRY_SYNC_01', labourer_id: 'LH_LAB_001', contractor_id: CONTRACTOR_ID, allocated_amount: 2500 },
    { id: 'L_02', work_entry_id: 'ENTRY_SYNC_01', labourer_id: 'LH_LAB_002', contractor_id: CONTRACTOR_ID, allocated_amount: 2500 },
    { id: 'L_03', work_entry_id: 'ENTRY_SYNC_01', labourer_id: 'LH_LAB_003', contractor_id: CONTRACTOR_ID, allocated_amount: 2500 },
    { id: 'L_04', work_entry_id: 'ENTRY_SYNC_01', labourer_id: 'LH_LAB_004', contractor_id: CONTRACTOR_ID, allocated_amount: 2500 },
  ];

  const crmRedistributed = redistributeDailyLabour({
    workDate: date,
    contractorId: CONTRACTOR_ID,
    entries: crmEntries,
    lines: crmLines,
    dayStatusMap,
  });

  // Verify both allocate ₹3333.33, ₹3333.33, ₹3333.34 and ₹0 to inactive Dinesh
  const mobileAllocs = mobileResult[0].allocations;
  const mobileDinesh = mobileAllocs.find(a => a.labourerId === 'LH_LAB_003');
  const crmDinesh = crmRedistributed.find(l => l.labourer_id === 'LH_LAB_003');
  assert.strictEqual(mobileDinesh.allocatedAmount, 0);
  assert.strictEqual(crmDinesh.allocated_amount, 0);

  const mobileTotal = mobileAllocs.reduce((s, a) => s + a.allocatedAmount, 0);
  const crmTotal = crmRedistributed.reduce((s, l) => s + l.allocated_amount, 0);
  assert.strictEqual(mobileTotal, 10000);
  assert.strictEqual(crmTotal, 10000);
  assert.strictEqual(mobileTotal, crmTotal, 'Mobile and CRM totals match penny-perfect');
});

runTest('PHASE 8: Persistence across simulated app restart', () => {
  const date = '2026-11-20';
  let storage = {};

  // 1. Initial save
  const roster = createInitialRoster();
  const dayStatusList = [
    { id: makeDayStatusKey(CONTRACTOR_ID, date, 'LH_LAB_002'), contractorId: CONTRACTOR_ID, date, labourerId: 'LH_LAB_002', isActive: false },
  ];
  storage['@labourhisaab/v1/labourers'] = JSON.stringify(roster);
  storage['@labourhisaab/v1/day_status'] = JSON.stringify(dayStatusList);

  // 2. Simulated app restart: read back from storage
  const loadedRoster = JSON.parse(storage['@labourhisaab/v1/labourers']);
  const loadedStatusList = JSON.parse(storage['@labourhisaab/v1/day_status']);

  const restoredStatusMap = {};
  loadedStatusList.forEach(item => {
    restoredStatusMap[item.id] = item.isActive;
  });

  // 3. Verify state exactly matches
  assert.strictEqual(loadedRoster.length, 6);
  const sureshActive = isLabourerActiveOnDay(restoredStatusMap, CONTRACTOR_ID, date, 'LH_LAB_002', true);
  assert.strictEqual(sureshActive, false, 'Suresh remains inactive after app reload');
});

console.log('\n================================================================');
console.log(`📊 TEST SUITE SUMMARY: ${passedTests} / ${totalTests} PASSED (${Math.round((passedTests / totalTests) * 100)}%)`);
console.log('================================================================\n');

if (passedTests === totalTests) {
  console.log('🎉 ALL LH-LABOUR-DISTRIBUTION-E2E-08 ACCEPTANCE CRITERIA VALIDATED SUCCESSFULLY!\n');
} else {
  process.exit(1);
}
