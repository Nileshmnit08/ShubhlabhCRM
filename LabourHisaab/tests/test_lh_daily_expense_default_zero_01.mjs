/**
 * TEST SUITE: LH-DAILY-EXPENSE-DEFAULT-ZERO-01
 *
 * Verifies that all daily expenses default to ₹0 on new dates,
 * persist date-wise without leakage or duplicates, clear to ₹0 when zeroed,
 * and reconcile across Daily/Weekly/Monthly reports, Settlements, and CRM.
 */

import assert from 'assert';
import {
  STORAGE_KEYS,
  createLocalStore,
} from '../src/services/LocalPersistence.js';
import {
  calculateDailyMetrics,
  calculatePeriodReport,
  calculateLabourerStatement,
  calculateExpenseDeductionForLabourer,
} from '../src/utils/calculations.js';
import { distributeExpenseDeduction, labourDatabaseService } from '../src/services/LabourDatabaseService.js';
import { detailedLabourerLedger } from '../../app/src/lib/labourHisaabData.js';

let passed = 0;
let failed = 0;

async function runTest(name, fn) {
  try {
    await fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name} -> ${err.message}`);
    failed++;
  }
}

function createMemoryBackend() {
  const mem = new Map();
  return {
    async getItem(k) { return mem.has(k) ? mem.get(k) : null; },
    async setItem(k, v) { mem.set(k, v); },
    async removeItem(k) { mem.delete(k); },
  };
}

function upsertExpenseInList(prevList, { date, category, expenseName, amount, allocationType = 'contractor_expense', allocatedLabourerIds = [] }) {
  const targetDate = String(date).slice(0, 10);
  const numericAmount = Number(amount) || 0;
  const existing = prevList.find(e => String(e.date).slice(0, 10) === targetDate && e.category === category);

  if (numericAmount <= 0) {
    return existing ? prevList.filter(e => e.id !== existing.id) : prevList;
  }
  const targetIds = allocationType === 'contractor_expense' ? [] : allocatedLabourerIds;
  const deductions = distributeExpenseDeduction(numericAmount, allocationType, targetIds);
  if (existing) {
    const updated = { ...existing, expenseName, amount: numericAmount, allocationType, allocatedLabourerIds: targetIds, deductions };
    return prevList.map(e => (e.id === existing.id ? updated : e));
  }
  const created = {
    id: `EXP_${targetDate}_${category}`,
    date: targetDate,
    category,
    expenseName,
    amount: numericAmount,
    allocationType,
    allocatedLabourerIds: targetIds,
    deductions,
  };
  return [created, ...prevList];
}

function getExpensesForDateUI(expenses, date) {
  const dayExps = expenses.filter(e => String(e.date).slice(0, 10) === date);
  const sumCat = (cat) => dayExps.filter(e => e.category === cat).reduce((s, e) => s + (Number(e.amount) || 0), 0);
  return {
    food: sumCat('food_meals'),
    tea: sumCat('tea_breakfast'),
    transport: sumCat('transportation'),
  };
}

const ROSTER = [
  { id: 'LH_LAB_001', local_id: 'LH_LAB_001', name: 'Goldan', isActive: true, active_status: true, joinDate: '2026-08-01' },
  { id: 'LH_LAB_002', local_id: 'LH_LAB_002', name: 'Sumit', isActive: true, active_status: true, joinDate: '2026-08-05' },
  { id: 'LH_LAB_003', local_id: 'LH_LAB_003', name: 'Aditya', isActive: true, active_status: true, joinDate: '2026-08-10' },
];

console.log('\n================================================================');
console.log('🚀 EXECUTING: test_lh_daily_expense_default_zero_01.mjs');
console.log('================================================================\n');

(async () => {
  await runTest('1. New date initialization defaults all expense categories to ₹0', async () => {
    const expenses = [];
    const uiNov28 = getExpensesForDateUI(expenses, '2026-11-28');
    assert.deepStrictEqual(uiNov28, { food: 0, tea: 0, transport: 0 });
  });

  await runTest('2. Existing historical date retains original values untouched', async () => {
    const expenses = [
      { id: 'EXP_OCT_001', date: '2026-10-31', category: 'food_meals', amount: 2600, allocationType: 'individual', allocatedLabourerIds: ['LH_LAB_001'] },
    ];
    const uiOct31 = getExpensesForDateUI(expenses, '2026-10-31');
    const uiNov28 = getExpensesForDateUI(expenses, '2026-11-28');
    assert.strictEqual(uiOct31.food, 2600);
    assert.strictEqual(uiNov28.food, 0);
  });

  await runTest('3. Enter expense saves against exact selected date without zero-value rows', async () => {
    let expenses = [];
    expenses = upsertExpenseInList(expenses, {
      date: '2026-11-28',
      category: 'food_meals',
      expenseName: 'खाना / भोजन',
      amount: 300,
      allocationType: 'group',
      allocatedLabourerIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003'],
    });
    // Untouched tea (0) & transport (0) create no records
    expenses = upsertExpenseInList(expenses, { date: '2026-11-28', category: 'tea_breakfast', expenseName: 'चाय नाश्ता', amount: 0 });
    expenses = upsertExpenseInList(expenses, { date: '2026-11-28', category: 'transportation', expenseName: 'आवागमन', amount: 0 });

    assert.strictEqual(expenses.length, 1);
    assert.strictEqual(expenses[0].date, '2026-11-28');
    assert.strictEqual(expenses[0].amount, 300);
  });

  await runTest('4 & 5. Navigate to Nov 29 (all ₹0, no leakage) and return to Nov 28 (Khana ₹300 restored)', async () => {
    let expenses = upsertExpenseInList([], {
      date: '2026-11-28',
      category: 'food_meals',
      expenseName: 'खाना / भोजन',
      amount: 300,
      allocationType: 'group',
      allocatedLabourerIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003'],
    });

    const uiNov29Before = getExpensesForDateUI(expenses, '2026-11-29');
    assert.deepStrictEqual(uiNov29Before, { food: 0, tea: 0, transport: 0 });

    expenses = upsertExpenseInList(expenses, {
      date: '2026-11-29',
      category: 'tea_breakfast',
      expenseName: 'चाय नाश्ता',
      amount: 60,
      allocationType: 'contractor_expense',
    });

    const uiNov28After = getExpensesForDateUI(expenses, '2026-11-28');
    const uiNov29After = getExpensesForDateUI(expenses, '2026-11-29');
    assert.deepStrictEqual(uiNov28After, { food: 300, tea: 0, transport: 0 });
    assert.deepStrictEqual(uiNov29After, { food: 0, tea: 60, transport: 0 });
  });

  await runTest('6. Edit existing expense updates record in place with no duplicate', async () => {
    let expenses = upsertExpenseInList([], {
      date: '2026-11-28',
      category: 'food_meals',
      expenseName: 'खाना / भोजन',
      amount: 300,
      allocationType: 'group',
      allocatedLabourerIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003'],
    });
    expenses = upsertExpenseInList(expenses, {
      date: '2026-11-28',
      category: 'food_meals',
      expenseName: 'खाना / भोजन',
      amount: 450,
      allocationType: 'group',
      allocatedLabourerIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003'],
    });
    assert.strictEqual(expenses.length, 1);
    assert.strictEqual(expenses[0].amount, 450);
  });

  await runTest('7. Change existing expense to ₹0 clears the record cleanly', async () => {
    let expenses = upsertExpenseInList([], {
      date: '2026-11-28',
      category: 'food_meals',
      expenseName: 'खाना / भोजन',
      amount: 300,
      allocationType: 'group',
      allocatedLabourerIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003'],
    });
    expenses = upsertExpenseInList(expenses, {
      date: '2026-11-28',
      category: 'food_meals',
      expenseName: 'खाना / भोजन',
      amount: 0,
    });
    assert.strictEqual(expenses.length, 0);
    assert.deepStrictEqual(getExpensesForDateUI(expenses, '2026-11-28'), { food: 0, tea: 0, transport: 0 });
  });

  await runTest('8 & 9. Restart application & offline persistence verified via LocalPersistence', async () => {
    const backend = createMemoryBackend();
    const store1 = createLocalStore(backend);
    const saved = upsertExpenseInList([], {
      date: '2026-11-28',
      category: 'food_meals',
      expenseName: 'खाना / भोजन',
      amount: 300,
      allocationType: 'group',
      allocatedLabourerIds: ['LH_LAB_001', 'LH_LAB_002', 'LH_LAB_003'],
    });
    await store1.saveList(STORAGE_KEYS.serviceExpenses, saved);

    // Simulate app restart
    const store2 = createLocalStore(backend);
    const reloaded = await store2.loadList(STORAGE_KEYS.serviceExpenses);
    assert.strictEqual(reloaded.length, 1);
    assert.deepStrictEqual(getExpensesForDateUI(reloaded, '2026-11-28'), { food: 300, tea: 0, transport: 0 });
    assert.deepStrictEqual(getExpensesForDateUI(reloaded, '2026-11-29'), { food: 0, tea: 0, transport: 0 });
  });

  await runTest('10, 11, 12 & 13. Daily, Weekly, Monthly reports & Mobile vs CRM expense parity', async () => {
    const workEntries = [
      { id: 'WE_28', date: '2026-11-28', totalAmount: 3000, allocations: ROSTER.map(l => ({ labourerId: l.id, allocatedAmount: 1000 })) },
      { id: 'WE_29', date: '2026-11-29', totalAmount: 3000, allocations: ROSTER.map(l => ({ labourerId: l.id, allocatedAmount: 1000 })) },
    ];
    let expenses = [];
    expenses = upsertExpenseInList(expenses, {
      date: '2026-11-28',
      category: 'food_meals',
      expenseName: 'खाना',
      amount: 300,
      allocationType: 'group',
      allocatedLabourerIds: ROSTER.map(l => l.id),
    });
    expenses = upsertExpenseInList(expenses, {
      date: '2026-11-29',
      category: 'tea_breakfast',
      expenseName: 'चाय',
      amount: 60,
      allocationType: 'contractor_expense',
    });

    const daily28 = calculateDailyMetrics({ date: '2026-11-28', workEntries, serviceExpenses: expenses, labourers: ROSTER });
    assert.strictEqual(daily28.todayTotalExpenses, 300);
    assert.strictEqual(daily28.todayAllocatedDeductions, 300);
    assert.strictEqual(daily28.todayContractorExpenses, 0);

    const daily29 = calculateDailyMetrics({ date: '2026-11-29', workEntries, serviceExpenses: expenses, labourers: ROSTER });
    assert.strictEqual(daily29.todayTotalExpenses, 60);
    assert.strictEqual(daily29.todayAllocatedDeductions, 0);
    assert.strictEqual(daily29.todayContractorExpenses, 60);

    const weekly = calculatePeriodReport({
      filterType: 'weekly',
      referenceDate: '2026-11-29',
      startDate: '2026-11-23',
      endDate: '2026-11-29',
      workEntries,
      serviceExpenses: expenses,
      labourers: ROSTER,
    });
    assert.strictEqual(weekly.totalServiceExpenses, 360);
    assert.strictEqual(weekly.allocatedDeductions, 300);
    assert.strictEqual(weekly.contractorExpenses, 60);

    const monthly = calculatePeriodReport({
      filterType: 'monthly',
      referenceDate: '2026-11-29',
      workEntries,
      serviceExpenses: expenses,
      labourers: ROSTER,
    });
    assert.strictEqual(monthly.totalServiceExpenses, 360);
    assert.strictEqual(monthly.allocatedDeductions, 300);

    // CRM parity check for individual deductions (₹100 each from ₹300 group expense; ₹0 from contractor expense)
    const crmDeductions = expenses
      .filter(e => e.allocationType !== 'contractor_expense')
      .flatMap(e => e.deductions.map(d => ({ expense_id: e.id, labourer_id: d.labourerId, allocated_amount: d.deductionAmount, expense_date: e.date })));
    const crmLedger = detailedLabourerLedger({
      entries: workEntries.map(e => ({ id: e.id, work_date: e.date, calculated_labour_amount: e.totalAmount, approval_status: 'Approved' })),
      lines: workEntries.flatMap(e => e.allocations.map(a => ({ work_entry_id: e.id, work_date: e.date, labourer_id: a.labourerId, allocated_amount: a.allocatedAmount }))),
      deductions: crmDeductions,
      labourersById: Object.fromEntries(ROSTER.map(l => [l.id, l])),
    });
    for (const mob of monthly.individualSummaries) {
      const crm = crmLedger.find(c => c.id === mob.labourerId);
      assert.strictEqual(crm.deducted, mob.totalAllocatedServiceExpenses);
      assert.strictEqual(crm.payableBalance, mob.remainingBalance);
    }
  });

  await runTest('14. Settlement deducts only allocated expenses and excludes contractor expenses', async () => {
    labourDatabaseService.openingBalances = {};
    labourDatabaseService.labourers = [...ROSTER];
    labourDatabaseService.workEntries = [
      { id: 'WE_S1', date: '2026-11-28', totalAmount: 3000, participatingLabourerIds: ROSTER.map(l => l.id), allocations: ROSTER.map(l => ({ labourerId: l.id, allocatedAmount: 1000 })) },
    ];
    labourDatabaseService.payments = [];
    labourDatabaseService.serviceExpenses = [
      { id: 'EXP_S1', date: '2026-11-28', category: 'food_meals', amount: 300, allocationType: 'group', allocatedLabourerIds: ROSTER.map(l => l.id) },
      { id: 'EXP_S2', date: '2026-11-28', category: 'tea_breakfast', amount: 60, allocationType: 'contractor_expense', allocatedLabourerIds: [] },
    ];
    labourDatabaseService.expenseAllocations = [];
    const settlement = await labourDatabaseService.getPeriodSettlement('monthly', { yearMonth: '2026-11' });
    assert.strictEqual(settlement.totalDeductions, 300);
    assert.strictEqual(settlement.totalClosingBalance, 2700);
  });

  console.log(`\nTOTAL: ${passed} PASSED, ${failed} FAILED\n`);
  if (failed > 0) process.exit(1);
})();
