# SL-COMPOSITION-OPENING-COSTING-02 — Delivery Report (2026-12-10)

**Status: built and tested locally. Not yet released.** The database proposal is not applied, nothing is deployed, and the composition screens have not been exercised end to end on a device. The sprint's acceptance criteria are therefore not yet met on live data.

## 1. Architecture
See [SL-COMPOSITION-OPENING-COSTING-02-ARCHITECTURE-IMPACT.md](SL-COMPOSITION-OPENING-COSTING-02-ARCHITECTURE-IMPACT.md).

## 2. Database
`supabase/proposals/267_sprint_SL_COMPOSITION_OPENING_COSTING_02.sql` (rollback alongside, which deletes all composition data).

- Tables: `composition_openings`, `composition_opening_ingredients`, `composition_opening_audit`, `composition_costings`, `composition_costing_ingredients`.
- Functions: `co_masters`, `co_save_opening`, `co_discard_opening`, `co_list_my_openings`, `co_save_costing`, plus helpers.
- Clients can only read the tables; all writes go through the functions. No existing object is altered.

## 3. LabourHisaab files
- New: `src/screens/CompositionListScreen.js`, `src/screens/CompositionEditorScreen.js`, `src/components/{SideMenu,SearchPickerModal,compositionUi}.js`, `src/context/CompositionContext.js`, `src/services/CompositionSync.js`, `src/utils/composition.js`, `tests/test_composition_opening_01.mjs`
- Changed: `App.js` (provider), `src/navigation/RootNavigator.js` (two screens), `src/screens/HomeScreen.js` (menu button)

## 4. CRM files
- New: `src/pages/CompositionCosting.jsx`, `src/lib/compositionCosting.js`, `src/lib/compositionReport.js`, `src/lib/__tests__/compositionCosting.test.mjs`
- Changed: `src/App.jsx` (admin route), `src/lib/navConfig.js` (menu item under Operations)

## 5. Screens
CRM screenshots (against mocked data) and a sample PDF are in `SL-COMPOSITION-OPENING-COSTING-02-screenshots/`. There are **no phone screenshots**.

## 6. Synchronisation
- Every change is saved on the phone first. Queued records upload on save, on returning to the app, and every 30 s.
- Ids are created on the phone, so retries do not duplicate records.
- A submitted record stays "Submit pending sync" until the database confirms it. CRM costs only confirmed, submitted records.
- If a record changed elsewhere, the supervisor chooses "Keep mine" or "Use server copy". Nothing is overwritten silently.
- Corrections to a submitted record need a reason; old and new values are logged and shown in CRM.

## 7. Calculation
- Ingredient weight = bag weight × bags. Amount = kg × rate, rounded to paise. Per-kg figures = total ÷ quantity, rounded to 2 decimals.
- The database computes saved figures from the saved opening. CRM computes the same way for the live preview.
- Suggested rate = latest quote dated on or before the production date, converted from Quintal / MT / Kg to ₹/kg. Bag quotes are skipped. It is applied only when tapped.
- Every save is a new revision. A later price change does not affect saved costings.

## 8. Tests run
| Test | Result |
|---|---|
| Proposal 267 on a local in-process PostgreSQL, driven by the real phone sync module and CRM calculation (`supabase/tests/267_composition_e2e.test.mjs`) | 10/10 |
| LabourHisaab test files (including 6 new composition tests), run from the repo root | 25/25 |
| LabourHisaab `tests/runAllTests.js` | 95/95 |
| CRM `src/lib/__tests__` (including 6 new) | 226/226 |
| CRM page in a real browser with mocked Supabase: rates, totals, save, reopen after a price change, PDF export | Passed, no page errors |

The local database used stand-in tables for users, masters and `is_admin()`. It does not prove behaviour against the live schema or its existing policies. The Print button was not clicked in the browser run (it uses the same PDF as Export).

## 9. Mobile build
`gradlew assembleRelease` succeeded: `LabourHisaab/android/app/build/outputs/apk/release/app-release.apk` (about 32 MB), and its bundle contains the new screens. Version is still 1.0.0 (code 1) and it is signed with the debug key, as configured before. **Installed on a Redmi Note 5 Pro on 2026-12-10** with `adb install -r` (existing data kept). The app launches, loads its existing 227 entries and shows the new side menu item. The composition screens were not exercised there.

## 10. CRM build
`npm run build` succeeded. **Not deployed.**

## 11. Deployment
1. In Supabase, check that `handle_new_user()` no longer creates new sign-ups as `Admin`. Check that the sample price rows from migration 107 are not mistaken for real prices.
2. Run proposal 267 in the SQL editor.
3. Make sure each supervisor is an approved LabourHisaab operator or an active contractor member (Owner / Manager / Operator).
4. Deploy the CRM.
5. Install the APK on one phone. Record A1 5×50, B1 2×100, C1 4×25 (550 kg), submit, then cost it in CRM at ₹35 / ₹28 / ₹32.
6. Also try on that phone: draft in flight mode, reconnect, and one correction.

## 12. Limitations
- The approved UI snapshot was not provided; layouts follow the written brief.
- The phone app had no left menu, so one was added, opened from Home. Bottom tabs are unchanged.
- Corrections are made on the phone (by the supervisor, or a CRM admin signed in there who owns the record). CRM shows the history but has no editing screen for openings.
- The phone lists the signed-in supervisor's latest 100 records, so an admin cannot correct another supervisor's record from the phone either.
- Customers and raw materials used in a record can no longer be hard-deleted.
- Drafts can be entered offline only after one online sync has downloaded the lists.
