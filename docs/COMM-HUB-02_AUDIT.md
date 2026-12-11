# COMM-HUB-02 — Database & Relationship Audit

**Date:** 2026-12-11  
**Module:** Communication Hub → Customer Communication to Sales Conversion Intelligence

---

## 1. Authoritative Entities & Relationships (SL-ORDER-SSOT)

1. **Customer Master (`public.crm_parties`):**
   - Primary Key: `id` (UUID)
   - Fields: `display_name`, `mobile`, `customer_category` / `relationship_type`, `assigned_to`.
2. **Communication & Calls (`public.crm_call_events` + `public.interactions`):**
   - `crm_call_events`: `id`, `staff_id`, `party_id` (nullable for unknown numbers), `normalized_phone`, `direction` (`INCOMING` / `OUTGOING` / `UNKNOWN`), `call_type` (`ANSWERED` / `MISSED` / `REJECTED`), `duration_seconds`, `started_at`.
   - `interactions`: `id`, `party_id`, `channel`, `outcome`, `note`, `created_at`, `created_by`.
3. **Requirements & Canonical Orders (`public.requirements` + `public.requirement_items`):**
   - Per `SL-ORDER-SSOT` (`266_fix_requirement_status_constraint_compliance.sql` & `app/src/lib/canonicalRequirements.js`), `public.requirements` is the single canonical table for both CRM/Field Assist requirements and Order App buyer orders (`party_id REFERENCES crm_parties(id)`).
   - **Requirement vs. Confirmed Order distinction:**
     - **Requirement:** Any `requirements` row (`status` not `'Cancelled'`).
     - **Confirmed Order:** `requirements` row with `status IN ('Confirmed', 'Dispatched', 'Delivered', 'Closed')` (excludes `'New'`, `'Open'`, `'Quoted'`, `'Lost'`, `'Cancelled'`).
     - **Cancelled Orders:** Explicitly excluded (`status = 'Cancelled'`).
   - **Staff Ownership:** Verified via `requirements.assigned_to` (with fallback to `requirements.created_by` only if `assigned_to` is null) — never attributed to the last caller.
4. **Dispatches (`public.requirement_dispatches`):**
   - Foreign Key: `requirement_id REFERENCES public.requirements(id) ON DELETE CASCADE`.
   - Business Date: `dispatch_date` (`DATE`).
   - Net Dispatched Quantity: `quantity - COALESCE(return_quantity, 0)` excluding `status = 'Cancelled'`.
   - Supports **Partial Dispatch** detection: `0 < dispatchedQty < requiredQty`.
5. **Purchase History (`public.tally_transactions`):**
   - Foreign Key: `crm_party_id REFERENCES public.crm_parties(id)`.
   - Used for `lastPurchaseValue` and `lastPurchaseDate` only when verified transaction rows exist.
6. **Follow-ups (`public.follow_ups`):**
   - Foreign Keys: `party_id`, `assigned_to`.

---

## 2. Ambiguous / Missing Relationships Documented
- **Unknown-number calls (`party_id IS NULL`):** Excluded from customer-wise sales attribution until explicitly linked via `identify_unknown_number` (we never guess customer identity from similar names).
- **Direct Call Attribution:** The CRM does not store a foreign key proving a specific phone call *caused* an order; all funnel metrics are explicitly labeled as **Customer Progression / Association**, not proven call attribution.
- **No Schema Changes Required:** All required relationships exist cleanly in the current Supabase schema.
