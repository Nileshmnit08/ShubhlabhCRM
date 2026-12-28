-- Rollback for 269_sprint_FA_FARMER_ANALYTICS_01.sql
BEGIN;
DROP TABLE IF EXISTS public.crm_farmer_analytics_config;
DROP TABLE IF EXISTS public.crm_farmer_opportunities;
COMMIT;
