/**
 * SL-CRM-FARMER-SURVEY-REPORT-NAV-01
 * Server-side paginated Farmer Survey Reports, summary calculations,
 * RBAC scoping, and CSV export helpers.
 */
import { toIstDateYmd } from './communicationHub.js';
import { SURVEY_STATUS } from './farmerProfile.js';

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

function applyReportFilters(query, filters = {}, { userId = null, isAdmin = true } = {}) {
  let q = query;
  if (!isAdmin && userId) {
    q = q.eq('submitted_by', userId);
  }
  if (filters.fromDate) {
    q = q.gte('created_at', `${filters.fromDate}T00:00:00`);
  }
  if (filters.toDate) {
    q = q.lte('created_at', `${filters.toDate}T23:59:59.999`);
  }
  if (filters.salespersonId && filters.salespersonId !== 'ALL') {
    q = q.eq('submitted_by', filters.salespersonId);
  }
  if (filters.village) {
    q = q.ilike('village', `%${String(filters.village).trim()}%`);
  }
  if (filters.tehsil) {
    q = q.ilike('tehsil', `%${String(filters.tehsil).trim()}%`);
  }
  if (filters.district) {
    q = q.ilike('district', `%${String(filters.district).trim()}%`);
  }
  if (filters.surveyStatus && filters.surveyStatus !== 'ALL') {
    q = q.eq('survey_status', filters.surveyStatus);
  }
  if (filters.interestLevel && filters.interestLevel !== 'ALL') {
    q = q.eq('interest_level', filters.interestLevel);
  }
  return q;
}

export function computeSurveyReportSummary(
  rows = [],
  totalMatchingCount = null,
  todayYmd = toIstDateYmd(new Date().toISOString())
) {
  const monthPrefix = String(todayYmd).slice(0, 7);
  let completedSurveys = 0;
  let incompleteSurveys = 0;
  let newFarmersThisMonth = 0;
  let totalCows = 0;
  let totalBuffaloes = 0;
  let totalDailyMilkLitres = 0;

  for (const r of rows || []) {
    if (r.survey_status === SURVEY_STATUS.COMPLETED) completedSurveys += 1;
    else incompleteSurveys += 1;

    const createdYmd = toIstDateYmd(r.created_at) || String(r.created_at || '').slice(0, 10);
    if (createdYmd.startsWith(monthPrefix)) newFarmersThisMonth += 1;

    totalCows += Number(r.total_adult_cows) || 0;
    totalBuffaloes += Number(r.total_adult_buffaloes) || 0;
    totalDailyMilkLitres +=
      (Number(r.daily_cow_milk_litres) || 0) + (Number(r.daily_buffalo_milk_litres) || 0);
  }

  return {
    totalFarmersSurveyed: totalMatchingCount ?? (rows || []).length,
    completedSurveys,
    incompleteSurveys,
    newFarmersThisMonth,
    totalCows,
    totalBuffaloes,
    totalDailyMilkLitres: Math.round(totalDailyMilkLitres * 100) / 100,
  };
}

export async function fetchFarmerSurveyReport(
  supabase,
  filters = {},
  { page = 1, pageSize = 20, userId = null, isAdmin = true } = {}
) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeSize = Math.min(50, Math.max(1, Number(pageSize) || 20));
  const from = (safePage - 1) * safeSize;
  const to = from + safeSize - 1;

  const pagedQuery = applyReportFilters(
    supabase
      .from('crm_farmer_profiles')
      .select(
        'id, party_id, farm_name, village, tehsil, district, total_adult_cows, total_adult_buffaloes, milking_cows, milking_buffaloes, dry_animals, pregnant_animals, calves_heifers, daily_cow_milk_litres, daily_buffalo_milk_litres, cow_milk_fat_pct, buffalo_milk_fat_pct, fat_measurement_date, fat_measurement_source, milk_selling_channel, current_feed_brand, daily_concentrate_kg, green_fodder_availability, dry_fodder_availability, mineral_mixture_usage, bypass_fat_usage, bypass_protein_usage, monthly_feed_expenditure, farmer_problems, problems_notes, products_discussed, expected_monthly_qty, decision_maker, interest_level, next_follow_up_date, salesman_remarks, survey_status, submitted_by, created_at, updated_at, crm_parties!inner(id, display_name, legal_or_core_name, mobile, city, state, assigned_owner_id)',
        { count: 'exact' }
      ),
    filters,
    { userId, isAdmin }
  )
    .order('updated_at', { ascending: false })
    .range(from, to);

  const summaryQuery = applyReportFilters(
    supabase
      .from('crm_farmer_profiles')
      .select(
        'id, survey_status, total_adult_cows, total_adult_buffaloes, daily_cow_milk_litres, daily_buffalo_milk_litres, created_at'
      ),
    filters,
    { userId, isAdmin }
  ).limit(1000);

  const [pagedRes, summaryRes] = await Promise.all([pagedQuery, summaryQuery]);

  if (pagedRes.error) {
    if (isMissingTableError(pagedRes.error)) {
      return {
        rows: [],
        totalCount: 0,
        summary: computeSurveyReportSummary([], 0),
        page: safePage,
        pageSize: safeSize,
        notProvisioned: true,
        error: null,
      };
    }
    return {
      rows: [],
      totalCount: 0,
      summary: computeSurveyReportSummary([], 0),
      page: safePage,
      pageSize: safeSize,
      notProvisioned: false,
      error: pagedRes.error.message,
    };
  }

  const rawRows = pagedRes.data || [];
  const staffIds = [...new Set(rawRows.map((r) => r.submitted_by).filter(Boolean))];
  let staffMap = new Map();
  if (staffIds.length > 0) {
    const { data: users } = await supabase
      .from('app_users')
      .select('id, display_name, email')
      .in('id', staffIds);
    staffMap = new Map((users || []).map((u) => [u.id, u.display_name || u.email]));
  }

  const enrichedRows = rawRows.map((r) => ({
    ...r,
    farmerName: r.crm_parties?.display_name || r.crm_parties?.legal_or_core_name || r.farm_name || 'Farmer',
    mobile: r.crm_parties?.mobile || '',
    salespersonName: staffMap.get(r.submitted_by) || 'Unassigned',
    dailyMilkLitres:
      (Number(r.daily_cow_milk_litres) || 0) + (Number(r.daily_buffalo_milk_litres) || 0),
  }));

  const summary = computeSurveyReportSummary(
    summaryRes.data || rawRows,
    pagedRes.count ?? rawRows.length
  );

  return {
    rows: enrichedRows,
    totalCount: pagedRes.count ?? enrichedRows.length,
    summary,
    page: safePage,
    pageSize: safeSize,
    notProvisioned: false,
    error: null,
  };
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildFarmerSurveyCsv(rows = []) {
  const headers = [
    'Farmer Name',
    'Mobile Number',
    'Village',
    'Salesperson',
    'Total Cows',
    'Total Buffaloes',
    'Daily Milk Production (L - Farmer Reported)',
    'Current Feed Brand',
    'Farmer Problems',
    'Product Interest',
    'Survey Completion Status',
    'Survey Date',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const r of rows || []) {
    const row = [
      r.farmerName || '',
      r.mobile || '',
      r.village || '',
      r.salespersonName || '',
      r.total_adult_cows ?? '',
      r.total_adult_buffaloes ?? '',
      r.dailyMilkLitres ?? '',
      r.current_feed_brand || '',
      Array.isArray(r.farmer_problems) ? r.farmer_problems.join('; ') : '',
      r.interest_level || '',
      r.survey_status || '',
      r.updated_at ? String(r.updated_at).slice(0, 10) : '',
    ];
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return lines.join('\n');
}
