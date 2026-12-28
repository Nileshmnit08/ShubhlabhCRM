-- 268_rollback_sprint_FA_FARMER_FIRST_VISIT_SURVEY_01.sql
BEGIN;
DROP TRIGGER IF EXISTS archive_farmer_profile_on_update ON public.crm_farmer_profiles;
DROP FUNCTION IF EXISTS public.trg_archive_farmer_profile_history();
DROP TABLE IF EXISTS public.crm_farmer_classification_config;
DROP TABLE IF EXISTS public.crm_farmer_profile_history;
DROP TABLE IF EXISTS public.crm_farmer_profiles;
COMMIT;
