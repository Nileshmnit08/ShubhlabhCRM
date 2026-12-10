-- 271_sprint_CRM_COMPOSITION_COSTING_RAW_MATERIAL_CRUD_01.sql
-- PROPOSAL — NOT APPLIED. Apply after 270, after PO approval.
--
-- Management can add, edit and remove raw materials in a composition COSTING.
--   * The supervisor's opening (composition_openings and its ingredients) is never written here.
--   * Each costing revision stores its own formulation, the opening values each line came from,
--     and the opening lines left out. Saved revisions are never changed.
--   * Every difference from the previous revision is logged (action, old, new, who, when, reason).
--   * CRM admin only, as before; clients keep SELECT only.
--   * co_save_costing (267) stays for an older CRM deployment.
-- Rollback: 271_rollback_sprint_CRM_COMPOSITION_COSTING_RAW_MATERIAL_CRUD_01.sql (keeps the data).

BEGIN;

DO $$
BEGIN
    IF to_regclass('public.composition_costings') IS NULL OR to_regclass('public.brands') IS NULL THEN
        RAISE EXCEPTION '271 requires 267 and 270 to be applied first';
    END IF;
END $$;

-- ── 1. What a costing revision records ─────────────────────────────────────
ALTER TABLE public.composition_costing_ingredients ALTER COLUMN opening_ingredient_id DROP NOT NULL;  -- added lines
ALTER TABLE public.composition_costing_ingredients
    ADD COLUMN IF NOT EXISTS line_key               uuid,          -- the same line across revisions
    ADD COLUMN IF NOT EXISTS adjustment             varchar(10) NOT NULL DEFAULT 'Original'
                             CHECK (adjustment IN ('Original', 'Edited', 'Added')),
    ADD COLUMN IF NOT EXISTS quantity_manual        boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS remarks                text CHECK (length(remarks) <= 500),
    ADD COLUMN IF NOT EXISTS original_material_id   uuid,
    ADD COLUMN IF NOT EXISTS original_material_name text,
    ADD COLUMN IF NOT EXISTS original_bags          int,
    ADD COLUMN IF NOT EXISTS original_bag_weight_kg numeric(10,3),
    ADD COLUMN IF NOT EXISTS original_quantity_kg   numeric(14,3);

ALTER TABLE public.composition_costings
    ADD COLUMN IF NOT EXISTS removed_lines     jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS adjustment_reason text;

CREATE TABLE IF NOT EXISTS public.composition_costing_audit (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    costing_id  uuid NOT NULL REFERENCES public.composition_costings(id) ON DELETE CASCADE,
    opening_id  uuid NOT NULL,
    revision_no int NOT NULL,
    action      varchar(8) NOT NULL CHECK (action IN ('Added', 'Edited', 'Deleted')),
    original    jsonb,                                  -- the supervisor's line, if it came from one
    old_value   jsonb,
    new_value   jsonb,
    reason      text,
    actor       uuid,
    actor_name  text,
    at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_composition_costing_audit ON public.composition_costing_audit(opening_id, revision_no);

-- ── 2. Save a costing revision with its formulation ────────────────────────
CREATE OR REPLACE FUNCTION public.co_save_costing_lines(
    p_request_id uuid, p_opening_id uuid, p_opening_revision int, p_base_revision_no int,
    p_lines jsonb, p_costs jsonb, p_reason text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    o public.composition_openings%ROWTYPE;
    v_prev public.composition_costings%ROWTYPE;
    v_id uuid;
    v_opening uuid;
    v_rev int;
    v_reason text := NULLIF(btrim(p_reason), '');
    v_labour numeric(14,2) := COALESCE((p_costs ->> 'labour')::numeric, 0);
    v_power numeric(14,2) := COALESCE((p_costs ->> 'electricity')::numeric, 0);
    v_process numeric(14,2) := COALESCE((p_costs ->> 'processing')::numeric, 0);
    v_pack numeric(14,2) := COALESCE((p_costs ->> 'packing')::numeric, 0);
    v_other numeric(14,2) := COALESCE((p_costs ->> 'other')::numeric, 0);
    v_extra numeric(16,2);
    v_raw numeric(16,2) := 0;
    v_qty numeric(14,3) := 0;
    v_bags_total int := 0;
    v_new jsonb := '[]'::jsonb;     -- the checked lines
    v_old jsonb;                    -- what they are compared with
    v_line jsonb;
    v_src public.composition_opening_ingredients%ROWTYPE;
    v_no int := 0;
    v_key uuid;
    v_opening_line uuid;
    v_material uuid;
    v_name text;
    v_bags numeric;
    v_weight numeric(10,3);
    v_kg numeric(14,3);
    v_rate numeric(12,4);
    v_amount numeric(16,2);
    v_adjustment text;
BEGIN
    IF NOT COALESCE(public.is_admin(), false) THEN
        RAISE EXCEPTION 'Only a CRM admin can save composition costing' USING ERRCODE = '42501';
    END IF;
    IF p_request_id IS NULL THEN
        RAISE EXCEPTION 'Request id is required' USING ERRCODE = '23514';
    END IF;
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
    SELECT * INTO v_prev FROM public.composition_costings WHERE opening_id = o.id ORDER BY revision_no DESC LIMIT 1;
    IF COALESCE(v_prev.revision_no, 0) IS DISTINCT FROM COALESCE(p_base_revision_no, 0) THEN
        RAISE EXCEPTION 'Someone else saved revision % of this costing. Reload and review again.', v_prev.revision_no USING ERRCODE = '40001';
    END IF;
    v_rev := COALESCE(v_prev.revision_no, 0) + 1;
    IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) NOT BETWEEN 1 AND 200 THEN
        RAISE EXCEPTION 'A costing needs between 1 and 200 raw material lines' USING ERRCODE = '23514';
    END IF;

    IF v_prev.id IS NOT NULL THEN
        SELECT COALESCE(jsonb_agg(jsonb_build_object('line_key', COALESCE(c.line_key, c.opening_ingredient_id),
                   'raw_material_id', c.raw_material_id, 'raw_material_name', c.raw_material_name, 'bags', c.bags,
                   'bag_weight_kg', c.bag_weight_kg, 'quantity_kg', c.quantity_kg, 'rate_per_kg', c.rate_per_kg,
                   'amount', c.amount, 'remarks', c.remarks)), '[]'::jsonb)
          INTO v_old FROM public.composition_costing_ingredients c WHERE c.costing_id = v_prev.id;
    ELSE
        SELECT COALESCE(jsonb_agg(jsonb_build_object('line_key', i.id, 'raw_material_id', i.raw_material_id,
                   'raw_material_name', i.raw_material_name, 'bags', i.bags, 'bag_weight_kg', i.bag_weight_kg,
                   'quantity_kg', i.total_kg, 'remarks', NULL) ORDER BY i.line_no), '[]'::jsonb)
          INTO v_old FROM public.composition_opening_ingredients i WHERE i.opening_id = o.id;
    END IF;

    FOR v_line IN SELECT value FROM jsonb_array_elements(p_lines) WITH ORDINALITY ORDER BY ordinality LOOP
        v_no := v_no + 1;
        v_opening_line := (v_line ->> 'opening_ingredient_id')::uuid;
        v_key := COALESCE(v_opening_line, (v_line ->> 'line_key')::uuid);
        v_material := (v_line ->> 'raw_material_id')::uuid;
        v_bags := (v_line ->> 'bags')::numeric;
        v_weight := (v_line ->> 'bag_weight_kg')::numeric;
        v_rate := (v_line ->> 'rate_per_kg')::numeric;
        IF v_key IS NULL OR v_material IS NULL THEN
            RAISE EXCEPTION 'Line %: choose a raw material', v_no USING ERRCODE = '23514';
        END IF;
        IF v_bags IS NULL OR v_bags <> trunc(v_bags) OR v_bags NOT BETWEEN 1 AND 100000
           OR v_weight IS NULL OR v_weight <= 0 OR v_weight > 5000 THEN
            RAISE EXCEPTION 'Line %: bags must be a whole number above 0 and bag weight above 0', v_no USING ERRCODE = '23514';
        END IF;
        v_kg := COALESCE((v_line ->> 'quantity_kg')::numeric, v_weight * v_bags);
        IF v_kg <= 0 OR v_kg > 100000000 THEN
            RAISE EXCEPTION 'Line %: quantity must be above 0', v_no USING ERRCODE = '23514';
        END IF;
        IF v_rate IS NULL OR v_rate < 0 THEN
            RAISE EXCEPTION 'Enter a rate (0 or more) for every raw material' USING ERRCODE = '23514';
        END IF;
        IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_new) n WHERE (n ->> 'line_key')::uuid = v_key) THEN
            RAISE EXCEPTION 'Line %: listed twice', v_no USING ERRCODE = '23514';
        END IF;

        v_src := NULL;
        IF v_opening_line IS NOT NULL THEN
            SELECT * INTO v_src FROM public.composition_opening_ingredients WHERE id = v_opening_line AND opening_id = o.id;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Line %: not an ingredient of this opening record', v_no USING ERRCODE = '23514';
            END IF;
        END IF;

        -- Names are kept as first recorded; a newly chosen material must be an active master record.
        v_name := CASE WHEN v_src.raw_material_id = v_material THEN v_src.raw_material_name END;
        IF v_name IS NULL THEN
            SELECT p ->> 'raw_material_name' INTO v_name FROM jsonb_array_elements(v_old) p
             WHERE (p ->> 'line_key')::uuid = v_key AND (p ->> 'raw_material_id')::uuid = v_material;
        END IF;
        IF v_name IS NULL THEN
            SELECT m.name_en INTO v_name FROM public.raw_materials m WHERE m.id = v_material AND COALESCE(m.active, true);
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Line %: raw material is not in the active master list', v_no USING ERRCODE = '23503';
            END IF;
        END IF;

        v_adjustment := CASE
            WHEN v_opening_line IS NULL THEN 'Added'
            WHEN v_src.raw_material_id = v_material AND v_src.bags = v_bags AND v_src.bag_weight_kg = v_weight
                 AND v_src.total_kg = v_kg THEN 'Original'
            ELSE 'Edited' END;
        v_amount := round(v_kg * v_rate, 2);
        v_raw := v_raw + v_amount;
        v_qty := v_qty + v_kg;
        v_bags_total := v_bags_total + v_bags::int;
        v_new := v_new || jsonb_build_object('line_key', v_key, 'opening_ingredient_id', v_opening_line, 'line_no', v_no,
            'raw_material_id', v_material, 'raw_material_name', v_name, 'bags', v_bags::int, 'bag_weight_kg', v_weight,
            'quantity_kg', v_kg, 'rate_per_kg', v_rate, 'amount', v_amount, 'adjustment', v_adjustment,
            'quantity_manual', v_kg <> v_weight * v_bags, 'remarks', NULLIF(btrim(v_line ->> 'remarks'), ''),
            'rate_source', COALESCE(v_line ->> 'rate_source', 'Manual'), 'rate_effective_date', v_line ->> 'rate_effective_date',
            'rate_price_entry_id', v_line ->> 'rate_price_entry_id', 'rate_source_note', left(v_line ->> 'rate_source_note', 200),
            'original_material_id', v_src.raw_material_id, 'original_material_name', v_src.raw_material_name,
            'original_bags', v_src.bags, 'original_bag_weight_kg', v_src.bag_weight_kg, 'original_quantity_kg', v_src.total_kg);
    END LOOP;

    -- A reason is needed when the materials or quantities change; a rate change alone is not.
    IF v_reason IS NULL AND (
        EXISTS (SELECT 1 FROM jsonb_array_elements(v_new) n WHERE NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(v_old) p WHERE p ->> 'line_key' = n ->> 'line_key'
               AND p ->> 'raw_material_id' = n ->> 'raw_material_id' AND (p ->> 'bags')::numeric = (n ->> 'bags')::numeric
               AND (p ->> 'bag_weight_kg')::numeric = (n ->> 'bag_weight_kg')::numeric
               AND (p ->> 'quantity_kg')::numeric = (n ->> 'quantity_kg')::numeric))
        OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_old) p WHERE NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(v_new) n WHERE n ->> 'line_key' = p ->> 'line_key'))) THEN
        RAISE EXCEPTION 'Give a reason for changing the raw materials or quantities' USING ERRCODE = '23514';
    END IF;
    IF length(v_reason) > 500 THEN
        RAISE EXCEPTION 'The reason can be up to 500 characters' USING ERRCODE = '23514';
    END IF;

    v_extra := v_labour + v_power + v_process + v_pack + v_other;
    INSERT INTO public.composition_costings (request_id, opening_id, opening_revision, revision_no, customer_id, customer_name,
        production_date, batch_ref, supervisor_name, ingredient_count, total_bags, total_quantity_kg, raw_material_cost,
        labour_cost, electricity_cost, processing_cost, packing_cost, other_cost, additional_cost, total_cost,
        rm_cost_per_kg, total_cost_per_kg, created_by, created_by_name, adjustment_reason, removed_lines)
    VALUES (p_request_id, o.id, o.revision, v_rev, o.customer_id, o.customer_name, o.production_date, o.batch_ref,
        o.supervisor_name, v_no, v_bags_total, v_qty, v_raw, v_labour, v_power, v_process, v_pack, v_other, v_extra,
        v_raw + v_extra, round(v_raw / v_qty, 2), round((v_raw + v_extra) / v_qty, 2), auth.uid(), public.co_user_name(), v_reason,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('opening_ingredient_id', i.id, 'raw_material_id', i.raw_material_id,
                      'raw_material_name', i.raw_material_name, 'bags', i.bags, 'bag_weight_kg', i.bag_weight_kg,
                      'quantity_kg', i.total_kg) ORDER BY i.line_no)
                    FROM public.composition_opening_ingredients i
                   WHERE i.opening_id = o.id AND NOT EXISTS (
                         SELECT 1 FROM jsonb_array_elements(v_new) n WHERE n ->> 'opening_ingredient_id' = i.id::text)), '[]'::jsonb))
    RETURNING id INTO v_id;

    INSERT INTO public.composition_costing_ingredients (costing_id, opening_ingredient_id, line_key, line_no, raw_material_id,
        raw_material_name, bag_weight_kg, bags, quantity_kg, rate_per_kg, amount, rate_source, rate_effective_date,
        rate_price_entry_id, rate_source_note, adjustment, quantity_manual, remarks, original_material_id,
        original_material_name, original_bags, original_bag_weight_kg, original_quantity_kg)
    SELECT v_id, r.opening_ingredient_id, r.line_key, r.line_no, r.raw_material_id, r.raw_material_name, r.bag_weight_kg,
           r.bags, r.quantity_kg, r.rate_per_kg, r.amount, r.rate_source, r.rate_effective_date, r.rate_price_entry_id,
           r.rate_source_note, r.adjustment, r.quantity_manual, r.remarks, r.original_material_id, r.original_material_name,
           r.original_bags, r.original_bag_weight_kg, r.original_quantity_kg
      FROM jsonb_populate_recordset(NULL::public.composition_costing_ingredients, v_new) r;

    INSERT INTO public.composition_costing_audit (costing_id, opening_id, revision_no, action, original, old_value, new_value,
        reason, actor, actor_name)
    SELECT v_id, o.id, v_rev,
           CASE WHEN p.v IS NULL THEN 'Added' WHEN n.v IS NULL THEN 'Deleted' ELSE 'Edited' END,
           (SELECT jsonb_build_object('raw_material_id', i.raw_material_id, 'raw_material_name', i.raw_material_name,
                       'bags', i.bags, 'bag_weight_kg', i.bag_weight_kg, 'quantity_kg', i.total_kg)
              FROM public.composition_opening_ingredients i
             WHERE i.opening_id = o.id AND i.id::text = COALESCE(n.v ->> 'line_key', p.v ->> 'line_key')),
           p.v, n.v, v_reason, auth.uid(), public.co_user_name()
      FROM (SELECT value AS v FROM jsonb_array_elements(v_old)) p
      FULL JOIN (SELECT value AS v FROM jsonb_array_elements(v_new)) n ON (p.v ->> 'line_key') = (n.v ->> 'line_key')
     WHERE p.v IS NULL OR n.v IS NULL
        OR p.v ->> 'raw_material_id' <> n.v ->> 'raw_material_id'
        OR (p.v ->> 'bags')::numeric <> (n.v ->> 'bags')::numeric
        OR (p.v ->> 'bag_weight_kg')::numeric <> (n.v ->> 'bag_weight_kg')::numeric
        OR (p.v ->> 'quantity_kg')::numeric <> (n.v ->> 'quantity_kg')::numeric
        OR (p.v ->> 'remarks') IS DISTINCT FROM (n.v ->> 'remarks')
        -- The first costing has no earlier rate to compare with.
        OR (v_prev.id IS NOT NULL AND (p.v ->> 'rate_per_kg')::numeric <> (n.v ->> 'rate_per_kg')::numeric);

    RETURN v_id;
END;
$$;

-- ── 3. Access ──────────────────────────────────────────────────────────────
ALTER TABLE public.composition_costing_audit ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS co_read ON public.composition_costing_audit;
CREATE POLICY co_read ON public.composition_costing_audit FOR SELECT TO authenticated
    USING (COALESCE(public.is_admin(), false));
REVOKE ALL ON public.composition_costing_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.composition_costing_audit TO authenticated;

REVOKE ALL ON FUNCTION public.co_save_costing_lines(uuid, uuid, int, int, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.co_save_costing_lines(uuid, uuid, int, int, jsonb, jsonb, text) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
