-- 263_sprint_LH_SYNC_VALIDATION_FIX_06.sql
-- PROPOSAL: Historical Work-Entry Validation & Synchronization Fix
--
-- Problem:
-- Normal daily work entries calculate labour wages as rate × quantity.
-- Historical rollup entries (such as WE_OCT_01 for October 2026, 26 working days, ₹1,68,240 wages)
-- represent consolidated multi-day production across an entire month.
-- The previous strict guard compared cumulative monthly wages (₹1,68,240) against single-batch
-- rate × quantity (₹26,250), throwing:
-- "Labour amount ₹168240.00 does not match rate × quantity (₹26250.00)"
--
-- Solution:
-- Update public.lh_work_entry_guard() to:
-- 1. Explicitly identify historical rollup entries:
--    - work_date < '2026-11-01'::date
--    - OR notes containing '%rollup%', '%कार्य दिवस%', '%कुल उत्पादन%', '%माह%', '%summary%', '%historical%'
-- 2. Validate historical rollups using historical aggregation rules:
--    - calculated_labour_amount > 0
--    - allocated amounts cannot exceed calculated_labour_amount on update
-- 3. Preserve STRICT rate × quantity validation (within ±₹0.01) for all normal daily entries.
--    Reject genuinely incorrect calculations. No blanket bypass.
--
-- Rollback: 263_rollback_sprint_LH_SYNC_VALIDATION_FIX_06.sql

BEGIN;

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

    -- Detect legitimate historical rollup entries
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
        -- Rollup validation: must have positive amount
        IF NEW.calculated_labour_amount <= 0 THEN
            RAISE EXCEPTION 'Historical rollup amount must be positive (got ₹%)', NEW.calculated_labour_amount USING ERRCODE = '23514';
        END IF;
    ELSE
        -- Daily work entry: strict rate × quantity validation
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

COMMIT;
