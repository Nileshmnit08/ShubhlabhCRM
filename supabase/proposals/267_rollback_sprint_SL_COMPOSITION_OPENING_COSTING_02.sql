-- Rollback for 267 (composition opening and costing).
-- DESTRUCTIVE: drops every composition opening and costing record. Export them first.
-- Nothing outside the objects created by 267 is touched.

BEGIN;

DROP FUNCTION IF EXISTS public.co_save_costing(uuid, uuid, int, jsonb, jsonb);
DROP FUNCTION IF EXISTS public.co_list_my_openings();
DROP FUNCTION IF EXISTS public.co_discard_opening(uuid, int);
DROP FUNCTION IF EXISTS public.co_save_opening(jsonb, int, text);
DROP FUNCTION IF EXISTS public.co_opening_content(uuid);
DROP FUNCTION IF EXISTS public.co_opening_json(uuid);
DROP FUNCTION IF EXISTS public.co_masters();

DROP TABLE IF EXISTS public.composition_costing_ingredients;
DROP TABLE IF EXISTS public.composition_costings;
DROP TABLE IF EXISTS public.composition_opening_audit;
DROP TABLE IF EXISTS public.composition_opening_ingredients;
DROP TABLE IF EXISTS public.composition_openings;

DROP FUNCTION IF EXISTS public.co_user_name();
DROP FUNCTION IF EXISTS public.co_can_open();

COMMIT;

NOTIFY pgrst, 'reload schema';
