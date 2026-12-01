import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  APP_CATALOG,
  MODULE_STATUS,
  assessModuleRecords,
  computeAppSummary,
  fetchAppExplorerAssessment,
} from '../appExplorerData.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..', '..');

test('Sidebar places App Explorer in DAILY_WORK right after Website Leads without altering existing items', () => {
  const navSrc = fs.readFileSync(path.join(appRoot, 'lib', 'navConfig.js'), 'utf8');
  const sidebarSrc = fs.readFileSync(path.join(appRoot, 'components', 'Sidebar.jsx'), 'utf8');

  const leadsIdx = navSrc.indexOf("id: 'leads'");
  const explorerIdx = navSrc.indexOf("id: 'app-explorer'");
  const dailyWorkEndIdx = navSrc.indexOf('OTHER_MODULES');

  assert.ok(leadsIdx !== -1, 'Website Leads item should remain in navConfig.js');
  assert.ok(explorerIdx !== -1, 'App Explorer item should exist in navConfig.js');
  assert.ok(explorerIdx > leadsIdx, 'App Explorer should appear after Website Leads');
  assert.ok(dailyWorkEndIdx === -1 || explorerIdx < dailyWorkEndIdx, 'App Explorer should be in DAILY_WORK');
  assert.match(navSrc, /label:\s*'App Explorer'/);
  assert.match(navSrc, /href:\s*'\/app-explorer'/);
  assert.match(navSrc, /badgeText:\s*'New'/);
  assert.match(sidebarSrc, /nav-badge nav-badge-green/);
});

test('App.jsx registers /app-explorer and /app-explorer/:appId routes and all module routes exist', () => {
  const appSrc = fs.readFileSync(path.join(appRoot, 'App.jsx'), 'utf8');
  assert.match(appSrc, /path="app-explorer"/);
  assert.match(appSrc, /path="app-explorer\/:appId"/);

  assert.equal(APP_CATALOG.length, 4);
  assert.deepEqual(
    APP_CATALOG.map((a) => a.id),
    ['field-assist', 'order-app', 'labour-hisaab', 'website-cms']
  );

  for (const app of APP_CATALOG) {
    for (const mod of app.modules) {
      assert.ok(mod.route && mod.route.startsWith('/'), `Module ${mod.id} must define a valid route`);
      const routePath = mod.route.slice(1);
      assert.ok(
        appSrc.includes(`path="${routePath}"`) || appSrc.includes(`path="${routePath}/*"`),
        `Route ${mod.route} for ${mod.id} should exist in App.jsx`
      );
    }
  }
});

test('assessModuleRecords never returns 100% for empty datasets', () => {
  const sampleMod = APP_CATALOG[0].modules[0];
  const res = assessModuleRecords({ moduleDef: sampleMod, rows: [], error: null });
  assert.equal(res.status, MODULE_STATUS.INCOMPLETE);
  assert.equal(res.completenessPct, 0);
  assert.equal(res.totalChecked, 0);
});

test('assessModuleRecords marks missing/null tables as Not Connected', () => {
  const prodMod = APP_CATALOG[1].modules.find((m) => m.id === 'oa-production');
  assert.ok(prodMod);
  const nullTableRes = assessModuleRecords({ moduleDef: prodMod, rows: null, error: null });
  assert.equal(nullTableRes.status, MODULE_STATUS.NOT_CONNECTED);
  assert.equal(nullTableRes.completenessPct, null);

  const pgrstRes = assessModuleRecords({
    moduleDef: APP_CATALOG[0].modules[0],
    rows: [],
    error: { message: 'Could not find the table in the schema cache (PGRST205)' },
  });
  assert.equal(pgrstRes.status, MODULE_STATUS.NOT_CONNECTED);
});

test('assessModuleRecords returns Complete (100%) when all rows are valid', () => {
  const staffMod = APP_CATALOG[0].modules[0];
  const res = assessModuleRecords({
    moduleDef: staffMod,
    rows: [
      { id: '1', display_name: 'Ramesh', email: 'ramesh@example.com', role: 'staff', is_active: true },
      { id: '2', display_name: 'Suresh', email: 'suresh@example.com', role: 'admin', is_active: true },
    ],
    error: null,
  });
  assert.equal(res.status, MODULE_STATUS.COMPLETE);
  assert.equal(res.completenessPct, 100);
  assert.equal(res.missingCount, 0);
  assert.equal(res.reviewCount, 0);
});

test('assessModuleRecords flags invalid phone numbers as Needs Review when mandatory fields pass', () => {
  const customerMod = APP_CATALOG[1].modules.find((m) => m.id === 'oa-customers');
  assert.ok(customerMod);
  const res = assessModuleRecords({
    moduleDef: customerMod,
    rows: [{ id: 'c1', name: 'Shubh Trader', mobile: '12345', city: 'Jaipur' }],
    error: null,
  });
  assert.equal(res.status, MODULE_STATUS.NEEDS_REVIEW);
  assert.equal(res.completenessPct, 100);
  assert.equal(res.reviewCount, 1);
  assert.equal(res.affectedRecords[0].review[0], 'invalid_mobile');
});

test('computeAppSummary aggregates module statuses and average completeness', () => {
  const appDef = { id: 'test-app', name: 'Test App' };
  const summary = computeAppSummary(appDef, [
    { status: MODULE_STATUS.COMPLETE, completenessPct: 100 },
    { status: MODULE_STATUS.INCOMPLETE, completenessPct: 50 },
    { status: MODULE_STATUS.NOT_CONNECTED, completenessPct: null },
  ]);
  assert.equal(summary.totalModules, 3);
  assert.equal(summary.completeModules, 1);
  assert.equal(summary.incompleteModules, 1);
  assert.equal(summary.notConnectedModules, 1);
  assert.equal(summary.completenessPct, 75);
});

test('fetchAppExplorerAssessment deduplicates table queries across modules', async () => {
  const queriedTables = [];
  const mockSupabase = {
    from(table) {
      queriedTables.push(table);
      return {
        select() {
          return {
            limit: async () => ({ data: [], error: null }),
          };
        },
      };
    },
  };

  const results = await fetchAppExplorerAssessment(mockSupabase, 'field-assist');
  assert.equal(results.length, 1);
  // follow_ups is used by both fa-followups and fa-reports, so it must only be queried once
  const followUpCalls = queriedTables.filter((t) => t === 'follow_ups');
  assert.equal(followUpCalls.length, 1);
});
