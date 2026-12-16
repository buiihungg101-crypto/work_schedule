import assert from 'node:assert/strict';
import test from 'node:test';

import {
  durationMinutesBetween,
  formatDateTime,
  isValidTime24,
  normalizeTimeInput,
} from '../js/utils/time.js';

test('formatDateTime consistently renders 24-hour times', () => {
  const date = new Date(2026, 11, 13, 23, 7, 9);
  const full = formatDateTime(date);
  const short = formatDateTime(date, { dateStyle: 'short', timeStyle: 'short' });

  assert.match(full, /23:07/);
  assert.match(short, /23:07/);
  assert.doesNotMatch(`${full} ${short}`, /\b(?:AM|PM|SA|CH)\b/i);
});

test('24-hour time input normalizes digits and rejects invalid clock values', () => {
  assert.equal(normalizeTimeInput('0730'), '07:30');
  assert.equal(normalizeTimeInput('07:30'), '07:30');
  assert.equal(isValidTime24('00:00'), true);
  assert.equal(isValidTime24('23:59'), true);
  assert.equal(isValidTime24('24:00'), false);
  assert.equal(isValidTime24('12:60'), false);
});

test('duration between times wraps across midnight and returns zero for equal times', () => {
  assert.equal(durationMinutesBetween('22:00', '02:00'), 240);
  assert.equal(durationMinutesBetween('09:15', '10:00'), 45);
  assert.equal(durationMinutesBetween('09:00', '09:00'), 0);
});
