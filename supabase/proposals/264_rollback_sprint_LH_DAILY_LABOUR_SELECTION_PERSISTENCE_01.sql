-- 264_rollback_sprint_LH_DAILY_LABOUR_SELECTION_PERSISTENCE_01.sql
BEGIN;

DROP FUNCTION IF EXISTS public.lh_save_daily_labour_selection(uuid, date, uuid[], text);

COMMIT;
