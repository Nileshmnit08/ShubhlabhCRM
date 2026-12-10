-- 267_sprint_SL_COMPOSITION_OPENING_COSTING_02.sql
-- PROPOSAL — NOT APPLIED. Apply after PO approval.
--
-- Composition material opening (LabourHisaab) and composition costing (CRM).
--
-- Reuses the existing masters (crm_parties, raw_materials) and is_admin(). No existing table,
-- policy, grant or function is changed.
--
-- Access
--   Opening (supervisor): CRM admin, approved LabourHisaab operator (lh_operators, 254) or an
--     Owner/Manager/Operator contractor member (249/251). Buyers/customers and inactive CRM
--     users never. A supervisor reads and changes only their own records; a CRM admin all.
--   Costing: CRM admin only.
--   Clients have SELECT only; every write goes through the functions below.
--
-- Rules
--   * Ids are generated on the phone, so a retried upload never duplicates. Re-sending the same
--     content is a no-op; a different content with a stale revision is refused (40001).
--   * Submitted openings need a reason to change and are logged (old value, new value, who, when).
--   * Costing quantities come only from the saved opening; amounts are computed here.
--   * Every costing save is a new revision; saved revisions are never changed.
-- Rollback: 267_rollback_sprint_SL_COMPOSITION_OPENING_COSTING_02.sql

BEGIN;

DO $$
BEGIN
    IF to_regclass('public.crm_parties') IS NULL OR to_regclass('public.raw_materials') IS NULL
       OR to_regclass('public.app_users') IS NULL OR to_regprocedure('public.is_admin()') IS NULL THEN
        RAISE EXCEPTION '267 requires crm_parties, raw_materials, app_users and public.is_admin()';
    END IF;
END $$;

-- ── 1. Tables ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.composition_openings (
    id                uuid PRIMARY KEY,
    customer_id       uuid NOT NULL REFERENCES public.crm_parties(id) ON DELETE RESTRICT,
    customer_name     text NOT NULL,
    production_date   date NOT NULL,
    batch_ref         text NOT NULL CHECK (length(btrim(batch_ref)) BETWEEN 1 AND 60),
    supervisor_id     uuid NOT NULL,
    supervisor_name   text NOT NULL,
    remarks           text CHECK (length(remarks) <= 1000),
    status            varchar(10) NOT NULL CHECK (status IN ('Draft', 'Submitted', 'Discarded')),
    revision          int NOT NULL DEFAULT 1,
    ingredient_count  int NOT NULL DEFAULT 0,
    total_bags        int NOT NULL DEFAULT 0,
    total_quantity_kg numeric(14,3) NOT NULL DEFAULT 0,
    submitted_at      timestamptz,
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now()
);
-- One live record per customer + date + batch (also across two phones).
CREATE UNIQUE INDEX IF NOT EXISTS uq_composition_batch ON public.composition_openings
    (customer_id, production_date, lower(btrim(batch_ref))) WHERE status <> 'Discarded';
CREATE INDEX IF NOT EXISTS idx_composition_openings_customer ON public.composition_openings(customer_id, production_date DESC);
CREATE INDEX IF NOT EXISTS idx_composition_openings_supervisor ON public.composition_openings(supervisor_id, production_date DESC);

CREATE TABLE IF NOT EXISTS public.composition_opening_ingredients (
    id                uuid PRIMARY KEY,
    opening_id        uuid NOT NULL REFERENCES public.composition_openings(id) ON DELETE CASCADE,
    line_no           int NOT NULL,
    raw_material_id   uuid NOT NULL REFERENCES public.raw_materials(id) ON DELETE RESTRICT,
    raw_material_name text NOT NULL,
    bag_weight_kg     numeric(10,3) NOT NULL CHECK (bag_weight_kg > 0 AND bag_weight_kg <= 5000),
    bags              int NOT NULL CHECK (bags > 0 AND bags <= 100000),
    total_kg          numeric(14,3) GENERATED ALWAYS AS (bag_weight_kg * bags) STORED,
    opening_status    varchar(8) NOT NULL CHECK (opening_status IN ('Opened', 'Pending')),
    opened_at         timestamptz,
    entered_by        uuid NOT NULL,
    entered_by_name   text NOT NULL,
    remarks           text CHECK (length(remarks) <= 500)
);
CREATE INDEX IF NOT EXISTS idx_composition_ingredients_opening ON public.composition_opening_ingredients(opening_id, line_no);

CREATE TABLE IF NOT EXISTS public.composition_opening_audit (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    opening_id  uuid NOT NULL REFERENCES public.composition_openings(id) ON DELETE CASCADE,
    revision    int NOT NULL,
    action      varchar(20) NOT NULL,
    old_value   jsonb,
    new_value   jsonb,
    reason      text,
    actor       uuid,
    actor_name  text,
    at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_composition_audit ON public.composition_opening_audit(opening_id, at);

CREATE TABLE IF NOT EXISTS public.composition_costings (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    request_id          uuid NOT NULL UNIQUE,              -- retry / double-click safety
    opening_id          uuid NOT NULL REFERENCES public.composition_openings(id) ON DELETE RESTRICT,
    opening_revision    int NOT NULL,
    revision_no         int NOT NULL,
    customer_id         uuid NOT NULL REFERENCES public.crm_parties(id) ON DELETE RESTRICT,
    customer_name       text NOT NULL,
    production_date     date NOT NULL,
    batch_ref           text NOT NULL,
    supervisor_name     text NOT NULL,
    ingredient_count    int NOT NULL,
    total_bags          int NOT NULL,
    total_quantity_kg   numeric(14,3) NOT NULL CHECK (total_quantity_kg > 0),
    raw_material_cost   numeric(16,2) NOT NULL,
    labour_cost         numeric(14,2) NOT NULL CHECK (labour_cost >= 0),
    electricity_cost    numeric(14,2) NOT NULL CHECK (electricity_cost >= 0),
    processing_cost     numeric(14,2) NOT NULL CHECK (processing_cost >= 0),
    packing_cost        numeric(14,2) NOT NULL CHECK (packing_cost >= 0),
    other_cost          numeric(14,2) NOT NULL CHECK (other_cost >= 0),
    additional_cost     numeric(16,2) NOT NULL,
    total_cost          numeric(16,2) NOT NULL,
    rm_cost_per_kg      numeric(14,2) NOT NULL,
    total_cost_per_kg   numeric(14,2) NOT NULL,
    status              varchar(10) NOT NULL DEFAULT 'Saved',
    created_by          uuid NOT NULL,
    created_by_name     text NOT NULL,
    created_at          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_composition_costing_revision UNIQUE (opening_id, revision_no)
);
CREATE INDEX IF NOT EXISTS idx_composition_costings_customer ON public.composition_costings(customer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.composition_costing_ingredients (
    id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    costing_id            uuid NOT NULL REFERENCES public.composition_costings(id) ON DELETE CASCADE,
    opening_ingredient_id uuid NOT NULL,                  -- no FK: history outlives a correction
    line_no               int NOT NULL,
    raw_material_id       uuid NOT NULL REFERENCES public.raw_materials(id) ON DELETE RESTRICT,
    raw_material_name     text NOT NULL,
    bag_weight_kg         numeric(10,3) NOT NULL,
    bags                  int NOT NULL,
    quantity_kg           numeric(14,3) NOT NULL,
    rate_per_kg           numeric(12,4) NOT NULL CHECK (rate_per_kg >= 0),
    amount                numeric(16,2) NOT NULL,
    rate_source           varchar(20) NOT NULL CHECK (rate_source IN ('Price Master', 'Manual')),
    rate_effective_date   date,
    rate_price_entry_id   uuid,
    rate_source_note      text CHECK (length(rate_source_note) <= 200)
);
CREATE INDEX IF NOT EXISTS idx_composition_costing_ingredients ON public.composition_costing_ingredients(costing_id, line_no);

-- ── 2. Permission and identity helpers ─────────────────────────────────────
CREATE OR REPLACE FUNCTION public.co_can_open()
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE ok boolean := false;
BEGIN
    IF auth.uid() IS NULL THEN RETURN false; END IF;
    IF EXISTS (SELECT 1 FROM public.app_users u WHERE u.id = auth.uid()
                AND (u.is_active = false OR u.role IN ('Buyer', 'Customer'))) THEN
        RETURN false;
    END IF;
    IF COALESCE(public.is_admin(), false) THEN RETURN true; END IF;
    -- Both LabourHisaab registries are optional (checked only when installed).
    IF to_regclass('public.lh_operators') IS NOT NULL THEN
        SELECT EXISTS (SELECT 1 FROM public.lh_operators o WHERE o.user_id = auth.uid() AND o.is_active) INTO ok;
    END IF;
    IF NOT ok AND to_regclass('public.contractor_members') IS NOT NULL THEN
        SELECT EXISTS (SELECT 1 FROM public.contractor_members m WHERE m.user_id = auth.uid() AND m.is_active
                        AND m.role IN ('Owner', 'Manager', 'Operator')) INTO ok;
    END IF;
    RETURN ok;
END;
$$;

CREATE OR REPLACE FUNCTION public.co_user_name()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT COALESCE(
        (SELECT COALESCE(NULLIF(btrim(to_jsonb(u) ->> 'display_name'), ''), u.email) FROM public.app_users u WHERE u.id = auth.uid()),
        (SELECT a.email::text FROM auth.users a WHERE a.id = auth.uid()),
        'Unknown');
$$;

-- Names only: supervisors never get the customer or raw-material tables themselves.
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
        'raw_materials', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name_en, 'name_hi', m.name_hi, 'code', m.code) ORDER BY lower(m.name_en), m.id)
                                     FROM public.raw_materials m WHERE COALESCE(m.active, true)), '[]'::jsonb));
END;
$$;

-- One opening with its ingredients (callers have already checked access).
CREATE OR REPLACE FUNCTION public.co_opening_json(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT to_jsonb(o) || jsonb_build_object('ingredients', COALESCE(
        (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.line_no) FROM public.composition_opening_ingredients i WHERE i.opening_id = o.id), '[]'::jsonb))
      FROM public.composition_openings o WHERE o.id = p_id;
$$;

-- The business content of an opening, for "is this the same upload again?".
CREATE OR REPLACE FUNCTION public.co_opening_content(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT jsonb_build_object('customer_id', o.customer_id, 'production_date', o.production_date, 'batch_ref', o.batch_ref,
        'remarks', o.remarks, 'status', o.status, 'ingredients', COALESCE(
        (SELECT jsonb_agg(jsonb_build_object('id', i.id, 'raw_material_id', i.raw_material_id, 'raw_material_name', i.raw_material_name,
                    'bag_weight_kg', i.bag_weight_kg, 'bags', i.bags, 'opening_status', i.opening_status, 'remarks', i.remarks) ORDER BY i.line_no)
           FROM public.composition_opening_ingredients i WHERE i.opening_id = o.id), '[]'::jsonb))
      FROM public.composition_openings o WHERE o.id = p_id;
$$;

-- ── 3. Save / submit an opening ────────────────────────────────────────────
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
            RETURN public.co_opening_json(v_id);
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

    RETURN public.co_opening_json(v_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.co_discard_opening(p_id uuid, p_base_revision int)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_old public.composition_openings%ROWTYPE;
BEGIN
    IF NOT public.co_can_open() THEN
        RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_old FROM public.composition_openings WHERE id = p_id FOR UPDATE;
    IF NOT FOUND OR v_old.status = 'Discarded' THEN RETURN; END IF;
    IF v_old.supervisor_id <> auth.uid() AND NOT COALESCE(public.is_admin(), false) THEN
        RAISE EXCEPTION 'Only the supervisor who created this record or a CRM admin can discard it' USING ERRCODE = '42501';
    END IF;
    IF v_old.status <> 'Draft' THEN
        RAISE EXCEPTION 'Only a draft can be discarded' USING ERRCODE = '23514';
    END IF;
    IF p_base_revision IS DISTINCT FROM v_old.revision THEN
        RAISE EXCEPTION 'This record changed elsewhere. Review the latest copy.' USING ERRCODE = '40001';
    END IF;
    UPDATE public.composition_openings SET status = 'Discarded', revision = revision + 1, updated_at = now() WHERE id = p_id;
    INSERT INTO public.composition_opening_audit (opening_id, revision, action, old_value, actor, actor_name)
    VALUES (p_id, v_old.revision + 1, 'Discarded', public.co_opening_content(p_id), auth.uid(), public.co_user_name());
END;
$$;

-- The signed-in supervisor's own records (newest first), including corrections made elsewhere.
CREATE OR REPLACE FUNCTION public.co_list_my_openings()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF NOT public.co_can_open() THEN
        RAISE EXCEPTION 'This account is not allowed to record composition openings. Ask a Shubh Labh CRM admin.' USING ERRCODE = '42501';
    END IF;
    RETURN COALESCE((SELECT jsonb_agg(public.co_opening_json(x.id) ORDER BY x.production_date DESC, x.created_at DESC)
        FROM (SELECT id, production_date, created_at FROM public.composition_openings
               WHERE supervisor_id = auth.uid() ORDER BY production_date DESC, created_at DESC LIMIT 100) x), '[]'::jsonb);
END;
$$;

-- ── 4. Save a costing revision (CRM admin) ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.co_save_costing(
    p_request_id uuid, p_opening_id uuid, p_opening_revision int, p_rates jsonb, p_costs jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    o public.composition_openings%ROWTYPE;
    v_id uuid;
    v_opening uuid;
    v_labour numeric(14,2) := COALESCE((p_costs ->> 'labour')::numeric, 0);
    v_power numeric(14,2) := COALESCE((p_costs ->> 'electricity')::numeric, 0);
    v_process numeric(14,2) := COALESCE((p_costs ->> 'processing')::numeric, 0);
    v_pack numeric(14,2) := COALESCE((p_costs ->> 'packing')::numeric, 0);
    v_other numeric(14,2) := COALESCE((p_costs ->> 'other')::numeric, 0);
    v_extra numeric(16,2);
    v_raw numeric(16,2);
    v_qty numeric(14,3);
BEGIN
    IF NOT COALESCE(public.is_admin(), false) THEN
        RAISE EXCEPTION 'Only a CRM admin can save composition costing' USING ERRCODE = '42501';
    END IF;
    IF p_request_id IS NULL THEN
        RAISE EXCEPTION 'Request id is required' USING ERRCODE = '23514';
    END IF;
    -- The opening row lock serialises revision numbers and repeated requests.
    SELECT * INTO o FROM public.composition_openings WHERE id = p_opening_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Opening record not found' USING ERRCODE = 'P0002';
    END IF;
    SELECT id, opening_id INTO v_id, v_opening FROM public.composition_costings WHERE request_id = p_request_id;
    IF FOUND THEN
        IF v_opening <> p_opening_id THEN
            RAISE EXCEPTION 'Request id already used' USING ERRCODE = '23505';
        END IF;
        RETURN v_id;
    END IF;
    IF o.status <> 'Submitted' THEN
        RAISE EXCEPTION 'Only a submitted composition can be costed' USING ERRCODE = '23514';
    END IF;
    IF o.revision IS DISTINCT FROM p_opening_revision THEN
        RAISE EXCEPTION 'The opening record was corrected while you were costing it. Reload and review again.' USING ERRCODE = '40001';
    END IF;
    IF jsonb_typeof(p_rates) IS DISTINCT FROM 'array'
       OR jsonb_array_length(p_rates) <> o.ingredient_count
       OR EXISTS (SELECT 1 FROM public.composition_opening_ingredients i WHERE i.opening_id = o.id AND NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(p_rates) r
                     WHERE (r ->> 'opening_ingredient_id')::uuid = i.id AND (r ->> 'rate_per_kg')::numeric >= 0)) THEN
        RAISE EXCEPTION 'Enter a rate (0 or more) for every ingredient of this record' USING ERRCODE = '23514';
    END IF;

    SELECT sum(i.total_kg), sum(round(i.total_kg * (r.v ->> 'rate_per_kg')::numeric(12,4), 2))
      INTO v_qty, v_raw
      FROM public.composition_opening_ingredients i
      JOIN jsonb_array_elements(p_rates) AS r(v) ON (r.v ->> 'opening_ingredient_id')::uuid = i.id
     WHERE i.opening_id = o.id;
    v_extra := v_labour + v_power + v_process + v_pack + v_other;

    INSERT INTO public.composition_costings (request_id, opening_id, opening_revision, revision_no, customer_id, customer_name,
        production_date, batch_ref, supervisor_name, ingredient_count, total_bags, total_quantity_kg, raw_material_cost,
        labour_cost, electricity_cost, processing_cost, packing_cost, other_cost, additional_cost, total_cost,
        rm_cost_per_kg, total_cost_per_kg, created_by, created_by_name)
    VALUES (p_request_id, o.id, o.revision,
        (SELECT COALESCE(max(revision_no), 0) + 1 FROM public.composition_costings WHERE opening_id = o.id),
        o.customer_id, o.customer_name, o.production_date, o.batch_ref, o.supervisor_name, o.ingredient_count, o.total_bags,
        v_qty, v_raw, v_labour, v_power, v_process, v_pack, v_other, v_extra, v_raw + v_extra,
        round(v_raw / v_qty, 2), round((v_raw + v_extra) / v_qty, 2), auth.uid(), public.co_user_name())
    RETURNING id INTO v_id;

    INSERT INTO public.composition_costing_ingredients (costing_id, opening_ingredient_id, line_no, raw_material_id,
        raw_material_name, bag_weight_kg, bags, quantity_kg, rate_per_kg, amount, rate_source, rate_effective_date,
        rate_price_entry_id, rate_source_note)
    SELECT v_id, i.id, i.line_no, i.raw_material_id, i.raw_material_name, i.bag_weight_kg, i.bags, i.total_kg,
           (r.v ->> 'rate_per_kg')::numeric(12,4), round(i.total_kg * (r.v ->> 'rate_per_kg')::numeric(12,4), 2),
           COALESCE(r.v ->> 'rate_source', 'Manual'), (r.v ->> 'rate_effective_date')::date,
           (r.v ->> 'rate_price_entry_id')::uuid, left(r.v ->> 'rate_source_note', 200)
      FROM public.composition_opening_ingredients i
      JOIN jsonb_array_elements(p_rates) AS r(v) ON (r.v ->> 'opening_ingredient_id')::uuid = i.id
     WHERE i.opening_id = o.id;
    RETURN v_id;
END;
$$;

-- ── 5. Access ──────────────────────────────────────────────────────────────
ALTER TABLE public.composition_openings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.composition_opening_ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.composition_opening_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.composition_costings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.composition_costing_ingredients ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS co_read ON public.composition_openings;
CREATE POLICY co_read ON public.composition_openings FOR SELECT TO authenticated
    USING (COALESCE(public.is_admin(), false) OR (supervisor_id = auth.uid() AND public.co_can_open()));
DROP POLICY IF EXISTS co_read ON public.composition_opening_ingredients;
CREATE POLICY co_read ON public.composition_opening_ingredients FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.composition_openings o WHERE o.id = opening_id));
DROP POLICY IF EXISTS co_read ON public.composition_opening_audit;
CREATE POLICY co_read ON public.composition_opening_audit FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.composition_openings o WHERE o.id = opening_id));
DROP POLICY IF EXISTS co_read ON public.composition_costings;
CREATE POLICY co_read ON public.composition_costings FOR SELECT TO authenticated
    USING (COALESCE(public.is_admin(), false));
DROP POLICY IF EXISTS co_read ON public.composition_costing_ingredients;
CREATE POLICY co_read ON public.composition_costing_ingredients FOR SELECT TO authenticated
    USING (COALESCE(public.is_admin(), false));

REVOKE ALL ON public.composition_openings, public.composition_opening_ingredients, public.composition_opening_audit,
              public.composition_costings, public.composition_costing_ingredients FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.composition_openings, public.composition_opening_ingredients, public.composition_opening_audit,
                public.composition_costings, public.composition_costing_ingredients TO authenticated;

REVOKE ALL ON FUNCTION public.co_can_open(), public.co_user_name(), public.co_masters(), public.co_opening_json(uuid),
    public.co_opening_content(uuid), public.co_save_opening(jsonb, int, text), public.co_discard_opening(uuid, int),
    public.co_list_my_openings(), public.co_save_costing(uuid, uuid, int, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
-- co_opening_json / co_opening_content skip access checks, so no client may call them.
GRANT EXECUTE ON FUNCTION public.co_can_open(), public.co_masters(), public.co_save_opening(jsonb, int, text),
    public.co_discard_opening(uuid, int), public.co_list_my_openings(),
    public.co_save_costing(uuid, uuid, int, jsonb, jsonb) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
