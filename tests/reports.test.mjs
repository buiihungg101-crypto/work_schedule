import test from 'node:test';
import assert from 'node:assert/strict';
import {
  categoryMinutes,
  formatHours,
  formatPercent,
  reportWeekKey,
  reportTrend,
  signed,
} from '../js/utils/reports.js';

test('reportWeekKey normalizes date values and ISO timestamps', () => {
  assert.equal(reportWeekKey('2026-12-07T00:00:00Z'), '2026-12-07');
  assert.equal(reportWeekKey(new Date('2026-12-07T00:00:00Z')), '2026-12-07');
  assert.equal(reportWeekKey('not-a-date'), '');
});

test('report metrics use Vietnamese number formatting and avoid empty percentages', () => {
  assert.equal(formatHours(150), '2,5');
  assert.equal(formatPercent(0, 0), '—');
  assert.equal(formatPercent(75, 4), '75%');
  assert.equal(signed(-2.5, ' giờ'), '-2,5 giờ');
});

test('live category totals use actual time or planned duration for completed tasks only', () => {
  assert.deepEqual(categoryMinutes([
    { status: 'done', category: 'study', start_time: '09:00', end_time: '10:00', actual_minutes: 35 },
    { status: 'done', category: 'work', start_time: '10:00', end_time: '11:30', actual_minutes: null },
    { status: 'done', category: 'study', start_time: '22:00', end_time: '02:00', actual_minutes: null },
    { status: 'planned', category: 'family', start_time: '12:00', end_time: '13:00', actual_minutes: 50 },
    { status: 'done', category: 'unexpected', start_time: '14:00', end_time: '14:45', actual_minutes: null },
  ]), {
    study: 275,
    work: 90,
    family: 0,
    roadmap: 0,
    other: 45,
  });
});

test('report trends mark decreases in missed tasks as favorable', () => {
  assert.deepEqual(reportTrend(2, 5, { unit: 'việc', lowerIsBetter: true }), {
    text: '↓ 3 việc so với tuần trước',
    tone: 'good',
  });
  assert.equal(reportTrend(2, null), null);
});
