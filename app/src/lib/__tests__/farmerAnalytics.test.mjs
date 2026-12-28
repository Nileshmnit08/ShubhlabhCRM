import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  classifyPurchaseActivity,
  computeFarmerKPIs,
  computeFarmerSalesFunnel,
  classifyFollowUpPriority,
  computeSalespersonPerformance,
  computeFarmerRetention,
  createFarmerOpportunity,
  updateFarmerOpportunityStatus,
} from '../farmerAnalytics.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..', '..');

test('computeFarmerKPIs separates booked orders from actual dispatched sales and handles incomplete surveys', () => {
  const kpis = computeFarmerKPIs({
    profiles: [
      { party_id: 'f1', survey_status: 'Completed', created_at: '2026-12-05T10:00:00Z' },
      { party_id: 'f2', survey_status: 'In Progress', created_at: '2026-12-10T10:00:00Z' },
      { party_id: 'f3', survey_status: 'Not Started', created_at: '2026-11-15T10:00:00Z' },
    ],
    visits: [{ id: 'v1', party_id: 'f1', started_at: '2026-12-20T10:00:00Z' }],
    followUps: [
      { id: 'fu1', party_id: 'f1', due_at: '2026-12-20T10:00:00Z', status: 'Pending' },
      { id: 'fu2', party_id: 'f2', due_at: '2026-12-30T10:00:00Z', status: 'Pending' },
    ],
    requirements: [
      { id: 'r1', party_id: 'f1', status: 'Confirmed' },
      { id: 'r2', party_id: 'f2', status: 'Booked' },
    ],
    dispatches: [{ id: 'd1', requirement_id: 'r1', dispatched_qty: 250 }],
    todayYmd: '2026-12-28',
  });

  assert.equal(kpis.totalRegisteredFarmers, 3);
  assert.equal(kpis.completedSurveys, 1);
  assert.equal(kpis.incompleteSurveys, 2);
  assert.equal(kpis.newFarmersThisMonth, 2);
  assert.equal(kpis.visitedThisMonth, 1);
  assert.equal(kpis.overdueFollowUps, 1);
  assert.equal(kpis.upcomingFollowUps, 1);
  assert.equal(kpis.farmersWithOrders, 2);
  assert.equal(kpis.farmersWithoutOrders, 1);
  // Booked r2 is NOT counted in dispatched sales
  assert.equal(kpis.totalDispatchedSalesCount, 1);
  assert.equal(kpis.totalDispatchedSalesQty, 250);
});

test('classifyPurchaseActivity respects Repeat, First-Time, Trial, New, and optional Inactive threshold', () => {
  assert.equal(classifyPurchaseActivity({ dispatches: [], opportunities: [] }), 'New Farmer');
  assert.equal(
    classifyPurchaseActivity({ dispatches: [], opportunities: [{ status: 'Trial Proposed' }] }),
    'Trial Customer'
  );
  assert.equal(
    classifyPurchaseActivity({ dispatches: [{ id: 'd1', requirement_id: 'r1', dispatch_date: '2026-12-20' }] }),
    'First-Time Buyer'
  );
  assert.equal(
    classifyPurchaseActivity({
      dispatches: [
        { id: 'd1', requirement_id: 'r1', dispatch_date: '2026-12-01' },
        { id: 'd2', requirement_id: 'r2', dispatch_date: '2026-12-20' },
      ],
    }),
    'Repeat Buyer'
  );
  // Without approved threshold, never marks inactive
  assert.equal(
    classifyPurchaseActivity({
      dispatches: [{ id: 'd1', requirement_id: 'r1', dispatch_date: '2025-01-01' }],
      inactiveDaysThreshold: null,
      referenceDate: new Date('2026-12-28T00:00:00Z'),
    }),
    'First-Time Buyer'
  );
  // With approved threshold, marks inactive when exceeded
  assert.equal(
    classifyPurchaseActivity({
      dispatches: [{ id: 'd1', requirement_id: 'r1', dispatch_date: '2025-01-01' }],
      inactiveDaysThreshold: 90,
      referenceDate: new Date('2026-12-28T00:00:00Z'),
    }),
    'Inactive Customer'
  );
});

test('computeFarmerSalesFunnel calculates unique farmer counts and stage conversions', () => {
  const funnel = computeFarmerSalesFunnel({
    profiles: [
      { party_id: 'f1', survey_status: 'Completed', products_discussed: ['Bypass Fat'], expected_monthly_requirement_kg: 100 },
      { party_id: 'f2', survey_status: 'Completed', products_discussed: ['Mineral'], expected_monthly_requirement_kg: 50 },
    ],
    opportunities: [
      { party_id: 'f1', status: 'Converted' },
      { party_id: 'f1', status: 'Trial Proposed' },
    ],
    requirements: [
      { id: 'r1', party_id: 'f1', status: 'Confirmed' },
      { id: 'r2', party_id: 'f1', status: 'Confirmed' },
      { id: 'r3', party_id: 'f2', status: 'Confirmed' },
    ],
    dispatches: [
      { id: 'd1', requirement_id: 'r1', dispatched_qty: 100 },
      { id: 'd2', requirement_id: 'r2', dispatched_qty: 100 },
    ],
  });

  assert.equal(funnel[0].count, 2); // Registered
  assert.equal(funnel[4].count, 1); // Trial Proposed (f1 only once!)
  assert.equal(funnel[5].count, 2); // Order Booked
  assert.equal(funnel[6].count, 1); // Goods Dispatched
  assert.equal(funnel[7].count, 1); // Repeat Purchase
});

test('classifyFollowUpPriority uses interest and open opportunities', () => {
  assert.equal(classifyFollowUpPriority({ profile: { interest_level: 'Hot' } }), 'High');
  assert.equal(classifyFollowUpPriority({ profile: { interest_level: 'Warm' } }), 'Medium');
  assert.equal(classifyFollowUpPriority({ profile: { interest_level: 'Cold' } }), 'Normal');
});

test('computeSalespersonPerformance separates activity from actual sales and filters by territory/village', () => {
  const rows = computeSalespersonPerformance({
    staffList: [{ id: 's1', display_name: 'Ashok' }],
    profiles: [
      { party_id: 'f1', village: 'Pushkar', district: 'Ajmer', survey_status: 'Completed', submitted_by: 's1', created_at: '2026-12-10T00:00:00Z', updated_at: '2026-12-10T00:00:00Z' },
    ],
    visits: [{ id: 'v1', party_id: 'f1', staff_id: 's1', started_at: '2026-12-12T00:00:00Z' }],
    followUps: [{ id: 'fu1', party_id: 'f1', owner_id: 's1', status: 'Completed', completed_at: '2026-12-15T00:00:00Z' }],
    opportunities: [{ id: 'o1', party_id: 'f1', assigned_salesperson_id: 's1', status: 'Trial Proposed', created_at: '2026-12-12T00:00:00Z' }],
    requirements: [{ id: 'r1', party_id: 'f1', status: 'Confirmed', created_at: '2026-12-16T00:00:00Z' }],
    dispatches: [{ id: 'd1', requirement_id: 'r1', dispatch_date: '2026-12-18' }],
    filters: { village: 'pushkar' },
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].farmersRegistered, 1);
  assert.equal(rows[0].firstVisitsCompleted, 1);
  assert.equal(rows[0].opportunitiesCreated, 1);
  assert.equal(rows[0].trialsProposed, 1);
  assert.equal(rows[0].ordersBooked, 1);
  assert.equal(rows[0].actualOrdersDispatched, 1);
});

test('computeFarmerRetention does not invent reorder dates when next_follow_up_date is empty', () => {
  const rows = computeFarmerRetention({
    profiles: [{ party_id: 'f1', farm_name: 'Gopal Dairy', next_follow_up_date: null }],
    requirements: [{ id: 'r1', party_id: 'f1', created_at: '2026-12-01T00:00:00Z' }],
    dispatches: [{ id: 'd1', requirement_id: 'r1', dispatched_qty: 120, dispatch_date: '2026-12-05' }],
  });
  assert.equal(rows[0].lastDispatchedQty, 120);
  assert.equal(rows[0].purchasePattern, 'Single Purchase');
  assert.equal(rows[0].nextFollowUpDate, null);
});

test('createFarmerOpportunity and updateFarmerOpportunityStatus enforce validation & loss reason', async () => {
  const badCreate = await createFarmerOpportunity({}, { partyId: 'f1', productName: '' });
  assert.equal(badCreate.saved, false);

  const badLost = await updateFarmerOpportunityStatus({}, { id: 'o1', status: 'Lost', lossReason: '' });
  assert.equal(badLost.saved, false);
});

test('FarmerAnalytics routes and Field Assist MyFarmerOpportunities are wired', () => {
  const appSrc = fs.readFileSync(path.join(appRoot, 'App.jsx'), 'utf8');
  const dirSrc = fs.readFileSync(path.join(appRoot, 'pages', 'Customers', 'FarmerDirectory.jsx'), 'utf8');
  assert.ok(appSrc.includes('FarmerAnalytics'));
  assert.ok(dirSrc.includes('/customers/farmers/analytics'));
});
