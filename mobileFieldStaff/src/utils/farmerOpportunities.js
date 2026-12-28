/**
 * FA-FARMER-ANALYTICS-01 — Field Assist Salesman View Helper
 * Categorizes farmer profiles, opportunities, follow-ups, and orders
 * into the 6 actionable buckets for MyFarmerOpportunitiesScreen.
 */

export function categorizeFarmerOpportunities({
  farmers = [],
  opportunities = [],
  followUps = [],
  requirements = [],
  todayYmd = new Date().toISOString().slice(0, 10),
} = {}) {
  const oppByParty = new Map();
  for (const o of opportunities || []) {
    if (!oppByParty.has(o.party_id)) oppByParty.set(o.party_id, []);
    oppByParty.get(o.party_id).push(o);
  }

  const fuByParty = new Map();
  for (const f of followUps || []) {
    if (f.status === 'Completed' || f.status === 'Cancelled') continue;
    if (!fuByParty.has(f.party_id)) fuByParty.set(f.party_id, []);
    fuByParty.get(f.party_id).push(f);
  }

  const reqByParty = new Map();
  for (const r of requirements || []) {
    if (String(r.status || '').toLowerCase() === 'cancelled') continue;
    if (!reqByParty.has(r.party_id)) reqByParty.set(r.party_id, []);
    reqByParty.get(r.party_id).push(r);
  }

  const buckets = {
    toVisitToday: [],
    requiringFollowUp: [],
    hotInterest: [],
    trialDiscussions: [],
    pendingOrders: [],
    repeatOrderFollowUp: [],
  };

  for (const farmer of farmers || []) {
    const partyId = farmer.party_id || farmer.id;
    const partyOpps = oppByParty.get(partyId) || [];
    const partyFus = fuByParty.get(partyId) || [];
    const partyReqs = reqByParty.get(partyId) || [];

    const nextFu = farmer.next_follow_up_date ? String(farmer.next_follow_up_date).slice(0, 10) : '';
    const hasDueFollowUp =
      (nextFu && nextFu <= todayYmd) ||
      partyFus.some((f) => String(f.due_at || '').slice(0, 10) <= todayYmd);

    if (nextFu === todayYmd || partyFus.some((f) => String(f.due_at || '').slice(0, 10) === todayYmd)) {
      buckets.toVisitToday.push(farmer);
    }
    if (hasDueFollowUp) {
      buckets.requiringFollowUp.push(farmer);
    }
    if (farmer.interest_level === 'Hot') {
      buckets.hotInterest.push(farmer);
    }
    if (partyOpps.some((o) => ['Trial Proposed', 'Trial Started'].includes(o.status))) {
      buckets.trialDiscussions.push(farmer);
    }
    if (
      partyReqs.some(
        (r) => !['Dispatched', 'Completed', 'Fulfilled', 'Closed'].includes(r.order_status || r.status)
      )
    ) {
      buckets.pendingOrders.push(farmer);
    }
    const fulfilledCount = partyReqs.filter((r) =>
      ['Dispatched', 'Completed', 'Fulfilled'].includes(r.order_status || r.status)
    ).length;
    if (fulfilledCount >= 1 && hasDueFollowUp) {
      buckets.repeatOrderFollowUp.push(farmer);
    }
  }

  return buckets;
}
