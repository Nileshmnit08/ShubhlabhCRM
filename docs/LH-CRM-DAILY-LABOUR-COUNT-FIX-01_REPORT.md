# LH-CRM-DAILY-LABOUR-COUNT-FIX-01 Final Report

## 1. Root Cause
1. **SQL View `public.v_lh_daily_registers` (Proposal `253`):** Computed `labourer_count` as `COUNT(DISTINCT a.labourer_id)` across `labour_work_allocations` without excluding labourers marked `is_active = false` in `labour_daily_labourer_status` or `allocated_amount = 0` allocation rows.
2. **CRM Review Totals (`registerTotals` & `registerTimeline` in `app/src/lib/labourApprovals.js`):** Counted `new Set(lines.map(l => l.labourer_id)).size` across all `v_labour_work_lines` rows, including `allocated_amount = 0` rows for inactive labourers.

## 2. Exact Files & Functions Responsible
- [labourApprovals.js](file:///d:/ShubhLabhCRM/app/src/lib/labourApprovals.js) — Added `getWorkingLabourerIds` and `applyWorkingCountsToRegisters`; updated `registerTotals` and `registerTimeline` to count only distinct working labourers (`is_active !== false` and `allocated_amount > 0` or explicitly `is_active === true`).
- [LabourHisaabApprovals.jsx](file:///d:/ShubhLabhCRM/app/src/pages/LabourHisaabApprovals.jsx) — Updated `load()` to fetch `v_labour_work_lines` + `labour_daily_labourer_status` in 2 batched range queries and reconcile `labourer_count`; updated `openRegister()` to fetch `labour_daily_labourer_status` for the register date and pass it to `registerTotals` / `registerTimeline`.
- [270_fix_v_lh_daily_registers_working_count.sql](file:///d:/ShubhLabhCRM/supabase/proposals/270_fix_v_lh_daily_registers_working_count.sql) & [270_rollback_fix_v_lh_daily_registers_working_count.sql](file:///d:/ShubhLabhCRM/supabase/proposals/270_rollback_fix_v_lh_daily_registers_working_count.sql) — Additive SQL proposal (not yet applied to production) to fix `v_lh_daily_registers.labourer_count` at the view level as well.
- [labourDailyWorkingCount.test.mjs](file:///d:/ShubhLabhCRM/app/src/lib/__tests__/labourDailyWorkingCount.test.mjs) — Automated tests covering Scenarios A–F.

## 3. Live Reconciliation Evidence (`Ajay` · `2026-12-30`)
- **Contractor:** `Ajay` (`82e00254-1ee5-4f57-b474-414cf67d91d5`), Registered labourers: `12`.
- **LabourHisaab Daily Status (`2026-12-30`):** `Sonu` (`8cc3264d-...`) marked `is_active: false` (`7` lines with `allocated_amount = 0`); `8` working labourers (`Vinay`, `Goldan`, `Sumit`, `Aditya`, `Amit`, `Prahlad.suraj`, `Kamlesh`, `Sonu 1`) with positive allocations totaling `₹3,462.30`.
- **Before Fix:** `v_lh_daily_registers.labourer_count` = **`9`**, Review modal = **`9`**.
- **After Fix:** Approvals table = **`8`**, Review modal = **`8`**, Total wage = **`₹3,462.30`** (unchanged).

## 4. Tests & Build Results
- **Unit & Scenario Tests (`node --test app/src/lib/__tests__/*.test.mjs`):** `266` passed, `0` failed across `31` suites.
- **Live Supabase Reconciliation Check:** Verified `Ajay` `2026-12-30` (`raw: 9 -> fixed table: 8 | fixed review: 8 | total_amount: 3462.3`).
- **CRM Production Build (`cd app; npm.cmd run build`):** Passed (`✓ built in 49.66s`, exit code `0`).
- **Device Testing:** Not applicable to CRM web page; no mobile code was modified in this sprint.

## 5. Remaining Blockers
- Optional: Owner approval to run [270_fix_v_lh_daily_registers_working_count.sql](file:///d:/ShubhLabhCRM/supabase/proposals/270_fix_v_lh_daily_registers_working_count.sql) in Supabase SQL Editor so direct SQL queries on `v_lh_daily_registers` also return `8` without client-side reconciliation (the CRM page already shows `8` immediately).
