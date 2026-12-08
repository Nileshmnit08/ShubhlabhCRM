import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizeHistoryRow,
  sortTransporterHistoryNewestFirst,
  filterTransporterHistory,
  computeTransporterHistorySummary,
  paginateTransporterHistory,
  fetchCustomerTransporterHistory,
} from '../customerTransporterHistory.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..', '..');

const TEST_CUSTOMER_ID = 'c7e2b69a-7255-4e85-99fa-7763de41615a';

test('Case 1 & 2 & 3: Multiple dispatches, repeated transporter, and distinct transporters', () => {
  const raw = [
    {
      id: 'd1',
      requirement_id: 'r1',
      dispatch_date: '2026-11-10',
      quantity: 50,
      unit: 'Bags',
      transporter_name: 'Sharma Transport',
      driver_mobile: '9828539054',
      updated_at: '2026-12-01T10:00:00Z',
      created_at: '2026-11-10T09:00:00Z',
    },
    {
      id: 'd2',
      requirement_id: 'r2',
      dispatch_date: '2026-11-25',
      quantity: 100,
      unit: 'Bags',
      transporter_name: 'Sharma Transport',
      driver_mobile: '9828539054',
      updated_at: '2026-11-25T10:00:00Z',
      created_at: '2026-11-25T09:00:00Z',
    },
    {
      id: 'd3',
      requirement_id: 'r2',
      dispatch_date: '2026-11-20',
      quantity: 40,
      unit: 'Bags',
      transporter_name: 'Verma Logistics',
      driver_mobile: '9876543210',
      updated_at: '2026-11-20T10:00:00Z',
      created_at: '2026-11-20T09:00:00Z',
    },
  ];

  const normalized = sortTransporterHistoryNewestFirst(raw.map((r) => normalizeHistoryRow(r)));
  // Sorted newest first by dispatch_date (NOT updated_at)
  assert.deepEqual(normalized.map((r) => r.id), ['d2', 'd3', 'd1']);
  assert.equal(normalized[0].pickupDate, '2026-11-25');

  const summary = computeTransporterHistorySummary(normalized);
  assert.equal(summary.totalDispatches, 3);
  assert.equal(summary.uniqueTransporters, 2);
});

test('Case 4: Customer with no dispatch history returns empty summary', async () => {
  const mockSupabase = {
    from() {
      return {
        select() {
          return {
            eq: async () => ({ data: [], error: null }),
          };
        },
      };
    },
  };
  const rows = await fetchCustomerTransporterHistory(mockSupabase, TEST_CUSTOMER_ID);
  assert.deepEqual(rows, []);
  assert.deepEqual(computeTransporterHistorySummary(rows), { totalDispatches: 0, uniqueTransporters: 0 });
});

test('Case 5 & 6: Missing transporter name and missing mobile show "Not Available"', () => {
  const row = normalizeHistoryRow({
    id: 'd-missing',
    requirement_id: 'r1',
    dispatch_date: '2026-11-05',
    quantity: 25,
    transporter_name: '',
    driver_mobile: null,
  });
  assert.equal(row.transporterName, 'Not Available');
  assert.equal(row.driverMobile, 'Not Available');
  assert.equal(row.hasTransporterName, false);
  assert.equal(row.hasDriverMobile, false);
});

test('Case 7 & 8: Date range filtering and transporter name/mobile search', () => {
  const rows = [
    normalizeHistoryRow({ id: 'd1', requirement_id: 'r1', dispatch_date: '2026-11-05', quantity: 10, transporter_name: 'Alpha Cargo', driver_mobile: '9811111111' }),
    normalizeHistoryRow({ id: 'd2', requirement_id: 'r1', dispatch_date: '2026-11-15', quantity: 20, transporter_name: 'Beta Roadways', driver_mobile: '9822222222' }),
    normalizeHistoryRow({ id: 'd3', requirement_id: 'r1', dispatch_date: '2026-11-28', quantity: 30, transporter_name: 'Gamma Movers', driver_mobile: '9833333333' }),
  ];

  const byDate = filterTransporterHistory(rows, { fromDate: '2026-11-10', toDate: '2026-11-20' });
  assert.deepEqual(byDate.map((r) => r.id), ['d2']);

  const byName = filterTransporterHistory(rows, { search: 'gamma' });
  assert.deepEqual(byName.map((r) => r.id), ['d3']);

  const byMobile = filterTransporterHistory(rows, { search: '981111' });
  assert.deepEqual(byMobile.map((r) => r.id), ['d1']);
});

test('Case 9 & 10: Customer isolation & historical values preserved independent of transporter master', async () => {
  const queriedTables = [];
  const mockSupabase = {
    from(table) {
      queriedTables.push(table);
      if (table === 'requirement_dispatches') {
        return {
          select() {
            return {
              in(col, ids) {
                assert.equal(col, 'requirement_id');
                assert.deepEqual(ids, ['req-for-customer']);
                return {
                  order() {
                    return {
                      order: async () => ({
                        data: [
                          {
                            id: 'disp-1',
                            requirement_id: 'req-for-customer',
                            dispatch_date: '2026-11-18',
                            quantity: 60,
                            unit: 'Bags',
                            transporter_name: 'Historical Name Snapshot',
                            driver_mobile: '9800000001',
                            created_at: '2026-11-18T10:00:00Z',
                          },
                        ],
                        error: null,
                      }),
                    };
                  },
                };
              },
            };
          },
        };
      }
      throw new Error(`Unexpected table query: ${table}`);
    },
  };

  // Pass mixed requirements; helper must strictly filter to TEST_CUSTOMER_ID
  const mixedRequirements = [
    { id: 'req-for-customer', party_id: TEST_CUSTOMER_ID, unit: 'Bags' },
    { id: 'req-other-customer', party_id: 'other-customer-id', unit: 'Bags' },
  ];

  const rows = await fetchCustomerTransporterHistory(mockSupabase, TEST_CUSTOMER_ID, mixedRequirements);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].transporterName, 'Historical Name Snapshot');
  assert.equal(rows[0].driverMobile, '9800000001');
  // Never queries transporter_metadata
  assert.equal(queriedTables.includes('transporter_metadata'), false);
});

test('Pagination & View.jsx wiring check', () => {
  const many = Array.from({ length: 15 }, (_, i) => ({ id: `d${i}` }));
  const p2 = paginateTransporterHistory(many, 2, 10);
  assert.equal(p2.page, 2);
  assert.equal(p2.totalPages, 2);
  assert.equal(p2.items.length, 5);

  const viewSrc = fs.readFileSync(path.join(appRoot, 'pages', 'Customers', 'View.jsx'), 'utf8');
  assert.ok(viewSrc.includes('Transporter History'));
  assert.ok(viewSrc.includes('CustomerTransporterHistoryTab'));
});
