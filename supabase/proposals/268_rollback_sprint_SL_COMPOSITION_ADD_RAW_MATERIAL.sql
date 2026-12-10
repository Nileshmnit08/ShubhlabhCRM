-- Rollback for 268. Materials created from the phone stay in the master; only the record of
-- who created them and their default bag weight is lost with the columns.
-- Run this before the 267 rollback.

BEGIN;

DROP FUNCTION IF EXISTS public.co_create_material(uuid, jsonb);

-- co_masters() as defined by 267.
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

DROP INDEX IF EXISTS public.uq_raw_materials_client_request;
ALTER TABLE public.raw_materials
    DROP COLUMN IF EXISTS default_bag_weight_kg,
    DROP COLUMN IF EXISTS created_by,
    DROP COLUMN IF EXISTS created_by_name,
    DROP COLUMN IF EXISTS client_request_id;

COMMIT;

NOTIFY pgrst, 'reload schema';
