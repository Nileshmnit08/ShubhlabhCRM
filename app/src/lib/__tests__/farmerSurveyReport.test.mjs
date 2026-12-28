import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NAV_SECTIONS, SECTION_IDS } from '../navConfig.js';
import {
  computeSurveyReportSummary,
  fetchFarmerSurveyReport,
  buildFarmerSurveyCsv,
} from '../farmerSurveyReport.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..', '..');

test('Farmer Management section in navConfig.js contains all 4 required links', () => {
  const section = NAV_SECTIONS.find((s) => s.id === SECTION_IDS.FARMER_MANAGEMENT);
  assert.ok(section, 'Farmer Management section must exist');
  assert.equal(section.title, 'Farmer Management');
  const hrefs = section.items.map((i) => i.href);
  assert.deepEqual(hrefs, [
    '/customers/farmers',
    '/customers/farmers/surveys',
    '/customers/farmers?tab=followups',
    '/customers/farmers/analytics',
  ]);
});

test('computeSurveyReportSummary calculates accurate totals without fabrication', () => {
  const summary = computeSurveyReportSummary(
    [
      {
        survey_status: 'Completed',
        total_adult_cows: 6,
        total_adult_buffaloes: 4,
        daily_cow_milk_litres: 40,
        daily_buffalo_milk_litres: 25,
        created_at: '2026-12-15T10:00:00Z',
      },
      {
        survey_status: 'In Progress',
        total_adult_cows: 2,
        total_adult_buffaloes: 1,
        daily_cow_milk_litres: 10,
        daily_buffalo_milk_litres: 0,
        created_at: '2026-11-10T10:00:00Z',
      },
    ],
    2,
    '2026-12-28'
  );
  assert.equal(summary.totalFarmersSurveyed, 2);
  assert.equal(summary.completedSurveys, 1);
  assert.equal(summary.incompleteSurveys, 1);
  assert.equal(summary.newFarmersThisMonth, 1);
  assert.equal(summary.totalCows, 8);
  assert.equal(summary.totalBuffaloes, 5);
  assert.equal(summary.totalDailyMilkLitres, 75);
});

test('fetchFarmerSurveyReport enforces non-Admin RBAC scoping and handles PGRST205', async () => {
  const eqCalls = [];
  const mockSupabase = {
    from(table) {
      const chain = {
        select() { return chain; },
        eq(col, val) { eqCalls.push([table, col, val]); return chain; },
        gte() { return chain; },
        lte() { return chain; },
        ilike() { return chain; },
        order() { return chain; },
        limit() { return chain; },
        range: async () => ({
          data: null,
          error: { code: 'PGRST205', message: 'relation "crm_farmer_profiles" does not exist' },
        }),
        then(resolve) {
          return resolve({ data: [], error: null });
        },
      };
      return chain;
    },
  };
  const res = await fetchFarmerSurveyReport(
    mockSupabase,
    {},
    { page: 1, pageSize: 20, userId: 'sales-1', isAdmin: false }
  );
  assert.equal(res.notProvisioned, true);
  assert.equal(res.summary.totalFarmersSurveyed, 0);
  assert.ok(eqCalls.some((c) => c[0] === 'crm_farmer_profiles' && c[1] === 'submitted_by' && c[2] === 'sales-1'));
});

test('buildFarmerSurveyCsv escapes commas, quotes, and joins problems', () => {
  const csv = buildFarmerSurveyCsv([
    {
      farmerName: 'Ramesh, Patel',
      mobile: '9876543210',
      village: 'Pushkar',
      salespersonName: 'Ashok',
      total_adult_cows: 5,
      total_adult_buffaloes: 2,
      dailyMilkLitres: 45,
      current_feed_brand: 'Brand "A"',
      farmer_problems: ['Low milk fat', 'High feed cost'],
      interest_level: 'Hot',
      survey_status: 'Completed',
      updated_at: '2026-12-28T10:00:00Z',
    },
  ]);
  assert.ok(csv.includes('"Ramesh, Patel"'));
  assert.ok(csv.includes('"Brand ""A"""'));
  assert.ok(csv.includes('Low milk fat; High feed cost'));
});

test('App.jsx registers /customers/farmers/surveys route', () => {
  const appSrc = fs.readFileSync(path.join(appRoot, 'App.jsx'), 'utf8');
  assert.ok(appSrc.includes('FarmerSurveyReports'));
  assert.ok(appSrc.includes('farmers/surveys'));
});
