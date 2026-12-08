import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  applySingleLabourerDayStatus,
  buildDayStatusMap,
  isLabourerActiveOnDay,
} from '../src/utils/calculations.js';
import { labourerFromServer } from '../src/services/CloudSync.js';

const CONTRACTOR_ID = '11111111-1111-4111-8111-111111111111';

const rahul = {
  id: 'LH_LAB_001',
  serverId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  name: 'Rahul',
  isActive: true,
};
const amit = {
  id: 'LH_LAB_002',
  serverId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
  name: 'Amit',
  isActive: true,
};
const sonu1 = {
  id: 'LH_LAB_009',
  serverId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9',
  name: 'Sonu',
  isActive: true,
};
const sonu2 = {
  id: 'LH_LAB_010',
  serverId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa10',
  name: 'Sonu',
  isActive: true,
};

// Case 1 & 2: Rahul Active -> Inactive; Amit remains Active
let stateList = [];
{
  const res = applySingleLabourerDayStatus({
    dayStatusList: stateList,
    contractorId: CONTRACTOR_ID,
    date: '2026-11-30',
    labourer: rahul,
    isActive: false,
  });
  stateList = res.nextDayStatusList;
  assert.equal(isLabourerActiveOnDay(res.nextDayStatusMap, CONTRACTOR_ID, '2026-11-30', rahul, true), false);
  assert.equal(isLabourerActiveOnDay(res.nextDayStatusMap, CONTRACTOR_ID, '2026-11-30', amit, true), true);
}

// Case 3 & 4: Amit Active -> Inactive; Rahul remains Inactive
{
  const res = applySingleLabourerDayStatus({
    dayStatusList: stateList,
    contractorId: CONTRACTOR_ID,
    date: '2026-11-30',
    labourer: amit,
    isActive: false,
  });
  stateList = res.nextDayStatusList;
  assert.equal(isLabourerActiveOnDay(res.nextDayStatusMap, CONTRACTOR_ID, '2026-11-30', amit, true), false);
  assert.equal(isLabourerActiveOnDay(res.nextDayStatusMap, CONTRACTOR_ID, '2026-11-30', rahul, true), false);
}

// Case 5 & 6: Rahul Inactive -> Active; Amit remains Inactive (independent updates)
{
  const res = applySingleLabourerDayStatus({
    dayStatusList: stateList,
    contractorId: CONTRACTOR_ID,
    date: '2026-11-30',
    labourer: rahul,
    isActive: true,
  });
  stateList = res.nextDayStatusList;
  assert.equal(isLabourerActiveOnDay(res.nextDayStatusMap, CONTRACTOR_ID, '2026-11-30', rahul, true), true);
  assert.equal(isLabourerActiveOnDay(res.nextDayStatusMap, CONTRACTOR_ID, '2026-11-30', amit, true), false);
}

// Case 7: Historical date protection (Nov 27, 28, 29, 30)
{
  let histList = [];
  // Nov 27: Rahul Active, Amit Active
  histList = applySingleLabourerDayStatus({ dayStatusList: histList, contractorId: CONTRACTOR_ID, date: '2026-11-27', labourer: rahul, isActive: true }).nextDayStatusList;
  histList = applySingleLabourerDayStatus({ dayStatusList: histList, contractorId: CONTRACTOR_ID, date: '2026-11-27', labourer: amit, isActive: true }).nextDayStatusList;
  // Nov 28: Rahul Inactive, Amit Active
  histList = applySingleLabourerDayStatus({ dayStatusList: histList, contractorId: CONTRACTOR_ID, date: '2026-11-28', labourer: rahul, isActive: false }).nextDayStatusList;
  histList = applySingleLabourerDayStatus({ dayStatusList: histList, contractorId: CONTRACTOR_ID, date: '2026-11-28', labourer: amit, isActive: true }).nextDayStatusList;
  // Nov 29: Rahul Inactive, Amit Inactive
  histList = applySingleLabourerDayStatus({ dayStatusList: histList, contractorId: CONTRACTOR_ID, date: '2026-11-29', labourer: rahul, isActive: false }).nextDayStatusList;
  histList = applySingleLabourerDayStatus({ dayStatusList: histList, contractorId: CONTRACTOR_ID, date: '2026-11-29', labourer: amit, isActive: false }).nextDayStatusList;
  // Nov 30: Rahul Active, Amit Inactive
  histList = applySingleLabourerDayStatus({ dayStatusList: histList, contractorId: CONTRACTOR_ID, date: '2026-11-30', labourer: rahul, isActive: true }).nextDayStatusList;
  histList = applySingleLabourerDayStatus({ dayStatusList: histList, contractorId: CONTRACTOR_ID, date: '2026-11-30', labourer: amit, isActive: false }).nextDayStatusList;

  const map = buildDayStatusMap(histList);
  assert.equal(isLabourerActiveOnDay(map, CONTRACTOR_ID, '2026-11-27', rahul, true), true);
  assert.equal(isLabourerActiveOnDay(map, CONTRACTOR_ID, '2026-11-27', amit, true), true);
  assert.equal(isLabourerActiveOnDay(map, CONTRACTOR_ID, '2026-11-28', rahul, true), false);
  assert.equal(isLabourerActiveOnDay(map, CONTRACTOR_ID, '2026-11-28', amit, true), true);
  assert.equal(isLabourerActiveOnDay(map, CONTRACTOR_ID, '2026-11-29', rahul, true), false);
  assert.equal(isLabourerActiveOnDay(map, CONTRACTOR_ID, '2026-11-29', amit, true), false);
  assert.equal(isLabourerActiveOnDay(map, CONTRACTOR_ID, '2026-11-30', rahul, true), true);
  assert.equal(isLabourerActiveOnDay(map, CONTRACTOR_ID, '2026-11-30', amit, true), false);
}

// Case 8 & 14: Duplicate labour names with different IDs ("Sonu" LH_LAB_009 vs LH_LAB_010)
{
  const res = applySingleLabourerDayStatus({
    dayStatusList: [],
    contractorId: CONTRACTOR_ID,
    date: '2026-11-30',
    labourer: sonu1,
    isActive: false,
  });
  assert.equal(isLabourerActiveOnDay(res.nextDayStatusMap, CONTRACTOR_ID, '2026-11-30', sonu1, true), false);
  assert.equal(isLabourerActiveOnDay(res.nextDayStatusMap, CONTRACTOR_ID, '2026-11-30', sonu2, true), true);
  // Also works when querying by serverId UUID
  assert.equal(isLabourerActiveOnDay(res.nextDayStatusMap, CONTRACTOR_ID, '2026-11-30', sonu1.serverId, true), false);
  assert.equal(isLabourerActiveOnDay(res.nextDayStatusMap, CONTRACTOR_ID, '2026-11-30', sonu2.serverId, true), true);
}

// Case 9: labourerFromServer preserves serverId UUID alongside local_id
{
  const mapped = labourerFromServer({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    local_id: 'LH_LAB_001',
    name: 'Rahul',
    active_status: true,
    join_date: '2026-10-01',
  });
  assert.equal(mapped.id, 'LH_LAB_001');
  assert.equal(mapped.serverId, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
}

// Case 10: Source wiring verification (no stale dayStatusList, no master mutation, offline queueing)
{
  const ctxSrc = fs.readFileSync('LabourHisaab/src/context/LabourHisaabContext.js', 'utf8');
  const toggleSection = ctxSrc.slice(
    ctxSrc.indexOf('const toggleLabourerStatus'),
    ctxSrc.indexOf('const setDailyLabourSelection')
  );
  assert.ok(toggleSection.includes('dayStatusListRef.current'), 'toggleLabourerStatus must read dayStatusListRef.current');
  assert.ok(toggleSection.includes('applySingleLabourerDayStatus'), 'toggleLabourerStatus must use applySingleLabourerDayStatus');
  assert.ok(toggleSection.includes('dayStatusSyncQueueRef.current'), 'toggleLabourerStatus must queue offline/failed syncs');
  assert.equal(toggleSection.includes('labourDatabaseService.toggleLabourerActive'), false, 'toggleLabourerStatus must not mutate master active status');

  const listSrc = fs.readFileSync('LabourHisaab/src/screens/LabourListScreen.js', 'utf8');
  assert.ok(listSrc.includes('togglingIds'), 'LabourListScreen must track togglingIds per labourer ID');
  assert.ok(listSrc.includes('key={lab.id}'), 'LabourListScreen must key rows by permanent lab.id');
}

console.log('✅ PASS: LH-LABOUR-STATUS-MAPPING-FIX-01 all regression checks passed.');
