import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchCustomerFarmerData,
  fetchFarmerVisitsPage,
  fetchFarmerFollowUps,
} from '../farmerProfile.js';
import {
  computeFarmerKPIs,
  computeFarmerSalesFunnel,
  createFarmerOpportunity,
  updateFarmerOpportunityStatus,
  fetchFarmerAnalyticsBundle,
} from '../farmerAnalytics.js';
import { buildFarmerSurveyPayload, SURVEY_STATUS } from '../../../../mobileFieldStaff/src/utils/farmerSurvey.js';
import { categorizeFarmerOpportunities } from '../../../../mobileFieldStaff/src/utils/farmerOpportunities.js';

function createStatefulMockSupabase() {
  const db = {
    crm_parties: [
      {
        id: 'party-farmer-1',
        firm_name: 'Kisan Dairy Farm',
        contact_name: 'Ramesh Patel',
        mobile: '9876543210',
        city: 'Pushkar',
        state: 'Rajasthan',
        assigned_owner_id: 'sales-1',
      },
      {
        id: 'party-farmer-2',
        firm_name: 'Other Salesman Farm',
        contact_name: 'Mohan',
        mobile: '9876543211',
        city: 'Kota',
        state: 'Rajasthan',
        assigned_owner_id: 'sales-2',
      },
    ],
    crm_farmer_profiles: [],
    crm_farmer_profile_history: [],
    crm_farmer_classification_config: [
      { id: 1, tier_name: 'Small Dairy Farmer', min_adult_animals: 1, max_adult_animals: 5, sort_order: 1 },
      { id: 2, tier_name: 'Growing Dairy Farm', min_adult_animals: 6, max_adult_animals: 15, sort_order: 2 },
      { id: 3, tier_name: 'Large Dairy Farm', min_adult_animals: 16, max_adult_animals: null, sort_order: 3 },
    ],
    crm_farmer_analytics_config: [],
    crm_visits: [],
    crm_farmer_opportunities: [],
    follow_ups: [],
    requirements: [],
    requirement_dispatches: [],
    app_users: [
      { id: 'sales-1', display_name: 'Ashok Rajput', email: 'ashok@shubhlabh.in', is_active: true },
      { id: 'sales-2', display_name: 'Ravi Sharma', email: 'ravi@shubhlabh.in', is_active: true },
    ],
    products: [{ id: 'prod-1', name: 'Shubh Labh Gold 50kg', category: 'Cattle Feed', active: true }],
  };

  const makeQuery = (table) => {
    let rows = [...(db[table] || [])];
    let op = 'select';
    let payload = null;
    let filters = [];
    let isSingle = false;

    const applyFilters = (list) =>
      list.filter((r) =>
        filters.every(([kind, col, val]) => {
          if (kind === 'eq') return r[col] === val;
          if (kind === 'neq') return r[col] !== val;
          if (kind === 'in') return val.includes(r[col]);
          return true;
        })
      );

    const exec = async () => {
      if (op === 'upsert') {
        const idx = db[table].findIndex((r) => r.party_id === payload.party_id);
        if (idx >= 0) {
          db[table][idx] = { ...db[table][idx], ...payload };
          return { data: db[table][idx], error: null };
        }
        const rec = { id: `${table}-${db[table].length + 1}`, created_at: new Date().toISOString(), ...payload };
        db[table].push(rec);
        return { data: rec, error: null };
      }
      if (op === 'insert') {
        if (table === 'crm_farmer_opportunities' && payload.product_id) {
          const dup = db[table].find(
            (o) => o.party_id === payload.party_id && o.product_id === payload.product_id && !['Converted', 'Lost'].includes(o.status)
          );
          if (dup) return { data: null, error: { code: '23505', message: 'duplicate open opportunity' } };
        }
        const rec = { id: `${table}-${db[table].length + 1}`, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...payload };
        db[table].push(rec);
        return { data: isSingle ? rec : [rec], error: null };
      }
      if (op === 'update') {
        const matched = applyFilters(db[table]);
        matched.forEach((m) => Object.assign(m, payload));
        return { data: isSingle ? matched[0] || null : matched, error: null };
      }

      let res = applyFilters(rows);
      if (table === 'crm_farmer_profiles') {
        res = res.map((p) => ({
          ...p,
          crm_parties: db.crm_parties.find((c) => c.id === p.party_id) || {},
        }));
      }
      if (table === 'follow_ups') {
        res = res.map((f) => ({
          ...f,
          crm_parties: db.crm_parties.find((c) => c.id === f.party_id) || {},
        }));
      }
      if (isSingle) return { data: res[0] || null, error: null };
      return { data: res, count: res.length, error: null };
    };

    const chain = {
      select() { return chain; },
      eq(col, val) { filters.push(['eq', col, val]); return chain; },
      neq(col, val) { filters.push(['neq', col, val]); return chain; },
      in(col, val) { filters.push(['in', col, val]); return chain; },
      order() { return chain; },
      limit() { return chain; },
      range(from, to) {
        return exec().then((r) => ({ ...r, data: (r.data || []).slice(from, to + 1) }));
      },
      maybeSingle() { isSingle = true; return exec(); },
      single() { isSingle = true; return exec(); },
      insert(data) { op = 'insert'; payload = data; return chain; },
      update(data) { op = 'update'; payload = data; return chain; },
      upsert(data) { op = 'upsert'; payload = data; return exec(); },
      then(resolve, reject) { return exec().then(resolve, reject); },
    };
    return chain;
  };

  return { db, supabase: { from: makeQuery } };
}

test('E2E: Farmer Survey -> CRM Profile -> 2nd Visit -> Opportunity -> Follow-up -> Order -> Dispatch -> Analytics & RBAC', async () => {
  const { db, supabase } = createStatefulMockSupabase();

  // 1 & 2. Salesperson registers farmer (party-farmer-1) & completes first-visit survey (with idempotent sync retry)
  const surveyPayload = buildFarmerSurveyPayload({
    partyId: 'party-farmer-1',
    staffId: 'sales-1',
    status: SURVEY_STATUS.COMPLETED,
    currentStep: 6,
    formData: {
      farm_name: 'Kisan Dairy Farm',
      village: 'Pushkar',
      total_adult_cows: '8',
      total_adult_buffaloes: '4',
      milking_cows: '6',
      milking_buffaloes: '3',
      daily_cow_milk_litres: '60',
      current_feed_brand: 'Local',
      farmer_problems: ['Low milk fat'],
      products_discussed: ['Shubh Labh Gold 50kg'],
      expected_monthly_requirement_kg: '300',
      interest_level: 'Hot',
      next_follow_up_date: '2026-12-28',
    },
  });
  await supabase.from('crm_farmer_profiles').upsert(surveyPayload);
  await supabase.from('crm_farmer_profiles').upsert(surveyPayload); // Retry sync: no duplicate!
  assert.equal(db.crm_farmer_profiles.length, 1);

  // 3. Farmer profile visible in CRM
  const crmProfile = await fetchCustomerFarmerData(supabase, 'party-farmer-1');
  assert.equal(crmProfile.profile.farm_name, 'Kisan Dairy Farm');
  assert.equal(crmProfile.salesperson.display_name, 'Ashok Rajput');

  // 4 & 5. Record 1st visit and 2nd visit; 1st visit remains unchanged
  await supabase.from('crm_visits').insert({
    party_id: 'party-farmer-1',
    staff_id: 'sales-1',
    status: 'Completed',
    started_at: '2026-12-20T10:00:00Z',
    notes: 'First visit survey completed',
    outcomes: { purpose: 'First Visit' },
  });
  await supabase.from('crm_visits').insert({
    party_id: 'party-farmer-1',
    staff_id: 'sales-1',
    status: 'Completed',
    started_at: '2026-12-25T11:00:00Z',
    notes: 'Follow-up product demo',
    outcomes: { purpose: 'Product Demo', requirement_id: 'requirements-1' },
  });
  const visitsPage = await fetchFarmerVisitsPage(supabase, 'party-farmer-1', { page: 1, pageSize: 10 });
  assert.equal(visitsPage.rows.length, 2);
  assert.equal(visitsPage.rows[0].notes, 'First visit survey completed');

  // 6. Product discussion -> create opportunity (duplicate open blocked)
  const opp1 = await createFarmerOpportunity(supabase, {
    partyId: 'party-farmer-1',
    farmerProfileId: crmProfile.profile.id,
    productId: 'prod-1',
    productName: 'Shubh Labh Gold 50kg',
    expectedMonthlyRequirementKg: 300,
    interestLevel: 'Hot',
    nextFollowUpDate: '2026-12-28',
    userId: 'sales-1',
  });
  assert.equal(opp1.saved, true);
  const dupOpp = await createFarmerOpportunity(supabase, {
    partyId: 'party-farmer-1',
    productId: 'prod-1',
    productName: 'Shubh Labh Gold 50kg',
  });
  assert.equal(dupOpp.saved, false);

  await updateFarmerOpportunityStatus(supabase, { id: opp1.opportunity.id, status: 'Trial Proposed' });

  // 7 & 8. Follow-up scheduled & visible in CRM
  await supabase.from('follow_ups').insert({
    party_id: 'party-farmer-1',
    owner_id: 'sales-1',
    due_at: '2026-12-28T09:00:00Z',
    status: 'Pending',
    notes: 'Check trial feedback',
  });
  const fuRes = await fetchFarmerFollowUps(supabase, { customerId: 'party-farmer-1', category: 'Today', todayYmd: '2026-12-28' });
  assert.equal(fuRes.rows.length, 1);

  // 9 & 10. Order booked, then partially dispatched
  const reqRes = await supabase.from('requirements').insert({
    party_id: 'party-farmer-1',
    status: 'Confirmed',
    quantity: 300,
  }).single();
  await supabase.from('requirement_dispatches').insert({
    requirement_id: reqRes.data.id,
    dispatch_date: '2026-12-28',
    quantity: 150,
    unit: 'kg',
  });

  // 11. Analytics & RBAC reconciliation
  // Add a second farmer belonging to sales-2 to verify non-Admin RBAC isolation
  await supabase.from('crm_farmer_profiles').upsert({
    party_id: 'party-farmer-2',
    submitted_by: 'sales-2',
    survey_status: SURVEY_STATUS.IN_PROGRESS,
    farm_name: 'Other Farm',
  });

  const sales1Bundle = await fetchFarmerAnalyticsBundle(supabase, { userId: 'sales-1', isAdmin: false });
  assert.equal(sales1Bundle.profiles.length, 1);
  assert.equal(sales1Bundle.profiles[0].party_id, 'party-farmer-1');

  const kpis = computeFarmerKPIs({
    profiles: sales1Bundle.profiles,
    visits: sales1Bundle.visits,
    followUps: sales1Bundle.followUps,
    requirements: sales1Bundle.requirements,
    dispatches: sales1Bundle.dispatches,
    todayYmd: '2026-12-28',
  });
  assert.equal(kpis.farmersWithOrders, 1);
  assert.equal(kpis.totalDispatchedSalesCount, 1);
  assert.equal(kpis.totalDispatchedSalesQty, 150);

  const funnel = computeFarmerSalesFunnel(sales1Bundle);
  assert.equal(funnel[6].count, 1); // Goods Dispatched

  // Field Assist salesman buckets
  const mobileBuckets = categorizeFarmerOpportunities({
    farmers: sales1Bundle.profiles,
    opportunities: sales1Bundle.opportunities,
    followUps: sales1Bundle.followUps,
    requirements: sales1Bundle.requirements,
    todayYmd: '2026-12-28',
  });
  assert.equal(mobileBuckets.toVisitToday.length, 1);
  assert.equal(mobileBuckets.hotInterest.length, 1);
  assert.equal(mobileBuckets.trialDiscussions.length, 1);
});
