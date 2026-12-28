import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  classifyFarmerByCriteria,
  validateFarmerProfileUpdate,
  fetchCustomerFarmerData,
  fetchFarmerVisitsPage,
  fetchFarmerFollowUps,
  saveFarmerProfileWithConcurrency,
  saveClassificationConfig,
  fetchFarmerDirectoryPage,
} from '../farmerProfile.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..', '..');

test('CRM farmerProfile validates counts, milk/fat ranges, and classifies via config', () => {
  assert.equal(validateFarmerProfileUpdate({ total_adult_cows: 5, milking_cows: 6 }).isValid, false);
  assert.equal(validateFarmerProfileUpdate({ cow_milk_fat_pct: 105 }).isValid, false);
  assert.equal(validateFarmerProfileUpdate({ daily_cow_milk_litres: -2 }).isValid, false);
  assert.equal(
    validateFarmerProfileUpdate({
      total_adult_cows: 5,
      milking_cows: 3,
      daily_cow_milk_litres: 35,
      cow_milk_fat_pct: 4.5,
    }).isValid,
    true
  );

  assert.equal(classifyFarmerByCriteria({ total_adult_cows: 5 }, []).tier, null);
  const rules = [
    { tier_name: 'Small Dairy Farmer', min_adult_animals: 1, max_adult_animals: 5 },
    { tier_name: 'Growing Dairy Farm', min_adult_animals: 6, max_adult_animals: 15 },
    { tier_name: 'Large Dairy Farm', min_adult_animals: 16, max_adult_animals: null },
  ];
  assert.equal(classifyFarmerByCriteria({ total_adult_cows: 3, total_adult_buffaloes: 2 }, rules).tier, 'Small Dairy Farmer');
  assert.equal(classifyFarmerByCriteria({ total_adult_cows: 10, total_adult_buffaloes: 2 }, rules).tier, 'Growing Dairy Farm');
  assert.equal(classifyFarmerByCriteria({ total_adult_cows: 18, total_adult_buffaloes: 4 }, rules).tier, 'Large Dairy Farm');
});

test('fetchCustomerFarmerData handles unprovisioned tables gracefully', async () => {
  const mockSupabase = {
    from(table) {
      const chain = {
        select() { return chain; },
        eq() { return chain; },
        order() { return chain; },
        limit: async () => ({ data: [], error: null }),
        maybeSingle: async () =>
          table === 'crm_farmer_profiles'
            ? { data: null, error: { code: 'PGRST205', message: 'relation "crm_farmer_profiles" does not exist' } }
            : { data: null, error: null },
      };
      return chain;
    },
  };
  const res = await fetchCustomerFarmerData(mockSupabase, 'cust-1');
  assert.equal(res.notProvisioned, true);
  assert.equal(res.profile, null);
});

test('fetchFarmerVisitsPage enriches visits with salesperson, requirement, and dispatch without N+1', async () => {
  const mockSupabase = {
    from(table) {
      const chain = {
        select() { return chain; },
        eq() { return chain; },
        order() { return chain; },
        range: async () => ({
          data: [
            {
              id: 'v-1',
              party_id: 'cust-1',
              staff_id: 'u-1',
              status: 'Completed',
              started_at: '2026-12-20T10:00:00Z',
              outcomes: { requirement_id: 'req-1', purpose: 'Feed Demo' },
            },
          ],
          count: 1,
          error: null,
        }),
        in: async () => {
          if (table === 'app_users') return { data: [{ id: 'u-1', display_name: 'Ashok Rajput' }] };
          if (table === 'requirements') return { data: [{ id: 'req-1', requirement_number: 'REQ-101', order_status: 'Confirmed' }] };
          if (table === 'requirement_dispatches') return { data: [{ id: 'd-1', requirement_id: 'req-1', dispatched_qty: 500 }] };
          return { data: [] };
        },
      };
      return chain;
    },
  };
  const res = await fetchFarmerVisitsPage(mockSupabase, 'cust-1', { page: 1, pageSize: 5 });
  assert.equal(res.totalCount, 1);
  assert.equal(res.rows[0].salespersonName, 'Ashok Rajput');
  assert.equal(res.rows[0].linkedRequirement.requirement_number, 'REQ-101');
  assert.equal(res.rows[0].linkedDispatches.length, 1);
});

test('fetchFarmerFollowUps filters by category and territory using follow_ups', async () => {
  const mockSupabase = {
    from() {
      const chain = {
        select() { return chain; },
        neq() { return chain; },
        order() { return chain; },
        eq() { return chain; },
        limit: async () => ({
          data: [
            {
              id: 'f-1',
              party_id: 'c-1',
              due_at: '2026-12-28T09:00:00Z',
              status: 'Pending',
              crm_parties: { display_name: 'Ramesh Dairy', mobile: '9876543210', city: 'Ajmer', state: 'RJ' },
            },
            {
              id: 'f-2',
              party_id: 'c-2',
              due_at: '2026-12-25T09:00:00Z',
              status: 'Pending',
              crm_parties: { display_name: 'Suresh Dairy', mobile: '9876543211', city: 'Jaipur', state: 'RJ' },
            },
          ],
          error: null,
        }),
      };
      return chain;
    },
  };
  const todayRes = await fetchFarmerFollowUps(mockSupabase, { category: 'Today', todayYmd: '2026-12-28' });
  assert.equal(todayRes.rows.length, 1);
  assert.equal(todayRes.rows[0].partyName, 'Ramesh Dairy');

  const overdueRes = await fetchFarmerFollowUps(mockSupabase, { category: 'Overdue', territory: 'jaipur', todayYmd: '2026-12-28' });
  assert.equal(overdueRes.rows.length, 1);
  assert.equal(overdueRes.rows[0].partyName, 'Suresh Dairy');
});

test('saveFarmerProfileWithConcurrency detects stale updated_at conflicts', async () => {
  const conflictSupabase = {
    from() {
      const chain = {
        update() { return chain; },
        eq() { return chain; },
        select() { return chain; },
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return chain;
    },
  };
  const conflictRes = await saveFarmerProfileWithConcurrency(conflictSupabase, {
    customerId: 'cust-1',
    form: { total_adult_cows: 5, milking_cows: 3 },
    expectedUpdatedAt: '2026-12-27T10:00:00Z',
  });
  assert.equal(conflictRes.saved, false);
  assert.equal(conflictRes.conflict, true);

  const okSupabase = {
    from() {
      const chain = {
        update() { return chain; },
        eq() { return chain; },
        select() { return chain; },
        maybeSingle: async () => ({ data: { id: 'p-1', updated_at: '2026-12-28T10:00:00Z' }, error: null }),
      };
      return chain;
    },
  };
  const okRes = await saveFarmerProfileWithConcurrency(okSupabase, {
    customerId: 'cust-1',
    form: { total_adult_cows: 5, milking_cows: 3 },
    expectedUpdatedAt: '2026-12-27T10:00:00Z',
  });
  assert.equal(okRes.saved, true);
  assert.equal(okRes.conflict, false);
});

test('saveClassificationConfig validates min/max ranges', async () => {
  const bad = await saveClassificationConfig({}, [
    { id: 1, tier_name: 'Small', min_adult_animals: 10, max_adult_animals: 5 },
  ]);
  assert.equal(bad.saved, false);
});

test('fetchFarmerDirectoryPage supports server-side pagination and range filtering', async () => {
  const mockSupabase = {
    from() {
      const chain = {
        select() { return chain; },
        order() { return chain; },
        eq() { return chain; },
        ilike() { return chain; },
        or() { return chain; },
        range: async () => ({
          data: [
            {
              id: 'fp-1',
              party_id: 'c-1',
              total_adult_cows: 4,
              total_adult_buffaloes: 2,
              daily_cow_milk_litres: 30,
              daily_buffalo_milk_litres: 10,
              products_discussed: ['Bypass Fat', 'Mineral Mixture'],
              crm_parties: { firm_name: 'Kisan Dairy', mobile: '9999999999' },
            },
            {
              id: 'fp-2',
              party_id: 'c-2',
              total_adult_cows: 1,
              total_adult_buffaloes: 0,
              daily_cow_milk_litres: 5,
              daily_buffalo_milk_litres: 0,
              products_discussed: ['Starter'],
              crm_parties: { firm_name: 'Small Farm', mobile: '8888888888' },
            },
          ],
          count: 2,
          error: null,
        }),
      };
      return chain;
    },
  };
  const res = await fetchFarmerDirectoryPage(
    mockSupabase,
    { minAnimals: 5, productInterest: 'bypass' },
    { page: 1, pageSize: 20 }
  );
  assert.equal(res.rows.length, 1);
  assert.equal(res.rows[0].party_id, 'c-1');
  assert.equal(res.totalCount, 2);
});

test('CRM routes and Dairy Farmer Profile tab are wired properly', () => {
  const viewSrc = fs.readFileSync(path.join(appRoot, 'pages', 'Customers', 'View.jsx'), 'utf8');
  const appSrc = fs.readFileSync(path.join(appRoot, 'App.jsx'), 'utf8');
  const listSrc = fs.readFileSync(path.join(appRoot, 'pages', 'Customers', 'List.jsx'), 'utf8');
  const tabSrc = fs.readFileSync(path.join(appRoot, 'components', 'CustomerFarmerProfileTab.jsx'), 'utf8');

  assert.ok(viewSrc.includes('Dairy Farmer Profile'));
  assert.ok(appSrc.includes('FarmerDirectory'));
  assert.ok(listSrc.includes('/customers/farmers'));
  assert.ok(tabSrc.includes('A. Farmer Overview'));
  assert.ok(tabSrc.includes('F. Product Interest'));
});
