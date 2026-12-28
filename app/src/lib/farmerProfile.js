/**
 * FA-FARMER-FIRST-VISIT-SURVEY-01 & FA-FARMER-CRM-PROFILE-01 (CRM Web Portal)
 * Helpers & read/write service for Farmer Profile, Configurable Classification,
 * Visit History (paginated), Follow-up Integration, Optimistic Concurrency Editing,
 * and Server-Side Paginated Farmer Directory Search.
 */
import { deriveFollowUpCategory, toIstDateYmd } from './communicationHub.js';

export const SURVEY_STATUS = {
  NOT_STARTED: 'Not Started',
  IN_PROGRESS: 'In Progress',
  COMPLETED: 'Completed',
};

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

export function classifyFarmerByCriteria(profile = {}, criteriaConfig = []) {
  if (!Array.isArray(criteriaConfig) || criteriaConfig.length === 0) {
    return { tier: null, reason: 'Classification criteria not configured' };
  }
  const totalAdults =
    (Number(profile?.total_adult_cows) || 0) +
    (Number(profile?.total_adult_buffaloes) || 0);
  const sorted = [...criteriaConfig].sort(
    (a, b) => (Number(b.min_adult_animals) || 0) - (Number(a.min_adult_animals) || 0)
  );
  for (const rule of sorted) {
    const min = Number(rule.min_adult_animals) || 0;
    const max =
      rule.max_adult_animals !== null &&
      rule.max_adult_animals !== undefined &&
      rule.max_adult_animals !== ''
        ? Number(rule.max_adult_animals)
        : Infinity;
    if (totalAdults >= min && totalAdults <= max) {
      return { tier: rule.tier_name, totalAdults };
    }
  }
  return { tier: null, reason: 'No matching rule', totalAdults };
}

export function validateFarmerProfileUpdate(data = {}) {
  const errors = [];
  const toNum = (val) =>
    val !== '' && val !== null && val !== undefined ? Number(val) : null;

  const cows = toNum(data.total_adult_cows);
  const buffaloes = toNum(data.total_adult_buffaloes);
  const mCows = toNum(data.milking_cows);
  const mBuff = toNum(data.milking_buffaloes);
  const dry = toNum(data.dry_animals);
  const pregnant = toNum(data.pregnant_animals);
  const calves = toNum(data.calves_heifers);
  const cowMilk = toNum(data.daily_cow_milk_litres);
  const buffMilk = toNum(data.daily_buffalo_milk_litres);
  const cowFat = toNum(data.cow_milk_fat_pct);
  const buffFat = toNum(data.buffalo_milk_fat_pct);
  const feedQty = toNum(data.daily_concentrate_kg ?? data.daily_concentrate_qty_kg);
  const feedExp = toNum(data.monthly_feed_expenditure);
  const reqKg = toNum(data.expected_monthly_qty ?? data.expected_monthly_requirement_kg);

  const nonNegChecks = [
    ['Total adult cows', cows],
    ['Total adult buffaloes', buffaloes],
    ['Milking cows', mCows],
    ['Milking buffaloes', mBuff],
    ['Dry animals', dry],
    ['Pregnant animals', pregnant],
    ['Calves & heifers', calves],
    ['Daily cow milk (L)', cowMilk],
    ['Daily buffalo milk (L)', buffMilk],
    ['Cow milk fat %', cowFat],
    ['Buffalo milk fat %', buffFat],
    ['Daily concentrate qty (kg)', feedQty],
    ['Monthly feed expenditure', feedExp],
    ['Expected monthly requirement (kg)', reqKg],
  ];

  for (const [label, v] of nonNegChecks) {
    if (v !== null && (Number.isNaN(v) || v < 0)) {
      errors.push(`${label} must be a non-negative number.`);
    }
  }
  if (cowFat !== null && cowFat > 100) errors.push('Cow milk fat % cannot exceed 100.');
  if (buffFat !== null && buffFat > 100) errors.push('Buffalo milk fat % cannot exceed 100.');
  if (cows !== null && mCows !== null && mCows > cows) {
    errors.push('Milking cows cannot exceed total adult cows.');
  }
  if (buffaloes !== null && mBuff !== null && mBuff > buffaloes) {
    errors.push('Milking buffaloes cannot exceed total adult buffaloes.');
  }
  return { isValid: errors.length === 0, errors };
}

export async function fetchCustomerFarmerData(supabase, customerId) {
  if (!customerId) {
    return {
      profile: null,
      party: null,
      salesperson: null,
      history: [],
      visits: [],
      classificationConfig: [],
      products: [],
      notProvisioned: false,
    };
  }

  const [profRes, histRes, visitsRes, cfgRes, partyRes, prodRes] = await Promise.all([
    supabase.from('crm_farmer_profiles').select('*').eq('party_id', customerId).maybeSingle(),
    supabase
      .from('crm_farmer_profile_history')
      .select('*')
      .eq('party_id', customerId)
      .order('changed_at', { ascending: false })
      .limit(25),
    supabase
      .from('crm_visits')
      .select('id, staff_id, status, started_at, ended_at, duration_seconds, latitude, longitude, outcomes, notes')
      .eq('party_id', customerId)
      .order('started_at', { ascending: false })
      .limit(10),
    supabase.from('crm_farmer_classification_config').select('*').order('sort_order'),
    supabase
      .from('crm_parties')
      .select('id, display_name, legal_or_core_name, mobile, city, state, assigned_owner_id, latitude, longitude')
      .eq('id', customerId)
      .maybeSingle(),
    supabase.from('products').select('id, name, category').eq('active', true).order('name').limit(200),
  ]);

  const notProvisioned = Boolean(
    profRes.error && isMissingTableError(profRes.error)
  );

  let salesperson = null;
  const ownerId = partyRes.data?.assigned_owner_id || profRes.data?.submitted_by;
  if (ownerId) {
    const { data: userRow } = await supabase
      .from('app_users')
      .select('id, display_name, email')
      .eq('id', ownerId)
      .maybeSingle();
    salesperson = userRow || null;
  }

  return {
    profile: profRes.data || null,
    party: partyRes.data || null,
    salesperson,
    history: histRes.data || [],
    visits: visitsRes.data || [],
    classificationConfig: cfgRes.data || [],
    products: prodRes.data || [],
    notProvisioned,
    error: !notProvisioned && profRes.error ? profRes.error.message : null,
  };
}

export async function fetchFarmerVisitsPage(
  supabase,
  customerId,
  { page = 1, pageSize = 10 } = {}
) {
  if (!customerId) return { rows: [], totalCount: 0, page: 1, pageSize };
  const safePage = Math.max(1, Number(page) || 1);
  const safeSize = Math.min(50, Math.max(1, Number(pageSize) || 10));
  const from = (safePage - 1) * safeSize;
  const to = from + safeSize - 1;

  const { data: visits, count, error } = await supabase
    .from('crm_visits')
    .select(
      'id, party_id, staff_id, status, started_at, ended_at, duration_seconds, latitude, longitude, outcomes, notes, created_at',
      { count: 'exact' }
    )
    .eq('party_id', customerId)
    .order('started_at', { ascending: false })
    .range(from, to);

  if (error) {
    return { rows: [], totalCount: 0, page: safePage, pageSize: safeSize, error: error.message };
  }

  const visitRows = visits || [];
  const staffIds = [...new Set(visitRows.map((v) => v.staff_id).filter(Boolean))];
  const reqIds = [
    ...new Set(
      visitRows
        .map((v) => v.outcomes?.requirement_id || v.outcomes?.order_id)
        .filter(Boolean)
    ),
  ];

  const [staffRes, reqRes, dispRes] = await Promise.all([
    staffIds.length > 0
      ? supabase.from('app_users').select('id, display_name, email').in('id', staffIds)
      : Promise.resolve({ data: [] }),
    reqIds.length > 0
      ? supabase
          .from('requirements')
          .select('id, party_id, status, quantity, created_at')
          .in('id', reqIds)
      : Promise.resolve({ data: [] }),
    reqIds.length > 0
      ? supabase
          .from('requirement_dispatches')
          .select('id, requirement_id, dispatch_date, quantity, unit, transporter_name, status')
          .in('requirement_id', reqIds)
      : Promise.resolve({ data: [] }),
  ]);

  const staffMap = new Map((staffRes.data || []).map((u) => [u.id, u]));
  const reqMap = new Map((reqRes.data || []).map((r) => [r.id, r]));
  const dispMap = new Map();
  for (const d of dispRes.data || []) {
    if (!dispMap.has(d.requirement_id)) dispMap.set(d.requirement_id, []);
    dispMap.get(d.requirement_id).push(d);
  }

  const enriched = visitRows.map((v) => {
    const reqId = v.outcomes?.requirement_id || v.outcomes?.order_id || null;
    const req = reqId ? reqMap.get(reqId) || null : null;
    const dispatches = reqId ? dispMap.get(reqId) || [] : [];
    const staff = v.staff_id ? staffMap.get(v.staff_id) || null : null;
    return {
      ...v,
      salespersonName: staff?.display_name || staff?.email || 'Field Staff',
      linkedRequirement: req,
      linkedDispatches: dispatches,
    };
  });

  return {
    rows: enriched,
    totalCount: count ?? enriched.length,
    page: safePage,
    pageSize: safeSize,
    error: null,
  };
}

export async function fetchFarmerFollowUps(
  supabase,
  {
    customerId = null,
    category = 'ALL',
    salespersonId = 'ALL',
    territory = '',
    todayYmd = null,
  } = {}
) {
  let query = supabase
    .from('follow_ups')
    .select(
      'id, party_id, owner_id, due_at, status, priority, notes, completed_at, follow_up_type, crm_parties!inner(id, display_name, legal_or_core_name, mobile, city, state)'
    )
    .neq('status', 'Cancelled')
    .order('due_at', { ascending: true })
    .limit(100);

  if (customerId) query = query.eq('party_id', customerId);
  if (salespersonId && salespersonId !== 'ALL') query = query.eq('owner_id', salespersonId);

  const { data, error } = await query;
  if (error) return { rows: [], error: error.message };

  const effectiveToday = todayYmd || toIstDateYmd(new Date().toISOString());
  const territoryNeedle = String(territory || '').trim().toLowerCase();

  const rows = (data || [])
    .map((item) => ({
      ...item,
      category: deriveFollowUpCategory(item, effectiveToday),
      partyName: item.crm_parties?.display_name || item.crm_parties?.legal_or_core_name || 'Farmer',
      partyMobile: item.crm_parties?.mobile || '',
      partyTerritory: [item.crm_parties?.city, item.crm_parties?.state].filter(Boolean).join(', '),
    }))
    .filter((item) => {
      if (category && category !== 'ALL') {
        if (category === 'Completed' && item.category !== 'Completed') return false;
        if (category === 'Today' && item.category !== 'Due Today') return false;
        if (category === 'Overdue' && item.category !== 'Overdue') return false;
        if (category === 'Upcoming' && item.category !== 'Pending') return false;
      }
      if (territoryNeedle) {
        if (!item.partyTerritory.toLowerCase().includes(territoryNeedle)) return false;
      }
      return true;
    });

  return { rows, error: null };
}

export async function saveFarmerProfileWithConcurrency(
  supabase,
  { customerId, form, expectedUpdatedAt = null, userId = null }
) {
  const validation = validateFarmerProfileUpdate(form);
  if (!validation.isValid) {
    return { saved: false, conflict: false, error: validation.errors.join(' ') };
  }

  const cleanNum = (v) =>
    v === '' || v === null || v === undefined ? null : Number(v);

  const payload = {
    party_id: customerId,
    farm_name: form.farm_name || null,
    village: form.village || null,
    tehsil: form.tehsil || null,
    district: form.district || null,
    total_adult_cows: cleanNum(form.total_adult_cows),
    total_adult_buffaloes: cleanNum(form.total_adult_buffaloes),
    milking_cows: cleanNum(form.milking_cows),
    milking_buffaloes: cleanNum(form.milking_buffaloes),
    dry_animals: cleanNum(form.dry_animals),
    pregnant_animals: cleanNum(form.pregnant_animals),
    calves_heifers: cleanNum(form.calves_heifers),
    daily_cow_milk_litres: cleanNum(form.daily_cow_milk_litres),
    daily_buffalo_milk_litres: cleanNum(form.daily_buffalo_milk_litres),
    cow_milk_fat_pct: cleanNum(form.cow_milk_fat_pct),
    buffalo_milk_fat_pct: cleanNum(form.buffalo_milk_fat_pct),
    fat_measurement_date: form.fat_measurement_date || null,
    fat_measurement_source: form.fat_measurement_source || null,
    milk_selling_channel: form.milk_selling_channel || null,
    current_feed_brand: form.current_feed_brand || null,
    daily_concentrate_kg: cleanNum(form.daily_concentrate_kg ?? form.daily_concentrate_qty_kg),
    green_fodder_availability: form.green_fodder_availability || null,
    dry_fodder_availability: form.dry_fodder_availability || null,
    mineral_mixture_usage: form.mineral_mixture_usage || null,
    bypass_fat_usage: form.bypass_fat_usage || null,
    bypass_protein_usage: form.bypass_protein_usage || null,
    monthly_feed_expenditure: cleanNum(form.monthly_feed_expenditure),
    farmer_problems: Array.isArray(form.farmer_problems) ? form.farmer_problems : [],
    problems_notes: form.problems_notes ?? form.problem_notes ?? null,
    products_discussed: Array.isArray(form.products_discussed) ? form.products_discussed : [],
    expected_monthly_qty: cleanNum(form.expected_monthly_qty ?? form.expected_monthly_requirement_kg),
    decision_maker: form.decision_maker || null,
    interest_level: form.interest_level || null,
    next_follow_up_date: form.next_follow_up_date || null,
    salesman_remarks: form.salesman_remarks || null,
    updated_at: new Date().toISOString(),
  };

  if (expectedUpdatedAt) {
    const { data, error } = await supabase
      .from('crm_farmer_profiles')
      .update(payload)
      .eq('party_id', customerId)
      .eq('updated_at', expectedUpdatedAt)
      .select('*')
      .maybeSingle();

    if (error) return { saved: false, conflict: false, error: error.message };
    if (!data) {
      return {
        saved: false,
        conflict: true,
        error:
          'Conflict detected: This farmer profile was updated elsewhere (or via mobile sync). Please reload the latest data before saving.',
      };
    }
    return { saved: true, conflict: false, profile: data, error: null };
  }

  const insertPayload = {
    ...payload,
    survey_status: form.survey_status || SURVEY_STATUS.IN_PROGRESS,
    submitted_by: userId || null,
  };
  const { data, error } = await supabase
    .from('crm_farmer_profiles')
    .insert(insertPayload)
    .select('*')
    .single();

  if (error) return { saved: false, conflict: false, error: error.message };
  return { saved: true, conflict: false, profile: data, error: null };
}

export async function saveClassificationConfig(supabase, rules = []) {
  for (const rule of rules) {
    const min = Number(rule.min_adult_animals);
    const max =
      rule.max_adult_animals === '' ||
      rule.max_adult_animals === null ||
      rule.max_adult_animals === undefined
        ? null
        : Number(rule.max_adult_animals);
    if (Number.isNaN(min) || min < 0) {
      return { saved: false, error: `Invalid min animals for ${rule.tier_name}.` };
    }
    if (max !== null && (Number.isNaN(max) || max < min)) {
      return { saved: false, error: `Max animals must be >= min for ${rule.tier_name}.` };
    }
  }

  for (const rule of rules) {
    const { error } = await supabase
      .from('crm_farmer_classification_config')
      .update({
        min_adult_animals: Number(rule.min_adult_animals),
        max_adult_animals:
          rule.max_adult_animals === '' ||
          rule.max_adult_animals === null ||
          rule.max_adult_animals === undefined
            ? null
            : Number(rule.max_adult_animals),
        updated_at: new Date().toISOString(),
      })
      .eq('id', rule.id);
    if (error) return { saved: false, error: error.message };
  }
  return { saved: true, error: null };
}

export async function fetchFarmerDirectoryPage(
  supabase,
  filters = {},
  { page = 1, pageSize = 20 } = {}
) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeSize = Math.min(50, Math.max(1, Number(pageSize) || 20));
  const from = (safePage - 1) * safeSize;
  const to = from + safeSize - 1;

  let query = supabase
    .from('crm_farmer_profiles')
    .select(
      'id, party_id, farm_name, village, tehsil, district, total_adult_cows, total_adult_buffaloes, daily_cow_milk_litres, daily_buffalo_milk_litres, current_feed_brand, products_discussed, survey_status, interest_level, next_follow_up_date, submitted_by, updated_at, crm_parties!inner(id, display_name, legal_or_core_name, mobile, city, state, assigned_owner_id)',
      { count: 'exact' }
    )
    .order('updated_at', { ascending: false })
    .range(from, to);

  if (filters.surveyStatus && filters.surveyStatus !== 'ALL') {
    query = query.eq('survey_status', filters.surveyStatus);
  }
  if (filters.interestLevel && filters.interestLevel !== 'ALL') {
    query = query.eq('interest_level', filters.interestLevel);
  }
  if (filters.village) {
    query = query.ilike('village', `%${String(filters.village).trim()}%`);
  }
  if (filters.tehsil) {
    query = query.ilike('tehsil', `%${String(filters.tehsil).trim()}%`);
  }
  if (filters.district) {
    query = query.ilike('district', `%${String(filters.district).trim()}%`);
  }
  if (filters.feedBrand) {
    query = query.ilike('current_feed_brand', `%${String(filters.feedBrand).trim()}%`);
  }
  if (filters.salespersonId && filters.salespersonId !== 'ALL') {
    query = query.eq('submitted_by', filters.salespersonId);
  }
  if (filters.search) {
    const q = String(filters.search).trim();
    query = query.or(
      `display_name.ilike.%${q}%,legal_or_core_name.ilike.%${q}%,mobile.ilike.%${q}%`,
      { foreignTable: 'crm_parties' }
    );
  }

  const { data, count, error } = await query;
  if (error) {
    if (isMissingTableError(error)) {
      return { rows: [], totalCount: 0, page: safePage, pageSize: safeSize, notProvisioned: true, error: null };
    }
    return { rows: [], totalCount: 0, page: safePage, pageSize: safeSize, notProvisioned: false, error: error.message };
  }

  // Client-side refinement on current page for computed ranges (total animals, total milk, product interest)
  const minAnimals = filters.minAnimals !== '' && filters.minAnimals !== undefined ? Number(filters.minAnimals) : null;
  const maxAnimals = filters.maxAnimals !== '' && filters.maxAnimals !== undefined ? Number(filters.maxAnimals) : null;
  const minMilk = filters.minMilk !== '' && filters.minMilk !== undefined ? Number(filters.minMilk) : null;
  const maxMilk = filters.maxMilk !== '' && filters.maxMilk !== undefined ? Number(filters.maxMilk) : null;
  const prodNeedle = String(filters.productInterest || '').trim().toLowerCase();

  const filtered = (data || []).filter((r) => {
    const animals = (Number(r.total_adult_cows) || 0) + (Number(r.total_adult_buffaloes) || 0);
    const milk = (Number(r.daily_cow_milk_litres) || 0) + (Number(r.daily_buffalo_milk_litres) || 0);
    if (minAnimals !== null && !Number.isNaN(minAnimals) && animals < minAnimals) return false;
    if (maxAnimals !== null && !Number.isNaN(maxAnimals) && animals > maxAnimals) return false;
    if (minMilk !== null && !Number.isNaN(minMilk) && milk < minMilk) return false;
    if (maxMilk !== null && !Number.isNaN(maxMilk) && milk > maxMilk) return false;
    if (prodNeedle) {
      const prods = Array.isArray(r.products_discussed) ? r.products_discussed : [];
      const match = prods.some((p) => String(p).toLowerCase().includes(prodNeedle));
      if (!match) return false;
    }
    return true;
  });

  return {
    rows: filtered,
    totalCount: count ?? filtered.length,
    page: safePage,
    pageSize: safeSize,
    notProvisioned: false,
    error: null,
  };
}
