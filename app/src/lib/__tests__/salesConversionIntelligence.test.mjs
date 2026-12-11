import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCustomerSalesIntelligence,
  computeSalesFunnel,
  computeStaffSalesIntelligence,
  filterCustomerSalesIntelligence,
  buildSalesIntelligenceCsvRows,
} from '../salesConversionIntelligence.js';

const team = [
  { id: 'staff-1', display_name: 'Rohit S.' },
  { id: 'staff-2', display_name: 'Amit K.' },
];

const customers = [
  { id: 'c1', display_name: 'Vishnu Dairy', mobile: '9828539054', customer_category: 'Dealer', assigned_to: 'staff-1' },
  { id: 'c2', display_name: 'Vishnu Dairy Farm', mobile: '9828539055', customer_category: 'Farmer', assigned_to: 'staff-2' },
  { id: 'c3', display_name: 'Om Dairy', mobile: '9828539056', customer_category: 'Dealer', assigned_to: 'staff-1' },
  { id: 'c4', display_name: 'Silent Customer', mobile: '9828539057', customer_category: 'Dealer', assigned_to: 'staff-2' },
];

const callEvents = [
  // c1: 1 incoming, 1 outgoing by staff-2 (even though order is owned by staff-1!)
  { id: 'ce1', party_id: 'c1', staff_id: 'staff-2', direction: 'INCOMING', call_type: 'ANSWERED', duration_seconds: 60, started_at: '2026-12-10T10:00:00Z' },
  { id: 'ce2', party_id: 'c1', staff_id: 'staff-2', direction: 'OUTGOING', call_type: 'ANSWERED', duration_seconds: 90, started_at: '2026-12-11T10:00:00Z' },
  // c2: 3 calls, no req/order -> contacted_no_req & high_comm_low_biz
  { id: 'ce3', party_id: 'c2', staff_id: 'staff-2', direction: 'OUTGOING', call_type: 'ANSWERED', duration_seconds: 30, started_at: '2026-12-11T09:00:00Z' },
  { id: 'ce4', party_id: 'c2', staff_id: 'staff-2', direction: 'OUTGOING', call_type: 'MISSED', duration_seconds: 0, started_at: '2026-12-11T09:10:00Z' },
  { id: 'ce5', party_id: 'c2', staff_id: 'staff-2', direction: 'OUTGOING', call_type: 'MISSED', duration_seconds: 0, started_at: '2026-12-11T09:20:00Z' },
  // c3: 1 call + req with no confirmed order
  { id: 'ce6', party_id: 'c3', staff_id: 'staff-1', direction: 'OUTGOING', call_type: 'ANSWERED', duration_seconds: 45, started_at: '2026-12-11T08:00:00Z' },
];

const requirements = [
  // c1: Confirmed order of 100 bags owned by staff-1, partially dispatched (40 net)
  { id: 'r1', party_id: 'c1', status: 'Confirmed', quantity: 100, assigned_to: 'staff-1', created_at: '2026-12-10T11:00:00Z' },
  // c1: Cancelled order must be excluded
  { id: 'r-cancel', party_id: 'c1', status: 'Cancelled', quantity: 50, assigned_to: 'staff-1', created_at: '2026-12-10T12:00:00Z' },
  // c3: New requirement (not a confirmed order)
  { id: 'r2', party_id: 'c3', status: 'New', quantity: 30, assigned_to: 'staff-1', created_at: '2026-12-11T08:30:00Z' },
];

const dispatches = [
  // r1: 50 dispatched - 10 returned = 40 net (partial dispatch of 100)
  { id: 'd1', requirement_id: 'r1', dispatch_date: '2026-12-11', quantity: 50, return_quantity: 10, status: 'Dispatched' },
  // cancelled dispatch must be excluded
  { id: 'd-cancel', requirement_id: 'r1', dispatch_date: '2026-12-11', quantity: 20, return_quantity: 0, status: 'Cancelled' },
];

const tallyTxns = [
  { id: 't1', crm_party_id: 'c1', voucher_date: '2026-12-09', amount: 45000 },
];

test('Customer identity, communication counts, partial dispatch, and cancelled exclusions', () => {
  const rows = buildCustomerSalesIntelligence({
    customers,
    callEvents,
    requirements,
    dispatches,
    tallyTxns,
    team,
    referenceNow: new Date('2026-12-11T12:00:00Z'),
  });

  const c1 = rows.find((r) => r.customerId === 'c1');
  assert.equal(c1.totalCalls, 2);
  assert.equal(c1.incomingCalls, 1);
  assert.equal(c1.outgoingCalls, 1);
  assert.equal(c1.lastContactedBy, 'Amit K.');
  assert.equal(c1.totalRequirements, 1); // r-cancel excluded
  assert.equal(c1.confirmedOrders, 1);
  assert.equal(c1.dispatchedOrders, 1);
  assert.equal(c1.partiallyDispatchedOrders, 1);
  assert.equal(c1.totalDispatchedQty, 40); // 50 - 10 returned
  assert.equal(c1.lastPurchaseValue, 45000);
  assert.ok(c1.segments.includes('order_not_dispatched'));
  assert.ok(c1.segments.includes('recently_active'));

  const c2 = rows.find((r) => r.customerId === 'c2');
  assert.equal(c2.totalRequirements, 0); // never merged with similar-named c1
  assert.ok(c2.segments.includes('contacted_no_req'));
  assert.ok(c2.segments.includes('high_comm_low_biz'));

  const c3 = rows.find((r) => r.customerId === 'c3');
  assert.equal(c3.totalRequirements, 1);
  assert.equal(c3.confirmedOrders, 0);
  assert.ok(c3.segments.includes('req_no_order'));

  const c4 = rows.find((r) => r.customerId === 'c4');
  assert.ok(c4.segments.includes('needs_attention'));
});

test('computeSalesFunnel counts distinct customers and stage conversions accurately', () => {
  const rows = buildCustomerSalesIntelligence({
    customers,
    callEvents,
    requirements,
    dispatches,
    team,
    referenceNow: new Date('2026-12-11T12:00:00Z'),
  });
  const funnel = computeSalesFunnel(rows);
  assert.equal(funnel[0].count, 3); // c1, c2, c3 contacted
  assert.equal(funnel[1].count, 2); // c1, c3 with requirements
  assert.equal(funnel[2].count, 1); // c1 with confirmed order
  assert.equal(funnel[3].count, 1); // c1 with dispatched order
  assert.equal(funnel[1].conversionFromPrevPct, 67);
  assert.equal(funnel[2].conversionFromPrevPct, 50);
  assert.equal(funnel[3].conversionFromPrevPct, 100);
});

test('Staff attribution uses verified requirements.assigned_to, not last caller', () => {
  const staffPerf = computeStaffSalesIntelligence({
    team,
    callEvents,
    requirements,
    dispatches,
    followUps: [],
  });
  const rohit = staffPerf.find((s) => s.staffId === 'staff-1');
  const amit = staffPerf.find((s) => s.staffId === 'staff-2');

  // Amit called c1, but Rohit owns c1's order (assigned_to: staff-1)
  assert.equal(amit.totalCalls, 5);
  assert.equal(amit.customersWithConfirmedOrders, 0);
  assert.equal(rohit.customersWithConfirmedOrders, 1);
  assert.equal(rohit.customersWithDispatchedOrders, 1);
  assert.equal(rohit.dispatchedQuantity, 40);
});

test('Filtering and CSV export accuracy', () => {
  const rows = buildCustomerSalesIntelligence({
    customers,
    callEvents,
    requirements,
    dispatches,
    tallyTxns,
    team,
    referenceNow: new Date('2026-12-11T12:00:00Z'),
  });

  const partialOnly = filterCustomerSalesIntelligence(rows, { dispatchStatus: 'Partially Dispatched' });
  assert.equal(partialOnly.length, 1);
  assert.equal(partialOnly[0].customerId, 'c1');

  const csvRows = buildSalesIntelligenceCsvRows(partialOnly);
  assert.equal(csvRows.length, 1);
  assert.equal(csvRows[0].Customer, 'Vishnu Dairy');
  assert.equal(csvRows[0]['Dispatched Qty'], 40);
  assert.equal(csvRows[0]['Last Purchase Value'], 45000);
});
