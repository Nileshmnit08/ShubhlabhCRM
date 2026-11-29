// test_lh_settlement_crash_fix_07.mjs
// Test Suite for LH-SETTLEMENT-CRASH-FIX-07
// Objective: Verify settlement calculations, period support (Daily, Weekly, Monthly),
// zero HTML tags, full & partial settlement, and historical accounting integrity.

import assert from 'assert';
import fs from 'fs';
import { LabourDatabaseService } from '../src/services/LabourDatabaseService.js';
import {
  INITIAL_WORK_ENTRIES,
  INITIAL_PAYMENTS,
  INITIAL_EXPENSES,
} from '../src/constants/initialData.js';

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
  }
}

console.log('\n================================================================');
console.log('🚀 EXECUTING E2E TEST SUITE: LH-SETTLEMENT-CRASH-FIX-07');
console.log('   Settlement Tab – Crash Investigation & End-to-End Fix');
console.log('================================================================\n');

const TEST_ROSTER_10 = [
  { id: 'LH_LAB_001', name: 'Goldan', phone: '9829011111', role: 'मजदूर', isActive: true },
  { id: 'LH_LAB_002', name: 'Sumit', phone: '9829022222', role: 'मजदूर', isActive: true },
  { id: 'LH_LAB_003', name: 'Aditya', phone: '9829033333', role: 'मजदूर', isActive: true },
  { id: 'LH_LAB_004', name: 'Rahul', phone: '9829044444', role: 'मजदूर', isActive: true },
  { id: 'LH_LAB_005', name: 'Suraj', phone: '9829055555', role: 'मजदूर', isActive: true },
  { id: 'LH_LAB_006', name: 'Amit', phone: '9829066666', role: 'मजदूर', isActive: true },
  { id: 'LH_LAB_007', name: 'Ramesh', phone: '9829077777', role: 'मजदूर', isActive: false },
  { id: 'LH_LAB_008', name: 'Suresh', phone: '9829088888', role: 'मजदूर', isActive: false },
  { id: 'LH_LAB_009', name: 'Vikram', phone: '9829099999', role: 'मजदूर', isActive: false },
  { id: 'LH_LAB_010', name: 'Sunil', phone: '9829000000', role: 'मजदूर', isActive: false },
];

function createTestDb(options = {}) {
  const db = new LabourDatabaseService();
  db.workEntries = JSON.parse(JSON.stringify(INITIAL_WORK_ENTRIES));
  db.payments = JSON.parse(JSON.stringify(INITIAL_PAYMENTS));
  db.serviceExpenses = JSON.parse(JSON.stringify(INITIAL_EXPENSES));
  db.labourers = JSON.parse(JSON.stringify(TEST_ROSTER_10));
  db.expenseAllocations = [];
  // Populate initial expense allocations from initial expenses
  INITIAL_EXPENSES.forEach(exp => {
    if (exp.allocationType === 'group' && exp.allocatedLabourerIds?.length > 0) {
      const share = Math.round((exp.amount / exp.allocatedLabourerIds.length) * 100) / 100;
      exp.allocatedLabourerIds.forEach(labId => {
        db.expenseAllocations.push({
          expenseId: exp.id,
          labourerId: labId,
          deductionAmount: share,
        });
      });
    }
  });
  if (options.octoberOpen) {
    db.monthlySettlements['2026-10'] = {
      status: 'Open',
      closedAt: null,
      closedBy: null,
      notes: '',
    };
  }
  return db;
}

await runAsyncTest('1. Daily Settlement opens without crash and computes daily metrics', async () => {
  const db = createTestDb();
  const res = await db.getPeriodSettlement('daily', { date: '2026-11-03' });

  assert.strictEqual(res.periodType, 'daily', 'Must indicate daily periodType');
  assert.ok(res.periodLabel.includes('2026-11-03'), 'Must label target date');
  assert.strictEqual(res.totalLabourers, 10, 'Must include all 10 registered labourers');
  assert.ok(Array.isArray(res.items), 'Items must be an array');
  assert.strictEqual(res.items.length, 10, 'Must contain 10 labourer items');

  // Verify accounting invariant for every item
  res.items.forEach(item => {
    const expectedClosing = Math.round(
      (item.openingBalance + item.currentEarnings - item.paymentsMade - item.allocatedDeductions) * 100
    ) / 100;
    assert.strictEqual(item.closingBalance, expectedClosing, `Item ${item.labourerName} closing balance must match formula`);
  });
});

await runAsyncTest('2. Weekly Settlement opens without crash for Monday-Sunday range', async () => {
  const db = createTestDb();
  const res = await db.getPeriodSettlement('weekly', {
    startDate: '2026-11-03',
    endDate: '2026-11-09',
  });

  assert.strictEqual(res.periodType, 'weekly', 'Must indicate weekly periodType');
  assert.ok(Array.isArray(res.items), 'Items must be an array');
  assert.strictEqual(res.totalLabourers, 10, 'Must include all 10 registered labourers');

  res.items.forEach(item => {
    const expectedClosing = Math.round(
      (item.openingBalance + item.currentEarnings - item.paymentsMade - item.allocatedDeductions) * 100
    ) / 100;
    assert.strictEqual(item.closingBalance, expectedClosing, `Weekly item ${item.labourerName} closing balance must match formula`);
  });
});

await runAsyncTest('3. Monthly Settlement preserves October 2026 historical accounting data', async () => {
  const db = createTestDb();
  const res = await db.getPeriodSettlement('monthly', { yearMonth: '2026-10' });

  assert.strictEqual(res.totalEarnings, 168240, 'Total October wages must be ₹1,68,240');
  assert.strictEqual(res.totalWorkingDays, 26, 'Total October working days must be 26');
  assert.strictEqual(res.totalPaid, 152000, 'Total October payments must be ₹1,52,000');
  assert.strictEqual(res.totalDeductions, 16180, 'Total October labour deductions must be ₹16,180');
  assert.strictEqual(res.contractorExpenses, 2420, 'Total October contractor expenses must be ₹2,420');
  assert.strictEqual(res.totalClosingBalance, 60, 'Total October closing balance must be ₹60');

  // Verify the 6 active labourers received exact ₹28,040 each
  const activeIds = ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003', 'LH_LAB_004', 'LH_LAB_005', 'LH_LAB_006'];
  activeIds.forEach(id => {
    const item = res.items.find(i => i.labourerId === id);
    assert.ok(item, `Must find active labourer ${id}`);
    assert.strictEqual(item.currentEarnings, 28040, `${item.labourerName} wages must be exactly ₹28,040`);
  });
});

await runAsyncTest('4. Contractor-borne expenses are NEVER deducted from labourers', async () => {
  const db = createTestDb();
  const res = await db.getPeriodSettlement('monthly', { yearMonth: '2026-10' });

  // Sum of individual deductions must equal ₹16,180 (not ₹18,600)
  const sumDeductions = res.items.reduce((s, i) => s + i.allocatedDeductions, 0);
  assert.strictEqual(sumDeductions, 16180, 'Individual deductions sum must be ₹16,180');
  assert.strictEqual(res.contractorExpenses, 2420, 'Contractor expense must be ₹2,420 separate');
});

await runAsyncTest('5. Zero-activity period handles empty data with no division by zero or NaN', async () => {
  const db = createTestDb();
  const res = await db.getPeriodSettlement('monthly', { yearMonth: '2026-12' });

  assert.strictEqual(res.totalEarnings, 0, 'Zero-activity month has ₹0 earnings');
  assert.strictEqual(res.totalWorkingDays, 0, 'Zero-activity month has 0 working days');
  assert.strictEqual(res.totalPaid, 0, 'Zero-activity month has ₹0 payments');
  assert.strictEqual(res.totalClosingBalance, 0, 'Zero-activity month has ₹0 closing balance');
  assert.ok(!isNaN(res.totalEarnings), 'Must not be NaN');
  assert.ok(!isNaN(res.totalClosingBalance), 'Must not be NaN');
});

await runAsyncTest('6. Inactive labourers with 0 wages or historical balances are handled gracefully', async () => {
  const db = createTestDb({ octoberOpen: true });
  const res = await db.getPeriodSettlement('monthly', { yearMonth: '2026-10' });

  // 4 inactive labourers in October
  const inactiveNames = ['Ramesh', 'Suresh', 'Vikram', 'Sunil'];
  inactiveNames.forEach(name => {
    const item = res.items.find(i => i.labourerName.toLowerCase().includes(name.toLowerCase()));
    assert.ok(item, `Inactive labourer ${name} must be included in settlement items`);
    assert.strictEqual(item.currentEarnings, 0, `Inactive labourer ${name} earned ₹0 in October`);
    assert.strictEqual(item.workingDays, 0, `Inactive labourer ${name} worked 0 days in October`);
    assert.strictEqual(item.status, 'Settled', `Inactive labourer with 0 balance has Settled status`);
  });
});

await runAsyncTest('7. Single labourer settlement returns targeted labourer without stale fallback', async () => {
  const db = createTestDb();
  const res = await db.getPeriodSettlement('monthly', {
    yearMonth: '2026-10',
    targetLabourerId: 'LH_LAB_003', // Aditya / Angresh
  });

  assert.strictEqual(res.items.length, 1, 'Targeted settlement must return 1 item');
  assert.strictEqual(res.items[0].labourerId, 'LH_LAB_003', 'Targeted labourer must be LH_LAB_003');
  assert.strictEqual(res.items[0].currentEarnings, 28040, 'Aditya earned ₹28,040');
  assert.strictEqual(res.items[0].paymentsMade, 24500, 'Aditya was paid ₹24,500');
  assert.strictEqual(res.items[0].allocatedDeductions, 2500, 'Aditya allocated deductions ₹2,500');
  assert.strictEqual(res.items[0].closingBalance, 1040, 'Aditya closing balance must be ₹1,040 (28040 - 24500 - 2500 = 1040)');
  assert.strictEqual(res.items[0].payableAmount, 1040, 'Aditya payable amount must be ₹1,040');
});

await runAsyncTest('8. Full settlement payment brings payable balance to ₹0 and sets status to Settled', async () => {
  const db = createTestDb({ octoberOpen: true });
  // LH_LAB_003 has ₹1,040 payable remaining in October
  const preRes = await db.getPeriodSettlement('monthly', { yearMonth: '2026-10', targetLabourerId: 'LH_LAB_003' });
  const preBal = preRes.items[0].payableAmount;
  assert.strictEqual(preBal, 1040, 'Pre-settlement payable must be ₹1,040');

  // Record full settlement payment
  const fullPayment = {
    id: 'PAY_SETTLE_FULL_01',
    date: '2026-10-31',
    labourerId: 'LH_LAB_003',
    amount: 1040,
    paymentMethod: 'Cash',
    notes: 'पूर्ण सेटलमेंट',
  };
  await db.savePayment(fullPayment);

  // Re-fetch settlement
  const postRes = await db.getPeriodSettlement('monthly', { yearMonth: '2026-10', targetLabourerId: 'LH_LAB_003' });
  assert.strictEqual(postRes.items[0].closingBalance, 0, 'Post-settlement closing balance must be exactly ₹0');
  assert.strictEqual(postRes.items[0].status, 'Settled', 'Status must transition to Settled');
});

await runAsyncTest('9. Partial settlement payment reduces payable balance and sets status to Partially Settled', async () => {
  const db = createTestDb({ octoberOpen: true });
  // LH_LAB_005 has ₹540 payable balance in October (28040 - 25000 - 2500 = 540)
  const preRes = await db.getPeriodSettlement('monthly', { yearMonth: '2026-10', targetLabourerId: 'LH_LAB_005' });
  assert.strictEqual(preRes.items[0].payableAmount, 540, 'Pre-settlement payable must be ₹540');

  // Record partial payment of ₹300
  const partialPayment = {
    id: 'PAY_SETTLE_PARTIAL_01',
    date: '2026-10-31',
    labourerId: 'LH_LAB_005',
    amount: 300,
    paymentMethod: 'Cash',
    notes: 'आंशिक सेटलमेंट',
  };
  await db.savePayment(partialPayment);

  // Re-fetch settlement
  const postRes = await db.getPeriodSettlement('monthly', { yearMonth: '2026-10', targetLabourerId: 'LH_LAB_005' });
  assert.strictEqual(postRes.items[0].closingBalance, 240, 'Post-settlement closing balance must be ₹240 (540 - 300)');
  assert.strictEqual(postRes.items[0].payableAmount, 240, 'Post-settlement payable amount must be ₹240');
  assert.strictEqual(postRes.items[0].status, 'Partially Settled', 'Status must be Partially Settled');
});

runTest('10. ReportsScreen contains NO invalid HTML tags (strong, b, i, span, div, p)', () => {
  const content = fs.readFileSync('LabourHisaab/src/screens/ReportsScreen.js', 'utf8');
  const lines = content.split('\n');
  const violations = [];
  lines.forEach((l, i) => {
    if (/<(strong|b|i|span|div|p)\b/i.test(l)) {
      violations.push(`Line ${i + 1}: ${l.trim()}`);
    }
  });
  assert.strictEqual(violations.length, 0, `Found invalid HTML tags: ${violations.join(', ')}`);
});

runTest('11. ReportsScreen settlement navigation does not force setPeriodType to monthly', () => {
  const content = fs.readFileSync('LabourHisaab/src/screens/ReportsScreen.js', 'utf8');
  // Confirm setSubView('settlement') does not call setPeriodType('monthly')
  const match = content.includes("setSubView('settlement');\n            setPeriodType('monthly');");
  assert.strictEqual(match, false, 'Settlement tab tap must NOT force monthly periodType');
});

await runAsyncTest('12. Settlement corrections audit trail records and retrieves without error', async () => {
  const db = createTestDb();
  const correction = await db.recordSettlementCorrection({
    yearMonth: '2026-10',
    labourerId: 'LH_LAB_001',
    field: 'openingBalance',
    newValue: 100,
    reason: 'पिछली पर्ची का बकाया समायोजन',
    correctedBy: 'Contractor Test',
  });

  assert.ok(correction.id, 'Must generate unique correction id');
  const logs = await db.getSettlementCorrections('2026-10');
  assert.ok(logs.length >= 1, 'Must retrieve correction in audit trail');
  assert.strictEqual(logs[0].reason, 'पिछली पर्ची का बकाया समायोजन', 'Audit trail reason must match');
});

await runAsyncTest('13. Month closing and carry-forward initializes next month opening balances', async () => {
  const db = createTestDb();
  const res = await db.closeMonthAndCarryForward('2026-10', 'Test Contractor');

  assert.strictEqual(res.status, 'Closed', 'October status must be Closed');
  assert.strictEqual(res.nextYearMonth, '2026-11', 'Next month must be 2026-11');
  assert.ok(db.openingBalances['2026-11'], '2026-11 opening balances must be populated');

  // Verify LH_LAB_003 ₹1,040 carry-forward into November
  assert.strictEqual(db.openingBalances['2026-11']['LH_LAB_003'], 1040, 'Aditya closing balance must carry forward to November');
});

await runAsyncTest('14. Switching periods dynamically recalculates settlement data consistently', async () => {
  const db = createTestDb();
  // 1. Monthly
  const mRes = await db.getPeriodSettlement('monthly', { yearMonth: '2026-10' });
  assert.strictEqual(mRes.totalEarnings, 168240, 'Monthly wages ₹1,68,240');

  // 2. Daily
  const dRes = await db.getPeriodSettlement('daily', { date: '2026-11-03' });
  assert.strictEqual(dRes.periodType, 'daily', 'Must switch to daily');

  // 3. Weekly
  const wRes = await db.getPeriodSettlement('weekly', { startDate: '2026-11-03', endDate: '2026-11-09' });
  assert.strictEqual(wRes.periodType, 'weekly', 'Must switch to weekly');
});

console.log(`\n================================================================`);
console.log(`📊 TEST SUITE SUMMARY: ${passedTests} / ${totalTests} PASSED (${Math.round((passedTests/totalTests)*100)}%)`);
console.log(`================================================================\n`);

if (passedTests === totalTests) {
  console.log('🎉 ALL LH-SETTLEMENT-CRASH-FIX-07 ACCEPTANCE CRITERIA VALIDATED SUCCESSFULLY!\n');
  process.exit(0);
} else {
  console.error('❌ SOME TESTS FAILED.\n');
  process.exit(1);
}
