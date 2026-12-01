import test from 'node:test';
import assert from 'node:assert/strict';
import { updateDispatchTransporter } from '../transporterDispatch.js';
import { filterRequirements } from '../dispatchedTransportSummary.js';

function createMockSupabase({
  initialDispatches = [],
  initialTransporters = [],
  rlsError = null,
  simulateConcurrentUpdate = false,
} = {}) {
  const dispatches = new Map(initialDispatches.map(d => [d.id, { ...d }]));
  const transporters = new Map(initialTransporters.map(t => [t.transporter_name, { ...t }]));
  const history = [];

  return {
    dispatches,
    transporters,
    history,
    from(table) {
      if (table === 'requirement_dispatches') {
        let filterId = null;
        let filterUpdatedAt = null;
        let updatePayload = null;
        let mode = 'select';

        const builder = {
          select() { return builder; },
          update(payload) { mode = 'update'; updatePayload = payload; return builder; },
          eq(col, val) {
            if (col === 'id') filterId = val;
            if (col === 'updated_at') filterUpdatedAt = val;
            return builder;
          },
          async single() {
            if (mode === 'select') {
              const row = dispatches.get(filterId);
              if (!row) return { data: null, error: { message: 'Not found' } };
              if (simulateConcurrentUpdate) {
                row.updated_at = '2026-12-01T10:05:00.000Z';
              }
              return { data: { ...row }, error: null };
            }
            return { data: null, error: null };
          },
          then(resolve) {
            if (mode === 'update') {
              if (rlsError) {
                return resolve({ data: null, error: rlsError });
              }
              const row = dispatches.get(filterId);
              if (!row) return resolve({ data: [], error: null });
              if (filterUpdatedAt && row.updated_at !== filterUpdatedAt) {
                return resolve({ data: [], error: null });
              }
              const updated = {
                ...row,
                ...updatePayload,
                updated_at: '2026-12-01T10:10:00.000Z',
              };
              dispatches.set(filterId, updated);
              return resolve({ data: [{ ...updated }], error: null });
            }
            return resolve({ data: null, error: null });
          },
        };
        return builder;
      }

      if (table === 'transporter_metadata') {
        let eqCol = null;
        let eqVal = null;
        let mode = 'select';
        let payload = null;
        const builder = {
          select() { return builder; },
          eq(col, val) { eqCol = col; eqVal = val; return builder; },
          limit() { return builder; },
          update(p) { mode = 'update'; payload = p; return builder; },
          insert(p) { mode = 'insert'; payload = p; return builder; },
          then(resolve) {
            if (mode === 'select') {
              const matches = [...transporters.values()].filter(t => t[eqCol] === eqVal);
              return resolve({ data: matches, error: null });
            }
            if (mode === 'update') {
              const existing = transporters.get(eqVal);
              if (existing) transporters.set(eqVal, { ...existing, ...payload });
              return resolve({ data: null, error: null });
            }
            if (mode === 'insert') {
              transporters.set(payload.transporter_name, { ...payload });
              return resolve({ data: [payload], error: null });
            }
            return resolve({ data: null, error: null });
          },
        };
        return builder;
      }

      if (table === 'requirement_status_history') {
        return {
          async insert(row) {
            history.push(row);
            return { data: row, error: null };
          },
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    },
  };
}

test('CRM-DISPATCH-EDIT-01: Edit transporter name, mobile, and both fields updates ONLY target dispatch ID & records audit', async () => {
  const sb = createMockSupabase({
    initialDispatches: [
      {
        id: 'disp-1',
        requirement_id: 'req-1',
        transporter_name: 'Old Transport',
        driver_mobile: '9828539054',
        status: 'Dispatched',
        quantity: 100,
        dispatch_date: '2026-11-28',
        updated_at: '2026-12-01T10:00:00.000Z',
      },
      {
        id: 'disp-2',
        requirement_id: 'req-2', // Same customer's other requirement!
        transporter_name: 'Other Transport',
        driver_mobile: '9999988888',
        status: 'Dispatched',
        quantity: 50,
        dispatch_date: '2026-11-28',
        updated_at: '2026-12-01T10:00:00.000Z',
      },
    ],
  });

  // 1. Edit name only (mobile unchanged)
  const r1 = await updateDispatchTransporter(sb, {
    dispatchId: 'disp-1',
    requirementId: 'req-1',
    transporterName: '  Beawar Express  ',
    mobileNumber: '9828539054',
    expectedUpdatedAt: '2026-12-01T10:00:00.000Z',
    userProfile: { id: 'user-1' },
  });
  assert.equal(r1.dispatch.transporter_name, 'Beawar Express');
  assert.equal(r1.dispatch.driver_mobile, '9828539054');
  assert.equal(r1.dispatch.status, 'Dispatched');
  assert.equal(r1.dispatch.quantity, 100);
  // Other dispatch for same customer is completely unaffected
  assert.equal(sb.dispatches.get('disp-2').transporter_name, 'Other Transport');
  assert.equal(sb.dispatches.get('disp-2').driver_mobile, '9999988888');
  // Audit trail recorded
  assert.equal(sb.history.length, 1);
  assert.ok(sb.history[0].note.includes('disp-1'));
  assert.ok(sb.history[0].note.includes('Old Transport'));
  assert.ok(sb.history[0].note.includes('Beawar Express'));

  // 2. Edit mobile only (name unchanged)
  const r2 = await updateDispatchTransporter(sb, {
    dispatchId: 'disp-1',
    requirementId: 'req-1',
    transporterName: 'Beawar Express',
    mobileNumber: '+91 9876543210',
    expectedUpdatedAt: r1.dispatch.updated_at,
    userProfile: { id: 'user-1' },
  });
  assert.equal(r2.dispatch.transporter_name, 'Beawar Express');
  assert.equal(r2.dispatch.driver_mobile, '9876543210');

  // 3. Edit both fields
  const r3 = await updateDispatchTransporter(sb, {
    dispatchId: 'disp-1',
    requirementId: 'req-1',
    transporterName: 'Shree Balaji Logistics',
    mobileNumber: '9123456789',
    expectedUpdatedAt: r2.dispatch.updated_at,
    userProfile: { id: 'user-1' },
  });
  assert.equal(r3.dispatch.transporter_name, 'Shree Balaji Logistics');
  assert.equal(r3.dispatch.driver_mobile, '9123456789');
});

test('CRM-DISPATCH-EDIT-01: Validation rejects empty name and invalid mobile without modifying DB', async () => {
  const sb = createMockSupabase({
    initialDispatches: [
      { id: 'disp-1', requirement_id: 'req-1', transporter_name: 'Safe Name', driver_mobile: '9828539054', status: 'Dispatched', quantity: 10, updated_at: '2026-12-01T10:00:00.000Z' },
    ],
  });

  await assert.rejects(
    () => updateDispatchTransporter(sb, { dispatchId: 'disp-1', transporterName: '   ', mobileNumber: '9828539054', userProfile: { id: 'u1' } }),
    /Transporter name is required/
  );
  await assert.rejects(
    () => updateDispatchTransporter(sb, { dispatchId: 'disp-1', transporterName: 'Valid', mobileNumber: '12345', userProfile: { id: 'u1' } }),
    /valid 10-digit Indian mobile/
  );
  assert.equal(sb.dispatches.get('disp-1').transporter_name, 'Safe Name');
});

test('CRM-DISPATCH-EDIT-01: Unauthorized user & RLS rejection prevent updates', async () => {
  const sb = createMockSupabase({
    initialDispatches: [
      { id: 'disp-1', requirement_id: 'req-1', transporter_name: 'Safe Name', driver_mobile: '9828539054', status: 'Dispatched', quantity: 10, updated_at: '2026-12-01T10:00:00.000Z' },
    ],
    rlsError: { message: 'new row violates row-level security policy', code: '42501' },
  });

  await assert.rejects(
    () => updateDispatchTransporter(sb, { dispatchId: 'disp-1', transporterName: 'Hacker', mobileNumber: '9828539054', userProfile: null, sessionUser: null }),
    /must be signed in/
  );
  await assert.rejects(
    () => updateDispatchTransporter(sb, { dispatchId: 'disp-1', transporterName: 'Hacker', mobileNumber: '9828539054', userProfile: { id: 'u2' } }),
    /row-level security/
  );
  assert.equal(sb.dispatches.get('disp-1').transporter_name, 'Safe Name');
});

test('CRM-DISPATCH-EDIT-01: Concurrent edit prevents silent overwrite', async () => {
  const sb = createMockSupabase({
    initialDispatches: [
      { id: 'disp-1', requirement_id: 'req-1', transporter_name: 'Initial', driver_mobile: '9828539054', status: 'Dispatched', quantity: 10, updated_at: '2026-12-01T10:00:00.000Z' },
    ],
  });

  // Simulate another user updating the record in DB before this user saves
  sb.dispatches.get('disp-1').updated_at = '2026-12-01T10:04:00.000Z';

  await assert.rejects(
    () => updateDispatchTransporter(sb, {
      dispatchId: 'disp-1',
      transporterName: 'Stale Edit',
      mobileNumber: '9828539054',
      expectedUpdatedAt: '2026-12-01T10:00:00.000Z',
      userProfile: { id: 'u1' },
    }),
    /modified by another user/
  );
  assert.equal(sb.dispatches.get('disp-1').transporter_name, 'Initial');
});

test('CRM-DISPATCH-EDIT-01: Search & filters continue working on Dispatched requirements', () => {
  const reqs = [
    { id: 'r1', customer_name: 'Beawar Traders', status: 'Dispatched', transporter_info: { transporterName: 'Beawar Express', mobileNumber: '9828539054' } },
    { id: 'r2', customer_name: 'Ajmer Feeds', status: 'Open', transporter_info: { transporterName: 'Ajmer Cargo', mobileNumber: '9111122222' } },
  ];
  const filtered = filterRequirements(reqs, { statusFilter: 'Dispatched', searchQuery: 'beaw' });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 'r1');
});

test('CRM-DISPATCH-EDIT-01: Audit-history failure is non-fatal & transporter master preserves existing name when editing name with same mobile', async () => {
  const sb = createMockSupabase({
    initialDispatches: [
      { id: 'disp-1', requirement_id: 'req-1', transporter_name: 'Old Transport', driver_mobile: '9828539054', status: 'Dispatched', quantity: 20, updated_at: '2026-12-01T10:00:00.000Z' },
    ],
    initialTransporters: [
      { transporter_name: 'Old Transport', contact_number: '9828539054', is_fraud: false },
    ],
  });
  // Override history insert to simulate DB error
  const origFrom = sb.from.bind(sb);
  sb.from = (table) => {
    if (table === 'requirement_status_history') {
      return { async insert() { return { data: null, error: { message: 'audit table error' } }; } };
    }
    return origFrom(table);
  };

  const res = await updateDispatchTransporter(sb, {
    dispatchId: 'disp-1',
    requirementId: 'req-1',
    transporterName: 'New Express',
    mobileNumber: '9828539054',
    expectedUpdatedAt: '2026-12-01T10:00:00.000Z',
    userProfile: { id: 'u1' },
  });

  assert.equal(res.success, true);
  assert.equal(res.dispatch.transporter_name, 'New Express');
  assert.equal(res.auditRecorded, false);
  // Old master record untouched; new master record created for New Express
  assert.equal(sb.transporters.get('Old Transport').contact_number, '9828539054');
  assert.equal(sb.transporters.get('New Express').contact_number, '9828539054');
});
