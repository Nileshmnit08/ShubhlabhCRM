-- 262_rollback_sprint_LH_HEADER_UI_FIX_05.sql
-- ROLLBACK: Restore original lh_work_entry_guard from 249_sprint_LH_FOUNDATION_SECURE_01.sql

BEGIN;

CREATE OR REPLACE FUNCTION public.lh_work_entry_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    v_rate     public.labour_rates%ROWTYPE;
    v_expected numeric;
    v_alloc    numeric;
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

    v_expected := public.fn_calculate_work_amount(NEW.rate_snapshot, NEW.rate_unit_snapshot, NEW.total_weight_kg, NEW.total_bags, NEW.total_batches);
    IF abs(NEW.calculated_labour_amount - v_expected) > 0.01 THEN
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
