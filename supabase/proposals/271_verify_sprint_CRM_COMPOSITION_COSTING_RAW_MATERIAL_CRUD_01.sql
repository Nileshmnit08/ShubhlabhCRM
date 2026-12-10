-- Read-only check of 271. Changes nothing. After 271, every row must show ok = true.

SELECT 'costing lines record adjustments' AS check,
       (SELECT count(*) = 9 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'composition_costing_ingredients'
          AND column_name IN ('line_key', 'adjustment', 'quantity_manual', 'remarks', 'original_material_id', 'original_material_name',
                              'original_bags', 'original_bag_weight_kg', 'original_quantity_kg')) AS ok
UNION ALL
SELECT 'audit trail is admin only',
       COALESCE((SELECT qual ILIKE '%is_admin%' FROM pg_policies
                  WHERE schemaname = 'public' AND tablename = 'composition_costing_audit' AND policyname = 'co_read'), false)
UNION ALL
SELECT 'signed-in users cannot write costing tables directly',
       NOT EXISTS (SELECT 1 FROM information_schema.role_table_grants WHERE table_schema = 'public' AND grantee = 'authenticated'
                    AND table_name IN ('composition_costings', 'composition_costing_ingredients', 'composition_costing_audit')
                    AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE'))
UNION ALL
SELECT 'save function is available to signed-in users and checks for admin',
       COALESCE(has_function_privilege('authenticated', to_regprocedure('public.co_save_costing_lines(uuid, uuid, integer, integer, jsonb, jsonb, text)'), 'EXECUTE'), false)
       AND COALESCE((SELECT prosrc LIKE '%is_admin%' FROM pg_proc
                      WHERE oid = to_regprocedure('public.co_save_costing_lines(uuid, uuid, integer, integer, jsonb, jsonb, text)')), false);
