-- Read-only. Who can see formulations? Every account that reaches Composition Material Opening.
-- A labourer or supervisor must show 'data entry only'. Any of them showing 'FULL VISIBILITY'
-- is a CRM Admin and 269 does not restrict them.

SELECT u.email,
       to_jsonb(u) ->> 'display_name' AS name,
       u.role AS crm_role,
       u.is_active,
       EXISTS (SELECT 1 FROM public.lh_operators o WHERE o.user_id = u.id AND o.is_active) AS lh_operator,
       (SELECT string_agg(DISTINCT m.role, ', ') FROM public.contractor_members m WHERE m.user_id = u.id AND m.is_active) AS contractor_role,
       CASE
           WHEN u.is_active = false OR u.role IN ('Buyer', 'Customer') THEN 'no access'
           WHEN u.role = 'Admin' THEN 'FULL VISIBILITY'
           WHEN EXISTS (SELECT 1 FROM public.lh_operators o WHERE o.user_id = u.id AND o.is_active)
             OR EXISTS (SELECT 1 FROM public.contractor_members m WHERE m.user_id = u.id AND m.is_active AND m.role IN ('Owner', 'Manager', 'Operator'))
               THEN 'data entry only'
           ELSE 'no access'
       END AS composition_access
  FROM public.app_users u
 WHERE u.role NOT IN ('Buyer', 'Customer')
 ORDER BY composition_access, u.email;
