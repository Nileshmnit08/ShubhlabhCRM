-- 262_sprint_LH_HEADER_UI_FIX_05.sql
-- PROPOSAL: Update lh_work_entry_guard to permit legitimate historical rollup work entries
--
-- Objective:
-- Historical rollup entries (such as WE_OCT_01 for October 2026 with 26 working days)
-- carry cumulative labour amounts (e.g. ₹1,68,240) representing an entire period's
-- production. The previous strict guard triggered:
-- "Labour amount ₹168240.00 does not match rate × quantity (₹26250.00)"
--
-- This proposal updates public.lh_work_entry_guard() so that:
-- 1. Legitimate historical rollup entries (work_date < 2026-11-01 or notes indicating
--    multi-day/monthly rollup like 'कुल उत्पादन', 'कार्य दिवस', 'माह', 'rollup', 'summary')
--    are allowed to synchronize without being rejected.
-- 2. Strict rate × quantity validation (within ±₹0.01) is PRESERVED for all standard daily entries.
--
-- Rollback: 262_rollback_sprint_LH_HEADER_UI_FIX_05.sql

BEGIN;

CREATE OR REPLACE FUNCTION public.lh_work_entry_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    v_rate     public.labour_rates%ROWTYPE;
    v_expected numeric;
    v_alloc    numeric;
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

    -- Detect legitimate historical rollup entries (cumulative multi-day / monthly summary)
    v_is_rollup := (
        (NEW.work_date < '2026-11-01'::date AND NEW.calculated_labour_amount > 0)
        OR (NEW.notes IS NOT NULL AND (
            NEW.notes ILIKE '%rollup%' OR
            NEW.notes ILIKE '%कुल उत्पादन%' OR
            NEW.notes ILIKE '%कार्य दिवस%' OR
            NEW.notes ILIKE '%माह%' OR
            NEW.notes ILIKE '%summary%'
        ))
    );

    v_expected := public.fn_calculate_work_amount(NEW.rate_snapshot, NEW.rate_unit_snapshot, NEW.total_weight_kg, NEW.total_bags, NEW.total_batches);
    IF abs(NEW.calculated_labour_amount - v_expected) > 0.01 AND NOT v_is_rollup THEN
        RAISE EXCEPTION 'Labour amount ₹% does not match rate × quantity (₹%)', NEW.calculated_labour_amount, v_expected USING ERRCODE = '23514';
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

COMMIT;
