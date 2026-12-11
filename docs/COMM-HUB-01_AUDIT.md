# COMM-HUB-01 — Codebase & Data Audit

**Date:** 2026-12-11  
**Target Page:** `/communication` (`app/src/pages/CommunicationDashboard.jsx`)

---

## 1. Existing Architecture & Database Objects

### Call Intelligence (`public.crm_call_events`)
- **Defined in:** `134_sprint_COMM_01_call_intelligence.sql`, `135_sprint_COMM_03_customer_phone_matching.sql`, `138_sprint_COMM_06_grouped_history.sql`.
- **Available fields:** `id`, `staff_id`, `party_id`, `phone_number`, `normalized_phone`, `direction` (`INCOMING` / `OUTGOING` / `UNKNOWN`), `call_type` (`ANSWERED` / `MISSED` / `REJECTED` / `UNKNOWN`), `started_at`, `ended_at`, `duration_seconds`, `device_event_id` (unique `(staff_id, device_event_id)` idempotency constraint), `source` (`android_call_log`), `match_status`.
- **Authoritative Grouped RPC:** `public.get_communication_dashboard_grouped(p_start_date, p_end_date, p_staff_id, p_search, p_sort_key, p_sort_direction, p_limit, p_offset)` returns phone-grouped conversations with `events_json` preserving every individual call record, plus `grand_total_calls`, `grand_incoming`, `grand_outgoing`, `grand_missed`, `grand_talk_seconds`, `grand_known`, `grand_unknown`.
- **Identify Unknown Number RPC:** `public.identify_unknown_number(p_norm_phone, p_party_id, p_party_name)` links unknown phone numbers to existing `crm_parties` or creates a new customer.
- **RLS:** Staff can insert/select own `crm_call_events`; Admins can view all (`is_admin()`).

### Manual Interactions (`public.interactions`)
- **Used in:** `app/src/pages/Customers/View.jsx` (`v_customer_timeline` in `147_sprint_COMM_06_integrate_calls.sql`).
- **Available fields:** `id`, `party_id`, `channel` (`Call` / `WhatsApp` / `Visit`), `outcome`, `note`, `created_at`, `created_by`.
- **Distinction:** Kept completely separate from automatic `crm_call_events` — manual interaction logs never create duplicate `crm_call_events` rows.

### Follow-ups (`public.follow_ups`)
- **Defined in:** `09_sprint_9_follow_ups_schema.sql` & `148_sprint_COMM_07_missed_followups.sql`.
- **Available fields:** `id`, `party_id`, `assigned_to`, `due_at` (`TIMESTAMPTZ`), `follow_up_date` (`DATE`), `reason`, `priority`, `notes`, `follow_up_type`, `status` (`Pending` / `Completed` / `Cancelled`), `created_at`, `updated_at`.
- **Derived Statuses:** `Due Today` and `Overdue` are derived in UI/helpers from `status === 'Pending'` + IST date of `due_at || follow_up_date`, avoiding redundant stored status columns.

### Staff & Customer Masters
- **Staff:** `public.app_users` (`id`, `display_name`, `email`, `role`, `is_active`).
- **Customers:** `public.crm_parties` (`id`, `display_name`, `mobile`).

---

## 2. Existing vs. Required Functionality

| Capability | Existing Status | Action Needed |
|---|---|---|
| Grouped call log via `get_communication_dashboard_grouped` | **Exists** | Reuse & preserve; do not replace RPC or table |
| Identify unknown number modal (`identify_unknown_number`) | **Exists** | Enhance with searchable customer picker & duplicate check |
| 4-Tab Communication Hub (`Overview`, `Call History`, `Follow-ups`, `Staff Performance`) | **Missing** | Implement tabbed hub layout matching design reference |
| 6 KPI Cards + real previous-period comparison (only when data exists) | **Partial** (7 flat cards, no delta) | Update to 6 cards + real optional comparison |
| Direct `tel:+91...` Call & `https://wa.me/91...` WhatsApp actions | **Missing** | Implement normalized Indian phone helpers |
| Expandable conversation rows with call timeline + latest/previous notes | **Partial** (timeline only) | Merge `interactions` notes per `party_id` |
| Right-hand **Follow-up Desk** (`Due Today`, `Overdue`, Complete action) | **Missing** | Query `follow_ups` + derive Due Today/Overdue in IST |
| Right-hand **Log Interaction** form + optional next follow-up | **Missing** | Insert to `interactions` (+ optional `follow_ups`) |
| **Today's Activity** hourly Incoming vs Outgoing chart | **Missing** | Aggregate `events_json` timestamps in IST (`Asia/Kolkata`) |
| **Staff Performance** table + click-to-filter | **Missing** | Aggregate per-staff calls, connected calls, unique customers, follow-ups due |

---

## 3. Schema Changes Required
**None.** All required fields already exist in `crm_call_events`, `interactions`, `follow_ups`, `crm_parties`, and `app_users`. No database migrations are needed.
