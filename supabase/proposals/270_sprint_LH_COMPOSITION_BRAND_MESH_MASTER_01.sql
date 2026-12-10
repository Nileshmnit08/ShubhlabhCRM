-- 270_sprint_LH_COMPOSITION_BRAND_MESH_MASTER_01.sql
-- PROPOSAL — NOT APPLIED. Apply after 269, after PO approval.
--
-- Brand, mesh / product type and Molasses grade on every composition opening.
--   * brands: new shared brand master (no brand master existed). Not customer specific.
--   * composition_mesh_types / _grades: controlled values, extensible by a CRM admin.
--   * composition_openings keeps brand_id and mesh_type plus the names as they were at the time.
--     Records made before 270 stay unclassified (no value is guessed).
--   * Brand, type (and grade for Molasses) are required when a record is submitted.
--   * Access rules of 269 are unchanged. Brand table: CRM admin only; supervisors get the active
--     list through co_masters and add through co_create_brand.
-- Re-running 267, 268 or 269 afterwards replaces these functions: run 270 again if you do.
-- Rollback: 270_rollback_sprint_LH_COMPOSITION_BRAND_MESH_MASTER_01.sql (keeps the data).

BEGIN;

DO $$
BEGIN
    IF to_regprocedure('public.co_opening_reply(uuid)') IS NULL THEN
        RAISE EXCEPTION '270 requires 269 to be applied first';
    END IF;
END $$;

-- ── 1. Masters ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.brands (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name              text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
    description       text CHECK (length(description) <= 500),
    active            boolean NOT NULL DEFAULT true,
    client_request_id uuid UNIQUE,                 -- retry safety for offline creation
    created_by        uuid,
    created_by_name   text,
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now()
);
-- One brand per name, whatever the capitals or spacing.
CREATE UNIQUE INDEX IF NOT EXISTS uq_brands_name ON public.brands (lower(regexp_replace(name, '\s+', '', 'g')));

CREATE TABLE IF NOT EXISTS public.composition_mesh_types (
    code       text PRIMARY KEY CHECK (code ~ '^[A-Z0-9_]{1,40}$'),
    name       text NOT NULL,
    name_hi    text,
    has_grade  boolean NOT NULL DEFAULT false,
    sort_order int NOT NULL DEFAULT 0,
    active     boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS public.composition_mesh_grades (
    mesh_type  text NOT NULL REFERENCES public.composition_mesh_types(code) ON DELETE RESTRICT,
    code       text NOT NULL CHECK (code ~ '^[A-Z0-9_]{1,40}$'),
    name       text NOT NULL,
    name_hi    text,
    sort_order int NOT NULL DEFAULT 0,
    active     boolean NOT NULL DEFAULT true,
    PRIMARY KEY (mesh_type, code)
);
INSERT INTO public.composition_mesh_types (code, name, name_hi, has_grade, sort_order) VALUES
    ('MOLASSES', 'Molasses', 'शीरा', true, 1),
    ('DRY_POWDER_MESH', 'Dry Powder Mesh', 'सूखा पाउडर मेश', false, 2),
    ('PELLET_MESH', 'Pellet-Based Mesh', 'पेलेट मेश', false, 3)
ON CONFLICT (code) DO NOTHING;
INSERT INTO public.composition_mesh_grades (mesh_type, code, name, name_hi, sort_order) VALUES
    ('MOLASSES', 'LOW', 'Low', 'कम', 1), ('MOLASSES', 'MEDIUM', 'Medium', 'मध्यम', 2), ('MOLASSES', 'HIGH', 'High', 'ज़्यादा', 3)
ON CONFLICT (mesh_type, code) DO NOTHING;

-- ── 2. Classification on openings and saved costings ───────────────────────
ALTER TABLE public.composition_openings
    ADD COLUMN IF NOT EXISTS brand_id uuid REFERENCES public.brands(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS brand_name text,
    ADD COLUMN IF NOT EXISTS mesh_type text REFERENCES public.composition_mesh_types(code) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS mesh_type_name text,
    ADD COLUMN IF NOT EXISTS molasses_grade text;
ALTER TABLE public.composition_openings DROP CONSTRAINT IF EXISTS composition_openings_grade_fk;
ALTER TABLE public.composition_openings ADD CONSTRAINT composition_openings_grade_fk
    FOREIGN KEY (mesh_type, molasses_grade) REFERENCES public.composition_mesh_grades(mesh_type, code) ON DELETE RESTRICT;
ALTER TABLE public.composition_openings DROP CONSTRAINT IF EXISTS composition_openings_grade_needs_type;
ALTER TABLE public.composition_openings ADD CONSTRAINT composition_openings_grade_needs_type
    CHECK (molasses_grade IS NULL OR mesh_type IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_composition_openings_brand ON public.composition_openings(brand_id, mesh_type, production_date DESC);

ALTER TABLE public.composition_costings
    ADD COLUMN IF NOT EXISTS brand_id uuid,
    ADD COLUMN IF NOT EXISTS brand_name text,
    ADD COLUMN IF NOT EXISTS mesh_type text,
    ADD COLUMN IF NOT EXISTS mesh_type_name text,
    ADD COLUMN IF NOT EXISTS molasses_grade text;

-- A saved costing keeps the classification it was made with.
CREATE OR REPLACE FUNCTION public.co_costing_classification()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    SELECT o.brand_id, o.brand_name, o.mesh_type, o.mesh_type_name, o.molasses_grade
      INTO NEW.brand_id, NEW.brand_name, NEW.mesh_type, NEW.mesh_type_name, NEW.molasses_grade
      FROM public.composition_openings o WHERE o.id = NEW.opening_id;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS co_costing_classification ON public.composition_costings;
CREATE TRIGGER co_costing_classification BEFORE INSERT ON public.composition_costings
    FOR EACH ROW EXECUTE FUNCTION public.co_costing_classification();

-- ── 3. Brands: tidy names and record who created them ──────────────────────
CREATE OR REPLACE FUNCTION public.co_brand_defaults()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    NEW.name := regexp_replace(btrim(NEW.name), '\s+', ' ', 'g');
    NEW.updated_at := now();
    IF TG_OP = 'INSERT' THEN
        NEW.created_by := auth.uid();
        NEW.created_by_name := public.co_user_name();
        NEW.created_at := now();
    ELSE
        NEW.created_by := OLD.created_by;
        NEW.created_by_name := OLD.created_by_name;
        NEW.created_at := OLD.created_at;
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS co_brand_defaults ON public.brands;
CREATE TRIGGER co_brand_defaults BEFORE INSERT OR UPDATE ON public.brands FOR EACH ROW EXECUTE FUNCTION public.co_brand_defaults();

CREATE OR REPLACE FUNCTION public.co_create_brand(p_request_id uuid, p_name text, p_description text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_name text := regexp_replace(btrim(COALESCE(p_name, '')), '\s+', ' ', 'g');
    v_row public.brands%ROWTYPE;
    v_outcome text;
BEGIN
    IF NOT public.co_can_open() THEN
        RAISE EXCEPTION 'This account is not allowed to add brands. Ask a Shubh Labh CRM admin.' USING ERRCODE = '42501';
    END IF;
    IF p_request_id IS NULL THEN RAISE EXCEPTION 'Request id is required' USING ERRCODE = '23514'; END IF;
    IF length(v_name) NOT BETWEEN 1 AND 120 THEN
        RAISE EXCEPTION 'Brand name is required (up to 120 characters)' USING ERRCODE = '23514';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('co_create_brand', 270));
    SELECT * INTO v_row FROM public.brands WHERE client_request_id = p_request_id;
    IF FOUND THEN
        v_outcome := 'created';
    ELSE
        SELECT * INTO v_row FROM public.brands b
         WHERE lower(regexp_replace(b.name, '\s+', '', 'g')) = lower(regexp_replace(v_name, '\s+', '', 'g'));
        IF FOUND THEN
            v_outcome := CASE WHEN v_row.active THEN 'exists' ELSE 'inactive' END;
        ELSE
            INSERT INTO public.brands (name, description, client_request_id)
            VALUES (v_name, NULLIF(btrim(p_description), ''), p_request_id) RETURNING * INTO v_row;
            v_outcome := 'created';
        END IF;
    END IF;
    RETURN jsonb_build_object('outcome', v_outcome, 'brand', jsonb_build_object('id', v_row.id, 'name', v_row.name));
END;
$$;

-- ── 4. Openings: save, audit content and masters ───────────────────────────
CREATE OR REPLACE FUNCTION public.co_opening_content(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT jsonb_build_object('customer_id', o.customer_id, 'production_date', o.production_date, 'batch_ref', o.batch_ref,
        'brand_id', o.brand_id, 'brand_name', o.brand_name, 'mesh_type', o.mesh_type, 'molasses_grade', o.molasses_grade,
        'remarks', o.remarks, 'status', o.status, 'ingredients', COALESCE(
        (SELECT jsonb_agg(jsonb_build_object('id', i.id, 'raw_material_id', i.raw_material_id, 'raw_material_name', i.raw_material_name,
                    'bag_weight_kg', i.bag_weight_kg, 'bags', i.bags, 'opening_status', i.opening_status, 'remarks', i.remarks) ORDER BY i.line_no)
           FROM public.composition_opening_ingredients i WHERE i.opening_id = o.id), '[]'::jsonb))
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
    v_brand uuid;
    v_brand_name text;
    v_mesh text;
    v_mesh_name text;
    v_grade text;
    v_has_grade boolean;
    v_submitting boolean;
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

    -- 270: classification. A key the caller did not send keeps its stored value (older phones).
    v_brand := CASE WHEN p_opening ? 'brand_id' THEN NULLIF(p_opening ->> 'brand_id', '')::uuid ELSE v_old.brand_id END;
    v_mesh  := CASE WHEN p_opening ? 'mesh_type' THEN NULLIF(p_opening ->> 'mesh_type', '') ELSE v_old.mesh_type END;
    v_grade := CASE WHEN p_opening ? 'molasses_grade' THEN NULLIF(p_opening ->> 'molasses_grade', '') ELSE v_old.molasses_grade END;
    IF v_brand IS NOT NULL THEN
        IF v_brand IS NOT DISTINCT FROM v_old.brand_id THEN
            v_brand_name := v_old.brand_name;                      -- a later rename keeps history
        ELSE
            SELECT b.name INTO v_brand_name FROM public.brands b WHERE b.id = v_brand AND b.active;
            IF NOT FOUND THEN RAISE EXCEPTION 'Brand is not in the active brand list' USING ERRCODE = '23503'; END IF;
        END IF;
    END IF;
    IF v_mesh IS NOT NULL THEN
        SELECT t.has_grade, CASE WHEN v_mesh IS NOT DISTINCT FROM v_old.mesh_type THEN v_old.mesh_type_name ELSE t.name END
          INTO v_has_grade, v_mesh_name
          FROM public.composition_mesh_types t WHERE t.code = v_mesh AND (t.active OR t.code = v_old.mesh_type);
        IF NOT FOUND THEN RAISE EXCEPTION 'Unknown mesh / product type' USING ERRCODE = '23503'; END IF;
    END IF;
    IF NOT COALESCE(v_has_grade, false) THEN
        v_grade := NULL;                                            -- grades exist only for graded types
    ELSIF v_grade IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.composition_mesh_grades g
             WHERE g.mesh_type = v_mesh AND g.code = v_grade AND (g.active OR v_grade IS NOT DISTINCT FROM v_old.molasses_grade)) THEN
        RAISE EXCEPTION 'Unknown grade for this product type' USING ERRCODE = '23503';
    END IF;
    SELECT p.display_name INTO v_name FROM public.crm_parties p WHERE p.id = v_customer;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Customer not found in the customer master' USING ERRCODE = '23503';
    END IF;
    IF v_exists AND v_customer = v_old.customer_id THEN v_name := v_old.customer_name; END IF;

    -- Same content again (retry after a lost response): confirm, change nothing.
    IF v_exists THEN
        v_after := jsonb_build_object('customer_id', v_customer, 'production_date', v_date, 'batch_ref', v_batch,
            'brand_id', v_brand, 'brand_name', v_brand_name, 'mesh_type', v_mesh, 'molasses_grade', v_grade,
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

    -- 270: required when a record is submitted; older submitted records may stay unclassified.
    v_submitting := v_status = 'Submitted' AND (NOT v_exists OR v_old.status = 'Draft');
    IF v_submitting AND (v_brand IS NULL OR v_mesh IS NULL) THEN
        RAISE EXCEPTION 'To submit, choose the brand and the mesh / product type' USING ERRCODE = '23514';
    END IF;
    IF COALESCE(v_has_grade, false) AND v_grade IS NULL AND (v_submitting OR (v_status = 'Submitted' AND v_mesh IS DISTINCT FROM v_old.mesh_type)) THEN
        RAISE EXCEPTION 'Choose the grade for this product type' USING ERRCODE = '23514';
    END IF;

    IF EXISTS (SELECT 1 FROM public.composition_openings o WHERE o.id <> v_id AND o.status <> 'Discarded'
                AND o.customer_id = v_customer AND o.production_date = v_date AND lower(btrim(o.batch_ref)) = lower(v_batch)) THEN
        RAISE EXCEPTION 'Batch "%" is already recorded for this customer on this date', v_batch USING ERRCODE = '23505';
    END IF;

    IF v_exists THEN
        UPDATE public.composition_openings SET customer_id = v_customer, customer_name = v_name, production_date = v_date,
               batch_ref = v_batch, remarks = v_remarks, status = v_status,
               brand_id = v_brand, brand_name = v_brand_name, mesh_type = v_mesh, mesh_type_name = v_mesh_name, molasses_grade = v_grade, revision = v_old.revision + 1, updated_at = now(),
               submitted_at = CASE WHEN v_status = 'Submitted' THEN COALESCE(v_old.submitted_at, now()) END
         WHERE id = v_id;
    ELSE
        INSERT INTO public.composition_openings (id, customer_id, customer_name, production_date, batch_ref, supervisor_id,
               supervisor_name, remarks, status, submitted_at, brand_id, brand_name, mesh_type, mesh_type_name, molasses_grade)
        VALUES (v_id, v_customer, v_name, v_date, v_batch, auth.uid(), public.co_user_name(), v_remarks, v_status,
               CASE WHEN v_status = 'Submitted' THEN now() END, v_brand, v_brand_name, v_mesh, v_mesh_name, v_grade);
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

CREATE OR REPLACE FUNCTION public.co_masters()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF NOT public.co_can_open() THEN
        RAISE EXCEPTION 'This account is not allowed to record composition openings. Ask a Shubh Labh CRM admin.' USING ERRCODE = '42501';
    END IF;
    RETURN jsonb_build_object(
        'user_name', public.co_user_name(),
        'is_admin', COALESCE(public.is_admin(), false),
        'brands', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) ORDER BY lower(b.name), b.id)
                              FROM public.brands b WHERE b.active), '[]'::jsonb),
        'mesh_types', COALESCE((SELECT jsonb_agg(jsonb_build_object('code', t.code, 'name', t.name, 'name_hi', t.name_hi, 'has_grade', t.has_grade,
                'grades', COALESCE((SELECT jsonb_agg(jsonb_build_object('code', g.code, 'name', g.name, 'name_hi', g.name_hi) ORDER BY g.sort_order, g.code)
                                      FROM public.composition_mesh_grades g WHERE g.mesh_type = t.code AND g.active), '[]'::jsonb)) ORDER BY t.sort_order, t.code)
                                  FROM public.composition_mesh_types t WHERE t.active), '[]'::jsonb),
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

-- ── 5. Access ──────────────────────────────────────────────────────────────
ALTER TABLE public.brands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.composition_mesh_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.composition_mesh_grades ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS co_brand_admin ON public.brands;
CREATE POLICY co_brand_admin ON public.brands FOR ALL TO authenticated
    USING (COALESCE(public.is_admin(), false)) WITH CHECK (COALESCE(public.is_admin(), false));
REVOKE ALL ON public.brands, public.composition_mesh_types, public.composition_mesh_grades FROM PUBLIC, anon, authenticated;
-- No DELETE: a brand or type is switched off, never removed from history.
GRANT SELECT, INSERT, UPDATE ON public.brands, public.composition_mesh_types, public.composition_mesh_grades TO authenticated;

DROP POLICY IF EXISTS co_type_read ON public.composition_mesh_types;
CREATE POLICY co_type_read ON public.composition_mesh_types FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS co_type_admin ON public.composition_mesh_types;
CREATE POLICY co_type_admin ON public.composition_mesh_types FOR ALL TO authenticated
    USING (COALESCE(public.is_admin(), false)) WITH CHECK (COALESCE(public.is_admin(), false));
DROP POLICY IF EXISTS co_grade_read ON public.composition_mesh_grades;
CREATE POLICY co_grade_read ON public.composition_mesh_grades FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS co_grade_admin ON public.composition_mesh_grades;
CREATE POLICY co_grade_admin ON public.composition_mesh_grades FOR ALL TO authenticated
    USING (COALESCE(public.is_admin(), false)) WITH CHECK (COALESCE(public.is_admin(), false));

REVOKE ALL ON FUNCTION public.co_create_brand(uuid, text, text), public.co_costing_classification(), public.co_brand_defaults(),
    public.co_opening_content(uuid), public.co_save_opening(jsonb, int, text), public.co_masters() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.co_create_brand(uuid, text, text), public.co_save_opening(jsonb, int, text), public.co_masters() TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
