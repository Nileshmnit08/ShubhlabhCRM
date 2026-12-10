-- Read-only check of 270. Changes nothing. After 270, every row must show ok = true.

SELECT 'brand master with unique names' AS check, to_regclass('public.uq_brands_name') IS NOT NULL AS ok
UNION ALL
SELECT 'openings have brand, type and grade',
       (SELECT count(*) = 5 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'composition_openings'
          AND column_name IN ('brand_id', 'brand_name', 'mesh_type', 'mesh_type_name', 'molasses_grade'))
UNION ALL
SELECT 'three product types and three Molasses grades',
       to_regclass('public.composition_mesh_types') IS NOT NULL
       AND (SELECT count(*) >= 3 FROM public.composition_mesh_types)
       AND (SELECT count(*) >= 3 FROM public.composition_mesh_grades WHERE mesh_type = 'MOLASSES')
UNION ALL
SELECT 'brands readable and editable by admins only',
       COALESCE((SELECT bool_and(qual ILIKE '%is_admin%') FROM pg_policies WHERE schemaname = 'public' AND tablename = 'brands'), false)
UNION ALL
SELECT 'signed-in users can add a brand through the function',
       COALESCE(has_function_privilege('authenticated', to_regprocedure('public.co_create_brand(uuid, text, text)'), 'EXECUTE'), false)
UNION ALL
SELECT 'save stores the classification',
       COALESCE((SELECT prosrc LIKE '%molasses_grade%' AND prosrc LIKE '%CO001%' FROM pg_proc WHERE oid = to_regprocedure('public.co_save_opening(jsonb, integer, text)')), false)
UNION ALL
SELECT 'masters send brands and types',
       COALESCE((SELECT prosrc LIKE '%mesh_types%' AND prosrc LIKE '%is_admin%' FROM pg_proc WHERE oid = to_regprocedure('public.co_masters()')), false);
