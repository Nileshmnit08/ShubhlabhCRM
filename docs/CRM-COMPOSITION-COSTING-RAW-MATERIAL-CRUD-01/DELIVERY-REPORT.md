# CRM-COMPOSITION-COSTING-RAW-MATERIAL-CRUD-01 — delivery report (2026-12-10)

**Status: built, tested locally and pushed to `localWork`. Not complete: proposal 271 is not applied (the live API does not have the new function yet), so the page works with rates only, and the new workflow is untested on live data.**

## 1. Limitation
Costing quantities were copied from the supervisor's opening, and the save function (`co_save_costing`) accepted only rates. Rows could not be changed, added or removed.

## 2. Files
- `app/src/pages/CompositionCosting.jsx`: working formulation, Actions column, Add button, removed-lines list, reason field, adjustment history.
- `app/src/components/CostingLineDialog.jsx` (new): add/edit form and delete confirmation.
- `app/src/lib/compositionCosting.js`: quantity, validation and carry-over rules.
- `app/src/lib/compositionReport.js`: PDF notes removed lines; changed rows are marked.
- Tests: `app/src/lib/__tests__/compositionCosting.test.mjs`, `supabase/tests/271_composition_costing_crud_e2e.test.mjs`.

## 3. Database (proposal 271, with rollback and verify scripts)
- `composition_costing_ingredients`: line key, adjustment (Original / Edited / Added), manual-quantity flag, remarks, and the opening values each line came from.
- `composition_costings`: opening lines left out, and the reason.
- New `composition_costing_audit` (admin read only).
- New function `co_save_costing_lines`. `co_save_costing` is unchanged.
- No opening table or raw material master row is written.

## 4. Add and edit
- Raw material is chosen from the active master by name or code. Changing it drops the old rate and fills the Price Master rate if there is one.
- Quantity is recalculated when bags or bag weight change. It can then be typed by hand and is marked "Manual qty".
- "Save Changes" updates the screen only. **Save Costing** stores everything as one new revision.

## 5. Delete
- Confirmation names the material. The row leaves the costing only, is listed under "Removed from this costing", and can be restored.
- At least one raw material must remain.

## 6. Calculations
Totals and per-kg costs use the existing whole-paise arithmetic, recomputed by the database on save. Tests compare the two. Additional costs are not reset by row changes.

## 7. Audit and revisions
- Every save is a new revision; earlier revisions are never changed.
- The audit records action, opening value, previous and new values (bags, weight, quantity, rate, amount), user, time and reason.
- A reason is required when materials or quantities change, not for a rate change.
- If someone else saved a newer revision, the save is refused.
- If the supervisor's record is corrected later, corrected lines replace your adjustment to them and the page names them. Added lines stay.

## 8. Permissions
Only a CRM admin can open the page, read costing data or save, enforced by the database. There is no read-only costing role in the CRM, and none was added.

## 9. Test results
| Check | Result |
| --- | --- |
| Database tests, local PGlite with stand-in tables (267–271) | 49/49 |
| Costing helper tests | 11/11 |
| Browser run of add, edit, delete, save, reopen, PDF (mocked Supabase) | passed, no page errors |
| Previous costing flow with 271 missing (mocked) | passed, no row actions shown |
| Local `npm run build` | passed |
| Lint on the changed CRM files | no findings |
| Vercel build of `localWork` commit 708aca1 (branch deployment, three projects) | succeeded |
| Live Supabase | **not tested** |

LabourHisaab code is unchanged, so its tests were not rerun.

## 10. Screenshots (mocked data)
![Add](images/add.png)
![Edit](images/edit.png)
![Delete](images/delete.png)
![Table after changes](images/table-after-changes.png)

## Release steps
1. Apply `271_sprint_...sql` in Supabase, then `271_verify_...sql` (all `ok = true`).
2. Open the Composition Costing page on the `localWork` deployment.
3. On one test batch: edit, delete, add, save, reopen, view revision 1.
