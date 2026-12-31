-- Rollback for 270_fix_v_lh_daily_registers_working_count.sql
-- Reverts v_lh_daily_registers.labourer_count to proposal 253 definition.
BEGIN;
CREATE OR REPLACE VIEW public.v_lh_daily_registers WITH (security_invoker = true) AS
SELECT r.id, r.contractor_id, c.name AS contractor_name, r.work_date, r.status, r.revision,
       r.rejection_reason, r.decided_by, r.decided_at, r.created_at, r.updated_at,
       (SELECT count(*) FROM public.daily_work_entries e WHERE e.contractor_id = r.contractor_id AND e.work_date = r.work_date)::int AS entry_count,
       (SELECT COALESCE(sum(e.calculated_labour_amount), 0) FROM public.daily_work_entries e WHERE e.contractor_id = r.contractor_id AND e.work_date = r.work_date) AS total_amount,
       (SELECT count(DISTINCT a.labourer_id) FROM public.labour_work_allocations a JOIN public.daily_work_entries e ON e.id = a.work_entry_id
         WHERE e.contractor_id = r.contractor_id AND e.work_date = r.work_date)::int AS labourer_count,
       la.revision      AS last_approved_revision,
       la.decided_at    AS last_approved_at,
       la.total_amount  AS last_approved_total,
       (r.status = 'Pending' AND la.id IS NOT NULL) AS edited_after_approval
  FROM public.labour_daily_registers r
  JOIN public.contractors c ON c.id = r.contractor_id
  LEFT JOIN LATERAL (SELECT s.id, s.revision, s.decided_at, s.total_amount FROM public.labour_daily_register_snapshots s
                      WHERE s.register_id = r.id AND s.decision = 'Approved' ORDER BY s.decided_at DESC, s.id DESC LIMIT 1) la ON true;
COMMIT;
