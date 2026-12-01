-- 265_rollback_sprint_LH_SYNC_DATABASE_REPAIR_01.sql
BEGIN;

DROP FUNCTION IF EXISTS public.lh_save_daily_labour_selection(uuid, date, uuid[], text);
DROP TABLE IF EXISTS public.labour_daily_labourer_status;
NOTIFY pgrst, 'reload schema';

COMMIT;
