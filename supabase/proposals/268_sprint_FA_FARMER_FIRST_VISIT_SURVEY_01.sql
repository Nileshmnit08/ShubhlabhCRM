-- 268_sprint_FA_FARMER_FIRST_VISIT_SURVEY_01.sql
-- PROPOSAL ONLY — Do not apply to production without explicit owner approval.
-- Implements First Visit Farmer Survey & Farmer Profile linked 1:1 to public.crm_parties.

BEGIN;

-- 1. Farmer Profile & First Visit Survey table (1:1 per customer via UNIQUE party_id)
CREATE TABLE IF NOT EXISTS public.crm_farmer_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    party_id UUID NOT NULL UNIQUE REFERENCES public.crm_parties(id) ON DELETE CASCADE,
    survey_status TEXT NOT NULL DEFAULT 'Not Started'
        CHECK (survey_status IN ('Not Started', 'In Progress', 'Completed')),
    current_step INTEGER NOT NULL DEFAULT 1 CHECK (current_step BETWEEN 1 AND 6),

    -- Screen 1: Farmer Information
    farmer_name TEXT,
    mobile TEXT,
    village TEXT,
    tehsil TEXT,
    district TEXT,
    farm_name TEXT,
    farm_latitude DOUBLE PRECISION,
    farm_longitude DOUBLE PRECISION,
    farm_location_accuracy DOUBLE PRECISION,

    -- Screen 2: Dairy Farm Details (non-overlapping counts)
    total_adult_cows INTEGER CHECK (total_adult_cows IS NULL OR total_adult_cows >= 0),
    total_adult_buffaloes INTEGER CHECK (total_adult_buffaloes IS NULL OR total_adult_buffaloes >= 0),
    milking_cows INTEGER CHECK (milking_cows IS NULL OR milking_cows >= 0),
    milking_buffaloes INTEGER CHECK (milking_buffaloes IS NULL OR milking_buffaloes >= 0),
    dry_animals INTEGER CHECK (dry_animals IS NULL OR dry_animals >= 0),
    pregnant_animals INTEGER CHECK (pregnant_animals IS NULL OR pregnant_animals >= 0),
    calves_heifers INTEGER CHECK (calves_heifers IS NULL OR calves_heifers >= 0),

    -- Screen 3: Milk Production
    daily_cow_milk_litres NUMERIC(8,2) CHECK (daily_cow_milk_litres IS NULL OR daily_cow_milk_litres >= 0),
    daily_buffalo_milk_litres NUMERIC(8,2) CHECK (daily_buffalo_milk_litres IS NULL OR daily_buffalo_milk_litres >= 0),
    morning_milk_litres NUMERIC(8,2) CHECK (morning_milk_litres IS NULL OR morning_milk_litres >= 0),
    evening_milk_litres NUMERIC(8,2) CHECK (evening_milk_litres IS NULL OR evening_milk_litres >= 0),
    cow_milk_fat_pct NUMERIC(4,2) CHECK (cow_milk_fat_pct IS NULL OR (cow_milk_fat_pct >= 0 AND cow_milk_fat_pct <= 15)),
    buffalo_milk_fat_pct NUMERIC(4,2) CHECK (buffalo_milk_fat_pct IS NULL OR (buffalo_milk_fat_pct >= 0 AND buffalo_milk_fat_pct <= 15)),
    fat_measurement_date DATE,
    fat_measurement_source TEXT,
    milk_selling_channel TEXT CHECK (milk_selling_channel IS NULL OR milk_selling_channel IN ('Cooperative dairy', 'Private dairy', 'Direct customer', 'Other', 'Not Available')),

    -- Screen 4: Current Feeding Practices
    current_feed_brand TEXT,
    daily_concentrate_kg NUMERIC(8,2) CHECK (daily_concentrate_kg IS NULL OR daily_concentrate_kg >= 0),
    green_fodder_availability TEXT,
    dry_fodder_availability TEXT,
    mineral_mixture_usage TEXT,
    bypass_fat_usage TEXT,
    bypass_protein_usage TEXT,
    monthly_feed_expenditure NUMERIC(12,2) CHECK (monthly_feed_expenditure IS NULL OR monthly_feed_expenditure >= 0),

    -- Screen 5: Farmer Problems
    farmer_problems JSONB NOT NULL DEFAULT '[]'::jsonb,
    problems_notes TEXT,

    -- Screen 6: Sales Opportunity & Follow-up
    products_discussed JSONB NOT NULL DEFAULT '[]'::jsonb,
    product_interest TEXT,
    expected_monthly_qty NUMERIC(10,2) CHECK (expected_monthly_qty IS NULL OR expected_monthly_qty >= 0),
    decision_maker TEXT,
    interest_level TEXT CHECK (interest_level IS NULL OR interest_level IN ('Hot', 'Warm', 'Cold')),
    next_follow_up_date DATE,
    salesman_remarks TEXT,

    -- Ownership & Timestamps
    submitted_by UUID REFERENCES public.app_users(id) ON DELETE SET NULL,
    submitted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_farmer_profiles_party_id ON public.crm_farmer_profiles(party_id);
CREATE INDEX IF NOT EXISTS idx_crm_farmer_profiles_status ON public.crm_farmer_profiles(survey_status);
CREATE INDEX IF NOT EXISTS idx_crm_farmer_profiles_interest ON public.crm_farmer_profiles(interest_level);

-- 2. Audit / Change History Table
CREATE TABLE IF NOT EXISTS public.crm_farmer_profile_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    farmer_profile_id UUID NOT NULL REFERENCES public.crm_farmer_profiles(id) ON DELETE CASCADE,
    party_id UUID NOT NULL REFERENCES public.crm_parties(id) ON DELETE CASCADE,
    previous_snapshot JSONB NOT NULL,
    changed_by UUID,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_farmer_profile_history_party ON public.crm_farmer_profile_history(party_id, changed_at DESC);

-- Trigger to preserve previous profile values on update
CREATE OR REPLACE FUNCTION public.trg_archive_farmer_profile_history()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
    INSERT INTO public.crm_farmer_profile_history (farmer_profile_id, party_id, previous_snapshot, changed_by)
    VALUES (OLD.id, OLD.party_id, to_jsonb(OLD), auth.uid());
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS archive_farmer_profile_on_update ON public.crm_farmer_profiles;
CREATE TRIGGER archive_farmer_profile_on_update
BEFORE UPDATE ON public.crm_farmer_profiles
FOR EACH ROW EXECUTE FUNCTION public.trg_archive_farmer_profile_history();

-- 3. Configurable Farmer Classification Criteria Table
CREATE TABLE IF NOT EXISTS public.crm_farmer_classification_config (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tier_name TEXT NOT NULL UNIQUE CHECK (tier_name IN ('Large Dairy Farm', 'Growing Dairy Farm', 'Small Dairy Farmer')),
    min_adult_animals INTEGER NOT NULL CHECK (min_adult_animals >= 0),
    max_adult_animals INTEGER,
    sort_order INTEGER NOT NULL DEFAULT 1,
    updated_by UUID,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. RLS Policies
ALTER TABLE public.crm_farmer_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_farmer_profile_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_farmer_classification_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin full access on farmer profiles" ON public.crm_farmer_profiles;
CREATE POLICY "Admin full access on farmer profiles" ON public.crm_farmer_profiles
    FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Staff read assigned farmer profiles" ON public.crm_farmer_profiles;
CREATE POLICY "Staff read assigned farmer profiles" ON public.crm_farmer_profiles
    FOR SELECT TO authenticated USING (
        submitted_by = auth.uid() OR
        EXISTS (SELECT 1 FROM public.crm_parties p WHERE p.id = crm_farmer_profiles.party_id AND p.assigned_owner_id = auth.uid())
    );

DROP POLICY IF EXISTS "Staff insert/update assigned farmer profiles" ON public.crm_farmer_profiles;
CREATE POLICY "Staff insert/update assigned farmer profiles" ON public.crm_farmer_profiles
    FOR INSERT TO authenticated WITH CHECK (
        submitted_by = auth.uid() OR
        EXISTS (SELECT 1 FROM public.crm_parties p WHERE p.id = crm_farmer_profiles.party_id AND p.assigned_owner_id = auth.uid())
    );

DROP POLICY IF EXISTS "Staff update assigned farmer profiles" ON public.crm_farmer_profiles;
CREATE POLICY "Staff update assigned farmer profiles" ON public.crm_farmer_profiles
    FOR UPDATE TO authenticated USING (
        submitted_by = auth.uid() OR
        EXISTS (SELECT 1 FROM public.crm_parties p WHERE p.id = crm_farmer_profiles.party_id AND p.assigned_owner_id = auth.uid())
    );

DROP POLICY IF EXISTS "Admin read farmer history" ON public.crm_farmer_profile_history;
CREATE POLICY "Admin read farmer history" ON public.crm_farmer_profile_history
    FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "Authenticated read classification config" ON public.crm_farmer_classification_config;
CREATE POLICY "Authenticated read classification config" ON public.crm_farmer_classification_config
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Admin manage classification config" ON public.crm_farmer_classification_config;
CREATE POLICY "Admin manage classification config" ON public.crm_farmer_classification_config
    FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

COMMIT;
