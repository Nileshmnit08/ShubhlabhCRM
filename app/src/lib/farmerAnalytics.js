/**
 * FA-FARMER-ANALYTICS-01
 * Farmer Business Intelligence, Segmentation, Product Opportunities,
 * 8-Stage Sales Funnel, Priority Follow-ups, Salesperson Performance, and Retention.
 */
import { deriveFollowUpCategory, toIstDateYmd } from './communicationHub.js';
import { classifyFarmerByCriteria, SURVEY_STATUS } from './farmerProfile.js';

export const OPPORTUNITY_STATUSES = [
  'Identified',
  'Discussion Started',
  'Product Explained',
  'Trial Proposed',
  'Trial Started',
  'Follow-up Required',
  'Converted',
  'Lost',
];

export const PURCHASE_SEGMENTS = [
  'New Farmer',
  'Trial Customer',
  'First-Time Buyer',
  'Repeat Buyer',
  'Inactive Customer',
];

export const FUNNEL_STAGES = [
  'Farmer Registered',
  'First Visit Completed',
  'Requirement Identified',
  'Product Discussed',
  'Trial Proposed',
  'Order Booked',
  'Goods Dispatched',
  'Repeat Purchase',
];

function isMissingTableError(err) {
  const msg = String(err?.message || '').toLowerCase();
  const code = String(err?.code || '');
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('could not find the table') ||
    (msg.includes('relation "') && msg.includes('does not exist'))
  );
}

function toYmd(value) {
  if (!value) return '';
  return toIstDateYmd(value) || String(value).slice(0, 10);
}

export function classifyPurchaseActivity({
  dispatches = [],
  opportunities = [],
  inactiveDaysThreshold = null,
  referenceDate = new Date(),
} = {}) {
  const validDispatches = (dispatches || []).filter(Boolean);
  const distinctOrderIds = new Set(
    validDispatches.map((d) => d.requirement_id || d.id).filter(Boolean)
  );
  const dispatchCount = distinctOrderIds.size || validDispatches.length;

  let lastDispatchMs = null;
  for (const d of validDispatches) {
    const dt = d.dispatch_date || d.created_at;
    if (dt) {
      const ms = new Date(dt).getTime();
      if (!Number.isNaN(ms) && (lastDispatchMs === null || ms > lastDispatchMs)) {
        lastDispatchMs = ms;
      }
    }
  }

  const thresholdDays =
    inactiveDaysThreshold !== null &&
    inactiveDaysThreshold !== undefined &&
    inactiveDaysThreshold !== ''
      ? Number(inactiveDaysThreshold)
      : null;

  if (
    dispatchCount > 0 &&
    thresholdDays !== null &&
    !Number.isNaN(thresholdDays) &&
    thresholdDays > 0 &&
    lastDispatchMs !== null
  ) {
    const diffDays = Math.floor(
      (referenceDate.getTime() - lastDispatchMs) / (1000 * 60 * 60 * 24)
    );
    if (diffDays > thresholdDays) {
      return 'Inactive Customer';
    }
  }

  if (dispatchCount >= 2) return 'Repeat Buyer';
  if (dispatchCount === 1) return 'First-Time Buyer';

  const hasTrial = (opportunities || []).some((o) =>
    ['Trial Proposed', 'Trial Started'].includes(o.status)
  );
  if (hasTrial) return 'Trial Customer';

  return 'New Farmer';
}

export function computeFarmerKPIs({
  profiles = [],
  visits = [],
  followUps = [],
  requirements = [],
  dispatches = [],
  todayYmd = toIstDateYmd(new Date().toISOString()),
} = {}) {
  const monthPrefix = String(todayYmd).slice(0, 7);
  const farmerIds = new Set((profiles || []).map((p) => p.party_id).filter(Boolean));

  let completedSurveys = 0;
  let incompleteSurveys = 0;
  let newFarmersThisMonth = 0;

  for (const p of profiles || []) {
    if (p.survey_status === SURVEY_STATUS.COMPLETED) completedSurveys += 1;
    else incompleteSurveys += 1;
    if (toYmd(p.created_at).startsWith(monthPrefix)) {
      newFarmersThisMonth += 1;
    }
  }

  const visitedThisMonthSet = new Set();
  for (const v of visits || []) {
    if (farmerIds.has(v.party_id) && toYmd(v.started_at || v.created_at).startsWith(monthPrefix)) {
      visitedThisMonthSet.add(v.party_id);
    }
  }

  const upcomingFollowUpFarmers = new Set();
  const overdueFollowUpFarmers = new Set();
  for (const f of followUps || []) {
    if (!farmerIds.has(f.party_id)) continue;
    const cat = deriveFollowUpCategory(f, todayYmd);
    if (cat === 'Overdue') overdueFollowUpFarmers.add(f.party_id);
    else if (cat === 'Due Today' || cat === 'Pending') upcomingFollowUpFarmers.add(f.party_id);
  }

  const orderedFarmerSet = new Set();
  for (const r of requirements || []) {
    if (!farmerIds.has(r.party_id)) continue;
    if (String(r.status || '').toLowerCase() === 'cancelled') continue;
    if (String(r.order_status || '').toLowerCase() === 'cancelled') continue;
    orderedFarmerSet.add(r.party_id);
  }

  // Dispatched sales strictly from requirement_dispatches (never booked requirements)
  let totalDispatchedSalesQty = 0;
  let totalDispatchedSalesCount = 0;
  const reqToParty = new Map((requirements || []).map((r) => [r.id, r.party_id]));
  for (const d of dispatches || []) {
    const partyId = d.party_id || reqToParty.get(d.requirement_id);
    if (!farmerIds.has(partyId)) continue;
    totalDispatchedSalesCount += 1;
    totalDispatchedSalesQty += Number(d.dispatched_qty ?? d.quantity) || 0;
  }

  const totalRegisteredFarmers = profiles.length;
  return {
    totalRegisteredFarmers,
    completedSurveys,
    incompleteSurveys,
    newFarmersThisMonth,
    visitedThisMonth: visitedThisMonthSet.size,
    upcomingFollowUps: upcomingFollowUpFarmers.size,
    overdueFollowUps: overdueFollowUpFarmers.size,
    farmersWithOrders: orderedFarmerSet.size,
    farmersWithoutOrders: Math.max(0, totalRegisteredFarmers - orderedFarmerSet.size),
    totalDispatchedSalesCount,
    totalDispatchedSalesQty: Math.round(totalDispatchedSalesQty * 100) / 100,
  };
}

export function computeFarmerSalesFunnel({
  profiles = [],
  visits = [],
  requirements = [],
  opportunities = [],
  dispatches = [],
} = {}) {
  const registered = new Set((profiles || []).map((p) => p.party_id).filter(Boolean));

  const firstVisit = new Set();
  for (const p of profiles || []) {
    if (p.survey_status === SURVEY_STATUS.COMPLETED) firstVisit.add(p.party_id);
  }
  for (const v of visits || []) {
    if (registered.has(v.party_id) && v.status === 'Completed') firstVisit.add(v.party_id);
  }

  const reqIdentified = new Set();
  for (const p of profiles || []) {
    if ((Number(p.expected_monthly_qty ?? p.expected_monthly_requirement_kg) || 0) > 0) reqIdentified.add(p.party_id);
  }
  for (const o of opportunities || []) {
    if (registered.has(o.party_id)) reqIdentified.add(o.party_id);
  }
  for (const r of requirements || []) {
    if (registered.has(r.party_id) && String(r.status || '').toLowerCase() !== 'cancelled') {
      reqIdentified.add(r.party_id);
    }
  }

  const productDiscussed = new Set();
  for (const p of profiles || []) {
    if (Array.isArray(p.products_discussed) && p.products_discussed.length > 0) {
      productDiscussed.add(p.party_id);
    }
  }
  for (const o of opportunities || []) {
    if (
      registered.has(o.party_id) &&
      ['Discussion Started', 'Product Explained', 'Trial Proposed', 'Trial Started', 'Follow-up Required', 'Converted'].includes(o.status)
    ) {
      productDiscussed.add(o.party_id);
    }
  }

  const trialProposed = new Set();
  for (const o of opportunities || []) {
    if (
      registered.has(o.party_id) &&
      ['Trial Proposed', 'Trial Started', 'Converted'].includes(o.status)
    ) {
      trialProposed.add(o.party_id);
    }
  }

  const orderBooked = new Set();
  const reqToParty = new Map();
  for (const r of requirements || []) {
    reqToParty.set(r.id, r.party_id);
    if (
      registered.has(r.party_id) &&
      String(r.status || '').toLowerCase() !== 'cancelled' &&
      String(r.order_status || '').toLowerCase() !== 'cancelled'
    ) {
      orderBooked.add(r.party_id);
    }
  }

  const dispatchOrdersByParty = new Map();
  const goodsDispatched = new Set();
  for (const d of dispatches || []) {
    const partyId = d.party_id || reqToParty.get(d.requirement_id);
    if (!registered.has(partyId)) continue;
    goodsDispatched.add(partyId);
    if (!dispatchOrdersByParty.has(partyId)) dispatchOrdersByParty.set(partyId, new Set());
    dispatchOrdersByParty.get(partyId).add(d.requirement_id || d.id);
  }

  const repeatPurchase = new Set();
  for (const [partyId, orderSet] of dispatchOrdersByParty.entries()) {
    if (orderSet.size >= 2) repeatPurchase.add(partyId);
  }

  const counts = [
    registered.size,
    firstVisit.size,
    reqIdentified.size,
    productDiscussed.size,
    trialProposed.size,
    orderBooked.size,
    goodsDispatched.size,
    repeatPurchase.size,
  ];

  return FUNNEL_STAGES.map((stage, idx) => {
    const count = counts[idx];
    const prev = idx === 0 ? count : counts[idx - 1];
    const conversionPct =
      idx === 0 ? (count > 0 ? 100 : 0) : prev > 0 ? Math.round((count / prev) * 1000) / 10 : 0;
    return { stage, count, conversionPct };
  });
}

export function classifyFollowUpPriority({
  profile = {},
  opportunities = [],
  priorityConfig = null,
} = {}) {
  const highOnHot = priorityConfig?.highOnHot ?? true;
  const highStatuses = priorityConfig?.highOpportunityStatuses || ['Trial Started', 'Follow-up Required'];
  const mediumStatuses = priorityConfig?.mediumOpportunityStatuses || ['Discussion Started', 'Product Explained', 'Trial Proposed'];

  const openOpps = (opportunities || []).filter(
    (o) => !['Converted', 'Lost'].includes(o.status)
  );

  if (
    (highOnHot && profile?.interest_level === 'Hot') ||
    openOpps.some((o) => highStatuses.includes(o.status))
  ) {
    return 'High';
  }
  if (
    profile?.interest_level === 'Warm' ||
    openOpps.some((o) => mediumStatuses.includes(o.status))
  ) {
    return 'Medium';
  }
  return 'Normal';
}

export function computeSalespersonPerformance({
  staffList = [],
  profiles = [],
  visits = [],
  followUps = [],
  opportunities = [],
  requirements = [],
  dispatches = [],
  filters = {},
} = {}) {
  const { startYmd = '', endYmd = '', salespersonId = 'ALL', territory = '', village = '' } = filters;
  const inRange = (dt) => {
    const ymd = toYmd(dt);
    if (!ymd) return !startYmd && !endYmd;
    if (startYmd && ymd < startYmd) return false;
    if (endYmd && ymd > endYmd) return false;
    return true;
  };

  const terrNeedle = String(territory || '').trim().toLowerCase();
  const villNeedle = String(village || '').trim().toLowerCase();

  const matchingProfiles = (profiles || []).filter((p) => {
    if (villNeedle && !String(p.village || '').toLowerCase().includes(villNeedle)) return false;
    if (terrNeedle) {
      const loc = `${p.village || ''} ${p.tehsil || ''} ${p.district || ''}`.toLowerCase();
      if (!loc.includes(terrNeedle)) return false;
    }
    return true;
  });
  const matchingPartyIds = new Set(matchingProfiles.map((p) => p.party_id));
  const partyOwnerMap = new Map(
    matchingProfiles.map((p) => [p.party_id, p.submitted_by || p.crm_parties?.assigned_owner_id || null])
  );

  const statsMap = new Map();
  const ensure = (id, name) => {
    const key = id || 'UNASSIGNED';
    if (!statsMap.has(key)) {
      statsMap.set(key, {
        salespersonId: key,
        salespersonName: name || (key === 'UNASSIGNED' ? 'Unassigned' : key.slice(0, 8)),
        farmersRegistered: 0,
        firstVisitsCompleted: 0,
        totalFarmerVisits: 0,
        followUpsCompleted: 0,
        opportunitiesCreated: 0,
        trialsProposed: 0,
        ordersBooked: 0,
        actualOrdersDispatched: 0,
        repeatFarmerOrders: 0,
        _dispatchedFarmers: new Map(),
      });
    }
    return statsMap.get(key);
  };

  for (const s of staffList || []) {
    if (salespersonId !== 'ALL' && s.id !== salespersonId) continue;
    ensure(s.id, s.display_name || s.email);
  }

  for (const p of matchingProfiles) {
    const owner = p.submitted_by || p.crm_parties?.assigned_owner_id || 'UNASSIGNED';
    if (salespersonId !== 'ALL' && owner !== salespersonId) continue;
    const rec = ensure(owner);
    if (inRange(p.created_at)) rec.farmersRegistered += 1;
    if (p.survey_status === SURVEY_STATUS.COMPLETED && inRange(p.updated_at || p.created_at)) {
      rec.firstVisitsCompleted += 1;
    }
  }

  for (const v of visits || []) {
    if (!matchingPartyIds.has(v.party_id)) continue;
    const owner = v.staff_id || partyOwnerMap.get(v.party_id) || 'UNASSIGNED';
    if (salespersonId !== 'ALL' && owner !== salespersonId) continue;
    if (inRange(v.started_at || v.created_at)) {
      ensure(owner).totalFarmerVisits += 1;
    }
  }

  for (const f of followUps || []) {
    if (!matchingPartyIds.has(f.party_id)) continue;
    const owner = f.owner_id || partyOwnerMap.get(f.party_id) || 'UNASSIGNED';
    if (salespersonId !== 'ALL' && owner !== salespersonId) continue;
    if (f.status === 'Completed' && inRange(f.completed_at || f.due_at)) {
      ensure(owner).followUpsCompleted += 1;
    }
  }

  for (const o of opportunities || []) {
    if (!matchingPartyIds.has(o.party_id)) continue;
    const owner = o.assigned_salesperson_id || o.created_by || partyOwnerMap.get(o.party_id) || 'UNASSIGNED';
    if (salespersonId !== 'ALL' && owner !== salespersonId) continue;
    if (inRange(o.created_at)) {
      const rec = ensure(owner);
      rec.opportunitiesCreated += 1;
      if (['Trial Proposed', 'Trial Started'].includes(o.status)) {
        rec.trialsProposed += 1;
      }
    }
  }

  const reqMap = new Map();
  for (const r of requirements || []) {
    reqMap.set(r.id, r);
    if (!matchingPartyIds.has(r.party_id)) continue;
    if (String(r.status || '').toLowerCase() === 'cancelled') continue;
    const owner = partyOwnerMap.get(r.party_id) || 'UNASSIGNED';
    if (salespersonId !== 'ALL' && owner !== salespersonId) continue;
    if (inRange(r.created_at)) {
      ensure(owner).ordersBooked += 1;
    }
  }

  for (const d of dispatches || []) {
    const req = reqMap.get(d.requirement_id);
    const partyId = d.party_id || req?.party_id;
    if (!matchingPartyIds.has(partyId)) continue;
    const owner = partyOwnerMap.get(partyId) || 'UNASSIGNED';
    if (salespersonId !== 'ALL' && owner !== salespersonId) continue;
    if (inRange(d.dispatch_date || d.created_at)) {
      const rec = ensure(owner);
      rec.actualOrdersDispatched += 1;
      const count = (rec._dispatchedFarmers.get(partyId) || 0) + 1;
      rec._dispatchedFarmers.set(partyId, count);
    }
  }

  return [...statsMap.values()].map(({ _dispatchedFarmers, ...row }) => {
    let repeatFarmerOrders = 0;
    for (const c of _dispatchedFarmers.values()) {
      if (c >= 2) repeatFarmerOrders += 1;
    }
    return { ...row, repeatFarmerOrders };
  });
}

export function computeFarmerRetention({
  profiles = [],
  requirements = [],
  dispatches = [],
  referenceDate = new Date(),
} = {}) {
  const reqByParty = new Map();
  const reqToParty = new Map();
  for (const r of requirements || []) {
    reqToParty.set(r.id, r.party_id);
    if (!reqByParty.has(r.party_id)) reqByParty.set(r.party_id, []);
    reqByParty.get(r.party_id).push(r);
  }

  const dispByParty = new Map();
  for (const d of dispatches || []) {
    const partyId = d.party_id || reqToParty.get(d.requirement_id);
    if (!partyId) continue;
    if (!dispByParty.has(partyId)) dispByParty.set(partyId, []);
    dispByParty.get(partyId).push(d);
  }

  return (profiles || []).map((p) => {
    const partyReqs = (reqByParty.get(p.party_id) || []).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
    const partyDisps = (dispByParty.get(p.party_id) || []).sort(
      (a, b) =>
        new Date(b.dispatch_date || b.created_at).getTime() -
        new Date(a.dispatch_date || a.created_at).getTime()
    );

    const lastOrder = partyReqs[0] || null;
    const lastDisp = partyDisps[0] || null;
    const distinctOrders = new Set(partyDisps.map((d) => d.requirement_id || d.id)).size;
    const lastDispDate = lastDisp ? lastDisp.dispatch_date || lastDisp.created_at : null;
    const daysSinceLastPurchase = lastDispDate
      ? Math.max(
          0,
          Math.floor(
            (referenceDate.getTime() - new Date(lastDispDate).getTime()) / (1000 * 60 * 60 * 24)
          )
        )
      : null;

    let purchasePattern = 'No Purchase';
    if (distinctOrders >= 2) purchasePattern = 'Repeat Buyer';
    else if (distinctOrders === 1) purchasePattern = 'Single Purchase';

    return {
      partyId: p.party_id,
      farmerName: p.crm_parties?.display_name || p.crm_parties?.legal_or_core_name || p.farm_name || 'Farmer',
      village: p.village || p.crm_parties?.city || '',
      lastOrderDate: lastOrder?.created_at || null,
      lastDispatchedQty: lastDisp ? (lastDisp.dispatched_qty ?? lastDisp.quantity ?? null) : null,
      lastDispatchedDate: lastDispDate,
      totalDispatchedOrders: distinctOrders,
      purchasePattern,
      nextFollowUpDate: p.next_follow_up_date || null,
      daysSinceLastPurchase,
    };
  });
}

export async function createFarmerOpportunity(
  supabase,
  {
    partyId,
    farmerProfileId = null,
    productId = null,
    productName,
    expectedMonthlyRequirementKg = null,
    interestLevel = null,
    notes = null,
    assignedSalespersonId = null,
    nextFollowUpDate = null,
    userId = null,
  }
) {
  if (!partyId) return { saved: false, error: 'Farmer customer ID is required.' };
  if (!String(productName || '').trim()) {
    return { saved: false, error: 'Please select an approved Shubh Labh product.' };
  }
  const reqKg =
    expectedMonthlyRequirementKg !== '' &&
    expectedMonthlyRequirementKg !== null &&
    expectedMonthlyRequirementKg !== undefined
      ? Number(expectedMonthlyRequirementKg)
      : null;
  if (reqKg !== null && (Number.isNaN(reqKg) || reqKg < 0)) {
    return { saved: false, error: 'Expected monthly requirement must be non-negative.' };
  }

  const { data, error } = await supabase
    .from('crm_farmer_opportunities')
    .insert({
      party_id: partyId,
      farmer_profile_id: farmerProfileId,
      product_id: productId || null,
      product_name: String(productName).trim(),
      expected_monthly_requirement_kg: reqKg,
      status: 'Identified',
      interest_level: interestLevel || null,
      notes: notes || null,
      assigned_salesperson_id: assignedSalespersonId || userId || null,
      next_follow_up_date: nextFollowUpDate || null,
      created_by: userId || null,
    })
    .select('*')
    .single();

  if (error) {
    if (error.code === '23505') {
      return {
        saved: false,
        error: 'An active opportunity for this product already exists for this farmer.',
      };
    }
    return { saved: false, error: error.message };
  }
  return { saved: true, opportunity: data, error: null };
}

export async function updateFarmerOpportunityStatus(supabase, { id, status, lossReason = '' }) {
  if (!id) return { saved: false, error: 'Opportunity ID is required.' };
  if (!OPPORTUNITY_STATUSES.includes(status)) {
    return { saved: false, error: 'Invalid opportunity status.' };
  }
  if (status === 'Lost' && !String(lossReason || '').trim()) {
    return { saved: false, error: 'Please provide a reason when marking an opportunity Lost.' };
  }

  const { data, error } = await supabase
    .from('crm_farmer_opportunities')
    .update({
      status,
      loss_reason: status === 'Lost' ? String(lossReason).trim() : null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('*')
    .single();

  if (error) return { saved: false, error: error.message };
  return { saved: true, opportunity: data, error: null };
}

export async function fetchFarmerAnalyticsBundle(supabase, { userId = null, isAdmin = true } = {}) {
  const [profRes, oppRes, cfgRes, anaCfgRes, visitRes, fuRes, reqRes, dispRes, staffRes, prodRes] =
    await Promise.all([
      supabase
        .from('crm_farmer_profiles')
        .select(
          'id, party_id, farm_name, village, tehsil, district, total_adult_cows, total_adult_buffaloes, current_feed_brand, farmer_problems, products_discussed, expected_monthly_qty, survey_status, interest_level, next_follow_up_date, submitted_by, created_at, updated_at, crm_parties!inner(id, display_name, legal_or_core_name, mobile, city, state, assigned_owner_id)'
        )
        .order('updated_at', { ascending: false })
        .limit(500),
      supabase
        .from('crm_farmer_opportunities')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(500),
      supabase.from('crm_farmer_classification_config').select('*').order('sort_order'),
      supabase.from('crm_farmer_analytics_config').select('*'),
      supabase
        .from('crm_visits')
        .select('id, party_id, staff_id, status, started_at, created_at')
        .order('started_at', { ascending: false })
        .limit(1000),
      supabase
        .from('follow_ups')
        .select('id, party_id, owner_id, due_at, status, priority, notes, completed_at')
        .neq('status', 'Cancelled')
        .order('due_at', { ascending: true })
        .limit(1000),
      supabase
        .from('requirements')
        .select('id, party_id, status, quantity, created_at')
        .order('created_at', { ascending: false })
        .limit(1000),
      supabase
        .from('requirement_dispatches')
        .select('id, requirement_id, dispatch_date, quantity, unit, created_at')
        .order('dispatch_date', { ascending: false })
        .limit(1000),
      supabase
        .from('app_users')
        .select('id, display_name, email')
        .eq('is_active', true)
        .order('display_name'),
      supabase
        .from('products')
        .select('id, name, category')
        .eq('active', true)
        .order('name')
        .limit(200),
    ]);

  const missingDependencies = [];
  if (profRes.error && isMissingTableError(profRes.error)) missingDependencies.push('crm_farmer_profiles');
  if (oppRes.error && isMissingTableError(oppRes.error)) missingDependencies.push('crm_farmer_opportunities');
  if (cfgRes.error && isMissingTableError(cfgRes.error)) missingDependencies.push('crm_farmer_classification_config');
  if (anaCfgRes.error && isMissingTableError(anaCfgRes.error)) missingDependencies.push('crm_farmer_analytics_config');

  const queryErrors = [
    profRes.error && !isMissingTableError(profRes.error) ? `crm_farmer_profiles: ${profRes.error.message}` : null,
    oppRes.error && !isMissingTableError(oppRes.error) ? `crm_farmer_opportunities: ${oppRes.error.message}` : null,
    cfgRes.error && !isMissingTableError(cfgRes.error) ? `crm_farmer_classification_config: ${cfgRes.error.message}` : null,
    anaCfgRes.error && !isMissingTableError(anaCfgRes.error) ? `crm_farmer_analytics_config: ${anaCfgRes.error.message}` : null,
  ].filter(Boolean);

  const notProvisioned = missingDependencies.length > 0;
  let dbStatus = 'ready';
  if (notProvisioned) dbStatus = 'partial';
  else if (queryErrors.length > 0) dbStatus = 'error';

  let profiles = profRes.data || [];
  let opportunities = oppRes.error ? [] : oppRes.data || [];
  if (!isAdmin && userId) {
    profiles = profiles.filter(
      (p) => p.submitted_by === userId || p.crm_parties?.assigned_owner_id === userId
    );
    const allowedParties = new Set(profiles.map((p) => p.party_id));
    opportunities = opportunities.filter(
      (o) =>
        o.assigned_salesperson_id === userId ||
        o.created_by === userId ||
        allowedParties.has(o.party_id)
    );
  }
  const classificationConfig = cfgRes.error ? [] : cfgRes.data || [];
  const analyticsConfigMap = {};
  for (const row of anaCfgRes.data || []) {
    analyticsConfigMap[row.config_key] = row.config_value;
  }

  return {
    notProvisioned,
    dbStatus,
    missingDependencies,
    queryErrors,
    profiles,
    opportunities,
    classificationConfig,
    analyticsConfig: analyticsConfigMap,
    visits: visitRes.data || [],
    followUps: fuRes.data || [],
    requirements: reqRes.data || [],
    dispatches: dispRes.data || [],
    staffList: staffRes.data || [],
    products: prodRes.data || [],
    classifyFarmerTier: (p) => classifyFarmerByCriteria(p, classificationConfig).tier,
  };
}
