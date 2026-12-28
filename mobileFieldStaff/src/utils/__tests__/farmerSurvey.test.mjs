import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  SURVEY_STATUS,
  validateDairyCounts,
  validateMilkProduction,
  classifyFarmerByCriteria,
  buildFarmerSurveyPayload,
} from '../farmerSurvey.js';

test('Dairy counts validation rejects negative or inconsistent overlapping counts', () => {
  assert.equal(validateDairyCounts({ total_adult_cows: 10, milking_cows: 6, total_adult_buffaloes: 5, milking_buffaloes: 3, pregnant_animals: 4 }).isValid, true);
  assert.equal(validateDairyCounts({ total_adult_cows: 4, milking_cows: 6 }).isValid, false);
  assert.equal(validateDairyCounts({ total_adult_buffaloes: 2, milking_buffaloes: 3 }).isValid, false);
  assert.equal(validateDairyCounts({ total_adult_cows: 2, total_adult_buffaloes: 2, pregnant_animals: 5 }).isValid, false);
  assert.equal(validateDairyCounts({ calves_heifers: -1 }).isValid, false);
});

test('Milk production validation allows unknown/blank and rejects negative or >15% fat', () => {
  assert.equal(validateMilkProduction({}).isValid, true);
  assert.equal(validateMilkProduction({ daily_cow_milk_litres: 45, cow_milk_fat_pct: 4.2 }).isValid, true);
  assert.equal(validateMilkProduction({ daily_cow_milk_litres: -5 }).isValid, false);
  assert.equal(validateMilkProduction({ buffalo_milk_fat_pct: 18 }).isValid, false);
});

test('Configurable farmer classification uses criteria config and never invents thresholds', () => {
  assert.equal(classifyFarmerByCriteria({ total_adult_cows: 20 }, []).tier, null);

  const cfg = [
    { tier_name: 'Large Dairy Farm', min_adult_animals: 15, max_adult_animals: null },
    { tier_name: 'Growing Dairy Farm', min_adult_animals: 5, max_adult_animals: 14 },
    { tier_name: 'Small Dairy Farmer', min_adult_animals: 0, max_adult_animals: 4 },
  ];
  assert.equal(classifyFarmerByCriteria({ total_adult_cows: 10, total_adult_buffaloes: 6 }, cfg).tier, 'Large Dairy Farm');
  assert.equal(classifyFarmerByCriteria({ total_adult_cows: 4, total_adult_buffaloes: 2 }, cfg).tier, 'Growing Dairy Farm');
  assert.equal(classifyFarmerByCriteria({ total_adult_cows: 2, total_adult_buffaloes: 1 }, cfg).tier, 'Small Dairy Farmer');
});

test('buildFarmerSurveyPayload keys idempotently by party_id and preserves partial drafts', () => {
  const draft = buildFarmerSurveyPayload({
    partyId: 'p-123',
    formData: { farmer_name: 'Ramesh', total_adult_cows: '5', farmer_problems: ['Low milk fat'] },
    staffId: 's-1',
    status: SURVEY_STATUS.IN_PROGRESS,
    currentStep: 2,
  });
  assert.equal(draft.party_id, 'p-123');
  assert.equal(draft.survey_status, 'In Progress');
  assert.equal(draft.current_step, 2);
  assert.equal(draft.total_adult_cows, 5);
  assert.equal(draft.submitted_at, null);

  const completed = buildFarmerSurveyPayload({
    partyId: 'p-123',
    formData: { farmer_name: 'Ramesh' },
    staffId: 's-1',
    status: SURVEY_STATUS.COMPLETED,
    currentStep: 6,
  });
  assert.equal(completed.survey_status, 'Completed');
  assert.ok(completed.submitted_at);
});

test('Field Assist wiring: CustomerProfileScreen, SyncService, and App.js', () => {
  const profileSrc = fs.readFileSync('mobileFieldStaff/src/screens/CustomerProfileScreen.js', 'utf8');
  assert.ok(profileSrc.includes('First Visit Farmer Survey – किसान की जानकारी भरें'));
  assert.ok(profileSrc.includes('Complete Later'));
  assert.ok(profileSrc.includes('FarmerFirstVisitSurvey'));

  const syncSrc = fs.readFileSync('mobileFieldStaff/src/services/SyncService.js', 'utf8');
  assert.ok(syncSrc.includes("'crm_farmer_profiles'"));
});
