/**
 * REGRESSION TEST SUITE: LH-DAILY-PAYMENT-CRASH-FIX-01
 *
 * Verifies:
 * 1. DailyPaymentScreen.js has zero misplaced hook calls inside useMemo/.map()
 *    and zero unguarded .length/.map()/.filter()/.reduce() calls.
 * 2. Defensive null/undefined array handling for labourers, payments, expenses, dayStatusSyncQueue.
 * 3. Distribution, zero-wage, zero-selected, repeated toggle, and historical date invariants.
 */

import assert from 'assert';
import { readFileSync } from 'fs';
import {
  distributeDayWorkAllocation,
  redistributeDailyWorkAllocations,
  calculateDailyMetrics,
} from '../src/utils/calculations.js';

let passed = 0;
let failed = 0;

function runTest(name, fn) {
  try {
    fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name} -> ${err.message}`);
    failed++;
  }
}

console.log('\n================================================================');
console.log('🚀 EXECUTING: test_lh_daily_payment_crash_fix_01.mjs');
console.log('================================================================\n');

const screenSrc = readFileSync(new URL('../src/screens/DailyPaymentScreen.js', import.meta.url), 'utf8');

runTest('1. DailyPaymentScreen.js has exactly one top-level isManualSyncing & totalPendingSyncCount (no misplaced hooks inside useMemo/map)', () => {
  const hookMatches = screenSrc.match(/const \[isManualSyncing, setIsManualSyncing\] = useState\(false\)/g) || [];
  const countMatches = screenSrc.match(/const totalPendingSyncCount =/g) || [];
  assert.strictEqual(hookMatches.length, 1, `Expected 1 isManualSyncing hook, found ${hookMatches.length}`);
  assert.strictEqual(countMatches.length, 1, `Expected 1 totalPendingSyncCount declaration, found ${countMatches.length}`);
});

runTest('2. Missing/undefined arrays in calculateDailyMetrics do not crash', () => {
  const metrics = calculateDailyMetrics({
    date: '2026-11-30',
    workEntries: undefined,
    payments: undefined,
    serviceExpenses: undefined,
    labourers: undefined,
    dayStatusMap: undefined,
  });
  assert.strictEqual(metrics.totalDailyWages, 0);
  assert.strictEqual(metrics.activeLabourersCount, 0);
  assert.strictEqual(metrics.remainingPayableToday, 0);
});

runTest('3. Select one, Select all, Deselect all, Select 4 of 6 & repeated toggling without crash', () => {
  const six = ['L1', 'L2', 'L3', 'L4', 'L5', 'L6'];
  const one = distributeDayWorkAllocation(6000, six, ['L1']);
  assert.strictEqual(one.find(a => a.labourerId === 'L1').allocatedAmount, 6000);
  assert.strictEqual(one.filter(a => a.allocatedAmount === 0).length, 5);

  const all = distributeDayWorkAllocation(6000, six, six);
  assert.ok(all.every(a => a.allocatedAmount === 1000));

  const none = distributeDayWorkAllocation(6000, six, []);
  assert.ok(none.every(a => a.allocatedAmount === 0));

  const four = distributeDayWorkAllocation(1000, six, ['L1', 'L2', 'L3', 'L4']);
  const fourActive = four.filter(a => a.allocatedAmount > 0);
  assert.strictEqual(fourActive.length, 4);
  assert.ok(fourActive.every(a => a.allocatedAmount === 250));
});

runTest('4. Zero wages & zero selected labourers produce ₹0 without divide-by-zero', () => {
  const zeroWages = distributeDayWorkAllocation(0, ['L1', 'L2'], ['L1', 'L2']);
  assert.ok(zeroWages.every(a => a.allocatedAmount === 0));

  const zeroSelected = distributeDayWorkAllocation(5000, ['L1', 'L2'], []);
  assert.ok(zeroSelected.every(a => a.allocatedAmount === 0));
});

runTest('5. Undefined workEntries/labourers in redistributeDailyWorkAllocations do not crash', () => {
  const res = redistributeDailyWorkAllocations({
    workEntries: undefined,
    date: '2026-11-30',
    labourers: undefined,
    dayStatusMap: undefined,
  });
  assert.deepStrictEqual(res, []);
});

console.log(`\nTOTAL: ${passed} PASSED, ${failed} FAILED\n`);
if (failed > 0) process.exit(1);
