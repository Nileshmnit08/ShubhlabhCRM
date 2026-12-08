import { spawnSync } from 'child_process';

const suites = [
  'LabourHisaab/tests/runAllTests.js',
  'LabourHisaab/tests/test_lh_daily_labour_engine_02.mjs',
  'LabourHisaab/tests/test_lh_labour_lifecycle_fix_03.mjs',
  'LabourHisaab/tests/test_lh_reports_audit_fix_04.mjs',
  'LabourHisaab/tests/test_lh_active_status_fix_05.mjs',
  'LabourHisaab/tests/test_lh_sync_validation_fix_06.mjs',
  'LabourHisaab/tests/test_lh_settlement_crash_fix_07.mjs',
  'LabourHisaab/tests/test_lh_labour_distribution_e2e_08.mjs',
  'LabourHisaab/tests/test_lh_final_regression_audit_09.mjs',
  'LabourHisaab/tests/test_lh_report_active_labour_count_fix_10.mjs',
  'LabourHisaab/tests/test_lh_equal_distribution_critical_fix_11.mjs',
  'LabourHisaab/tests/test_lh_historical_daily_redistribution_audit_12.mjs',
  'LabourHisaab/tests/test_lh_crm_mobile_period_reconciliation_13.mjs',
  'LabourHisaab/tests/test_lh_november_mobile_crm_reconciliation_14.mjs',
  'LabourHisaab/tests/test_lh_daily_labour_selection_persistence_01.mjs',
  'LabourHisaab/tests/test_lh_daily_expense_default_zero_01.mjs',
  'LabourHisaab/tests/test_lh_offline_sync_recovery_01.mjs',
  'LabourHisaab/tests/test_lh_daily_payment_crash_fix_01.mjs',
  'LabourHisaab/tests/test_lh_sync_database_repair_01.mjs',
  'LabourHisaab/tests/test_lh_labour_status_mapping_fix_01.mjs'
];

let totalPassed = 0;
let totalFailed = 0;

for (const s of suites) {
  const res = spawnSync('node', [s], { encoding: 'utf8' });
  const ok = res.status === 0;
  if (ok) {
    totalPassed++;
    console.log('✅ PASS: ' + s);
  } else {
    totalFailed++;
    console.log('❌ FAIL: ' + s);
    console.log(res.stderr || res.stdout);
  }
}

console.log('\n======================================================');
console.log(`TOTAL SUITES: ${totalPassed} PASSED, ${totalFailed} FAILED`);
console.log('======================================================');
process.exit(totalFailed > 0 ? 1 : 0);
