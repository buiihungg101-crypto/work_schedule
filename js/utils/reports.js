import { durationMinutesBetween } from './time.js';

const numberFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const CATEGORY_KEYS = ['study', 'work', 'family', 'roadmap', 'other'];

export function reportWeekKey(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10);
  if (typeof value !== 'string') return '';
  return /^\d{4}-\d{2}-\d{2}/.exec(value)?.[0] ?? '';
}

export function formatHours(minutes) {
  return Number.isFinite(Number(minutes)) ? numberFormat.format(Number(minutes) / 60) : '—';
}

export function formatPercent(value, total) {
  if (value === null || value === undefined
    || !Number.isFinite(Number(value)) || Number(total) <= 0) return '—';
  return `${numberFormat.format(Number(value))}%`;
}

export function signed(value, unit = '') {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  const numeric = Number(value);
  const prefix = numeric > 0 ? '+' : numeric < 0 ? '-' : '';
  return `${prefix}${numberFormat.format(Math.abs(numeric))}${unit}`;
}

export function reportTrend(current, previous, { unit = '', lowerIsBetter = false } = {}) {
  if (current === null || current === undefined
    || previous === null || previous === undefined
    || !Number.isFinite(Number(current)) || !Number.isFinite(Number(previous))) return null;

  const difference = Math.round((Number(current) - Number(previous)) * 10) / 10;
  if (difference === 0) return { text: 'Không đổi so với tuần trước', tone: 'flat' };
  const up = difference > 0;
  const good = lowerIsBetter ? !up : up;
  const amount = `${numberFormat.format(Math.abs(difference))}${unit ? ` ${unit}` : ''}`;
  return {
    text: `${up ? '↑' : '↓'} ${amount} so với tuần trước`,
    tone: good ? 'good' : 'bad',
  };
}

export function categoryMinutes(tasks) {
  const totals = Object.fromEntries(CATEGORY_KEYS.map((key) => [key, 0]));
  for (const task of tasks) {
    if (task.status !== 'done') continue;
    const category = CATEGORY_KEYS.includes(task.category) ? task.category : 'other';
    const plannedMinutes = durationMinutesBetween(task.start_time, task.end_time);
    totals[category] += Number(task.actual_minutes ?? plannedMinutes);
  }
  return totals;
}
