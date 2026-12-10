-- Rollback for 271: removes the save function for adjusted formulations. The columns, the audit
-- table and every saved revision are KEPT (dropping them would lose financial history). The CRM
-- page then needs the previous deployment, which saves rates only through co_save_costing.

BEGIN;

DROP FUNCTION IF EXISTS public.co_save_costing_lines(uuid, uuid, int, int, jsonb, jsonb, text);

COMMIT;

NOTIFY pgrst, 'reload schema';
