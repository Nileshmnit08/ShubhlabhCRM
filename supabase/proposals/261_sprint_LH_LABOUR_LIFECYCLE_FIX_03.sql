-- 261_sprint_LH_LABOUR_LIFECYCLE_FIX_03.sql
-- PROPOSAL — Fix Active, Inactive and New Labourer Workflows End-to-End (LH-LABOUR-LIFECYCLE-FIX-03).
--
-- 1. Updates public.lh_set_labourer_day_status to accept p_labourer_id text
--    Resolves labourer whether passed as a UUID (CRM) or local_id string like 'LH_LAB_001' (Mobile App).
--    If the labourer does not yet exist in public.labourers, registers them dynamically.
-- 2. Provides uuid overload for backward compatibility with existing RPC callers.
-- 3. Provides public.lh_create_labourer for server-enforced deduplication and unique code validation.
-- 4. Rollback: 261_rollback_sprint_LH_LABOUR_LIFECYCLE_FIX_03.sql

BEGIN;

-- ── 1. Text-accepting lh_set_labourer_day_status ───────────────────────────
CREATE OR REPLACE FUNCTION public.lh_set_labourer_day_status(
    p_contractor uuid,
    p_work_date date,
    p_labourer_id text,
    p_is_active boolean,
    p_reason text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_labourer_uuid uuid;
    v_entry record;
    v_day_labourers uuid[];
    v_active_labourers uuid[];
    v_active_count int;
    v_entry_total numeric;
    v_n int;
    v_share numeric;
    v_sum numeric;
    i int;
    v_all_inactive boolean := false;
    v_unallocated numeric := 0;
BEGIN
    -- 1. Permission check
    IF NOT (COALESCE(public.is_admin(), false) OR public.lh_can_enter(p_contractor)) THEN
        RAISE EXCEPTION 'Permission denied to update labourer daily status' USING ERRCODE = '42501';
    END IF;

    -- 2. Validation
    IF p_contractor IS NULL OR p_work_date IS NULL OR p_labourer_id IS NULL OR trim(p_labourer_id) = '' THEN
        RAISE EXCEPTION 'Contractor, work date and labourer id are required' USING ERRCODE = '22023';
    END IF;

    IF p_work_date > (now() AT TIME ZONE 'Asia/Kolkata')::date THEN
        RAISE EXCEPTION 'Work date cannot be in the future' USING ERRCODE = '23514';
    END IF;

    -- Closed month check if settlement proposal 250 is installed
    IF to_regprocedure('public.lh_month_closed(uuid, date)') IS NOT NULL THEN
        IF public.lh_month_closed(p_contractor, p_work_date) THEN
            RAISE EXCEPTION 'Month is closed; labour records are locked' USING ERRCODE = '23514';
        END IF;
    END IF;

    -- 3. Resolve labourer UUID (supports both UUID string and local_id string like 'LH_LAB_001')
    IF p_labourer_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        v_labourer_uuid := p_labourer_id::uuid;
    ELSE
        SELECT id INTO v_labourer_uuid
          FROM public.labourers
         WHERE contractor_id = p_contractor AND local_id = trim(p_labourer_id)
         LIMIT 1;

        -- Auto-register labourer if not yet synced so foreign key never fails
        IF v_labourer_uuid IS NULL THEN
            INSERT INTO public.labourers (contractor_id, local_id, name, active_status)
            VALUES (p_contractor, trim(p_labourer_id), trim(p_labourer_id), p_is_active)
            ON CONFLICT (contractor_id, local_id) DO UPDATE SET updated_at = now()
            RETURNING id INTO v_labourer_uuid;
        END IF;
    END IF;

    IF v_labourer_uuid IS NULL THEN
        RAISE EXCEPTION 'Labourer could not be resolved for id %', p_labourer_id USING ERRCODE = '22023';
    END IF;

    -- 4. Upsert status record
    INSERT INTO public.labour_daily_labourer_status (contractor_id, work_date, labourer_id, is_active, reason, updated_by, updated_at)
    VALUES (p_contractor, p_work_date, v_labourer_uuid, p_is_active, p_reason, auth.uid(), now())
    ON CONFLICT (contractor_id, work_date, labourer_id)
    DO UPDATE SET is_active = EXCLUDED.is_active,
                  reason = EXCLUDED.reason,
                  updated_by = auth.uid(),
                  updated_at = now();

    -- 5. For each work entry on this date for this contractor
    FOR v_entry IN
        SELECT e.id, e.calculated_labour_amount
          FROM public.daily_work_entries e
         WHERE e.contractor_id = p_contractor AND e.work_date = p_work_date
         FOR UPDATE
    LOOP
        -- Find all labourers assigned to this entry
        SELECT array_agg(lwa.labourer_id)
          INTO v_day_labourers
          FROM public.labour_work_allocations lwa
         WHERE lwa.work_entry_id = v_entry.id;

        IF v_day_labourers IS NULL OR array_length(v_day_labourers, 1) = 0 THEN
            CONTINUE;
        END IF;

        -- Determine active labourers for this entry on this date
        SELECT array_agg(lab_id)
          INTO v_active_labourers
          FROM unnest(v_day_labourers) AS lab_id
         WHERE COALESCE((
             SELECT s.is_active
               FROM public.labour_daily_labourer_status s
              WHERE s.contractor_id = p_contractor
                AND s.work_date = p_work_date
                AND s.labourer_id = lab_id
          ), true) = true;

        v_active_count := COALESCE(array_length(v_active_labourers, 1), 0);
        v_entry_total := round(v_entry.calculated_labour_amount, 2);

        -- Safe handling: All labourers inactive
        IF v_active_count = 0 THEN
            UPDATE public.labour_work_allocations
               SET allocated_amount = 0.00
             WHERE work_entry_id = v_entry.id;

            v_all_inactive := true;
            v_unallocated := v_unallocated + v_entry_total;
            CONTINUE;
        END IF;

        v_n := v_active_count;
        v_sum := 0;

        -- Update active allocations with deterministic penny rounding
        FOR i IN 1..v_n LOOP
            v_share := CASE WHEN i < v_n THEN floor(v_entry_total * 100 / v_n) / 100 ELSE round(v_entry_total - v_sum, 2) END;
            v_sum := v_sum + v_share;

            UPDATE public.labour_work_allocations
               SET allocated_amount = v_share
             WHERE work_entry_id = v_entry.id AND labourer_id = v_active_labourers[i];
        END LOOP;

        -- Set inactive allocations to 0.00
        UPDATE public.labour_work_allocations
           SET allocated_amount = 0.00
         WHERE work_entry_id = v_entry.id
           AND NOT (labourer_id = ANY(v_active_labourers));
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'contractor_id', p_contractor,
        'work_date', p_work_date,
        'labourer_id', v_labourer_uuid,
        'local_id', p_labourer_id,
        'is_active', p_is_active,
        'all_inactive', v_all_inactive,
        'unallocated_amount', v_unallocated
    );
END;
$$;

-- ── 2. UUID overload for backwards compatibility ────────────────────────────
CREATE OR REPLACE FUNCTION public.lh_set_labourer_day_status(
    p_contractor uuid,
    p_work_date date,
    p_labourer_id uuid,
    p_is_active boolean,
    p_reason text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    RETURN public.lh_set_labourer_day_status(
        p_contractor,
        p_work_date,
        p_labourer_id::text,
        p_is_active,
        p_reason
    );
END;
$$;

-- ── 3. Helper: Create labourer with validation & duplicate check ────────────
CREATE OR REPLACE FUNCTION public.lh_create_labourer(
    p_contractor uuid,
    p_local_id text,
    p_name text,
    p_phone text DEFAULT NULL,
    p_role text DEFAULT 'सामान्य मजदूर',
    p_notes text DEFAULT NULL,
    p_is_active boolean DEFAULT true,
    p_join_date date DEFAULT CURRENT_DATE
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_id uuid;
    v_clean_name text;
    v_clean_phone text;
    v_clean_code text;
BEGIN
    -- Permission check
    IF NOT (COALESCE(public.is_admin(), false) OR public.lh_can_enter(p_contractor)) THEN
        RAISE EXCEPTION 'Permission denied to create labourer' USING ERRCODE = '42501';
    END IF;

    v_clean_name := trim(COALESCE(p_name, ''));
    IF v_clean_name = '' THEN
        RAISE EXCEPTION 'Labourer name is required' USING ERRCODE = '22023';
    END IF;

    v_clean_phone := trim(COALESCE(p_phone, ''));
    IF v_clean_phone = '' THEN v_clean_phone := NULL; END IF;

    v_clean_code := trim(COALESCE(p_local_id, ''));
    IF v_clean_code = '' THEN
        v_clean_code := 'LH_LAB_' || to_char(now(), 'YYMMDDHH24MISS') || '_' || lpad(floor(random() * 1000)::text, 3, '0');
    END IF;

    -- Duplicate check on phone (if phone provided)
    IF v_clean_phone IS NOT NULL THEN
        IF EXISTS (
            SELECT 1 FROM public.labourers
             WHERE contractor_id = p_contractor AND phone = v_clean_phone
        ) THEN
            RAISE EXCEPTION 'इस मोबाइल नंबर (%s) के साथ मजदूर पहले से दर्ज है।', v_clean_phone USING ERRCODE = '23505';
        END IF;
    END IF;

    -- Upsert labourer
    INSERT INTO public.labourers (
        contractor_id, local_id, name, phone, role, notes, active_status, join_date
    ) VALUES (
        p_contractor, v_clean_code, v_clean_name, v_clean_phone, COALESCE(p_role, 'सामान्य मजदूर'), p_notes, p_is_active, COALESCE(p_join_date, CURRENT_DATE)
    )
    ON CONFLICT (contractor_id, local_id) DO UPDATE SET
        name = EXCLUDED.name,
        phone = COALESCE(EXCLUDED.phone, labourers.phone),
        role = EXCLUDED.role,
        notes = COALESCE(EXCLUDED.notes, labourers.notes),
        active_status = EXCLUDED.active_status,
        updated_at = now()
    RETURNING id INTO v_id;

    RETURN jsonb_build_object(
        'success', true,
        'id', v_id,
        'local_id', v_clean_code,
        'name', v_clean_name,
        'contractor_id', p_contractor,
        'is_active', p_is_active
    );
END;
$$;

REVOKE ALL ON FUNCTION public.lh_set_labourer_day_status(uuid, date, text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lh_set_labourer_day_status(uuid, date, text, boolean, text) TO authenticated;

REVOKE ALL ON FUNCTION public.lh_set_labourer_day_status(uuid, date, uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lh_set_labourer_day_status(uuid, date, uuid, boolean, text) TO authenticated;

REVOKE ALL ON FUNCTION public.lh_create_labourer(uuid, text, text, text, text, text, boolean, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lh_create_labourer(uuid, text, text, text, text, text, boolean, date) TO authenticated;

COMMIT;
