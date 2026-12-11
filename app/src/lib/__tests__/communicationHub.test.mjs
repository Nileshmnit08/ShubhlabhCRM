import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizeIndianPhone10,
  buildTelLink,
  buildWhatsAppLink,
  toIstDateYmd,
  toIstHour,
  computePctDelta,
  computeHourlyActivity,
  computeStaffPerformance,
  deriveFollowUpCategory,
  partitionFollowUps,
  findPhoneMatches,
  validateInteractionInput,
} from '../communicationHub.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..', '..');

test('Call & WhatsApp link builders normalize Indian numbers and reject invalid numbers', () => {
  assert.equal(normalizeIndianPhone10('+91 98285-39054'), '9828539054');
  assert.equal(normalizeIndianPhone10('09828539054'), '9828539054');
  assert.equal(normalizeIndianPhone10('12345'), null);

  assert.equal(buildTelLink('9828539054'), 'tel:+919828539054');
  assert.equal(buildTelLink('12345'), null);

  const wa = buildWhatsAppLink('9828539054', 'Hello');
  assert.equal(wa, 'https://wa.me/919828539054?text=Hello');
  assert.equal(buildWhatsAppLink('invalid'), null);
});

test('IST timezone helpers and hourly activity classification (Incoming vs Outgoing)', () => {
  // 2026-12-11T05:30:00Z == 11:00 AM IST
  assert.equal(toIstDateYmd('2026-12-11T05:30:00Z'), '2026-12-11');
  assert.equal(toIstHour('2026-12-11T05:30:00Z'), 11);

  const groups = [
    {
      normalized_phone: '9828539054',
      party_id: 'p1',
      events_json: [
        { id: 'e1', started_at: '2026-12-11T05:30:00Z', direction: 'INCOMING', call_type: 'ANSWERED', duration_seconds: 65, staff_name: 'Rohit S.' },
        { id: 'e2', started_at: '2026-12-11T05:45:00Z', direction: 'OUTGOING', call_type: 'ANSWERED', duration_seconds: 120, staff_name: 'Rohit S.' },
      ],
    },
  ];
  const buckets = computeHourlyActivity(groups, 9, 12);
  const h11 = buckets.find((b) => b.hour === 11);
  assert.equal(h11.incoming, 1);
  assert.equal(h11.outgoing, 1);
});

test('computeStaffPerformance aggregates calls, connected calls, unique customers, and due follow-ups', () => {
  const groups = [
    {
      normalized_phone: '9828539054',
      party_id: 'p1',
      events_json: [
        { id: 'e1', direction: 'OUTGOING', call_type: 'ANSWERED', duration_seconds: 90, staff_name: 'Rohit S.' },
        { id: 'e2', direction: 'INCOMING', call_type: 'MISSED', duration_seconds: 0, staff_name: 'Rohit S.' },
      ],
    },
  ];
  const followUps = [
    { id: 'f1', status: 'Pending', follow_up_date: '2026-12-11', assigned_to: 'u1', assigned_owner: { display_name: 'Rohit S.' } },
    { id: 'f2', status: 'Completed', follow_up_date: '2026-12-11', assigned_to: 'u1', assigned_owner: { display_name: 'Rohit S.' } },
  ];
  const team = [{ id: 'u1', display_name: 'Rohit S.' }];
  const perf = computeStaffPerformance(groups, followUps, team, '2026-12-11');
  assert.equal(perf.length, 1);
  assert.equal(perf[0].staffName, 'Rohit S.');
  assert.equal(perf[0].totalCalls, 2);
  assert.equal(perf[0].connectedCalls, 1);
  assert.equal(perf[0].uniqueCustomers, 1);
  assert.equal(perf[0].followUpsDue, 1);
});

test('Follow-up categorization partitions Due Today, Overdue, Upcoming, and Completed', () => {
  const today = '2026-12-11';
  const items = [
    { id: '1', status: 'Pending', follow_up_date: '2026-12-11' },
    { id: '2', status: 'Pending', follow_up_date: '2026-12-10' },
    { id: '3', status: 'Pending', follow_up_date: '2026-12-12' },
    { id: '4', status: 'Completed', follow_up_date: '2026-12-10' },
  ];
  assert.equal(deriveFollowUpCategory(items[0], today), 'Due Today');
  assert.equal(deriveFollowUpCategory(items[1], today), 'Overdue');
  assert.equal(deriveFollowUpCategory(items[2], today), 'Pending');
  assert.equal(deriveFollowUpCategory(items[3], today), 'Completed');

  const p = partitionFollowUps(items, today);
  assert.equal(p.dueToday.length, 1);
  assert.equal(p.overdue.length, 1);
  assert.equal(p.upcoming.length, 1);
  assert.equal(p.completed.length, 1);
});

test('computePctDelta never fabricates percentage when previous period has 0 records', () => {
  assert.equal(computePctDelta(15, 0), null);
  assert.equal(computePctDelta(15, 10), 50);
  assert.equal(computePctDelta(8, 10), -20);
});

test('findPhoneMatches flags multiple customers sharing the same phone', () => {
  const customers = [
    { id: 'c1', display_name: 'Vishnu Dairy', mobile: '9828539054' },
    { id: 'c2', display_name: 'Vishnu Farm', mobile: '+91 9828539054' },
  ];
  const matches = findPhoneMatches(customers, '9828539054');
  assert.equal(matches.length, 2);
});

test('validateInteractionInput enforces required fields and valid follow-up date', () => {
  const bad = validateInteractionInput({ partyId: '', channel: 'Call', outcome: '', note: '' });
  assert.equal(bad.isValid, false);
  assert.ok(bad.errors.length >= 3);

  const ok = validateInteractionInput({
    partyId: 'c1',
    channel: 'WhatsApp',
    outcome: 'Order Discussed',
    note: 'Discussed 50 bags requirement',
    nextFollowUpAt: '2026-12-12T10:30',
  });
  assert.equal(ok.isValid, true);
});

test('CommunicationDashboard.jsx preserves existing RPCs and implements Hub tabs & actions', () => {
  const src = fs.readFileSync(path.join(appRoot, 'pages', 'CommunicationDashboard.jsx'), 'utf8');
  assert.ok(src.includes('get_communication_dashboard_grouped'));
  assert.ok(src.includes('identify_unknown_number'));
  assert.ok(src.includes('Communication Hub'));
  assert.ok(src.includes('FollowUpDesk'));
  assert.ok(src.includes('LogInteractionForm'));
  assert.ok(src.includes('HourlyActivityChart'));
  assert.ok(src.includes('StaffPerformanceCard'));
});
