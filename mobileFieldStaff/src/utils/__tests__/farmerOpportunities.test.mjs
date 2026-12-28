import test from 'node:test';
import assert from 'node:assert/strict';
import { categorizeFarmerOpportunities } from '../farmerOpportunities.js';

test('categorizeFarmerOpportunities groups farmers into all 6 actionable buckets', () => {
  const buckets = categorizeFarmerOpportunities({
    farmers: [
      { id: '1', party_id: 'f1', interest_level: 'Hot', next_follow_up_date: '2026-12-28' },
      { id: '2', party_id: 'f2', interest_level: 'Warm', next_follow_up_date: '2026-12-25' },
    ],
    opportunities: [
      { party_id: 'f1', status: 'Trial Proposed' },
    ],
    followUps: [],
    requirements: [
      { party_id: 'f1', status: 'Confirmed', order_status: 'Confirmed' },
      { party_id: 'f2', status: 'Confirmed', order_status: 'Dispatched' },
    ],
    todayYmd: '2026-12-28',
  });

  assert.equal(buckets.toVisitToday.length, 1);
  assert.equal(buckets.requiringFollowUp.length, 2);
  assert.equal(buckets.hotInterest.length, 1);
  assert.equal(buckets.trialDiscussions.length, 1);
  assert.equal(buckets.pendingOrders.length, 1);
  assert.equal(buckets.repeatOrderFollowUp.length, 1);
  assert.equal(buckets.repeatOrderFollowUp[0].party_id, 'f2');
});
