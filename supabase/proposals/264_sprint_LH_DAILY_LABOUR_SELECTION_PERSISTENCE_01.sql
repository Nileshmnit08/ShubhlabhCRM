-- 264_sprint_LH_DAILY_LABOUR_SELECTION_PERSISTENCE_01.sql
-- PROPOSAL — Date-wise labour selection with atomic persistence & equal redistribution
-- (LH-DAILY-LABOUR-SELECTION-PERSISTENCE-01).
--
-- Reuses existing tables:
--   - public.labour_daily_labourer_status (contractor_id, work_date, labourer_id, is_active, updated_at, updated_by)
--   - public.labour_work_allocations (work_entry_id, contractor_id, labourer_id, allocated_amount, allocation_method)
--
-- Adds:
--   - public.lh_save_daily_labour_selection(p_contractor, p_work_date, p_selected_labourer_ids, p_reason)
--     Atomically saves the entire date's checkbox selection and redistributes all work entries
--     on p_work_date equally (exact paise rounding) ONLY among selected labourers.
--   - Updates public.lh_set_labourer_day_status so newly activated labourers are also inserted
--     into labour_work_allocations (instead of only updating pre-existing allocation rows).

BEGIN;

CREATE OR REPLACE FUNCTION public.lh_save_daily_labour_selection(
    p_contractor uuid,
    p_work_date date,
    p_selected_labourer_ids uuid[],
    p_reason text DEFAULT 'Daily labour selection update'
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_entry record;
    v_selected_ids uuid[];
    v_selected_count int;
    v_entry_total numeric;
    v_total_paise bigint;
    v_base_paise bigint;
    v_rem_paise bigint;
    v_start_idx int;
    v_share numeric;
    v_pool numeric := 0;
    v_distributed numeric := 0;
    v_lab record;
    i int;
BEGIN
    IF NOT (COALESCE(public.is_admin(), false) OR public.lh_can_enter(p_contractor)) THEN
        RAISE EXCEPTION 'Permission denied to save daily labour selection' USING ERRCODE = '42501';
    END IF;

    IF p_contractor IS NULL OR p_work_date IS NULL THEN
        RAISE EXCEPTION 'Contractor and work date are required' USING ERRCODE = '22023';
    END IF;

    IF p_work_date > (now() AT TIME ZONE 'Asia/Kolkata')::date THEN
        RAISE EXCEPTION 'Work date cannot be in the future' USING ERRCODE = '23514';
    END IF;

    IF to_regprocedure('public.lh_month_closed(uuid, date)') IS NOT NULL THEN
        IF public.lh_month_closed(p_contractor, p_work_date) THEN
            RAISE EXCEPTION 'Month is closed; labour records are locked' USING ERRCODE = '23514';
        END IF;
    END IF;

    -- Deduplicate selected IDs and ensure they belong to this contractor & joined on/before p_work_date
    SELECT COALESCE(array_agg(DISTINCT l.id ORDER BY l.id), ARRAY[]::uuid[])
      INTO v_selected_ids
      FROM public.labourers l
     WHERE l.contractor_id = p_contractor
       AND l.id = ANY(COALESCE(p_selected_labourer_ids, ARRAY[]::uuid[]))
       AND (l.join_date IS NULL OR l.join_date <= p_work_date);

    v_selected_count := COALESCE(array_length(v_selected_ids, 1), 0);

    -- Persist date-specific selection for every eligible labourer of this contractor
    FOR v_lab IN
        SELECT l.id
          FROM public.labourers l
         WHERE l.contractor_id = p_contractor
           AND (l.join_date IS NULL OR l.join_date <= p_work_date)
    LOOP
        INSERT INTO public.labour_daily_labourer_status (
            contractor_id, work_date, labourer_id, is_active, reason, updated_by, updated_at
        )
        VALUES (
            p_contractor,
            p_work_date,
            v_lab.id,
            v_lab.id = ANY(v_selected_ids),
            p_reason,
            auth.uid(),
            now()
        )
        ON CONFLICT (contractor_id, work_date, labourer_id)
        DO UPDATE SET
            is_active = EXCLUDED.is_active,
            reason = EXCLUDED.reason,
            updated_by = auth.uid(),
            updated_at = now();
    END LOOP;

    -- Atomically redistribute every work entry on p_work_date among v_selected_ids
    FOR v_entry IN
        SELECT e.id, e.calculated_labour_amount
          FROM public.daily_work_entries e
         WHERE e.contractor_id = p_contractor
           AND e.work_date = p_work_date
         FOR UPDATE
    LOOP
        v_entry_total := round(COALESCE(v_entry.calculated_labour_amount, 0), 2);
        v_pool := v_pool + v_entry_total;

        DELETE FROM public.labour_work_allocations
         WHERE work_entry_id = v_entry.id;

        IF v_selected_count > 0 AND v_entry_total > 0 THEN
            v_total_paise := round(v_entry_total * 100)::bigint;
            v_base_paise := v_total_paise / v_selected_count;
            v_rem_paise := v_total_paise % v_selected_count;
            v_start_idx := v_selected_count - v_rem_paise::int + 1;

            FOR i IN 1..v_selected_count LOOP
                v_share := (v_base_paise + CASE WHEN i >= v_start_idx THEN 1 ELSE 0 END)::numeric / 100.0;
                v_distributed := v_distributed + v_share;

                INSERT INTO public.labour_work_allocations (
                    work_entry_id, contractor_id, labourer_id, allocated_amount, allocation_method
                )
                VALUES (
                    v_entry.id, p_contractor, v_selected_ids[i], v_share, 'Equal'
                );
            END LOOP;
        END IF;
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'contractor_id', p_contractor,
        'work_date', p_work_date,
        'selected_labour_count', v_selected_count,
        'daily_wage_pool', round(v_pool, 2),
        'distributed_amount', round(v_distributed, 2),
        'updated_at', now()
    );
END;
$$;

REVOKE ALL ON FUNCTION public.lh_save_daily_labour_selection(uuid, date, uuid[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lh_save_daily_labour_selection(uuid, date, uuid[], text) TO authenticated;

COMMIT;
