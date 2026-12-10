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

## Update 2026-12-10 — Add New Raw Material from the phone

**Status: built and tested locally. Proposal 268 not applied; the new screens have not been run on a device.**

**What the supervisor gets:** "+ नया कच्चा माल जोड़ें (Add New Raw Material)" under the material field and at the bottom of the material list. Form: name (required), code, category, default bag weight, unit (kg), remarks. The new material is selected at once and the composition record is kept.

**Where it is saved:** the existing `raw_materials` master. Proposal `268_sprint_SL_COMPOSITION_ADD_RAW_MATERIAL.sql` adds four nullable columns (default bag weight, created by, creator name, request id), adds `co_create_material`, and extends `co_masters`. The master has no approval workflow, so a new material is active immediately.

**Defaults to check**
- Blank code gets the next `RM-nnn`.
- Name matching ignores case and spaces, against both English and Hindi names. An inactive match is reported, not reactivated.
- `daily_tracking_required` is off, so it stays out of daily price tracking until an admin turns it on.
- A name typed once is used for both English and Hindi names. Category is optional on the phone, but the CRM edit form asks for one on the next edit.
- Like any active material, it is visible by name in the order app's market list.
- These checks apply to the phone path. The existing table policy (112) still lets any signed-in user write to `raw_materials` directly.

**Offline:** the material is kept on the phone as Pending Sync with a temporary id. On reconnect it is created first, the ingredient lines are re-pointed to the master id, then the record uploads. A record is never uploaded with a temporary id.

**Tests run**
| Test | Result |
|---|---|
| `268_composition_material_e2e.test.mjs` (local PGlite, stand-in tables) | 6/6 |
| `267_composition_e2e.test.mjs` | 10/10 |
| LabourHisaab test files / `runAllTests.js` | 25/25, 95/95 |
| `gradlew assembleRelease` | succeeded |

Not tested: the new form on a phone, the CRM screens showing a phone-created material, and anything against live Supabase.

**Release:** apply 267, then 268; install the new APK; add one material online and one in flight mode, then confirm both in CRM Raw Material Master and Composition Costing.

The APK with Add New Raw Material was installed on the Redmi Note 5 Pro on 2026-12-10 at 09:13 (data kept; app launched, 238 entries loaded). The New Opening screen showed a supervisor name that the app can only get from `co_masters`, so proposal 267 appears to have been applied by then (inferred, not verified in the database). The add-material form was not exercised.

## Update — LH-MIGRATION-268-STATUS-MISMATCH-FIX-01

**Root cause:** proposal 268 has no effect on the project the app uses (`fwkjddflpzkowlawkmka`). The warning is accurate.

**Checked live with the anon key (read-only):**
- 267: `co_masters`, `co_can_open`, `co_list_my_openings` and `composition_openings` exist (permission denied to anon, as designed).
- 268: `co_create_material` is not found, and `default_bag_weight_kg`, `created_by`, `created_by_name`, `client_request_id` do not exist on `raw_materials`. Not partial, not a schema-cache problem.
- `LabourHisaab/.env`, `app/.env` and the installed APK all name this same project.

**Migration tracking:** proposals are applied by hand and the repository has no migrations folder. The app keeps no migration status; it shows the message each time the API answers PGRST202 for the function. So there is no record to repair and no cached status.

**Not determined:** why the developer saw it as applied (another project, an error that rolled back the transaction, or the rollback file run afterwards).

**To fix:** run `268_sprint_SL_COMPOSITION_ADD_RAW_MATERIAL.sql` (whole file) in that project's SQL editor, then `268_verify_...sql`; every row must show `ok = true`. A material that showed Failed on the phone is retried automatically.

**Changed:** added `268_verify_...sql` and one test for the not-applied then applied case (database tests 17/17). No app code change, so no new APK. Saving a material on the phone against live Supabase is still untested.

**Resolved 2026-12-10:** 268 was then run; the verify script returned `ok = true` on all 12 checks, and the API of `fwkjddflpzkowlawkmka` now finds `co_create_material` and the new columns. Saving a material from the phone is still to be tested.

## Update 2026-12-10 — LH-COMPOSITION-ROLE-ACCESS-01

**Status: built and tested locally. Proposal 269 not applied; the new APK is not installed. Until both are done, supervisors can still retrieve their submitted records.**

**Roles used:** the existing ones. Admin = `public.is_admin()` (`app_users.role = 'Admin'`, active). Data entry = approved LabourHisaab operator or contractor Owner/Manager/Operator who is not Admin.

**Server (269)**
- Non-admins can read only their own drafts (openings and ingredients). Audit history is admin only.
- Submitting returns a receipt without ingredients or totals. Later changes by a non-admin are refused.
- Admin and CRM costing access is unchanged. No row is changed or deleted.
- Re-running 267 or 268 would undo it; run 269 again.

**Phone**
- Home shows New Opening and the user's own unfinished drafts (party, date, batch, status only).
- A submitted record is locked at once and removed when the server accepts it. Records cached by the previous version are removed.
- If the same record was already submitted from another phone, unsent edits stay on the phone, unreadable, until dismissed.
- Admins get "All Records": search by customer, batch, date; full detail; correction with a reason (online only, not stored on the phone).

**Important — check before relying on this:** the repository's sign-up trigger (`08_sprint_8_fixes_schema.sql`) creates every new account as `Admin`. Any labourer or supervisor account with that role has full visibility. Run `269_accounts_check_...sql`. The trigger was not changed.

**Tests run:** database tests 27/27 (local PGlite, stand-in tables; the two 267 tests that assumed the phone keeps submitted records were rewritten), LabourHisaab 25/25 and 95/95, ESLint undefined/unused check clean, release APK builds.

**Not tested:** the screens on a phone, the admin search against the live API, CRM Composition Costing on a live record.

**Release:** run 269, then its verify script (all `ok = true`), then the accounts check; install the new APK on every phone.

## Update 2026-12-10 — LH-COMPOSITION-BRAND-MESH-MASTER-01

**Status: built and tested locally. Later on 2026-12-10: the live API shows 270 applied (its verify output has not been seen) and the 10:19 APK is installed on the connected phone, where it launches without errors; the new screens are not yet exercised. CRM deployment not done here.**

**Master data**
- No brand master existed (the CRM `products` table is the sales product list), so 270 adds `brands`, shared by all customers.
- Brand names are unique ignoring capitals and all spaces ("Gold Feed" = "goldfeed"). Brands are switched off, never deleted.
- Mesh / product type (Molasses, Dry Powder Mesh, Pellet-Based Mesh) and Molasses grade (Low, Medium, High) are stored as codes in two tables. A CRM admin can extend them in the database; there is no screen for that.

**Phone:** New Opening now asks Party, Brand (search, "+ Add New Brand", works offline), Type, Grade (Molasses only), then the existing fields. Brand and type, and grade for Molasses, are required to submit.

**CRM:** Composition Costing filters by customer, brand, type, grade (Molasses only), production date range and batch, with a results table including costing status. The summary and PDF show brand, type and grade. A Brand master panel (add, rename, activate, deactivate) is at the bottom of the page.

**History:** each opening and saved costing keeps the brand and type names it was made with, so a rename does not alter them. Records made before 270 stay unclassified and never match a brand, type or grade filter.

**Access:** unchanged from 269. The brand table is admin only; supervisors get the active list and add through a function.

**Unchanged:** the same party, date and batch number is still refused as a duplicate, even for a different brand.

**Tests run:** database tests 40/40 (local PGlite with stand-in tables, 13 new), LabourHisaab 25/25 and 95/95, CRM costing helpers 8/8, ESLint undefined/unused check on the changed phone files, CRM page driven against a mocked Supabase, CRM build, release APK build. The 269 verify script was narrowed to the opening and costing tables so the new type tables do not fail it.

**Not tested:** the new screens on a phone, brand panel buttons, CRM against the live database, a live phone-to-CRM round trip.

**Release order**
1. Apply `270_sprint_...sql`, then `270_verify_...sql` (all `ok = true`).
2. Deploy the CRM.
3. Install the new APK on every phone straight away: after 270 an older app cannot submit (no brand), and the new app cannot create a brand before 270. A submission rejected this way stays on the phone and can be opened, completed and resubmitted with the new app.
