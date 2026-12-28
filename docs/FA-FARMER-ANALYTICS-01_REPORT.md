# FA-FARMER-ANALYTICS-01 Final Sprint Report

## 1. Previous Sprint Audit Results
- **`FA-FARMER-FIRST-VISIT-SURVEY-01`:** Implemented in Field Assist (`mobileFieldStaff/src/utils/farmerSurvey.js`, `FarmerSurveyService.js`, `FarmerFirstVisitSurveyScreen.js`) and proposed in `supabase/proposals/268_sprint_FA_FARMER_FIRST_VISIT_SURVEY_01.sql` (not yet applied to production).
- **`FA-FARMER-CRM-PROFILE-01`:** Implemented in Shubh Labh CRM (`app/src/lib/farmerProfile.js`, `CustomerFarmerProfileTab.jsx`, `FarmerDirectory.jsx`, `/customers/farmers` route). Verified 251 unit tests passing and Vite production build passing (`37.69s`).
- **Gaps Identified for Sprint 03:** No farmer-specific business intelligence KPIs, 8-stage farmer sales funnel, approved-product opportunity tracking table/workflow, priority follow-up scoring, salesperson farmer performance report, farmer retention monitoring, or Field Assist `My Farmer Opportunities` view existed yet.

## 2. Files Inspected & Changed
- **SQL Proposals (NOT Applied to Production):**
  - [269_sprint_FA_FARMER_ANALYTICS_01.sql](file:///d:/ShubhLabhCRM/supabase/proposals/269_sprint_FA_FARMER_ANALYTICS_01.sql)
  - [269_rollback_sprint_FA_FARMER_ANALYTICS_01.sql](file:///d:/ShubhLabhCRM/supabase/proposals/269_rollback_sprint_FA_FARMER_ANALYTICS_01.sql)
- **CRM Web Portal:**
  - [farmerAnalytics.js](file:///d:/ShubhLabhCRM/app/src/lib/farmerAnalytics.js) — KPIs, segmentation, 8-stage sales funnel, opportunity creation/status updates, priority follow-up classification, salesperson performance, retention monitoring, and bounded Supabase bundle loader.
  - [FarmerAnalytics.jsx](file:///d:/ShubhLabhCRM/app/src/pages/Customers/FarmerAnalytics.jsx) — **Dairy Farmer Business Intelligence** dashboard, segmentation cards, 8-stage funnel, paginated opportunities table, priority follow-ups, salesperson report, and retention table.
  - [App.jsx](file:///d:/ShubhLabhCRM/app/src/App.jsx), [FarmerDirectory.jsx](file:///d:/ShubhLabhCRM/app/src/pages/Customers/FarmerDirectory.jsx), [CustomerFarmerProfileTab.jsx](file:///d:/ShubhLabhCRM/app/src/components/CustomerFarmerProfileTab.jsx) — route `/customers/farmers/analytics` and navigation links.
- **Field Assist Mobile:**
  - [farmerOpportunities.js](file:///d:/ShubhLabhCRM/mobileFieldStaff/src/utils/farmerOpportunities.js) — 6-bucket categorizer (`toVisitToday`, `requiringFollowUp`, `hotInterest`, `trialDiscussions`, `pendingOrders`, `repeatOrderFollowUp`).
  - [MyFarmerOpportunitiesScreen.js](file:///d:/ShubhLabhCRM/mobileFieldStaff/src/screens/MyFarmerOpportunitiesScreen.js) — salesman actionable view opening existing `CustomerProfile` and `Start Visit` workflow.
  - [HomeScreen.js](file:///d:/ShubhLabhCRM/mobileFieldStaff/src/screens/HomeScreen.js), [index.js](file:///d:/ShubhLabhCRM/mobileFieldStaff/src/screens/index.js), [App.js](file:///d:/ShubhLabhCRM/mobileFieldStaff/App.js) — screen registration and Home shortcut.
- **Tests:**
  - [farmerAnalytics.test.mjs](file:///d:/ShubhLabhCRM/app/src/lib/__tests__/farmerAnalytics.test.mjs)
  - [farmerOpportunities.test.mjs](file:///d:/ShubhLabhCRM/mobileFieldStaff/src/utils/__tests__/farmerOpportunities.test.mjs)

## 3. Dashboard Screenshots
- Not captured (no live Vite dev server or production DB tables provisioned yet because SQL proposals `268` and `269` await owner approval).

## 4. KPI Definitions & Calculation Logic
- All 10 KPIs in `computeFarmerKPIs` use registered `crm_farmer_profiles` (`party_id`) and bounded queries:
  - **Booked vs Dispatched Separation:** `farmersWithOrders` counts unique farmers with non-cancelled `requirements`; `totalDispatchedSalesCount` and `totalDispatchedSalesQty` sum strictly from `requirement_dispatches` (never counting booked orders as dispatched sales).
  - **Sales Funnel (8 Stages):** Counts unique `party_id` per stage (`Farmer Registered` → `First Visit Completed` → `Requirement Identified` → `Product Discussed` → `Trial Proposed` → `Order Booked` → `Goods Dispatched` → `Repeat Purchase` with `>= 2` distinct dispatched orders).

## 5. Opportunity Workflow
- Uses `crm_farmer_opportunities` linked to `crm_parties`, `crm_farmer_profiles`, and approved `products`.
- Enforces statuses: `Identified`, `Discussion Started`, `Product Explained`, `Trial Proposed`, `Trial Started`, `Follow-up Required`, `Converted`, `Lost` (requires non-empty `loss_reason`).
- Prevents duplicate open opportunities per `(party_id, product_id)` via partial unique index `uq_open_farmer_product_opp`.
- Does **not** auto-recommend nutritional products from survey answers.

## 6. Database & API Changes
- Proposed additive tables `crm_farmer_opportunities` and `crm_farmer_analytics_config` in `269_sprint_FA_FARMER_ANALYTICS_01.sql`. Not applied to production.

## 7. Security & RLS Audit
- `crm_farmer_opportunities` RLS restricts `SELECT`, `INSERT`, `UPDATE` to `is_admin()`, `assigned_salesperson_id = auth.uid()`, `created_by = auth.uid()`, or party `assigned_owner_id = auth.uid()`.
- `crm_farmer_analytics_config` restricts writes to `is_admin()`.
- Field Assist `MyFarmerOpportunitiesScreen` filters farmer profiles to the logged-in `staffProfile.id`.

## 8. Performance & Pagination
- Bounded `.limit(500)` / `.limit(1000)` on analytics bundle queries (no unbounded selects, no N+1 queries).
- Opportunities table is paginated (`oppPageSize = 15`).

## 9. Test Results
- `node --test app/src/lib/__tests__/*.test.mjs mobileFieldStaff/src/utils/__tests__/farmerSurvey.test.mjs mobileFieldStaff/src/utils/__tests__/farmerOpportunities.test.mjs`: **265 passed, 0 failed** across 31 suites.
- `cd app; npm.cmd run build`: Passed (`✓ built in 31.10s`, exit code `0`).

## 10. Known Limitations & Approvals
- SQL proposals `268` and `269` are awaiting explicit owner approval before applying to production Supabase.
- Live database / physical Android device E2E testing not yet executed against production tables.

## 11. Final Status
**PARTIAL** — Application code, unit tests, and build verification complete; awaiting owner approval to apply SQL proposals `268` and `269` to production Supabase.
