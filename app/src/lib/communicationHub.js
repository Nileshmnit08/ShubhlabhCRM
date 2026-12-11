/**
 * COMM-HUB-01: Pure helpers for Communication Hub
 * - Phone normalization & Call (tel:) / WhatsApp (wa.me) links
 * - IST (Asia/Kolkata) timezone date & hour helpers
 * - Hourly activity, staff performance, follow-up categorization
 * - Interaction validation & duplicate-phone ambiguity detection
 */

export const DEFAULT_WHATSAPP_MESSAGE =
  'Namaste, this is Shubh Labh. We are following up regarding your cattle feed requirements. Please let us know if you need any assistance.';

export const INTERACTION_CHANNELS = ['Call', 'WhatsApp', 'Visit'];

export const INTERACTION_OUTCOMES = [
  'Connected - Interested',
  'Order Discussed',
  'Payment Follow-up',
  'Callback Requested',
  'Not Reachable',
  'Switched Off',
  'Other',
];

/**
 * Normalizes an Indian mobile number to 10 digits starting with 6-9.
 * Returns null if invalid.
 */
export function normalizeIndianPhone10(phone) {
  if (!phone) return null;
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) return digits;
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]\d{9}$/.test(digits.slice(2))) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]\d{9}$/.test(digits.slice(1))) {
    return digits.slice(1);
  }
  return null;
}

/**
 * Builds native dialing link tel:+91XXXXXXXXXX, or null if invalid.
 */
export function buildTelLink(phone) {
  const ten = normalizeIndianPhone10(phone);
  return ten ? `tel:+91${ten}` : null;
}

/**
 * Builds standard https://wa.me/91XXXXXXXXXX link with optional prefilled message.
 * Never auto-sends; opens WhatsApp / WhatsApp Web for user review.
 */
export function buildWhatsAppLink(phone, message = DEFAULT_WHATSAPP_MESSAGE) {
  const ten = normalizeIndianPhone10(phone);
  if (!ten) return null;
  const base = `https://wa.me/91${ten}`;
  const text = String(message || '').trim();
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

/**
 * Returns YYYY-MM-DD in Asia/Kolkata (+05:30).
 */
export function toIstDateYmd(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;
  const istMs = d.getTime() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

/**
 * Returns integer hour (0..23) in Asia/Kolkata (+05:30).
 */
export function toIstHour(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;
  const istMs = d.getTime() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).getUTCHours();
}

/**
 * Computes equivalent previous date range for comparison.
 */
export function getEquivalentPreviousRange(startDate, endDate) {
  const spanMs = Math.max(1, endDate.getTime() - startDate.getTime() + 1);
  const prevEnd = new Date(startDate.getTime() - 1);
  const prevStart = new Date(prevEnd.getTime() - spanMs + 1);
  return { prevStart, prevEnd };
}

/**
 * Computes percentage change only when previous > 0 (never fabricates %).
 */
export function computePctDelta(current, previous) {
  const cur = Number(current) || 0;
  const prev = Number(previous) || 0;
  if (prev <= 0) return null;
  return Math.round(((cur - prev) / prev) * 100);
}

/**
 * Aggregates hourly Incoming vs Outgoing call counts in IST from grouped events.
 */
export function computeHourlyActivity(groups = [], minHour = 9, maxHour = 19) {
  const buckets = new Map();
  for (let h = minHour; h <= maxHour; h += 1) {
    const label = h === 12 ? '12 PM' : h > 12 ? `${h - 12} PM` : `${h} AM`;
    buckets.set(h, { hour: h, label, incoming: 0, outgoing: 0 });
  }

  for (const g of groups || []) {
    const events = Array.isArray(g.events_json) ? g.events_json : [];
    for (const ev of events) {
      if (!ev?.started_at) continue;
      const h = toIstHour(ev.started_at);
      if (h === null) continue;
      if (!buckets.has(h)) {
        const label = h === 0 ? '12 AM' : h === 12 ? '12 PM' : h > 12 ? `${h - 12} PM` : `${h} AM`;
        buckets.set(h, { hour: h, label, incoming: 0, outgoing: 0 });
      }
      const b = buckets.get(h);
      if (ev.direction === 'INCOMING') b.incoming += 1;
      else if (ev.direction === 'OUTGOING') b.outgoing += 1;
    }
  }

  return [...buckets.values()].sort((a, b) => a.hour - b.hour);
}

/**
 * Aggregates per-staff call metrics & due follow-ups.
 */
export function computeStaffPerformance(groups = [], followUps = [], team = [], todayYmd = toIstDateYmd()) {
  const byStaff = new Map();

  const ensureStaff = (name, id = null) => {
    const key = id || name || 'Unassigned';
    if (!byStaff.has(key)) {
      byStaff.set(key, {
        staffId: id,
        staffName: name || 'Unassigned',
        totalCalls: 0,
        connectedCalls: 0,
        uniqueCustomerSet: new Set(),
        followUpsDue: 0,
      });
    }
    return byStaff.get(key);
  };

  // Seed team lookup by name -> id
  const nameToId = new Map();
  for (const u of team || []) {
    const label = u.display_name || u.email || u.id;
    nameToId.set(label, u.id);
  }

  for (const g of groups || []) {
    const events = Array.isArray(g.events_json) ? g.events_json : [];
    const customerKey = g.party_id || g.normalized_phone;
    for (const ev of events) {
      const sName = ev.staff_name || 'Unassigned';
      const sId = nameToId.get(sName) || null;
      const rec = ensureStaff(sName, sId);
      rec.totalCalls += 1;
      if (ev.call_type === 'ANSWERED' || Number(ev.duration_seconds) > 0) {
        rec.connectedCalls += 1;
      }
      if (customerKey) rec.uniqueCustomerSet.add(customerKey);
    }
  }

  for (const f of followUps || []) {
    const cat = deriveFollowUpCategory(f, todayYmd);
    if (cat === 'Due Today' || cat === 'Overdue') {
      const sId = f.assigned_to || null;
      const sName = f.assigned_owner?.display_name || (team || []).find((u) => u.id === sId)?.display_name || 'Unassigned';
      const rec = ensureStaff(sName, sId);
      rec.followUpsDue += 1;
    }
  }

  return [...byStaff.values()]
    .map((r) => ({
      staffId: r.staffId,
      staffName: r.staffName,
      totalCalls: r.totalCalls,
      connectedCalls: r.connectedCalls,
      uniqueCustomers: r.uniqueCustomerSet.size,
      followUpsDue: r.followUpsDue,
    }))
    .sort((a, b) => b.totalCalls - a.totalCalls || b.followUpsDue - a.followUpsDue);
}

/**
 * Derives follow-up category from stored status and due date (IST).
 */
export function deriveFollowUpCategory(followUp, todayYmd = toIstDateYmd()) {
  const st = String(followUp?.status || 'Pending');
  if (st === 'Completed') return 'Completed';
  if (st === 'Cancelled') return 'Cancelled';
  const dueYmd = followUp?.due_at
    ? toIstDateYmd(followUp.due_at)
    : followUp?.follow_up_date
    ? String(followUp.follow_up_date).slice(0, 10)
    : null;
  if (!dueYmd) return 'Pending';
  if (dueYmd < todayYmd) return 'Overdue';
  if (dueYmd === todayYmd) return 'Due Today';
  return 'Pending';
}

export function partitionFollowUps(followUps = [], todayYmd = toIstDateYmd()) {
  const dueToday = [];
  const overdue = [];
  const upcoming = [];
  const completed = [];

  for (const f of followUps || []) {
    const cat = deriveFollowUpCategory(f, todayYmd);
    if (cat === 'Due Today') dueToday.push(f);
    else if (cat === 'Overdue') overdue.push(f);
    else if (cat === 'Completed') completed.push(f);
    else if (cat === 'Pending') upcoming.push(f);
  }

  return { dueToday, overdue, upcoming, completed };
}

/**
 * Finds all CRM customers matching a normalized 10-digit phone (detects ambiguity).
 */
export function findPhoneMatches(customers = [], rawPhone) {
  const target = normalizeIndianPhone10(rawPhone);
  if (!target) return [];
  return (customers || []).filter((c) => normalizeIndianPhone10(c.mobile) === target);
}

/**
 * Validates Log Interaction form inputs.
 */
export function validateInteractionInput({ partyId, channel, outcome, note, nextFollowUpAt }) {
  const errors = [];
  if (!partyId) errors.push('Customer is required.');
  if (!INTERACTION_CHANNELS.includes(channel)) errors.push('Valid interaction type is required.');
  if (!String(outcome || '').trim()) errors.push('Outcome is required.');
  if (!String(note || '').trim()) errors.push('Interaction notes are required.');
  if (nextFollowUpAt) {
    const d = new Date(nextFollowUpAt);
    if (Number.isNaN(d.getTime())) errors.push('Follow-up date and time must be valid.');
  }
  return {
    isValid: errors.length === 0,
    errors,
  };
}
