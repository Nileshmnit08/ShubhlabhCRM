-- ============================================================================
-- PROPOSAL ONLY (NOT APPLIED TO PRODUCTION)
-- Sprint: FA-FARMER-ANALYTICS-01
-- Objective: Farmer Product Opportunities & Configurable Segmentation/Priority Rules
-- Reuses: public.crm_parties, public.crm_farmer_profiles, public.products, public.app_users
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.crm_farmer_opportunities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  party_id UUID NOT NULL REFERENCES public.crm_parties(id) ON DELETE CASCADE,
  farmer_profile_id UUID REFERENCES public.crm_farmer_profiles(id) ON DELETE SET NULL,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  expected_monthly_requirement_kg NUMERIC(12,2) CHECK (expected_monthly_requirement_kg IS NULL OR expected_monthly_requirement_kg >= 0),
  status TEXT NOT NULL DEFAULT 'Identified' CHECK (
    status IN (
      'Identified',
      'Discussion Started',
      'Product Explained',
      'Trial Proposed',
      'Trial Started',
      'Follow-up Required',
      'Converted',
      'Lost'
    )
  ),
  loss_reason TEXT,
  interest_level TEXT CHECK (interest_level IS NULL OR interest_level IN ('Hot', 'Warm', 'Cold')),
  notes TEXT,
  assigned_salesperson_id UUID REFERENCES public.app_users(id) ON DELETE SET NULL,
  next_follow_up_date DATE,
  created_by UUID REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_farmer_opp_loss_reason CHECK (
    status <> 'Lost' OR NULLIF(BTRIM(loss_reason), '') IS NOT NULL
  )
);

-- Prevent duplicate active opportunities for the same farmer and approved product
CREATE UNIQUE INDEX IF NOT EXISTS uq_open_farmer_product_opp
  ON public.crm_farmer_opportunities (party_id, product_id)
  WHERE status NOT IN ('Converted', 'Lost') AND product_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_farmer_opp_party ON public.crm_farmer_opportunities (party_id);
CREATE INDEX IF NOT EXISTS idx_farmer_opp_salesperson ON public.crm_farmer_opportunities (assigned_salesperson_id, status);
CREATE INDEX IF NOT EXISTS idx_farmer_opp_followup ON public.crm_farmer_opportunities (next_follow_up_date) WHERE status NOT IN ('Converted', 'Lost');

ALTER TABLE public.crm_farmer_opportunities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "farmer_opp_select" ON public.crm_farmer_opportunities;
CREATE POLICY "farmer_opp_select" ON public.crm_farmer_opportunities
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR assigned_salesperson_id = auth.uid()
    OR created_by = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.crm_parties p
      WHERE p.id = crm_farmer_opportunities.party_id AND p.assigned_owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "farmer_opp_insert" ON public.crm_farmer_opportunities;
CREATE POLICY "farmer_opp_insert" ON public.crm_farmer_opportunities
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_admin()
    OR assigned_salesperson_id = auth.uid()
    OR created_by = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.crm_parties p
      WHERE p.id = crm_farmer_opportunities.party_id AND p.assigned_owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "farmer_opp_update" ON public.crm_farmer_opportunities;
CREATE POLICY "farmer_opp_update" ON public.crm_farmer_opportunities
  FOR UPDATE TO authenticated
  USING (
    public.is_admin()
    OR assigned_salesperson_id = auth.uid()
    OR created_by = auth.uid()
  )
  WITH CHECK (
    public.is_admin()
    OR assigned_salesperson_id = auth.uid()
    OR created_by = auth.uid()
  );

-- Configurable Analytics Rules (Purchase Activity inactivity threshold & Follow-up Priority rules)
CREATE TABLE IF NOT EXISTS public.crm_farmer_analytics_config (
  config_key TEXT PRIMARY KEY,
  config_value JSONB NOT NULL,
  updated_by UUID REFERENCES public.app_users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.crm_farmer_analytics_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "farmer_analytics_cfg_select" ON public.crm_farmer_analytics_config;
CREATE POLICY "farmer_analytics_cfg_select" ON public.crm_farmer_analytics_config
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "farmer_analytics_cfg_admin_write" ON public.crm_farmer_analytics_config;
CREATE POLICY "farmer_analytics_cfg_admin_write" ON public.crm_farmer_analytics_config
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

COMMIT;
