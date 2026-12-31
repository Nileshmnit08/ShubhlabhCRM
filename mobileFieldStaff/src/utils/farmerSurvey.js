/**
 * FA-FARMER-FIRST-VISIT-SURVEY-01
 * Pure validation, calculation, classification, and payload helpers for
 * the 6-screen First Visit Farmer Survey (Field Assist + CRM).
 */

export const SURVEY_STATUS = {
  NOT_STARTED: 'Not Started',
  IN_PROGRESS: 'In Progress',
  COMPLETED: 'Completed',
};

export const MILK_CHANNELS = [
  'Cooperative dairy',
  'Private dairy',
  'Direct customer',
  'Other',
  'Not Available',
];

export const FARMER_PROBLEM_OPTIONS = [
  'Low milk production',
  'Low milk fat',
  'Low SNF',
  'High feed cost',
  'Low feed intake',
  'Animal body condition concerns',
  'Transition period feeding concerns',
  'Mineral nutrition concerns',
  'No major problem',
  'Other',
];

export const INTEREST_LEVELS = ['Hot', 'Warm', 'Cold'];

export const USAGE_OPTIONS = ['Yes', 'No', 'Sometimes', "Don't Know"];
export const FODDER_OPTIONS = ['Sufficient', 'Moderate', 'Scarce', 'Not Available', "Don't Know"];
export const MEASUREMENT_SOURCES = ['Farmer Reported', 'Milk Collection Slip', 'Tested', "Don't Know"];
export const DECISION_MAKERS = ['Farmer', 'Family Member', 'Other'];

export function toggleFarmerProblemSelection(current = [], item) {
  const list = Array.isArray(current) ? current : [];
  if (item === 'No major problem') {
    return list.includes('No major problem') ? [] : ['No major problem'];
  }
  const withoutNone = list.filter((x) => x !== 'No major problem');
  return withoutNone.includes(item)
    ? withoutNone.filter((x) => x !== item)
    : [...withoutNone, item];
}

export function resolveQuickFollowUpDate(daysOffset, baseDate = new Date()) {
  const d = new Date(baseDate.getTime());
  d.setDate(d.getDate() + Number(daysOffset || 0));
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function toIntOrNull(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return NaN;
  return Math.trunc(n);
}

function toFloatOrNull(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * Validates Screen 2 dairy animal counts without summing overlapping categories.
 * Milking cows <= total adult cows; milking buffaloes <= total adult buffaloes;
 * pregnant animals <= total adult cows + total adult buffaloes.
 */
export function validateDairyCounts(data = {}) {
  const errors = [];
  const cows = toIntOrNull(data.total_adult_cows);
  const buffaloes = toIntOrNull(data.total_adult_buffaloes);
  const milkingCows = toIntOrNull(data.milking_cows);
  const milkingBuffaloes = toIntOrNull(data.milking_buffaloes);
  const dry = toIntOrNull(data.dry_animals);
  const pregnant = toIntOrNull(data.pregnant_animals);
  const calves = toIntOrNull(data.calves_heifers);

  const allFields = [
    ['Total adult cows', cows],
    ['Total adult buffaloes', buffaloes],
    ['Milking cows', milkingCows],
    ['Milking buffaloes', milkingBuffaloes],
    ['Dry animals', dry],
    ['Pregnant animals', pregnant],
    ['Calves and heifers', calves],
  ];

  for (const [label, val] of allFields) {
    if (Number.isNaN(val)) errors.push(`${label} must be a valid number.`);
    else if (val !== null && val < 0) errors.push(`${label} cannot be negative.`);
  }

  if (cows !== null && milkingCows !== null && !Number.isNaN(cows) && !Number.isNaN(milkingCows) && milkingCows > cows) {
    errors.push('Milking cows cannot exceed total adult cows.');
  }
  if (buffaloes !== null && milkingBuffaloes !== null && !Number.isNaN(buffaloes) && !Number.isNaN(milkingBuffaloes) && milkingBuffaloes > buffaloes) {
    errors.push('Milking buffaloes cannot exceed total adult buffaloes.');
  }

  const totalAdults = (cows || 0) + (buffaloes || 0);
  if ((cows !== null || buffaloes !== null) && pregnant !== null && !Number.isNaN(pregnant) && pregnant > totalAdults) {
    errors.push('Pregnant animals cannot exceed total adult cows and buffaloes.');
  }

  return { isValid: errors.length === 0, errors };
}

/**
 * Validates Screen 3 milk production & fat % (allows Don't Know / null).
 */
export function validateMilkProduction(data = {}) {
  const errors = [];
  const cowMilk = toFloatOrNull(data.daily_cow_milk_litres);
  const buffMilk = toFloatOrNull(data.daily_buffalo_milk_litres);
  const morn = toFloatOrNull(data.morning_milk_litres);
  const eve = toFloatOrNull(data.evening_milk_litres);
  const cowFat = toFloatOrNull(data.cow_milk_fat_pct);
  const buffFat = toFloatOrNull(data.buffalo_milk_fat_pct);

  for (const [label, val] of [
    ['Daily cow milk', cowMilk],
    ['Daily buffalo milk', buffMilk],
    ['Morning production', morn],
    ['Evening production', eve],
  ]) {
    if (Number.isNaN(val)) errors.push(`${label} must be a valid number.`);
    else if (val !== null && val < 0) errors.push(`${label} cannot be negative.`);
  }

  for (const [label, val] of [
    ['Cow milk fat %', cowFat],
    ['Buffalo milk fat %', buffFat],
  ]) {
    if (Number.isNaN(val)) errors.push(`${label} must be a valid percentage.`);
    else if (val !== null && (val < 0 || val > 15)) errors.push(`${label} must be between 0 and 15%.`);
  }

  return { isValid: errors.length === 0, errors };
}

/**
 * Configurable farmer classification based on management-supplied criteria.
 * Never invents arbitrary thresholds when config is absent.
 */
export function classifyFarmerByCriteria(profile = {}, criteriaConfig = []) {
  if (!Array.isArray(criteriaConfig) || criteriaConfig.length === 0) {
    return { tier: null, reason: 'Classification criteria not configured' };
  }
  const cows = Number(profile.total_adult_cows) || 0;
  const buffaloes = Number(profile.total_adult_buffaloes) || 0;
  const totalAdults = cows + buffaloes;

  const sorted = [...criteriaConfig].sort((a, b) => (b.min_adult_animals || 0) - (a.min_adult_animals || 0));
  for (const rule of sorted) {
    const min = Number(rule.min_adult_animals) || 0;
    const max = rule.max_adult_animals !== null && rule.max_adult_animals !== undefined
      ? Number(rule.max_adult_animals)
      : Infinity;
    if (totalAdults >= min && totalAdults <= max) {
      return { tier: rule.tier_name, totalAdults };
    }
  }
  return { tier: null, reason: 'No matching classification rule' };
}

/**
 * Builds an idempotent upsert payload for crm_farmer_profiles keyed by party_id.
 */
export function buildFarmerSurveyPayload({ partyId, formData = {}, staffId = null, status = SURVEY_STATUS.IN_PROGRESS, currentStep = 1 }) {
  if (!partyId) throw new Error('partyId is required for farmer survey payload.');
  const nowIso = new Date().toISOString();
  return {
    party_id: partyId,
    survey_status: status,
    current_step: currentStep,
    farmer_name: formData.farmer_name ? String(formData.farmer_name).trim() : null,
    mobile: formData.mobile ? String(formData.mobile).trim() : null,
    village: formData.village ? String(formData.village).trim() : null,
    tehsil: formData.tehsil ? String(formData.tehsil).trim() : null,
    district: formData.district ? String(formData.district).trim() : null,
    farm_name: formData.farm_name ? String(formData.farm_name).trim() : null,
    farm_latitude: formData.farm_latitude ?? null,
    farm_longitude: formData.farm_longitude ?? null,
    farm_location_accuracy: formData.farm_location_accuracy ?? null,
    total_adult_cows: toIntOrNull(formData.total_adult_cows),
    total_adult_buffaloes: toIntOrNull(formData.total_adult_buffaloes),
    milking_cows: toIntOrNull(formData.milking_cows),
    milking_buffaloes: toIntOrNull(formData.milking_buffaloes),
    dry_animals: toIntOrNull(formData.dry_animals),
    pregnant_animals: toIntOrNull(formData.pregnant_animals),
    calves_heifers: toIntOrNull(formData.calves_heifers),
    daily_cow_milk_litres: toFloatOrNull(formData.daily_cow_milk_litres),
    daily_buffalo_milk_litres: toFloatOrNull(formData.daily_buffalo_milk_litres),
    morning_milk_litres: toFloatOrNull(formData.morning_milk_litres),
    evening_milk_litres: toFloatOrNull(formData.evening_milk_litres),
    cow_milk_fat_pct: toFloatOrNull(formData.cow_milk_fat_pct),
    buffalo_milk_fat_pct: toFloatOrNull(formData.buffalo_milk_fat_pct),
    fat_measurement_date: formData.fat_measurement_date || null,
    fat_measurement_source: formData.fat_measurement_source || null,
    milk_selling_channel: formData.milk_selling_channel || null,
    current_feed_brand: formData.current_feed_brand || null,
    daily_concentrate_kg: toFloatOrNull(formData.daily_concentrate_kg),
    green_fodder_availability: formData.green_fodder_availability || null,
    dry_fodder_availability: formData.dry_fodder_availability || null,
    mineral_mixture_usage: formData.mineral_mixture_usage || null,
    bypass_fat_usage: formData.bypass_fat_usage || null,
    bypass_protein_usage: formData.bypass_protein_usage || null,
    monthly_feed_expenditure: toFloatOrNull(formData.monthly_feed_expenditure),
    farmer_problems: Array.isArray(formData.farmer_problems) ? formData.farmer_problems : [],
    problems_notes: formData.problems_notes || null,
    products_discussed: Array.isArray(formData.products_discussed) ? formData.products_discussed : [],
    product_interest: formData.product_interest || null,
    expected_monthly_qty: toFloatOrNull(formData.expected_monthly_qty),
    decision_maker: formData.decision_maker || null,
    interest_level: formData.interest_level || null,
    next_follow_up_date: formData.next_follow_up_date || null,
    salesman_remarks: formData.salesman_remarks || null,
    submitted_by: staffId || null,
    submitted_at: status === SURVEY_STATUS.COMPLETED ? nowIso : null,
    updated_at: nowIso,
  };
}
