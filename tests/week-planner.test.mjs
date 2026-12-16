import assert from 'node:assert/strict';
import test from 'node:test';

import {
  activeScheduleTasks,
  copyTasksToWeek,
  groupTasksByStartingPart,
  taskTimeRange,
  taskSegmentsByPart,
} from '../js/utils/week-planner.js';
import { overlapsRange } from '../js/utils/time.js';

const task = (overrides) => ({
  id: 'task-1',
  task_date: '2026-12-14',
  start_time: '09:00',
  end_time: '10:00',
  status: 'planned',
  ...overrides,
});

test('activeScheduleTasks excludes cancelled and rescheduled tasks from availability', () => {
  const result = activeScheduleTasks([
    task({ id: 'planned' }),
    task({ id: 'done', status: 'done' }),
    task({ id: 'rescheduled', status: 'rescheduled' }),
    task({ id: 'cancelled', status: 'cancelled' }),
  ]);

  assert.deepEqual(result.map(({ id }) => id), ['planned', 'done']);
});

test('copyTasksToWeek pastes the source schedule into the matching days of the target week', () => {
  const source = [
    task({
      task_date: '2026-12-15',
      title: 'Học bài',
      notes: 'Chương 2',
      category: 'study',
      status: 'done',
      actual_minutes: 45,
    }),
    task({ task_date: '2026-12-16', status: 'cancelled' }),
    task({ task_date: '2026-12-17', status: 'rescheduled' }),
  ];

  const copies = copyTasksToWeek(source, '2026-12-14', '2026-12-28');

  assert.deepEqual(copies, [{
    task_date: '2026-12-29',
    start_time: '09:00',
    end_time: '10:00',
    part_of_day: undefined,
    title: 'Học bài',
    notes: 'Chương 2',
    roadmap_node_id: undefined,
    category: 'study',
    status: 'planned',
    actual_minutes: null,
  }]);
  assert.equal(source[0].status, 'done');
  assert.equal(
    copyTasksToWeek([source[0]], '2026-12-14', '2026-12-07')[0].task_date,
    '2026-12-08',
  );
});

test('groupTasksByStartingPart shows a task once in the part where it begins', () => {
  const result = groupTasksByStartingPart([
    task({ id: 'morning', start_time: '10:30', end_time: '13:30' }),
    task({ id: 'night', start_time: '22:30', end_time: '23:30' }),
  ]);

  assert.deepEqual(result.get('sang').map(({ id }) => id), ['morning']);
  assert.deepEqual(result.get('dem').map(({ id }) => id), ['night']);
  assert.deepEqual(result.get('trua'), []);
});

test('taskSegmentsByPart clips a spanning task at each part boundary', () => {
  const result = taskSegmentsByPart(
    task({ start_time: '10:30', end_time: '13:30' }),
  );

  assert.deepEqual(result, [
    { partIndex: 0, start: 630, end: 660, continued: false },
    { partIndex: 1, start: 660, end: 780, continued: true },
    { partIndex: 2, start: 780, end: 810, continued: true },
  ]);
});

test('taskSegmentsByPart keeps after-midnight tasks in the overnight part', () => {
  const result = taskSegmentsByPart(
    task({ start_time: '00:30', end_time: '02:00' }),
  );

  assert.deepEqual(result, [
    { partIndex: 4, start: 1470, end: 1560, continued: false },
  ]);
});

test('taskSegmentsByPart continues overnight tasks into the morning part', () => {
  const result = taskSegmentsByPart(
    task({ start_time: '04:00', end_time: '06:00' }),
  );

  assert.deepEqual(result, [
    { partIndex: 0, start: 300, end: 360, continued: true },
    { partIndex: 4, start: 1680, end: 1740, continued: false },
  ]);
});

test('taskSegmentsByPart lays out a task that ends after midnight in the night row', () => {
  assert.deepEqual(taskSegmentsByPart(
    task({ start_time: '22:00', end_time: '02:00' }),
  ), [
    { partIndex: 4, start: 1320, end: 1560, continued: false },
  ]);
});

test('taskTimeRange places overnight tasks on the following calendar day', () => {
  const overnight = task({
    task_date: '2026-12-17',
    start_time: '22:00',
    end_time: '02:00',
  });
  const nextMorning = task({
    task_date: '2026-12-18',
    start_time: '01:00',
    end_time: '03:00',
  });
  const overnightRange = taskTimeRange(overnight);
  const morningRange = taskTimeRange(nextMorning);

  assert.equal(overnightRange.end - overnightRange.start, 240);
  assert.ok(overlapsRange(overnightRange, morningRange));
  assert.equal(overlapsRange(overnightRange, taskTimeRange({
    task_date: '2026-12-18',
    start_time: '02:00',
    end_time: '03:00',
  })), false);
});
