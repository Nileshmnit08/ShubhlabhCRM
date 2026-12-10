-- 268_sprint_SL_COMPOSITION_ADD_RAW_MATERIAL.sql
-- PROPOSAL — NOT APPLIED. Apply after 267, after PO approval.
--
-- "+ Add New Raw Material" from LabourHisaab Composition Material Opening.
--
-- The material is written to the EXISTING master, public.raw_materials. No new table.
-- Changes to that table: four nullable columns (existing rows and CRM screens are unaffected).
-- co_masters() (from 267) is replaced to also return default bag weight and categories.
--
-- Rules
--   * Same people who may record openings (co_can_open) may create a material.
--   * A name that matches an existing one (ignoring case and spaces) returns that record.
--     An inactive match is reported, never reactivated or duplicated.
--   * A code already in use is refused. A blank code gets the next RM-nnn.
--   * A repeated upload (same request id) returns the material it already created.
--   * daily_tracking_required = false: a factory-floor entry does not join daily price tracking
--     until a CRM admin turns it on.
-- Rollback: 268_rollback_sprint_SL_COMPOSITION_ADD_RAW_MATERIAL.sql

BEGIN;

DO $$
BEGIN
    IF to_regprocedure('public.co_can_open()') IS NULL THEN
        RAISE EXCEPTION '268 requires 267 to be applied first';
    END IF;
END $$;

ALTER TABLE public.raw_materials
    ADD COLUMN IF NOT EXISTS default_bag_weight_kg numeric(10,3),
    ADD COLUMN IF NOT EXISTS created_by uuid,
    ADD COLUMN IF NOT EXISTS created_by_name text,
    ADD COLUMN IF NOT EXISTS client_request_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS uq_raw_materials_client_request
    ON public.raw_materials(client_request_id) WHERE client_request_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.co_masters()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF NOT public.co_can_open() THEN
        RAISE EXCEPTION 'This account is not allowed to record composition openings. Ask a Shubh Labh CRM admin.' USING ERRCODE = '42501';
    END IF;
    RETURN jsonb_build_object(
        'user_name', public.co_user_name(),
        'customers', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'city', p.city) ORDER BY lower(p.display_name), p.id)
                                 FROM public.crm_parties p), '[]'::jsonb),
        'raw_materials', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name_en, 'name_hi', m.name_hi, 'code', m.code,
                                          'default_bag_weight_kg', m.default_bag_weight_kg) ORDER BY lower(m.name_en), m.id)
                                     FROM public.raw_materials m WHERE COALESCE(m.active, true)), '[]'::jsonb),
        'categories', COALESCE((SELECT jsonb_agg(c.category ORDER BY lower(c.category))
                                  FROM (SELECT DISTINCT btrim(category) AS category FROM public.raw_materials
                                         WHERE NULLIF(btrim(category), '') IS NOT NULL) c), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.co_create_material(p_request_id uuid, p_material jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_name text := regexp_replace(btrim(COALESCE(p_material ->> 'name', '')), '\s+', ' ', 'g');
    v_code text := NULLIF(upper(btrim(COALESCE(p_material ->> 'code', ''))), '');
    v_category text := NULLIF(btrim(p_material ->> 'category'), '');
    v_remarks text := NULLIF(btrim(p_material ->> 'remarks'), '');
    v_weight numeric := NULLIF(btrim(p_material ->> 'default_bag_weight_kg'), '')::numeric;
    v_key text;
    v_unit uuid;
    v_next bigint;
    v_row public.raw_materials%ROWTYPE;
    v_outcome text;
BEGIN
    IF NOT public.co_can_open() THEN
        RAISE EXCEPTION 'This account is not allowed to add raw materials. Ask a Shubh Labh CRM admin.' USING ERRCODE = '42501';
    END IF;
    IF p_request_id IS NULL THEN
        RAISE EXCEPTION 'Request id is required' USING ERRCODE = '23514';
    END IF;
    IF length(v_name) NOT BETWEEN 1 AND 255 THEN
        RAISE EXCEPTION 'Raw material name is required (up to 255 characters)' USING ERRCODE = '23514';
    END IF;
    IF length(v_code) > 50 OR length(v_category) > 100 OR length(v_remarks) > 1000 THEN
        RAISE EXCEPTION 'Code, category or remarks is too long' USING ERRCODE = '23514';
    END IF;
    IF v_weight IS NOT NULL AND (v_weight <= 0 OR v_weight > 5000) THEN
        RAISE EXCEPTION 'Default bag weight must be above 0 and at most 5000 kg' USING ERRCODE = '23514';
    END IF;

    -- One creation at a time, so two phones cannot add the same name or take the same code.
    PERFORM pg_advisory_xact_lock(hashtextextended('co_create_material', 268));
    v_key := lower(regexp_replace(v_name, '\s+', '', 'g'));

    SELECT * INTO v_row FROM public.raw_materials WHERE client_request_id = p_request_id;
    IF FOUND THEN
        v_outcome := 'created';
    ELSE
        SELECT * INTO v_row FROM public.raw_materials m
         WHERE lower(regexp_replace(COALESCE(m.name_en, ''), '\s+', '', 'g')) = v_key
            OR lower(regexp_replace(COALESCE(m.name_hi, ''), '\s+', '', 'g')) = v_key
         ORDER BY COALESCE(m.active, true) DESC, m.created_at, m.id LIMIT 1;
        IF FOUND THEN
            v_outcome := CASE WHEN COALESCE(v_row.active, true) THEN 'exists' ELSE 'inactive' END;
        ELSIF v_code IS NOT NULL THEN
            SELECT * INTO v_row FROM public.raw_materials m
             WHERE upper(regexp_replace(m.code, '\s+', '', 'g')) = regexp_replace(v_code, '\s+', '', 'g') LIMIT 1;
            IF FOUND THEN v_outcome := 'code_taken'; END IF;
        END IF;
    END IF;

    IF v_outcome IS NULL THEN
        IF v_code IS NULL THEN
            SELECT COALESCE(max(substring(upper(btrim(code)) FROM '^RM-([0-9]{1,9})$')::bigint), 0) + 1
              INTO v_next FROM public.raw_materials;
            v_code := 'RM-' || lpad(v_next::text, GREATEST(3, length(v_next::text)), '0');
        END IF;
        IF to_regclass('public.rm_units') IS NOT NULL THEN
            SELECT u.id INTO v_unit FROM public.rm_units u WHERE lower(u.unit_name) = 'kg' LIMIT 1;
        END IF;
        INSERT INTO public.raw_materials (name_en, name_hi, code, category, default_unit, default_unit_id, notes,
               daily_tracking_required, active, display_order, default_bag_weight_kg, created_by, created_by_name, client_request_id)
        VALUES (v_name, v_name, v_code, v_category, 'Kg', v_unit, v_remarks,
               false, true, 99, v_weight, auth.uid(), public.co_user_name(), p_request_id)
        RETURNING * INTO v_row;
        v_outcome := 'created';
    END IF;

    RETURN jsonb_build_object('outcome', v_outcome, 'material', jsonb_build_object(
        'id', v_row.id, 'name', v_row.name_en, 'name_hi', v_row.name_hi, 'code', v_row.code,
        'default_bag_weight_kg', v_row.default_bag_weight_kg));
END;
$$;

REVOKE ALL ON FUNCTION public.co_masters(), public.co_create_material(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.co_masters(), public.co_create_material(uuid, jsonb) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
