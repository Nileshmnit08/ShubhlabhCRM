-- 269_sprint_LH_COMPOSITION_ROLE_ACCESS_01.sql
-- PROPOSAL — NOT APPLIED. Apply after 267 and 268, after PO approval.
--
-- Data entry only for everyone but a CRM admin (public.is_admin()).
--   * A non-admin can read only their own DRAFT openings (tables and functions). Once submitted
--     a record, its ingredients, totals and history are no longer readable or changeable by them.
--   * Submitting (and re-sending the same submission) returns a receipt without formulation.
--   * Audit history is admin only (it holds old and new formulations).
--   * Admins and CRM costing keep full access. No row is changed or deleted by this migration.
-- Re-running 267 or 268 afterwards would restore the wider access: run 269 again if you do.
-- Rollback: 269_rollback_sprint_LH_COMPOSITION_ROLE_ACCESS_01.sql

BEGIN;

DO $$
BEGIN
    IF to_regprocedure('public.co_create_material(uuid, jsonb)') IS NULL THEN
        RAISE EXCEPTION '269 requires 267 and 268 to be applied first';
    END IF;
END $$;
-- What a save returns. No access check of its own, so no client may call it.
CREATE OR REPLACE FUNCTION public.co_opening_reply(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT CASE WHEN o.status = 'Draft' OR COALESCE(public.is_admin(), false) THEN public.co_opening_json(o.id)
           ELSE jsonb_build_object('id', o.id, 'status', o.status, 'revision', o.revision, 'supervisor_id', o.supervisor_id,
                    'supervisor_name', o.supervisor_name, 'customer_id', o.customer_id, 'customer_name', o.customer_name,
                    'production_date', o.production_date, 'batch_ref', o.batch_ref, 'updated_at', o.updated_at,
                    'ingredients', '[]'::jsonb) END
      FROM public.composition_openings o WHERE o.id = p_id;
$$;
CREATE OR REPLACE FUNCTION public.co_save_opening(p_opening jsonb, p_base_revision int DEFAULT 0, p_reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_id uuid := (p_opening ->> 'id')::uuid;
    v_customer uuid := (p_opening ->> 'customer_id')::uuid;
    v_date date := (p_opening ->> 'production_date')::date;
    v_batch text := btrim(COALESCE(p_opening ->> 'batch_ref', ''));
    v_remarks text := NULLIF(btrim(p_opening ->> 'remarks'), '');
    v_status text := COALESCE(p_opening ->> 'status', 'Draft');
    v_lines jsonb := COALESCE(p_opening -> 'ingredients', '[]'::jsonb);
    v_reason text := NULLIF(btrim(p_reason), '');
    v_old public.composition_openings%ROWTYPE;
    v_exists boolean;
    v_before jsonb;
    v_after jsonb;
    v_name text;
    v_line jsonb;
    v_no int := 0;
    v_line_id uuid;
    v_material uuid;
    v_material_name text;
    v_prev public.composition_opening_ingredients%ROWTYPE;
    v_state text;
    v_opened timestamptz;
    v_rows int;
    v_admin boolean := COALESCE(public.is_admin(), false);
BEGIN
    IF NOT public.co_can_open() THEN
        RAISE EXCEPTION 'This account is not allowed to record composition openings. Ask a Shubh Labh CRM admin.' USING ERRCODE = '42501';
    END IF;
    IF v_id IS NULL OR v_customer IS NULL OR v_date IS NULL THEN
        RAISE EXCEPTION 'Opening id, customer and production date are required' USING ERRCODE = '23514';
    END IF;
    IF length(v_batch) NOT BETWEEN 1 AND 60 THEN
        RAISE EXCEPTION 'Batch / reference number is required (up to 60 characters)' USING ERRCODE = '23514';
    END IF;
    IF v_status NOT IN ('Draft', 'Submitted') THEN
        RAISE EXCEPTION 'Status must be Draft or Submitted' USING ERRCODE = '23514';
    END IF;
    IF jsonb_typeof(v_lines) <> 'array' OR jsonb_array_length(v_lines) > 200 THEN
        RAISE EXCEPTION 'Ingredients must be a list of at most 200 lines' USING ERRCODE = '23514';
    END IF;
    IF v_status = 'Submitted' AND (jsonb_array_length(v_lines) = 0
        OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_lines) l WHERE l ->> 'opening_status' IS DISTINCT FROM 'Opened')) THEN
        RAISE EXCEPTION 'To submit, add at least one ingredient and mark every ingredient Opened' USING ERRCODE = '23514';
    END IF;

    -- Serialises two uploads of the same record, including its first insert.
    PERFORM pg_advisory_xact_lock(hashtextextended(v_id::text, 267));
    SELECT * INTO v_old FROM public.composition_openings WHERE id = v_id FOR UPDATE;
    v_exists := FOUND;
    IF v_exists THEN
        IF v_old.supervisor_id <> auth.uid() AND NOT COALESCE(public.is_admin(), false) THEN
            RAISE EXCEPTION 'Only the supervisor who created this record or a CRM admin can change it' USING ERRCODE = '42501';
        END IF;
        IF v_old.status = 'Discarded' THEN
            RAISE EXCEPTION 'This record was discarded' USING ERRCODE = '23514';
        END IF;
        v_before := public.co_opening_content(v_id);
    END IF;

    SELECT p.display_name INTO v_name FROM public.crm_parties p WHERE p.id = v_customer;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Customer not found in the customer master' USING ERRCODE = '23503';
    END IF;
    IF v_exists AND v_customer = v_old.customer_id THEN v_name := v_old.customer_name; END IF;

    -- Same content again (retry after a lost response): confirm, change nothing.
    IF v_exists THEN
        v_after := jsonb_build_object('customer_id', v_customer, 'production_date', v_date, 'batch_ref', v_batch,
            'remarks', v_remarks, 'status', v_status, 'ingredients', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('id', (l.v ->> 'id')::uuid, 'raw_material_id', (l.v ->> 'raw_material_id')::uuid,
                    'raw_material_name', COALESCE(i.raw_material_name, m.name_en),
                    'bag_weight_kg', (l.v ->> 'bag_weight_kg')::numeric(10,3), 'bags', (l.v ->> 'bags')::numeric,
                    'opening_status', l.v ->> 'opening_status', 'remarks', NULLIF(btrim(l.v ->> 'remarks'), '')) ORDER BY l.n)
              FROM jsonb_array_elements(v_lines) WITH ORDINALITY AS l(v, n)
              LEFT JOIN public.composition_opening_ingredients i
                     ON i.id = (l.v ->> 'id')::uuid AND i.raw_material_id = (l.v ->> 'raw_material_id')::uuid
              LEFT JOIN public.raw_materials m ON m.id = (l.v ->> 'raw_material_id')::uuid), '[]'::jsonb));
        IF v_after = v_before THEN
            RETURN public.co_opening_reply(v_id);
        END IF;
        -- 269: once submitted, only a CRM admin can change it. (An identical re-send returned above.)
        IF NOT v_admin AND v_old.status <> 'Draft' THEN
            RAISE EXCEPTION 'This record is already submitted. Ask a Shubh Labh CRM admin for any correction.' USING ERRCODE = 'CO001';
        END IF;
        IF p_base_revision IS DISTINCT FROM v_old.revision THEN
            RAISE EXCEPTION 'This record changed elsewhere (revision %, yours is %). Review the latest copy.', v_old.revision, p_base_revision USING ERRCODE = '40001';
        END IF;
        IF v_old.status = 'Submitted' THEN
            IF v_status <> 'Submitted' THEN
                RAISE EXCEPTION 'A submitted record cannot go back to draft' USING ERRCODE = '23514';
            END IF;
            IF v_reason IS NULL OR length(v_reason) > 500 THEN
                RAISE EXCEPTION 'A correction of a submitted record needs a reason (1–500 characters)' USING ERRCODE = '23514';
            END IF;
        END IF;
    END IF;

    IF EXISTS (SELECT 1 FROM public.composition_openings o WHERE o.id <> v_id AND o.status <> 'Discarded'
                AND o.customer_id = v_customer AND o.production_date = v_date AND lower(btrim(o.batch_ref)) = lower(v_batch)) THEN
        RAISE EXCEPTION 'Batch "%" is already recorded for this customer on this date', v_batch USING ERRCODE = '23505';
    END IF;

    IF v_exists THEN
        UPDATE public.composition_openings SET customer_id = v_customer, customer_name = v_name, production_date = v_date,
               batch_ref = v_batch, remarks = v_remarks, status = v_status, revision = v_old.revision + 1, updated_at = now(),
               submitted_at = CASE WHEN v_status = 'Submitted' THEN COALESCE(v_old.submitted_at, now()) END
         WHERE id = v_id;
    ELSE
        INSERT INTO public.composition_openings (id, customer_id, customer_name, production_date, batch_ref, supervisor_id,
               supervisor_name, remarks, status, submitted_at)
        VALUES (v_id, v_customer, v_name, v_date, v_batch, auth.uid(), public.co_user_name(), v_remarks, v_status,
               CASE WHEN v_status = 'Submitted' THEN now() END);
    END IF;

    DELETE FROM public.composition_opening_ingredients i WHERE i.opening_id = v_id
       AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_lines) l WHERE (l ->> 'id')::uuid = i.id);

    FOR v_line IN SELECT value FROM jsonb_array_elements(v_lines) WITH ORDINALITY ORDER BY ordinality LOOP
        v_no := v_no + 1;
        v_line_id := (v_line ->> 'id')::uuid;
        v_material := (v_line ->> 'raw_material_id')::uuid;
        v_state := v_line ->> 'opening_status';
        IF v_line_id IS NULL OR v_material IS NULL OR v_state IS NULL OR v_state NOT IN ('Opened', 'Pending') THEN
            RAISE EXCEPTION 'Ingredient %: id, raw material and Opened/Pending status are required', v_no USING ERRCODE = '23514';
        END IF;
        IF COALESCE((v_line ->> 'bag_weight_kg')::numeric, 0) <= 0 OR COALESCE((v_line ->> 'bags')::numeric, 0) <= 0
           OR (v_line ->> 'bags')::numeric <> trunc((v_line ->> 'bags')::numeric) THEN
            RAISE EXCEPTION 'Ingredient %: bag weight must be above 0 and bags a whole number above 0', v_no USING ERRCODE = '23514';
        END IF;

        SELECT * INTO v_prev FROM public.composition_opening_ingredients WHERE id = v_line_id AND opening_id = v_id;
        IF FOUND AND v_prev.raw_material_id = v_material THEN
            v_material_name := v_prev.raw_material_name;          -- a later rename or deactivation keeps history
        ELSE
            SELECT m.name_en INTO v_material_name FROM public.raw_materials m WHERE m.id = v_material AND COALESCE(m.active, true);
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Ingredient %: raw material is not in the active master list', v_no USING ERRCODE = '23503';
            END IF;
        END IF;
        v_opened := CASE WHEN v_state = 'Opened'
                         THEN COALESCE(v_prev.opened_at, LEAST((v_line ->> 'opened_at')::timestamptz, now()), now()) END;

        INSERT INTO public.composition_opening_ingredients AS t (id, opening_id, line_no, raw_material_id, raw_material_name,
               bag_weight_kg, bags, opening_status, opened_at, entered_by, entered_by_name, remarks)
        VALUES (v_line_id, v_id, v_no, v_material, v_material_name, (v_line ->> 'bag_weight_kg')::numeric,
               (v_line ->> 'bags')::numeric::int, v_state, v_opened, auth.uid(), public.co_user_name(),
               NULLIF(btrim(v_line ->> 'remarks'), ''))
        ON CONFLICT (id) DO UPDATE SET line_no = EXCLUDED.line_no, raw_material_id = EXCLUDED.raw_material_id,
               raw_material_name = EXCLUDED.raw_material_name, bag_weight_kg = EXCLUDED.bag_weight_kg, bags = EXCLUDED.bags,
               opening_status = EXCLUDED.opening_status, opened_at = EXCLUDED.opened_at, remarks = EXCLUDED.remarks
         WHERE t.opening_id = EXCLUDED.opening_id;
        GET DIAGNOSTICS v_rows = ROW_COUNT;
        IF v_rows <> 1 THEN
            RAISE EXCEPTION 'Ingredient %: id already used by another record', v_no USING ERRCODE = '23505';
        END IF;
    END LOOP;

    -- Totals count what was physically opened.
    UPDATE public.composition_openings o SET ingredient_count = s.n, total_bags = s.bags, total_quantity_kg = s.kg
      FROM (SELECT count(*)::int AS n, COALESCE(sum(bags) FILTER (WHERE opening_status = 'Opened'), 0)::int AS bags,
                   COALESCE(sum(total_kg) FILTER (WHERE opening_status = 'Opened'), 0) AS kg
              FROM public.composition_opening_ingredients WHERE opening_id = v_id) s
     WHERE o.id = v_id;

    INSERT INTO public.composition_opening_audit (opening_id, revision, action, old_value, new_value, reason, actor, actor_name)
    SELECT v_id, o.revision,
           CASE WHEN NOT v_exists THEN CASE WHEN v_status = 'Submitted' THEN 'Submitted' ELSE 'Created' END
                WHEN v_old.status = 'Submitted' THEN 'Corrected'
                WHEN v_status = 'Submitted' THEN 'Submitted'
                ELSE 'Draft saved' END,
           v_before, public.co_opening_content(v_id), v_reason, auth.uid(), public.co_user_name()
      FROM public.composition_openings o WHERE o.id = v_id;

    RETURN public.co_opening_reply(v_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.co_list_my_openings()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF NOT public.co_can_open() THEN
        RAISE EXCEPTION 'This account is not allowed to record composition openings. Ask a Shubh Labh CRM admin.' USING ERRCODE = '42501';
    END IF;
    RETURN COALESCE((SELECT jsonb_agg(public.co_opening_json(x.id) ORDER BY x.production_date DESC, x.created_at DESC)
        FROM (SELECT id, production_date, created_at FROM public.composition_openings
               WHERE supervisor_id = auth.uid() AND status = 'Draft' ORDER BY production_date DESC, created_at DESC LIMIT 100) x), '[]'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION public.co_masters()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF NOT public.co_can_open() THEN
        RAISE EXCEPTION 'This account is not allowed to record composition openings. Ask a Shubh Labh CRM admin.' USING ERRCODE = '42501';
    END IF;
    RETURN jsonb_build_object(
        'user_name', public.co_user_name(),
        'is_admin', COALESCE(public.is_admin(), false),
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

DROP POLICY IF EXISTS co_read ON public.composition_openings;
CREATE POLICY co_read ON public.composition_openings FOR SELECT TO authenticated
    USING (COALESCE(public.is_admin(), false) OR (supervisor_id = auth.uid() AND status = 'Draft' AND public.co_can_open()));
-- Ingredient rows follow their opening (267 policy), so no change is needed there.
DROP POLICY IF EXISTS co_read ON public.composition_opening_audit;
CREATE POLICY co_read ON public.composition_opening_audit FOR SELECT TO authenticated
    USING (COALESCE(public.is_admin(), false));

REVOKE ALL ON FUNCTION public.co_opening_reply(uuid), public.co_masters(), public.co_save_opening(jsonb, int, text),
    public.co_list_my_openings() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.co_masters(), public.co_save_opening(jsonb, int, text), public.co_list_my_openings() TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
