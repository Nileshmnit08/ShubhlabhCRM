import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getWorkingLabourerIds,
  applyWorkingCountsToRegisters,
  registerTotals,
  registerTimeline,
} from '../labourApprovals.js';

test('Scenarios A-F: daily working labourer count excludes inactive/zero lines and deduplicates multiple wage entries', () => {
  // Scenario A: 10 registered, 8 active with >0 allocation, 2 inactive with 0 allocation
  const linesDay1 = [];
  for (let i = 1; i <= 8; i += 1) {
    linesDay1.push({ contractor_id: 'c1', work_date: '2026-12-30', work_entry_id: 'e1', labourer_id: `L${i}`, labourer_name: `Lab ${i}`, allocated_amount: 500 });
  }
  linesDay1.push({ contractor_id: 'c1', work_date: '2026-12-30', work_entry_id: 'e1', labourer_id: 'L9', labourer_name: 'Lab 9', allocated_amount: 0 });
  linesDay1.push({ contractor_id: 'c1', work_date: '2026-12-30', work_entry_id: 'e1', labourer_id: 'L10', labourer_name: 'Lab 10', allocated_amount: 0 });

  assert.equal(getWorkingLabourerIds({ lines: linesDay1, contractorId: 'c1', workDate: '2026-12-30' }).size, 8);

  // Scenario B: One active labourer (L8) becomes inactive for that date via labour_daily_labourer_status
  const statusB = [{ contractor_id: 'c1', work_date: '2026-12-30', labourer_id: 'L8', is_active: false }];
  assert.equal(getWorkingLabourerIds({ lines: linesDay1, dayStatusRows: statusB, contractorId: 'c1', workDate: '2026-12-30' }).size, 7);

  // Scenario C: L9 becomes active with positive allocation
  const linesC = linesDay1.map((l) => (l.labourer_id === 'L9' ? { ...l, allocated_amount: 500 } : l));
  assert.equal(getWorkingLabourerIds({ lines: linesC, dayStatusRows: statusB, contractorId: 'c1', workDate: '2026-12-30' }).size, 8);

  // Scenario D: New labourer L11 added and active for that date
  const linesD = [...linesC, { contractor_id: 'c1', work_date: '2026-12-30', work_entry_id: 'e1', labourer_id: 'L11', labourer_name: 'Lab 11', allocated_amount: 500 }];
  assert.equal(getWorkingLabourerIds({ lines: linesD, dayStatusRows: statusB, contractorId: 'c1', workDate: '2026-12-30' }).size, 9);

  // Scenario E: Date & contractor separation
  const linesMulti = [
    ...linesDay1,
    { contractor_id: 'c1', work_date: '2026-12-31', work_entry_id: 'e2', labourer_id: 'L1', labourer_name: 'Lab 1', allocated_amount: 400 },
    { contractor_id: 'c2', work_date: '2026-12-30', work_entry_id: 'e3', labourer_id: 'L1', labourer_name: 'Lab 1', allocated_amount: 300 },
  ];
  const regs = applyWorkingCountsToRegisters(
    [
      { id: 'r1', contractor_id: 'c1', work_date: '2026-12-30', labourer_count: 10 },
      { id: 'r2', contractor_id: 'c1', work_date: '2026-12-31', labourer_count: 5 },
      { id: 'r3', contractor_id: 'c2', work_date: '2026-12-30', labourer_count: 2 },
    ],
    linesMulti,
    [{ contractor_id: 'c1', work_date: '2026-12-31', labourer_id: 'L1', is_active: false }]
  );
  assert.equal(regs[0].labourer_count, 8);
  assert.equal(regs[1].labourer_count, 0);
  assert.equal(regs[2].labourer_count, 1);

  // Scenario F: Multiple wage entries for one labourer counts that person only once, and Review reconciles with table
  const multiEntryLines = [
    { contractor_id: 'c1', work_date: '2026-12-30', work_entry_id: 'e1', labourer_id: 'L1', labourer_name: 'Lab 1', allocated_amount: 300 },
    { contractor_id: 'c1', work_date: '2026-12-30', work_entry_id: 'e2', labourer_id: 'L1', labourer_name: 'Lab 1', allocated_amount: 200 },
    { contractor_id: 'c1', work_date: '2026-12-30', work_entry_id: 'e1', labourer_id: 'L2', labourer_name: 'Lab 2', allocated_amount: 0 },
  ];
  const entries = [
    { id: 'e1', calculated_labour_amount: 300, total_bags: 10 },
    { id: 'e2', calculated_labour_amount: 200, total_bags: 5 },
  ];
  const totals = registerTotals(entries, multiEntryLines, [{ contractor_id: 'c1', work_date: '2026-12-30', labourer_id: 'L2', is_active: false }]);
  assert.equal(totals.labourers, 1);
  assert.equal(totals.amount, 500);
  const timeline = registerTimeline(entries, multiEntryLines, [{ contractor_id: 'c1', work_date: '2026-12-30', labourer_id: 'L2', is_active: false }]);
  assert.equal(timeline[0].labourers.length, 1);
  assert.equal(timeline[0].labourers[0].name, 'Lab 1');
});
