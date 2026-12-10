-- Read-only check of what 268 should have created. Changes nothing; safe to run any time.
-- Run in the SQL editor of the project the app uses. After 268, every row must show ok = true.

WITH fn AS (SELECT to_regprocedure('public.co_create_material(uuid, jsonb)') AS oid),
cols(name, type) AS (VALUES
    ('default_bag_weight_kg', 'numeric(10,3)'), ('created_by', 'uuid'), ('created_by_name', 'text'), ('client_request_id', 'uuid'))
SELECT '267: co_can_open() exists' AS check, to_regprocedure('public.co_can_open()') IS NOT NULL AS ok, NULL::text AS detail
UNION ALL
SELECT 'column raw_materials.' || c.name, format_type(a.atttypid, a.atttypmod) IS NOT DISTINCT FROM c.type,
       COALESCE(format_type(a.atttypid, a.atttypmod), 'missing')
  FROM cols c
  LEFT JOIN pg_attribute a ON a.attrelid = to_regclass('public.raw_materials') AND a.attname = c.name AND NOT a.attisdropped
UNION ALL
SELECT 'unique index on client_request_id', to_regclass('public.uq_raw_materials_client_request') IS NOT NULL, NULL
UNION ALL
SELECT 'function co_create_material(uuid, jsonb)', oid IS NOT NULL, NULL FROM fn
UNION ALL
SELECT 'signed-in users can call it', COALESCE(has_function_privilege('authenticated', oid, 'EXECUTE'), false), NULL FROM fn
UNION ALL
SELECT 'anonymous cannot call it', oid IS NOT NULL AND NOT COALESCE(has_function_privilege('anon', oid, 'EXECUTE'), false), NULL FROM fn
UNION ALL
SELECT 'co_masters() is the 268 version',
       COALESCE((SELECT prosrc LIKE '%default_bag_weight_kg%' FROM pg_proc WHERE oid = to_regprocedure('public.co_masters()')), false), NULL
UNION ALL
SELECT 'row level security on raw_materials',
       COALESCE((SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('public.raw_materials')), false),
       (SELECT string_agg(policyname || ' (' || cmd || ')', ', ' ORDER BY policyname) FROM pg_policies
         WHERE schemaname = 'public' AND tablename = 'raw_materials')
UNION ALL
-- A required column the function does not fill would make every save fail.
SELECT 'no other required column on raw_materials', count(*) = 0, string_agg(a.attname, ', ')
  FROM pg_attribute a
 WHERE a.attrelid = to_regclass('public.raw_materials') AND a.attnum > 0 AND NOT a.attisdropped AND a.attnotnull
   AND NOT a.atthasdef AND a.attidentity = ''
   AND a.attname NOT IN ('name_en', 'name_hi');
