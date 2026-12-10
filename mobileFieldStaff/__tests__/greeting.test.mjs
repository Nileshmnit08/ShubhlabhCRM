import test from 'node:test';
import assert from 'node:assert/strict';
import { greetingFor, firstNameOf } from '../src/utils/greeting.js';

const at = (h, m = 0) => greetingFor(new Date(2026, 11, 10, h, m));

test('greeting follows the local time bands, including the edges', () => {
  assert.equal(at(5), 'Good morning');
  assert.equal(at(11, 59), 'Good morning');
  assert.equal(at(12), 'Good afternoon');
  assert.equal(at(15, 57), 'Good afternoon');
  assert.equal(at(16, 59), 'Good afternoon');
  assert.equal(at(17), 'Good evening');
  assert.equal(at(0), 'Good evening');
  assert.equal(at(4, 59), 'Good evening');
});

test('first name only, with a fallback when the profile has no name', () => {
  assert.equal(firstNameOf('  Ashok Sharma '), 'Ashok');
  assert.equal(firstNameOf(undefined), 'Staff');
  assert.equal(firstNameOf('   '), 'Staff');
});
