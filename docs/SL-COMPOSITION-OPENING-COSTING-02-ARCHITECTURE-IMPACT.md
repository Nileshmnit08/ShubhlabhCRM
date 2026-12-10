# SL-COMPOSITION-OPENING-COSTING-02 — Architecture Impact Report

## What exists today
| Area | Finding |
|---|---|
| LabourHisaab | Expo / React Native, `LabourHisaab/`. Bottom tabs + stack. **No left-side menu.** Offline-first: AsyncStorage, `CloudSync.js` with an injected adapter, Supabase Auth sign-in from Settings. |
| CRM | Vite + React, `app/`. Sidebar renders from `src/lib/navConfig.js`; admin pages sit inside `AdminRoute`. jsPDF is already used for exports. |
| Customer master | `public.crm_parties` (`id`, `display_name`, `city`). |
| Raw material master | `public.raw_materials` (`id`, `name_en`, `name_hi`, `code`, `active`). |
| Price history | `raw_material_price_entries`: broker quotes per Quintal / MT / Kg / Bag with `entry_date`, `status`, `is_deleted`. |
| Production / composition module | **None.** Nothing to reuse or duplicate. |
| Supervisor identity | Supabase Auth user; approved LabourHisaab operators (`lh_operators`) or contractor members (`contractor_members`). |

## Decisions
- **Masters are reused, never copied.** Records hold `customer_id` and `raw_material_id`, plus a name snapshot for history.
- **Phone users get names only.** An RPC returns customer and raw-material id + name. No change to `crm_parties` or `raw_materials` access rules.
- **Writes go through database functions.** The tables are read-only to clients. Totals and costs are computed by the database, so CRM cannot supply its own quantities.
- **Controlled revisions.** A submitted opening changes only with a reason, and old/new values are logged. Every costing save is a new immutable revision.
- **Retry-safe sync.** The phone generates ids; resending the same content does nothing; a stale revision is refused.
- **Rates are suggestions.** The latest quote dated on or before the production date is offered; the rate actually used is stored with the costing.
- **Menu.** LabourHisaab gets a slide-in left menu opened from Home (bottom tabs unchanged). CRM gets "Composition Costing" under Operations, admin-only.
- **No new dependencies. Labour calculations, payments, settlements and reports are untouched.**

## Impact
- Database: five new tables and new functions in one proposal (`267`), with rollback. No existing table, policy or function is altered. **Not applied by this work.**
- Behaviour change once applied: a customer or raw material used in a composition record can no longer be hard-deleted.

## Risks found during inspection
1. **The approved UI snapshot was not attached** and is not in the repository. Screens follow the written brief and each app's existing style.
2. The repo's `handle_new_user()` makes every new sign-up a CRM `Admin` (Phase 0 finding). If that is still live, any new account can read costing data. Verify before release.
3. Migration `107` seeds a year of **random sample prices** for Maize, Soybean Meal and Wheat Bran. If those rows are still live, suggested rates for these materials are fake. Rates are therefore never applied without an explicit tap.
4. The live database schema is unverified; migrations are applied by hand.
