import {
  PARTS, addDays, durationMinutesBetween, fromISODate, partOfDay, timeToMin, toISODate,
} from './time.js';

export function taskTimeRange(task) {
  const dateStart = Date.parse(`${task.task_date}T00:00:00Z`) / 60_000;
  const start = dateStart + timeToMin(task.start_time);
  return {
    start,
    end: start + durationMinutesBetween(task.start_time, task.end_time),
  };
}

export function activeScheduleTasks(tasks) {
  return tasks.filter((task) => task.status !== 'cancelled' && task.status !== 'rescheduled');
}

export function copyTasksToWeek(tasks, sourceWeekStart, targetWeekStart) {
  const sourceDate = fromISODate(sourceWeekStart);
  const targetDate = fromISODate(targetWeekStart);
  const dayOffset = Math.round((
    Date.UTC(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate())
    - Date.UTC(sourceDate.getFullYear(), sourceDate.getMonth(), sourceDate.getDate())
  ) / 86400000);

  return activeScheduleTasks(tasks).map((task) => ({
    task_date: toISODate(addDays(fromISODate(task.task_date), dayOffset)),
    start_time: task.start_time,
    end_time: task.end_time,
    part_of_day: task.part_of_day,
    title: task.title,
    notes: task.notes,
    roadmap_node_id: task.roadmap_node_id,
    category: task.category ?? 'other',
    status: 'planned',
    actual_minutes: null,
  }));
}

export function groupTasksByStartingPart(tasks) {
  const groups = new Map(PARTS.map(({ key }) => [key, []]));
  for (const task of tasks) {
    groups.get(partOfDay(task.start_time)).push(task);
  }
  return groups;
}

export function taskSegmentsByPart(task) {
  const clockStart = timeToMin(task.start_time);
  const clockEnd = clockStart + durationMinutesBetween(task.start_time, task.end_time);

  return PARTS.flatMap((part, partIndex) => {
    const overnightOffset = part.key === 'dem' && clockStart < 5 * 60 ? 1440 : 0;
    const start = clockStart + overnightOffset;
    const end = clockEnd + overnightOffset;
    const windowStart = part.key === 'dem' ? part.from : Math.min(part.from, 1440);
    const windowEnd = part.key === 'dem' ? part.to : Math.min(part.to, 1440);
    const segmentStart = Math.max(start, windowStart);
    const segmentEnd = Math.min(end, windowEnd);
    if (segmentEnd <= segmentStart) return [];

    return [{
      partIndex,
      start: segmentStart,
      end: segmentEnd,
      continued: segmentStart > start,
    }];
  });
}
