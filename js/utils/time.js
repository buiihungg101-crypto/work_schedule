// Ngày giờ dùng chung. Mọi ngày là chuỗi 'YYYY-MM-DD', mọi giờ là 'HH:MM' hoặc phút trong ngày.

export const WEEKDAYS = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];

// Buổi trong ngày. Đêm là 22:00 đến 05:00.
export const PARTS = [
  { key: 'sang', label: 'Sáng', from: 5 * 60, to: 11 * 60 },
  { key: 'trua', label: 'Trưa', from: 11 * 60, to: 13 * 60 },
  { key: 'chieu', label: 'Chiều', from: 13 * 60, to: 18 * 60 },
  { key: 'toi', label: 'Tối', from: 18 * 60, to: 22 * 60 },
  { key: 'dem', label: 'Đêm', from: 22 * 60, to: 29 * 60 },
];

export const pad = (n) => String(n).padStart(2, '0');

export function toISODate(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromISODate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(d, n) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() + n);
  return x;
}

// Thứ 2 của tuần chứa ngày d.
export function mondayOf(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

export function weekDays(monday) {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export function timeToMin(t) {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

export function durationMinutesBetween(start, end) {
  return (timeToMin(end) - timeToMin(start) + 1440) % 1440;
}

export const isValidTime24 = (value) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);

export function normalizeTimeInput(value) {
  const digits = value.replace(/\D/g, '').slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits;
}

export function minToTime(min) {
  const m = ((min % 1440) + 1440) % 1440;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

// Buổi của một công việc, tính theo giờ bắt đầu.
export function partOfDay(startTime) {
  const m = timeToMin(startTime);
  if (m < 5 * 60 || m >= 22 * 60) return 'dem';
  return PARTS.find((p) => p.key !== 'dem' && m >= p.from && m < p.to).key;
}

export function partLabel(key) {
  return PARTS.find((p) => p.key === key)?.label ?? '';
}

// a, b: { start, end } tính bằng phút trong ngày.
export function overlapsRange(a, b) {
  return a.start < b.end && b.start < a.end;
}

// Các khoảng trống trong [from, to] sau khi trừ các mục đã có. Chỉ trả về khoảng dài ≥ minLen.
export function freeGaps(items, from, to, minLen = 15) {
  const sorted = items
    .filter((i) => i.end > from && i.start < to)
    .map((i) => ({ start: Math.max(i.start, from), end: Math.min(i.end, to) }))
    .sort((a, b) => a.start - b.start);
  const gaps = [];
  let cursor = from;
  for (const it of sorted) {
    if (it.start - cursor >= minLen) gaps.push({ start: cursor, end: it.start });
    cursor = Math.max(cursor, it.end);
  }
  if (to - cursor >= minLen) gaps.push({ start: cursor, end: to });
  return gaps;
}

export const fmtRange = (start, end) => `${start.slice(0, 5)}–${end.slice(0, 5)}`;
export const fmtShort = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
export const fmtFull = (d) => `${fmtShort(d)}/${d.getFullYear()}`;

export function formatDateTime(value, options = {}) {
  return new Date(value).toLocaleString('vi-VN', { ...options, hourCycle: 'h23' });
}
