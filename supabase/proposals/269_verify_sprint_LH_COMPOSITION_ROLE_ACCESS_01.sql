-- Read-only check of 269. Changes nothing. After 269, every row must show ok = true.

SELECT 'non-admins read only their own drafts' AS check,
       COALESCE((SELECT qual ILIKE '%Draft%' AND qual ILIKE '%is_admin%' FROM pg_policies
                  WHERE schemaname = 'public' AND tablename = 'composition_openings' AND policyname = 'co_read'), false) AS ok
UNION ALL
SELECT 'no other read policy on the opening tables',
       NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename ~ '^composition_(opening|costing)' AND policyname <> 'co_read')
UNION ALL
SELECT 'audit history is admin only',
       COALESCE((SELECT qual ILIKE '%is_admin%' AND qual NOT ILIKE '%composition_openings%' FROM pg_policies
                  WHERE schemaname = 'public' AND tablename = 'composition_opening_audit' AND policyname = 'co_read'), false)
UNION ALL
SELECT 'save refuses non-admin changes after submit',
       COALESCE((SELECT prosrc LIKE '%CO001%' AND prosrc LIKE '%co_opening_reply%' FROM pg_proc WHERE oid = to_regprocedure('public.co_save_opening(jsonb, integer, text)')), false)
UNION ALL
SELECT 'my-openings list returns drafts only',
       COALESCE((SELECT prosrc LIKE '%status = ''Draft''%' FROM pg_proc WHERE oid = to_regprocedure('public.co_list_my_openings()')), false)
UNION ALL
SELECT 'masters tells the app who is admin',
       COALESCE((SELECT prosrc LIKE '%is_admin%' FROM pg_proc WHERE oid = to_regprocedure('public.co_masters()')), false)
UNION ALL
SELECT 'internal reply function is not callable by users',
       to_regprocedure('public.co_opening_reply(uuid)') IS NOT NULL
       AND NOT COALESCE(has_function_privilege('authenticated', to_regprocedure('public.co_opening_reply(uuid)'), 'EXECUTE'), true);
