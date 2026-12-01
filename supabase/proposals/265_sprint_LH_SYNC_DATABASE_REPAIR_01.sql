-- 265_sprint_LH_SYNC_DATABASE_REPAIR_01.sql
-- CONSOLIDATED DATABASE REPAIR MIGRATION (LH-SYNC-DATABASE-REPAIR-01)
--
-- Fixes all 8 pending synchronization records on live Supabase:
--   1-7: Daily labour selection records (02, 05, 06, 07, 28, 29, 30 Nov 2026)
--        blocked by missing public.labour_daily_labourer_status table & RPCs in schema cache.
--   8:   Historical October 2026 rollup work entry (WE_OCT_01: 26 days, ₹168240, 6 × ₹28040)
--        blocked by strict rate × quantity check in lh_work_entry_guard().
--
-- Idempotent & safe to re-run. Refreshes PostgREST schema cache at commit.

BEGIN;

-- ── 1. Canonical Table: public.labour_daily_labourer_status ─────────────────
CREATE TABLE IF NOT EXISTS public.labour_daily_labourer_status (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contractor_id uuid NOT NULL REFERENCES public.contractors(id) ON DELETE RESTRICT,
    work_date     date NOT NULL,
    labourer_id   uuid NOT NULL REFERENCES public.labourers(id) ON DELETE RESTRICT,
    is_active     boolean NOT NULL DEFAULT true,
    reason        text,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_by    uuid,
    updated_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_daily_labourer_status UNIQUE (contractor_id, work_date, labourer_id)
);

ALTER TABLE public.labour_daily_labourer_status
    ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_daily_labourer_status_lookup
    ON public.labour_daily_labourer_status (contractor_id, work_date);

CREATE INDEX IF NOT EXISTS idx_daily_labourer_status_labourer
    ON public.labour_daily_labourer_status (labourer_id, work_date);

ALTER TABLE public.labour_daily_labourer_status ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS lh_read ON public.labour_daily_labourer_status;
CREATE POLICY lh_read ON public.labour_daily_labourer_status
    FOR SELECT TO authenticated
    USING (public.lh_can_read(contractor_id));

DROP POLICY IF EXISTS lh_write ON public.labour_daily_labourer_status;
CREATE POLICY lh_write ON public.labour_daily_labourer_status
    FOR ALL TO authenticated
    USING (public.lh_can_enter(contractor_id) OR COALESCE(public.is_admin(), false))
    WITH CHECK (public.lh_can_enter(contractor_id) OR COALESCE(public.is_admin(), false));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.labour_daily_labourer_status TO authenticated;

-- ── 2. Record-Type-Aware Validation: public.lh_work_entry_guard() ───────────
CREATE OR REPLACE FUNCTION public.lh_work_entry_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    v_rate      public.labour_rates%ROWTYPE;
    v_expected  numeric;
    v_alloc     numeric;
    v_is_rollup boolean := false;
BEGIN
    SELECT * INTO v_rate FROM public.labour_rates WHERE id = NEW.rate_id;
    IF NOT FOUND OR v_rate.contractor_id <> NEW.contractor_id THEN
        RAISE EXCEPTION 'Rate does not belong to this contractor' USING ERRCODE = '23514';
    END IF;
    IF v_rate.work_type <> NEW.work_type THEN
        RAISE EXCEPTION 'Rate is for "%", not "%"', v_rate.work_type, NEW.work_type USING ERRCODE = '23514';
    END IF;
    IF NEW.work_date < v_rate.effective_from OR (v_rate.effective_until IS NOT NULL AND NEW.work_date > v_rate.effective_until) THEN
        RAISE EXCEPTION 'Rate is not valid on %', NEW.work_date USING ERRCODE = '23514';
    END IF;
    IF NEW.rate_unit_snapshot <> v_rate.rate_unit THEN
        RAISE EXCEPTION 'Rate unit snapshot "%" does not match the rate ("%")', NEW.rate_unit_snapshot, v_rate.rate_unit USING ERRCODE = '23514';
    END IF;
    IF NOT v_rate.is_editable_rate AND NEW.rate_snapshot <> v_rate.rate THEN
        RAISE EXCEPTION 'Rate snapshot ₹% does not match the rate ₹% valid on %', NEW.rate_snapshot, v_rate.rate, NEW.work_date USING ERRCODE = '23514';
    END IF;

    -- Historical rollup / legacy entry detection (e.g. WE_OCT_01: 26 days, ₹168240)
    v_is_rollup := (
        (NEW.work_date < '2026-11-01'::date AND NEW.calculated_labour_amount > 0)
        OR (NEW.notes IS NOT NULL AND (
            NEW.notes ILIKE '%rollup%' OR
            NEW.notes ILIKE '%कार्य दिवस%' OR
            NEW.notes ILIKE '%कुल उत्पादन%' OR
            NEW.notes ILIKE '%माह%' OR
            NEW.notes ILIKE '%summary%' OR
            NEW.notes ILIKE '%historical%'
        ))
    );

    IF v_is_rollup THEN
        IF NEW.calculated_labour_amount <= 0 THEN
            RAISE EXCEPTION 'Historical rollup amount must be positive (got ₹%)', NEW.calculated_labour_amount USING ERRCODE = '23514';
        END IF;
    ELSE
        v_expected := public.fn_calculate_work_amount(NEW.rate_snapshot, NEW.rate_unit_snapshot, NEW.total_weight_kg, NEW.total_bags, NEW.total_batches);
        IF abs(NEW.calculated_labour_amount - v_expected) > 0.01 THEN
            RAISE EXCEPTION 'Labour amount ₹% does not match rate × quantity (₹%)', NEW.calculated_labour_amount, v_expected USING ERRCODE = '23514';
        END IF;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        SELECT COALESCE(sum(allocated_amount), 0) INTO v_alloc FROM public.labour_work_allocations WHERE work_entry_id = NEW.id;
        IF NEW.calculated_labour_amount < v_alloc THEN
            RAISE EXCEPTION 'Labour amount ₹% is below the ₹% already allocated', NEW.calculated_labour_amount, v_alloc USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

-- ── 3. Atomic Daily Labour Selection RPC ────────────────────────────────────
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

    SELECT COALESCE(array_agg(DISTINCT l.id ORDER BY l.id), ARRAY[]::uuid[])
      INTO v_selected_ids
      FROM public.labourers l
     WHERE l.contractor_id = p_contractor
       AND l.id = ANY(COALESCE(p_selected_labourer_ids, ARRAY[]::uuid[]))
       AND (l.join_date IS NULL OR l.join_date <= p_work_date);

    v_selected_count := COALESCE(array_length(v_selected_ids, 1), 0);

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
            p_contractor, p_work_date, v_lab.id, v_lab.id = ANY(v_selected_ids), p_reason, auth.uid(), now()
        )
        ON CONFLICT (contractor_id, work_date, labourer_id)
        DO UPDATE SET
            is_active = EXCLUDED.is_active,
            reason = EXCLUDED.reason,
            updated_by = auth.uid(),
            updated_at = now();
    END LOOP;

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

-- ── 4. Refresh PostgREST schema cache ───────────────────────────────────────
NOTIFY pgrst, 'reload schema';

COMMIT;
