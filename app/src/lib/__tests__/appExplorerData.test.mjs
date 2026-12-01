import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  APP_CATALOG,
  EXTERNAL_INTEGRATIONS,
  PLANNED_LEGACY_SYSTEMS,
  MODULE_STATUS,
  INTEGRATION_STATUS,
  assessModuleRecords,
  computeAppSummary,
  fetchAppExplorerAssessment,
  fetchExternalIntegrations,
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

test('App.jsx registers /app-explorer and /app-explorer/:appId routes and all 5-section module routes exist', () => {
  const appSrc = fs.readFileSync(path.join(appRoot, 'App.jsx'), 'utf8');
  assert.match(appSrc, /path="app-explorer"/);
  assert.match(appSrc, /path="app-explorer\/:appId"/);

  assert.equal(APP_CATALOG.length, 5);
  assert.deepEqual(
    APP_CATALOG.map((a) => a.id),
    ['field-assist', 'order-app', 'labour-hisaab', 'website-cms', 'crm-core']
  );

  for (const app of APP_CATALOG) {
    for (const mod of app.modules) {
      assert.ok(mod.route && mod.route.startsWith('/'), `Module ${mod.id} must define a valid route`);
      const routePath = mod.route.slice(1);
      const lastSegment = routePath.split('/').pop();
      assert.ok(
        appSrc.includes(`path="${routePath}"`) ||
          appSrc.includes(`path="${routePath}/*"`) ||
          (routePath.includes('/') && appSrc.includes(`path="${lastSegment}"`)),
        `Route ${mod.route} for ${mod.id} should exist in App.jsx`
      );
    }
  }
});

test('Shared CRM Core modules are not duplicated in Order App or other app cards', () => {
  const orderApp = APP_CATALOG.find((a) => a.id === 'order-app');
  const crmCore = APP_CATALOG.find((a) => a.id === 'crm-core');
  assert.ok(orderApp && crmCore);
  assert.equal(crmCore.isCore, true);

  const orderTables = new Set(orderApp.modules.map((m) => m.table));
  for (const sharedMod of crmCore.modules) {
    assert.equal(
      orderTables.has(sharedMod.table),
      false,
      `Shared CRM Core table ${sharedMod.table} should not be duplicated in Order App`
    );
  }
});

test('External Integrations & Planned/Legacy systems are kept separate from active app completion %', async () => {
  assert.equal(EXTERNAL_INTEGRATIONS.length, 5);
  for (const intItem of EXTERNAL_INTEGRATIONS) {
    assert.equal(typeof intItem.completenessPct, 'undefined');
  }

  assert.equal(PLANNED_LEGACY_SYSTEMS.length, 3);
  const activeIds = new Set(APP_CATALOG.map((a) => a.id));
  assert.equal(activeIds.has('pl-production'), false);
  assert.equal(activeIds.has('pl-php-cms'), false);
  assert.equal(activeIds.has('pl-mobile-proto'), false);

  const mockSupabase = {
    from() {
      return {
        select() {
          return { limit: async () => ({ data: [{ id: '1' }], error: null }) };
        },
      };
    },
  };
  const liveIntegrations = await fetchExternalIntegrations(mockSupabase);
  const supa = liveIntegrations.find((i) => i.id === 'int-supabase');
  assert.equal(supa.status, INTEGRATION_STATUS.CONNECTED);
});

test('assessModuleRecords never returns 100% for empty datasets', () => {
  const sampleMod = APP_CATALOG[0].modules[0];
  const res = assessModuleRecords({ moduleDef: sampleMod, rows: [], error: null });
  assert.equal(res.status, MODULE_STATUS.INCOMPLETE);
  assert.equal(res.completenessPct, 0);
  assert.equal(res.totalChecked, 0);
});

test('assessModuleRecords marks missing/null tables as Not Connected', () => {
  const pgrstRes = assessModuleRecords({
    moduleDef: APP_CATALOG[0].modules[0],
    rows: [],
    error: { message: 'Could not find the table in the schema cache (PGRST205)' },
  });
  assert.equal(pgrstRes.status, MODULE_STATUS.NOT_CONNECTED);
  assert.equal(pgrstRes.completenessPct, null);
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
  const crmCore = APP_CATALOG.find((a) => a.id === 'crm-core');
  const customerMod = crmCore.modules.find((m) => m.id === 'core-customers');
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

  const results = await fetchAppExplorerAssessment(mockSupabase, 'website-cms');
  assert.equal(results.length, 1);
  const settingsCalls = queriedTables.filter((t) => t === 'website_site_settings');
  assert.equal(settingsCalls.length, 1);
});
