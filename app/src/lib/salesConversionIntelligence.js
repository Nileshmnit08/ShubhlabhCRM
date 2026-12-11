/**
 * COMM-HUB-02: Customer Communication to Sales Conversion Intelligence
 *
 * Connects verified customer communication (crm_call_events, interactions)
 * with canonical requirements, confirmed orders, requirement_dispatches,
 * and tally_transactions using SL-ORDER-SSOT rules.
 *
 * Hard rules:
 * - Distinct customers only; never infer identity from similar names.
 * - Exclude cancelled orders from confirmed/dispatched metrics.
 * - Handle partial dispatches accurately (0 < dispatchedQty < requiredQty).
 * - Attribute sales to staff via verified requirements.assigned_to (fallback created_by),
 *   never to the last staff member who happened to call.
 * - Label funnel figures as customer progression/association, not proven call attribution.
 */

import { toIstDateYmd } from './communicationHub.js';

export const CONFIRMED_ORDER_STATUSES = new Set(['Confirmed', 'Dispatched', 'Delivered', 'Closed']);
export const CANCELLED_STATUSES = new Set(['Cancelled']);

export const ENGAGEMENT_SEGMENTS = [
  { id: 'all', label: 'All Customers' },
  { id: 'contacted_no_req', label: 'A. Contacted, No Req' },
  { id: 'req_no_order', label: 'B. Req, No Order' },
  { id: 'order_not_dispatched', label: 'C. Order, Not Dispatched' },
  { id: 'needs_attention', label: 'D. Needs Attention' },
  { id: 'high_comm_low_biz', label: 'E. High Comm, Low Biz' },
  { id: 'recently_active', label: 'F. Recently Active' },
];

export function netDispatchQty(dispatchRow) {
  if (!dispatchRow || CANCELLED_STATUSES.has(dispatchRow.status)) return 0;
  const qty = Number(dispatchRow.quantity) || 0;
  const ret = Number(dispatchRow.return_quantity) || 0;
  return Math.max(0, qty - ret);
}

export function buildCustomerSalesIntelligence({
  customers = [],
  callEvents = [],
  interactions = [],
  requirements = [],
  dispatches = [],
  tallyTxns = [],
  team = [],
  startDateIso = null,
  endDateIso = null,
  inactivityDays = 15,
  referenceNow = new Date(),
}) {
  const staffNameById = new Map();
  for (const u of team || []) {
    staffNameById.set(u.id, u.display_name || u.email || u.id);
  }

  const inPeriod = (isoStr) => {
    if (!isoStr) return false;
    const t = new Date(isoStr).getTime();
    if (Number.isNaN(t)) return false;
    if (startDateIso && t < new Date(startDateIso).getTime()) return false;
    if (endDateIso && t > new Date(endDateIso).getTime()) return false;
    return true;
  };

  // Group dispatches by requirement_id (all non-cancelled dispatches for fulfillment math)
  const dispatchesByReq = new Map();
  for (const d of dispatches || []) {
    if (!d?.requirement_id || CANCELLED_STATUSES.has(d.status)) continue;
    if (!dispatchesByReq.has(d.requirement_id)) dispatchesByReq.set(d.requirement_id, []);
    dispatchesByReq.get(d.requirement_id).push(d);
  }

  // Index per-customer records strictly by party_id
  const callsByParty = new Map();
  for (const c of callEvents || []) {
    if (!c?.party_id) continue;
    if (startDateIso || endDateIso) {
      if (!inPeriod(c.started_at)) continue;
    }
    if (!callsByParty.has(c.party_id)) callsByParty.set(c.party_id, []);
    callsByParty.get(c.party_id).push(c);
  }

  const interactionsByParty = new Map();
  for (const i of interactions || []) {
    if (!i?.party_id) continue;
    if (startDateIso || endDateIso) {
      if (!inPeriod(i.created_at)) continue;
    }
    if (!interactionsByParty.has(i.party_id)) interactionsByParty.set(i.party_id, []);
    interactionsByParty.get(i.party_id).push(i);
  }

  const reqsByParty = new Map();
  for (const r of requirements || []) {
    if (!r?.party_id || CANCELLED_STATUSES.has(r.status)) continue;
    if (startDateIso || endDateIso) {
      if (!inPeriod(r.created_at)) continue;
    }
    if (!reqsByParty.has(r.party_id)) reqsByParty.set(r.party_id, []);
    reqsByParty.get(r.party_id).push(r);
  }

  const tallyByParty = new Map();
  for (const tx of tallyTxns || []) {
    if (!tx?.crm_party_id) continue;
    if (!tallyByParty.has(tx.crm_party_id)) tallyByParty.set(tx.crm_party_id, []);
    tallyByParty.get(tx.crm_party_id).push(tx);
  }

  const attentionCutoffMs = referenceNow.getTime() - Number(inactivityDays || 15) * 24 * 60 * 60 * 1000;

  return (customers || []).map((cust) => {
    const pCalls = callsByParty.get(cust.id) || [];
    const pInts = interactionsByParty.get(cust.id) || [];
    const pReqs = reqsByParty.get(cust.id) || [];
    const pTally = tallyByParty.get(cust.id) || [];

    // Communication metrics
    let incomingCalls = 0;
    let outgoingCalls = 0;
    let connectedCalls = 0;
    let lastCallAt = null;
    let lastCallStaffId = null;
    const callStaffIds = new Set();

    for (const c of pCalls) {
      if (c.direction === 'INCOMING') incomingCalls += 1;
      else if (c.direction === 'OUTGOING') outgoingCalls += 1;
      if (c.call_type === 'ANSWERED' || Number(c.duration_seconds) > 0) connectedCalls += 1;
      if (c.staff_id) callStaffIds.add(c.staff_id);
      if (c.started_at && (!lastCallAt || new Date(c.started_at) > new Date(lastCallAt))) {
        lastCallAt = c.started_at;
        lastCallStaffId = c.staff_id || null;
      }
    }

    let lastIntAt = null;
    for (const i of pInts) {
      if (i.created_at && (!lastIntAt || new Date(i.created_at) > new Date(lastIntAt))) {
        lastIntAt = i.created_at;
      }
    }

    const lastCommunicationDate =
      lastCallAt && lastIntAt
        ? new Date(lastCallAt) > new Date(lastIntAt)
          ? lastCallAt
          : lastIntAt
        : lastCallAt || lastIntAt;

    const lastContactedBy = lastCallStaffId ? staffNameById.get(lastCallStaffId) || 'Staff' : null;

    // Requirements, Confirmed Orders, Dispatches
    let totalRequirements = pReqs.length;
    let confirmedOrders = 0;
    let dispatchedOrders = 0;
    let partiallyDispatchedOrders = 0;
    let unfulfilledOrders = 0;
    let totalDispatchedQty = 0;
    let lastOrderDate = null;
    let lastDispatchDate = null;
    const reqStatuses = new Set();
    const orderOwnerStaffIds = new Set();

    for (const r of pReqs) {
      if (r.status) reqStatuses.add(r.status);
      const ownerId = r.assigned_to || r.created_by || null;
      if (ownerId) orderOwnerStaffIds.add(ownerId);

      const isConfirmed = CONFIRMED_ORDER_STATUSES.has(r.status);
      if (isConfirmed) {
        confirmedOrders += 1;
        if (r.created_at && (!lastOrderDate || new Date(r.created_at) > new Date(lastOrderDate))) {
          lastOrderDate = r.created_at;
        }
      }

      const rDisps = dispatchesByReq.get(r.id) || [];
      let reqDispatchedQty = 0;
      for (const d of rDisps) {
        const netQty = netDispatchQty(d);
        reqDispatchedQty += netQty;
        totalDispatchedQty += netQty;
        if (d.dispatch_date && (!lastDispatchDate || d.dispatch_date > lastDispatchDate)) {
          lastDispatchDate = String(d.dispatch_date).slice(0, 10);
        }
      }

      if (rDisps.length > 0 && reqDispatchedQty > 0) {
        dispatchedOrders += 1;
      }

      const requiredQty = Number(r.quantity) || 0;
      if (isConfirmed) {
        if (reqDispatchedQty > 0 && reqDispatchedQty < requiredQty) {
          partiallyDispatchedOrders += 1;
          unfulfilledOrders += 1;
        } else if (reqDispatchedQty === 0 && r.status !== 'Dispatched' && r.status !== 'Delivered') {
          unfulfilledOrders += 1;
        }
      }
    }

    // Last purchase value from Tally (only if verified records exist)
    let lastPurchaseValue = null;
    let lastPurchaseDate = null;
    if (pTally.length > 0) {
      const sortedTally = [...pTally].sort((a, b) =>
        String(b.voucher_date || '').localeCompare(String(a.voucher_date || ''))
      );
      const top = sortedTally[0];
      if (top && top.amount !== null && top.amount !== undefined) {
        lastPurchaseValue = Number(top.amount);
        lastPurchaseDate = top.voucher_date || null;
      }
    }

    // Segments A - F
    const hasComm = pCalls.length > 0 || pInts.length > 0;
    const segments = [];
    if (hasComm && totalRequirements === 0) segments.push('contacted_no_req');
    if (totalRequirements > 0 && confirmedOrders === 0) segments.push('req_no_order');
    if (unfulfilledOrders > 0) segments.push('order_not_dispatched');
    if (!lastCommunicationDate || new Date(lastCommunicationDate).getTime() < attentionCutoffMs) {
      segments.push('needs_attention');
    }
    if (pCalls.length >= 3 && totalRequirements === 0 && confirmedOrders === 0) {
      segments.push('high_comm_low_biz');
    }
    if (hasComm && (totalRequirements > 0 || confirmedOrders > 0 || dispatchedOrders > 0)) {
      segments.push('recently_active');
    }

    const dispatchStatus =
      dispatchedOrders === 0
        ? confirmedOrders > 0
          ? 'Not Dispatched'
          : 'None'
        : partiallyDispatchedOrders > 0
        ? 'Partially Dispatched'
        : 'Dispatched';

    return {
      customerId: cust.id,
      customerName: cust.display_name || 'Unnamed Customer',
      mobile: cust.mobile || '',
      category: cust.customer_category || cust.relationship_type || 'General',
      assignedStaffId: cust.assigned_to || null,
      lastCommunicationDate,
      totalCalls: pCalls.length,
      incomingCalls,
      outgoingCalls,
      connectedCalls,
      interactionCount: pInts.length,
      lastContactedBy,
      callStaffIds: [...callStaffIds],
      orderOwnerStaffIds: [...orderOwnerStaffIds],
      totalRequirements,
      confirmedOrders,
      dispatchedOrders,
      partiallyDispatchedOrders,
      unfulfilledOrders,
      totalDispatchedQty: Math.round(totalDispatchedQty * 100) / 100,
      lastOrderDate,
      lastDispatchDate,
      lastPurchaseValue,
      lastPurchaseDate,
      segments,
      reqStatuses: [...reqStatuses],
      dispatchStatus,
    };
  });
}

export function computeSalesFunnel(customerRows = [], prevCustomerRows = null) {
  const countStages = (rows) => {
    const contacted = rows.filter((r) => r.totalCalls > 0 || r.interactionCount > 0).length;
    const withRequirements = rows.filter((r) => r.totalRequirements > 0).length;
    const withConfirmedOrders = rows.filter((r) => r.confirmedOrders > 0).length;
    const withDispatchedOrders = rows.filter((r) => r.dispatchedOrders > 0).length;
    return { contacted, withRequirements, withConfirmedOrders, withDispatchedOrders };
  };

  const curr = countStages(customerRows);
  const prev = Array.isArray(prevCustomerRows) ? countStages(prevCustomerRows) : null;

  const pct = (num, den) => (den > 0 ? Math.round((num / den) * 100) : null);
  const delta = (c, p) => (prev && p > 0 ? Math.round(((c - p) / p) * 100) : null);

  return [
    {
      id: 'contacted',
      label: 'Customers Contacted',
      count: curr.contacted,
      conversionFromPrevPct: null,
      deltaPct: delta(curr.contacted, prev?.contacted),
    },
    {
      id: 'requirements',
      label: 'With Requirements',
      count: curr.withRequirements,
      conversionFromPrevPct: pct(curr.withRequirements, curr.contacted),
      deltaPct: delta(curr.withRequirements, prev?.withRequirements),
    },
    {
      id: 'confirmed',
      label: 'With Confirmed Orders',
      count: curr.withConfirmedOrders,
      conversionFromPrevPct: pct(curr.withConfirmedOrders, curr.withRequirements),
      deltaPct: delta(curr.withConfirmedOrders, prev?.withConfirmedOrders),
    },
    {
      id: 'dispatched',
      label: 'With Dispatched Orders',
      count: curr.withDispatchedOrders,
      conversionFromPrevPct: pct(curr.withDispatchedOrders, curr.withConfirmedOrders),
      deltaPct: delta(curr.withDispatchedOrders, prev?.withDispatchedOrders),
    },
  ];
}

/**
 * Aggregates staff-wise call & verified-ownership sales metrics.
 * Sales attribution uses requirements.assigned_to (fallback created_by), never last caller.
 */
export function computeStaffSalesIntelligence({
  team = [],
  callEvents = [],
  requirements = [],
  dispatches = [],
  followUps = [],
  todayYmd = toIstDateYmd(),
}) {
  const byStaff = new Map();
  const ensure = (staffId) => {
    const key = staffId || 'unassigned';
    if (!byStaff.has(key)) {
      const member = (team || []).find((u) => u.id === staffId);
      byStaff.set(key, {
        staffId: staffId || null,
        staffName: member?.display_name || member?.email || 'Unassigned',
        totalCalls: 0,
        connectedCalls: 0,
        contactedCustomers: new Set(),
        reqCustomers: new Set(),
        confirmedOrderCustomers: new Set(),
        dispatchedOrderCustomers: new Set(),
        dispatchedQuantity: 0,
        pendingFollowUps: 0,
      });
    }
    return byStaff.get(key);
  };

  for (const u of team || []) ensure(u.id);

  for (const c of callEvents || []) {
    const rec = ensure(c.staff_id);
    rec.totalCalls += 1;
    if (c.call_type === 'ANSWERED' || Number(c.duration_seconds) > 0) rec.connectedCalls += 1;
    if (c.party_id) rec.contactedCustomers.add(c.party_id);
  }

  const dispatchesByReq = new Map();
  for (const d of dispatches || []) {
    if (!d?.requirement_id || CANCELLED_STATUSES.has(d.status)) continue;
    if (!dispatchesByReq.has(d.requirement_id)) dispatchesByReq.set(d.requirement_id, []);
    dispatchesByReq.get(d.requirement_id).push(d);
  }

  for (const r of requirements || []) {
    if (!r || CANCELLED_STATUSES.has(r.status)) continue;
    const ownerId = r.assigned_to || r.created_by || null;
    const rec = ensure(ownerId);
    if (r.party_id) rec.reqCustomers.add(r.party_id);
    if (CONFIRMED_ORDER_STATUSES.has(r.status) && r.party_id) {
      rec.confirmedOrderCustomers.add(r.party_id);
    }
    const rDisps = dispatchesByReq.get(r.id) || [];
    let reqDispQty = 0;
    for (const d of rDisps) reqDispQty += netDispatchQty(d);
    if (reqDispQty > 0) {
      if (r.party_id) rec.dispatchedOrderCustomers.add(r.party_id);
      rec.dispatchedQuantity += reqDispQty;
    }
  }

  for (const f of followUps || []) {
    if (f.status !== 'Pending') continue;
    const dueYmd = f.due_at ? toIstDateYmd(f.due_at) : String(f.follow_up_date || '').slice(0, 10);
    if (!dueYmd || dueYmd <= todayYmd) {
      ensure(f.assigned_to).pendingFollowUps += 1;
    }
  }

  return [...byStaff.values()]
    .filter((r) => r.totalCalls > 0 || r.reqCustomers.size > 0 || r.pendingFollowUps > 0)
    .map((r) => ({
      staffId: r.staffId,
      staffName: r.staffName,
      totalCalls: r.totalCalls,
      connectedCalls: r.connectedCalls,
      uniqueCustomersContacted: r.contactedCustomers.size,
      customersWithRequirements: r.reqCustomers.size,
      customersWithConfirmedOrders: r.confirmedOrderCustomers.size,
      customersWithDispatchedOrders: r.dispatchedOrderCustomers.size,
      dispatchedQuantity: Math.round(r.dispatchedQuantity * 100) / 100,
      pendingFollowUps: r.pendingFollowUps,
    }))
    .sort((a, b) => b.customersWithConfirmedOrders - a.customersWithConfirmedOrders || b.totalCalls - a.totalCalls);
}

export function filterCustomerSalesIntelligence(
  rows = [],
  { search = '', staffId = 'all', category = 'all', segment = 'all', reqStatus = 'all', dispatchStatus = 'all' } = {}
) {
  const q = String(search || '').trim().toLowerCase();
  return (rows || []).filter((r) => {
    if (q) {
      const mName = String(r.customerName || '').toLowerCase().includes(q);
      const mMob = String(r.mobile || '').toLowerCase().includes(q);
      if (!mName && !mMob) return false;
    }
    if (staffId && staffId !== 'all') {
      const matchOwner =
        r.assignedStaffId === staffId ||
        r.callStaffIds.includes(staffId) ||
        r.orderOwnerStaffIds.includes(staffId);
      if (!matchOwner) return false;
    }
    if (category && category !== 'all' && r.category !== category) return false;
    if (segment && segment !== 'all' && !r.segments.includes(segment)) return false;
    if (reqStatus && reqStatus !== 'all' && !r.reqStatuses.includes(reqStatus)) return false;
    if (dispatchStatus && dispatchStatus !== 'all' && r.dispatchStatus !== dispatchStatus) return false;
    return true;
  });
}

export function buildSalesIntelligenceCsvRows(rows = []) {
  return (rows || []).map((r) => ({
    Customer: r.customerName,
    Mobile: r.mobile || '-',
    Category: r.category,
    'Last Communication': r.lastCommunicationDate ? String(r.lastCommunicationDate).slice(0, 10) : '-',
    'Total Calls': r.totalCalls,
    'Incoming Calls': r.incomingCalls,
    'Outgoing Calls': r.outgoingCalls,
    'Last Contacted By': r.lastContactedBy || '-',
    'Total Requirements': r.totalRequirements,
    'Confirmed Orders': r.confirmedOrders,
    'Dispatched Orders': r.dispatchedOrders,
    'Dispatched Qty': r.totalDispatchedQty,
    'Dispatch Status': r.dispatchStatus,
    'Last Order Date': r.lastOrderDate ? String(r.lastOrderDate).slice(0, 10) : '-',
    'Last Dispatch Date': r.lastDispatchDate || '-',
    'Last Purchase Value': r.lastPurchaseValue !== null ? r.lastPurchaseValue : '-',
  }));
}
