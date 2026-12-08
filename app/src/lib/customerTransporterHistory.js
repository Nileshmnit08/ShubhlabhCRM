/**
 * CRM-CUSTOMER-TRANSPORTER-HISTORY-01
 * Pure helpers & read-only Supabase fetcher for Customer-wise Transporter Pickup History.
 *
 * Relationship: Customer (party_id) -> requirements -> requirement_dispatches
 * Actual business date field: requirement_dispatches.dispatch_date (never updated_at).
 * Historical transporter_name & driver_mobile are preserved per dispatch (never replaced by master).
 */

const hasText = (val) => Boolean(val && String(val).trim().length > 0);

export function normalizeHistoryRow(dispatchRow, requirementMap = new Map()) {
  const req = requirementMap.get(dispatchRow.requirement_id) || null;
  const transporterName = hasText(dispatchRow.transporter_name)
    ? String(dispatchRow.transporter_name).trim()
    : 'Not Available';
  const driverMobile = hasText(dispatchRow.driver_mobile)
    ? String(dispatchRow.driver_mobile).trim()
    : 'Not Available';

  const pickupDate = dispatchRow.dispatch_date
    ? String(dispatchRow.dispatch_date).slice(0, 10)
    : null;

  const shortReqId = dispatchRow.requirement_id
    ? String(dispatchRow.requirement_id).slice(0, 8).toUpperCase()
    : null;
  const shortDispId = dispatchRow.id
    ? String(dispatchRow.id).slice(0, 8).toUpperCase()
    : null;

  const refParts = [];
  if (dispatchRow.lr_bilty_number) refParts.push(`LR: ${dispatchRow.lr_bilty_number}`);
  else if (dispatchRow.invoice_number) refParts.push(`INV: ${dispatchRow.invoice_number}`);
  else if (shortReqId) refParts.push(`REQ-${shortReqId}`);
  if (shortDispId) refParts.push(`DSP-${shortDispId}`);

  const qtyNum = dispatchRow.quantity !== null && dispatchRow.quantity !== undefined
    ? Number(dispatchRow.quantity)
    : null;

  return {
    id: dispatchRow.id,
    requirementId: dispatchRow.requirement_id,
    pickupDate,
    dateSourceLabel: 'Dispatch Date',
    transporterName,
    hasTransporterName: transporterName !== 'Not Available',
    driverMobile,
    hasDriverMobile: driverMobile !== 'Not Available',
    truckNumber: hasText(dispatchRow.truck_number) ? String(dispatchRow.truck_number).trim() : null,
    dispatchReference: refParts.join(' • ') || '—',
    quantity: Number.isFinite(qtyNum) ? qtyNum : null,
    unit: dispatchRow.unit || req?.unit || 'Bags',
    status: dispatchRow.status || 'Dispatched',
    createdAt: dispatchRow.created_at || null,
  };
}

export function sortTransporterHistoryNewestFirst(rows = []) {
  return [...(rows || [])].sort((a, b) => {
    const dA = a.pickupDate || '';
    const dB = b.pickupDate || '';
    if (dA !== dB) return dB.localeCompare(dA);
    const cA = a.createdAt || '';
    const cB = b.createdAt || '';
    return cB.localeCompare(cA);
  });
}

export function filterTransporterHistory(rows = [], { search = '', fromDate = '', toDate = '' } = {}) {
  const q = String(search || '').trim().toLowerCase();
  const qDigits = q.replace(/\D/g, '');
  const from = String(fromDate || '').trim();
  const to = String(toDate || '').trim();

  return (rows || []).filter((row) => {
    if (from && (!row.pickupDate || row.pickupDate < from)) return false;
    if (to && (!row.pickupDate || row.pickupDate > to)) return false;

    if (q) {
      const nameMatch = String(row.transporterName || '').toLowerCase().includes(q);
      const mobileStr = String(row.driverMobile || '').toLowerCase();
      const mobileDigits = mobileStr.replace(/\D/g, '');
      const mobileMatch = mobileStr.includes(q) || (qDigits.length > 0 && mobileDigits.includes(qDigits));
      const refMatch = String(row.dispatchReference || '').toLowerCase().includes(q);
      if (!nameMatch && !mobileMatch && !refMatch) return false;
    }

    return true;
  });
}

export function computeTransporterHistorySummary(rows = []) {
  const totalDispatches = (rows || []).length;
  const uniqueKeys = new Set();
  for (const r of rows || []) {
    if (!r.hasTransporterName && !r.hasDriverMobile) continue;
    const nameKey = r.hasTransporterName ? r.transporterName.toLowerCase() : '';
    const mobKey = r.hasDriverMobile ? r.driverMobile.replace(/\D/g, '').slice(-10) : '';
    uniqueKeys.add(`${nameKey}|${mobKey}`);
  }
  return {
    totalDispatches,
    uniqueTransporters: uniqueKeys.size,
  };
}

export function paginateTransporterHistory(rows = [], page = 1, pageSize = 10) {
  const total = (rows || []).length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    items: (rows || []).slice(start, start + pageSize),
    page: safePage,
    totalPages,
    totalItems: total,
  };
}

/**
 * Fetches customer-scoped transporter pickup history via Customer -> Requirement -> Dispatch.
 * Reuses `knownRequirements` if already loaded by CustomerView to avoid duplicate queries.
 */
export async function fetchCustomerTransporterHistory(supabase, customerId, knownRequirements = null) {
  if (!customerId) return [];

  let reqRows = Array.isArray(knownRequirements) ? knownRequirements : null;
  if (!reqRows) {
    const { data, error } = await supabase
      .from('requirements')
      .select('id, party_id, status, unit, created_at')
      .eq('party_id', customerId);
    if (error) throw error;
    reqRows = data || [];
  } else {
    // Enforce strict customer isolation even when requirements are passed from parent
    reqRows = reqRows.filter((r) => !r.party_id || r.party_id === customerId);
  }

  if (reqRows.length === 0) return [];

  const reqIds = reqRows.map((r) => r.id).filter(Boolean);
  if (reqIds.length === 0) return [];

  const reqMap = new Map(reqRows.map((r) => [r.id, r]));

  const { data: dispatches, error: dispErr } = await supabase
    .from('requirement_dispatches')
    .select('id, requirement_id, dispatch_date, quantity, unit, transporter_name, driver_mobile, truck_number, lr_bilty_number, invoice_number, status, created_at')
    .in('requirement_id', reqIds)
    .order('dispatch_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (dispErr) throw dispErr;

  const normalized = (dispatches || []).map((d) => normalizeHistoryRow(d, reqMap));
  return sortTransporterHistoryNewestFirst(normalized);
}
