// Lịch tuần: lưới theo buổi (hàng) và theo thứ (cột), giống thời khóa biểu.
import {
  listTasks, createTask, createTasks, updateTask, deleteTask, listRoadmapNodes,
  isWeekConfirmed, confirmWeek,
} from '../db.js';
import {
  h, field, openModal, closeModal, toast, fail, calendarPicker, roadmapPicker, selectPicker, confirmDialog, promptDialog,
} from '../ui.js';
import {
  PARTS, WEEKDAYS, toISODate, fromISODate, addDays, mondayOf, weekDays,
  timeToMin, minToTime, durationMinutesBetween, isValidTime24, normalizeTimeInput,
  partOfDay, partLabel, overlapsRange, freeGaps,
  fmtRange, fmtShort,
} from '../utils/time.js';
import { indexById } from '../utils/roadmap.js';
import { copyTasksToWeek, taskSegmentsByPart, taskTimeRange } from '../utils/week-planner.js';

const STATUS_LABEL = {
  planned: 'Đã lên lịch', 
  in_progress: 'Đang làm',
  done: 'Xong',
  awaiting_confirm: 'Chờ xác nhận',
  rescheduled: 'Đã dời',
  missed: 'Bỏ lỡ',
  cancelled: 'Đã hủy',
};
const CATEGORY_LABEL = {
  study: 'Học tập',
  work: 'Công việc',
  family: 'Gia đình',
  roadmap: 'Roadmap',
  other: 'Khác',
};
const PX_PER_MIN = 0.8;
const ROW_MIN_PX = 96;

let monday = mondayOf(new Date());
let root = null;
let renderVersion = 0;
let selectedTaskId = null;
let roadmapCache = null;
const taskRangeCache = new Map();
const confirmationCache = new Map();
let weekCopyBuffer = null;
let weekCopyPasting = false;

export function setWeekDate(dateKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;
  const date = fromISODate(dateKey);
  if (!Number.isNaN(date.getTime()) && toISODate(date) === dateKey) monday = mondayOf(date);
}

export function clearWeekCopyBuffer() {
  weekCopyBuffer = null;
  weekCopyPasting = false;
}

export async function render(container) {
  root = container;
  roadmapCache = null;
  taskRangeCache.clear();
  confirmationCache.clear();
  await paint();
}

function rerender() {
  return paint();
}

async function getRoadmap() {
  if (!roadmapCache) {
    roadmapCache = listRoadmapNodes()
      .then((nodes) => ({ byId: indexById(nodes), nodes }))
      .catch((err) => {
        roadmapCache = null;
        throw err;
      });
  }
  return roadmapCache;
}

function loadTaskRange(from, to) {
  const key = `${from}:${to}`;
  let entry = taskRangeCache.get(key);
  if (!entry) {
    entry = { from, to, promise: null };
    entry.promise = listTasks(from, to).catch((err) => {
      if (taskRangeCache.get(key) === entry) taskRangeCache.delete(key);
      throw err;
    });
    taskRangeCache.set(key, entry);
  }
  return entry.promise;
}

function loadConfirmation(weekStart) {
  if (!confirmationCache.has(weekStart)) {
    const request = isWeekConfirmed(weekStart).catch((err) => {
      if (confirmationCache.get(weekStart) === request) confirmationCache.delete(weekStart);
      throw err;
    });
    confirmationCache.set(weekStart, request);
  }
  return confirmationCache.get(weekStart);
}

function invalidateTaskCache(dates) {
  const changedDates = dates.filter(Boolean);
  for (const [key, entry] of taskRangeCache) {
    if (changedDates.some((date) => date >= entry.from && date <= entry.to)) {
      taskRangeCache.delete(key);
    }
  }
}

function weekBounds() {
  return { from: toISODate(monday), to: toISODate(addDays(monday, 6)) };
}

function defaultDate() {
  const today = toISODate(new Date());
  const { from, to } = weekBounds();
  return today >= from && today <= to ? today : from;
}

async function paint() {
  const container = root;
  if (!container) return;
  const version = ++renderVersion;
  const days = weekDays(monday);
  const { from, to } = weekBounds();
  const previousDate = toISODate(addDays(monday, -1));
  const nextMonday = toISODate(addDays(monday, 7));
  const nextTo = toISODate(addDays(monday, 13));

  const [tasks, previousTasks, nextTasks, nodes, currentConfirmed, nextConfirmed] = await Promise.all([
    loadTaskRange(from, to),
    loadTaskRange(previousDate, previousDate),
    loadTaskRange(nextMonday, nextTo),
    getRoadmap(),
    weekCopyBuffer ? loadConfirmation(from) : Promise.resolve(false),
    loadConfirmation(nextMonday),
  ]);

  if (version !== renderVersion) return;
  container.replaceChildren(
    navBar(days),
    planBar(from, nextMonday, nextConfirmed, tasks, nextTasks, currentConfirmed),
    grid(days, tasks, nodes.byId, [...previousTasks, ...tasks, ...nextTasks]),
  );
}

function shift(days) {
  monday = addDays(monday, days);
  rerender().catch(fail);
}

function navBar(days) {
  const isCurrentWeek = toISODate(monday) === toISODate(mondayOf(new Date()));
  const datePicker = calendarPicker({
    value: toISODate(days[0]),
    ariaLabel: 'Chọn ngày trong tuần cần xem',
    className: 'week-date',
    trigger: h('button', {
      type: 'button',
      class: 'week-date-trigger',
      'aria-label': `Chọn tuần: ${fmtShort(days[0])} – ${fmtShort(days[6])}`,
    },
      h('strong', {},
        `${fmtShort(days[0])} – ${fmtShort(days[6])}`,
        h('span', { class: 'week-calendar-icon', 'aria-hidden': 'true' }, '▦'),
      ),
      h('span', { class: 'week-date-hint muted', 'aria-hidden': 'true' }, 'Chọn ngày'),
    ),
    onChange: (date) => {
      monday = mondayOf(fromISODate(date));
      rerender().catch(fail);
    },
  });
  return h('div', { class: 'week-toolbar' },
    h('div', { class: 'week-nav-actions' },
      h('button', { 'aria-label': 'Tuần trước', onclick: () => shift(-7) }, '‹'),
      h('button', {
        disabled: isCurrentWeek ? true : null,
        'aria-label': isCurrentWeek ? 'Đang ở tuần này' : 'Đi tới tuần này',
        onclick: () => { monday = mondayOf(new Date()); rerender().catch(fail); },
      }, isCurrentWeek ? 'Hiện tại' : 'Quay về'),
      h('button', { 'aria-label': 'Tuần sau', onclick: () => shift(7) }, '›'),
    ),
    datePicker,
    h('button', {
      class: 'primary add-task',
      onclick: () => openTaskForm({ date: defaultDate() }),
    }, 'Thêm công việc'),
  );
}

// Thanh nhắc xác nhận lịch tuần sau.
function planBar(currentMonday, nextMonday, confirmed, sourceTasks, nextTasks, currentConfirmed) {
  const hasSourceTasks = sourceTasks.some((task) => !['cancelled', 'rescheduled'].includes(task.status));
  const existingTasks = nextTasks.filter((task) => !['cancelled', 'rescheduled'].includes(task.status));
  const copyIsPrimary = !weekCopyBuffer && !confirmed && hasSourceTasks && existingTasks.length === 0;
  return h('div', { class: `plan-bar ${confirmed ? 'is-confirmed' : 'is-unplanned'}` },
    h('div', { class: 'plan-status' },
      `Lịch tuần sau (từ ${fmtShort(fromISODate(nextMonday))}): `,
      h('strong', {
        class: `plan-status-badge ${confirmed ? 'is-confirmed' : 'is-unplanned'}`,
      }, confirmed ? 'đã lên lịch' : 'chưa lên lịch'),
    ),
    h('div', { class: 'plan-actions' },
      h('button', {
        class: confirmed ? 'primary' : null,
        onclick: () => shift(7),
      }, 'Xem tuần sau'),
      h('button', {
        class: weekCopyBuffer || copyIsPrimary ? 'primary' : null,
        onclick: () => weekCopyBuffer
          ? pasteWeek(sourceTasks, currentMonday, currentConfirmed)
          : copyWeek(sourceTasks, currentMonday),
      }, weekCopyBuffer ? 'Dán vào tuần này'
        : confirmed || existingTasks.length ? 'Sao chép thêm' : 'Sao chép lịch tuần này'),
      weekCopyBuffer ? h('button', {
        class: 'ghost',
        onclick: cancelWeekCopy,
      }, 'Hủy sao chép') : null,
      confirmed ? null : h('button', {
        class: copyIsPrimary || weekCopyBuffer ? null : 'primary',
        onclick: async () => {
          try {
            await confirmWeek(nextMonday);
            confirmationCache.delete(nextMonday);
            toast('Đã xác nhận lịch tuần sau.');
            await rerender();
          } catch (err) {
            fail(err);
          }
        },
      }, 'Xác nhận đã lên lịch'),
    ),
  );
}

function copyWeek(sourceTasks, sourceMonday) {
  const planned = sourceTasks.filter((task) => !['cancelled', 'rescheduled'].includes(task.status));
  if (!planned.length) {
    toast('Tuần này không có việc để sao chép.');
    return;
  }
  weekCopyBuffer = {
    sourceMonday,
    tasks: planned.map((task) => ({ ...task })),
  };
  toast(`Đã sao chép ${planned.length} việc. Chọn tuần đích rồi nhấn “Dán vào tuần này”.`);
  rerender().catch(fail);
}

function cancelWeekCopy() {
  weekCopyBuffer = null;
  toast('Đã hủy sao chép lịch tuần.');
  rerender().catch(fail);
}

async function pasteWeek(targetTasks, targetMonday, confirmed) {
  const buffer = weekCopyBuffer;
  if (!buffer || weekCopyPasting) return;
  if (targetMonday === buffer.sourceMonday) {
    toast('Hãy chuyển đến tuần cần dán trước.');
    return;
  }
  const existingTasks = targetTasks.filter((task) => !['cancelled', 'rescheduled'].includes(task.status));
  const needsConfirmation = confirmed || existingTasks.length > 0;
  weekCopyPasting = true;
  try {
    if (needsConfirmation) {
      const targetMessage = existingTasks.length
        ? `Tuần này đã có ${existingTasks.length} việc.`
        : 'Tuần này đã được đánh dấu là đã lên lịch.';
      if (!await confirmDialog(
        `${targetMessage} Dán thêm ${buffer.tasks.length} việc? Các việc mới sẽ được thêm, không ghi đè việc hiện có.`,
        { confirmLabel: 'Dán thêm' },
      )) return;
    }
    if (weekCopyBuffer !== buffer) return;
    const copies = copyTasksToWeek(
      buffer.tasks,
      buffer.sourceMonday,
      targetMonday,
    );
    await createTasks(copies);
    invalidateTaskCache(copies.map((task) => task.task_date));
    if (weekCopyBuffer === buffer) weekCopyBuffer = null;
    toast(`Đã dán ${copies.length} việc vào tuần này.`);
    await rerender();
  } catch (err) {
    fail(err);
  } finally {
    weekCopyPasting = false;
  }
}

function findConflicts(list) {
  const ids = new Set();
  const ranges = list.map((task) => ({ id: task.id, ...taskTimeRange(task) }))
    .sort((a, b) => a.start - b.start);
  for (let i = 0; i < ranges.length; i += 1) {
    for (let j = i + 1; j < ranges.length && ranges[j].start < ranges[i].end; j += 1) {
      if (!overlapsRange(ranges[i], ranges[j])) continue;
      ids.add(ranges[i].id);
      ids.add(ranges[j].id);
    }
  }
  return ids;
}

function grid(days, tasks, titles, conflictTasks = tasks) {
  const active = tasks.filter((t) => t.status !== 'cancelled');
  const selectedTask = active.find((t) => t.id === selectedTaskId);
  if (!selectedTask) selectedTaskId = null;
  const conflicts = findConflicts(conflictTasks.filter((t) => t.status !== 'cancelled'));
  const dayKeys = days.map(toISODate);
  const itemsByDay = new Map(dayKeys.map((key) => [key, []]));
  for (const task of active) {
    itemsByDay.get(task.task_date)?.push({ task, segments: taskSegmentsByPart(task) });
  }

  const today = toISODate(new Date());
  const head = h('tr', {},
    h('th', { class: 'corner' }, 'Buổi'),
    days.map((d, i) => {
      const key = toISODate(d);
      return h('th', { class: key === today ? 'today' : null },
        h('div', {}, WEEKDAYS[i]),
        h('small', {}, fmtShort(d)),
      );
    }),
  );

  const rows = PARTS.map((part, partIndex) => h('tr', {},
    h('th', { class: 'part-label' }, part.label),
    dayKeys.map((key) => cell(key, part, partIndex, itemsByDay.get(key), conflicts, titles)),
  ));

  const table = h('table', { class: 'week-grid' },
    h('thead', {}, head),
    h('tbody', {}, rows),
  );
  applyRowHeights(table);
  const weekWrap = h('div', { class: 'week-wrap' }, table);

  return h('div', { class: 'week-content' },
    weekWrap,
    h('div', { class: 'task-detail-area', 'aria-live': 'polite' },
      selectedTask ? taskDetailPanel(selectedTask, titles) : null,
    ),
  );
}

function selectTask(task, titles) {
  selectedTaskId = task.id;
  root?.querySelectorAll('[data-task-id]').forEach((card) => {
    card.classList.toggle('selected', card.dataset.taskId === String(task.id));
  });
  const detailArea = root?.querySelector('.task-detail-area');
  if (!detailArea) return;
  detailArea.replaceChildren(taskDetailPanel(task, titles));
  root?.querySelectorAll('[data-task-id]').forEach((card) => {
    card.setAttribute('aria-pressed', card.dataset.taskId === String(task.id) ? 'true' : 'false');
  });
  const rect = detailArea.getBoundingClientRect();
  if (rect.top < 0 || rect.bottom > window.innerHeight) {
    detailArea.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

function clearTaskSelection() {
  selectedTaskId = null;
  root?.querySelectorAll('[data-task-id].selected').forEach((card) => {
    card.classList.remove('selected');
    card.setAttribute('aria-pressed', 'false');
  });
  root?.querySelector('.task-detail-area')?.replaceChildren();
}

function taskDetailPanel(task, titles) {
  const date = fromISODate(task.task_date);
  const roadmapTitle = task.roadmap_node_id ? titles.get(task.roadmap_node_id)?.title : null;
  const durationMinutes = durationMinutesBetween(task.start_time, task.end_time);
  const durationParts = [
    durationMinutes > 0 && Math.floor(durationMinutes / 60)
      ? `${Math.floor(durationMinutes / 60)} giờ`
      : null,
    durationMinutes > 0 && durationMinutes % 60
      ? `${durationMinutes % 60} phút`
      : null,
  ].filter(Boolean);
  const duration = durationMinutes > 0 ? durationParts.join(' ') : null;
  const durationLabel = duration
    ? `${duration}${task.end_time < task.start_time ? ' · qua ngày hôm sau' : ''}`
    : null;
  const notes = task.notes?.trim();
  const activeStatus = (status) => task.status === status;

  return h('section', { class: 'task-detail-panel', 'aria-labelledby': 'task-detail-title' },
    h('div', { class: 'task-detail-header' },
      h('div', { class: 'task-detail-heading' },
        h('p', { class: 'muted' }, 'Chi tiết công việc'),
        h('h2', { id: 'task-detail-title' }, task.title),
        roadmapTitle || notes
          ? h('div', { class: 'task-detail-context' },
            roadmapTitle
              ? h('span', { class: 'task-detail-roadmap' },
                h('span', {}, 'Roadmap'),
                roadmapTitle,
              )
              : null,
            notes ? h('p', { class: 'task-detail-notes', title: notes }, `Ghi chú · ${notes}`) : null,
          )
          : null,
      ),
      h('button', {
        class: 'task-detail-close',
        type: 'button',
        'aria-label': 'Đóng chi tiết công việc',
        onclick: clearTaskSelection,
      }, '×'),
    ),
    h('div', { class: 'task-detail-meta' },
      h('span', { class: 'task-detail-chip task-detail-date' }, `${WEEKDAYS[(date.getDay() + 6) % 7]} · ${fmtShort(date)}`),
      h('span', { class: 'task-detail-chip task-detail-time' },
        fmtRange(task.start_time, task.end_time),
        durationLabel ? h('small', {}, durationLabel) : null,
      ),
      h('span', { class: `task-detail-chip task-detail-status status-${task.status}` },
        STATUS_LABEL[task.status] ?? task.status,
      ),
      h('span', { class: 'task-detail-chip task-detail-category' }, CATEGORY_LABEL[task.category] ?? CATEGORY_LABEL.other),
    ),
    h('div', { class: 'task-detail-footer' },
      h('div', { class: 'task-detail-status-actions', role: 'group', 'aria-label': 'Đổi trạng thái công việc' },
        h('button', {
          type: 'button',
          class: `task-detail-status-action status-action-start${activeStatus('in_progress') ? ' active' : ''}`,
          'aria-pressed': activeStatus('in_progress') ? 'true' : 'false',
          disabled: activeStatus('in_progress') ? true : null,
          onclick: () => changeTaskStatus(task, 'in_progress', 'Bắt đầu'),
        }, 'Bắt đầu'),
        h('button', {
          type: 'button',
          class: `task-detail-status-action status-action-done${activeStatus('done') ? ' active' : ''}`,
          'aria-pressed': activeStatus('done') ? 'true' : 'false',
          disabled: activeStatus('done') ? true : null,
          onclick: () => changeTaskStatus(task, 'done', 'Xong'),
        }, 'Xong'),
        h('button', {
          type: 'button',
          class: `task-detail-status-action status-action-missed${activeStatus('missed') ? ' active' : ''}`,
          'aria-pressed': activeStatus('missed') ? 'true' : 'false',
          disabled: activeStatus('missed') ? true : null,
          onclick: () => changeTaskStatus(task, 'missed', 'Bỏ lỡ'),
        }, 'Bỏ lỡ'),
      ),
      h('div', { class: 'task-detail-actions' },
        h('button', {
          type: 'button',
          onclick: () => openTaskForm({ task, mode: 'reschedule' }),
        }, 'Dời lịch'),
        h('button', {
          type: 'button',
          class: 'primary',
          onclick: () => openTaskForm({ task }),
        }, 'Sửa công việc'),
      ),
    ),
  );
}

async function changeTaskStatus(task, status, label) {
  try {
    const patch = { status };
    if (status === 'done') {
      const value = await promptDialog('Nhập thời gian thực tế đã dành cho công việc.', {
        title: 'Thời gian thực tế',
        inputLabel: 'Thời gian thực tế (phút)',
        value: task.actual_minutes ?? '',
        confirmLabel: 'Lưu',
      });
      if (value === null) return;
      if (!/^\d+$/.test(value.trim()) || !Number.isSafeInteger(Number(value))) {
        throw new Error('Nhập số phút thực tế là số nguyên không âm.');
      }
      patch.actual_minutes = Number(value);
    }
    await updateTask(task.id, patch);
    invalidateTaskCache([task.task_date]);
    toast(`Đã đánh dấu: ${label}.`);
    await rerender();
  } catch (err) {
    fail(err);
  }
}

function cell(dayKey, part, partIndex, items, conflicts, titles) {
  const windowStart = part.key === 'dem' ? part.from : Math.min(part.from, 1440);
  const windowEnd = part.key === 'dem' ? part.to : Math.min(part.to, 1440);
  const segments = items.flatMap(({ task, segments: taskSegments }) =>
    taskSegments
      .filter((segment) => segment.partIndex === partIndex)
      .map((segment) => ({ task, ...segment })),
  );
  const ranges = segments.map(({ start, end }) => ({ start, end }));
  const gaps = freeGaps(ranges, windowStart, windowEnd, 30);
  const entries = [
    ...segments.map(({ task, start, end, continued }) => ({
      start,
      node: taskCard(
        task,
        titles,
        conflicts.has(task.id),
        { start, end },
        continued,
      ),
    })),
    ...gaps.map((gap) => ({
      start: gap.start,
      node: gapButton(dayKey, gap),
    })),
  ].sort((a, b) => a.start - b.start);

  return h('td', {
    'data-part-index': partIndex,
    onclick: (e) => {
      if (e.target.closest('.task, .gap')) return;
      const start = gaps.length ? minToTime(gaps[0].start) : minToTime(part.from);
      openTaskForm({ date: dayKey, start });
    },
  },
    h('div', { class: 'week-cell-content' }, entries.map((entry) => entry.node)),
  );
}

function gapButton(dayKey, gap, className = 'gap') {
  const dayOffset = Math.floor(gap.start / 1440);
  const taskDate = toISODate(addDays(fromISODate(dayKey), dayOffset));
  const start = minToTime(gap.start);
  return h('button', {
    class: className,
    type: 'button',
    title: `Thêm việc ${start}–${minToTime(gap.end)}`,
    onclick: (e) => {
      e.stopPropagation();
      openTaskForm({ date: taskDate, start });
    },
  }, `+ ${start}–${minToTime(gap.end)}`);
}

function applyRowHeights(table) {
  const rows = [...table.tBodies[0].rows];
  PARTS.forEach((part, index) => {
    const minutes = Math.min(part.to, 1440) - part.from;
    const height = `${Math.max(ROW_MIN_PX, Math.round(minutes * PX_PER_MIN))}px`;
    if (rows[index].style.height !== height) rows[index].style.height = height;
  });
}

function taskCard(t, titles, conflict, segment, continued) {
  const roadmapTitle = t.roadmap_node_id ? titles.get(t.roadmap_node_id)?.title : null;
  const open = (e) => {
    e.stopPropagation();
    selectTask(t, titles);
  };
  return h('div', {
    class: `task category-${t.category ?? 'other'} status-${t.status}${conflict ? ' conflict' : ''}${continued ? ' task-segment-continuation' : ''}${t.id === selectedTaskId ? ' selected' : ''}`,
    role: 'button',
    tabindex: 0,
    'aria-pressed': t.id === selectedTaskId ? 'true' : 'false',
    'data-task-id': t.id,
    title: [continued ? `Tiếp tục: ${t.title}` : '', conflict ? 'Trùng giờ với việc khác' : '']
      .filter(Boolean).join(' · ') || null,
    onclick: open,
    onkeydown: (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open(e);
      }
    },
  },
    h('div', { class: 'task-time' }, fmtRange(minToTime(segment.start), minToTime(segment.end))),
    h('div', { class: 'task-title' }, t.title),
    h('div', { class: 'task-meta' },
      h('span', { class: 'task-badge' }, CATEGORY_LABEL[t.category] ?? CATEGORY_LABEL.other),
      roadmapTitle ? h('span', { class: 'task-badge roadmap-badge' }, roadmapTitle) : null,
      continued ? h('span', { class: 'task-flag' }, 'Tiếp tục') : null,
      conflict ? h('span', { class: 'task-flag conflict-flag' }, 'Trùng giờ') : null,
      h('span', { class: `task-status status-dot status-${t.status}` },
        h('i', { 'aria-hidden': 'true' }),
        STATUS_LABEL[t.status] ?? t.status,
      ),
    ),
  );
}

// ---------- Form công việc ----------
function buildPayload(f, originalTask = null) {
  const start = f.start.value;
  const end = f.end.value;
  const title = originalTask?.title ?? f.title.value.trim();
  if (!title) throw new Error('Nhập tên công việc.');
  if (!isValidTime24(start) || !isValidTime24(end)) {
    throw new Error('Nhập giờ theo định dạng 24 giờ HH:mm, ví dụ 07:00.');
  }
  if (end === start) {
    throw new Error('Giờ kết thúc phải khác giờ bắt đầu; giờ sớm hơn được hiểu là ngày hôm sau.');
  }
  return {
    task_date: f.date.value,
    start_time: start,
    end_time: end,
    part_of_day: partOfDay(start),
    title,
    category: originalTask ? originalTask.category ?? 'other' : f.category.value,
    notes: originalTask ? originalTask.notes ?? null : f.notes.value.trim() || null,
    roadmap_node_id: originalTask
      ? originalTask.roadmap_node_id ?? null
      : f.roadmap.value || null,
  };
}

function timeInput(value, label) {
  const input = h('input', {
    type: 'text',
    inputmode: 'numeric',
    pattern: '(?:[01]\\d|2[0-3]):[0-5]\\d',
    maxlength: 5,
    placeholder: 'HH:mm',
    autocomplete: 'off',
    value,
    required: true,
    title: 'Nhập giờ 24 giờ; có thể nhập 4 chữ số, ví dụ 0730.',
    'aria-label': label,
  });
  input.addEventListener('input', () => {
    const digitsBeforeCursor = input.value.slice(0, input.selectionStart).replace(/\D/g, '').length;
    const normalized = normalizeTimeInput(input.value);
    if (input.value === normalized) return;
    input.value = normalized;
    const cursor = digitsBeforeCursor > 2 ? digitsBeforeCursor + 1 : digitsBeforeCursor;
    input.setSelectionRange(cursor, cursor);
  });
  return input;
}

async function openTaskForm({ task = null, date, start, mode = 'edit' } = {}) {
  if (mode === 'reschedule' && !task) {
    fail(new Error('Không tìm thấy công việc cần dời lịch.'));
    return;
  }
  let nodes = { byId: new Map(), nodes: [] };
  if (mode !== 'reschedule') {
    try {
      nodes = await getRoadmap();
    } catch (err) {
      return fail(err);
    }
  }
  const { byId, nodes: roadmapNodes } = nodes;
  const categoryPicker = selectPicker({
    value: task?.category ?? 'other',
    options: CATEGORY_LABEL,
    fallbackValue: 'other',
    label: 'Nhóm việc',
  });
  const startValue = (task?.start_time ?? start ?? '08:00').slice(0, 5);
  const endValue = (task?.end_time ?? minToTime(timeToMin(startValue) + 60)).slice(0, 5);

  const f = {
    date: calendarPicker({
      value: task?.task_date ?? date,
      ariaLabel: 'Ngày công việc',
    }),
    start: timeInput(startValue, 'Giờ bắt đầu'),
    end: timeInput(endValue, 'Kết thúc dự kiến'),
    ...(mode === 'reschedule' ? {} : {
      title: h('input', { type: 'text', placeholder: 'Tên công việc', value: task?.title ?? '', required: true }),
      category: categoryPicker.input,
      roadmap: roadmapPicker(roadmapNodes, task?.roadmap_node_id ?? ''),
      notes: h('textarea', { class: 'task-notes', rows: 2 }, task?.notes ?? ''),
    }),
    part: h('small', { class: 'week-session-badge' }),
  };

  if (mode !== 'reschedule') {
    let titleEdited = false;
    f.title.addEventListener('input', () => { titleEdited = true; });
    f.roadmap.addEventListener('change', () => {
      const selectedNode = byId.get(f.roadmap.value);
      if (selectedNode && (!titleEdited || !f.title.value.trim())) {
        f.title.value = selectedNode.title;
      }
    });
  }

  const updatePart = () => {
    const part = isValidTime24(f.start.value)
      ? partLabel(partOfDay(f.start.value))
      : '—';
    const overnight = isValidTime24(f.start.value)
      && isValidTime24(f.end.value)
      && f.end.value < f.start.value;
    f.part.textContent = overnight ? 'Qua ngày' : `Buổi: ${part}`;
  };
  f.start.addEventListener('input', updatePart);
  f.end.addEventListener('input', updatePart);
  updatePart();

  let saving = false;
  const submitBtn = h('button', { type: 'submit', class: 'primary' },
    mode === 'reschedule' ? 'Xác nhận dời lịch' : 'Lưu',
  );
  const save = async (e) => {
    e.preventDefault();
    if (saving) return;
    saving = true;
    submitBtn.disabled = true;
    try {
      const payload = buildPayload(f, mode === 'reschedule' ? task : null);
      const taskDate = fromISODate(payload.task_date);
      const others = await listTasks(
        toISODate(addDays(taskDate, -1)),
        toISODate(addDays(taskDate, 1)),
      );
      const range = taskTimeRange(payload);
      const clash = others.filter((o) => o.id !== task?.id
        && o.status !== 'cancelled'
        && overlapsRange(taskTimeRange(o), range));
      if (clash.length && !await confirmDialog(
        `Trùng giờ với: ${clash.map((c) => c.title).join(', ')}. Vẫn lưu?`,
        { confirmLabel: 'Vẫn lưu' },
      )) return;

      if (task && mode === 'reschedule') {
        await createTask({ ...payload, status: 'planned' });
        invalidateTaskCache([payload.task_date]);
        await updateTask(task.id, { status: 'rescheduled' });
        invalidateTaskCache([task.task_date]);
        selectedTaskId = null;
        toast('Đã dời sang lịch mới.');
      } else {
        if (task) await updateTask(task.id, payload);
        else await createTask(payload);
        invalidateTaskCache([task?.task_date, payload.task_date]);
        toast('Đã lưu công việc.');
      }
      closeModal();
      await rerender();
    } catch (err) {
      fail(err);
    } finally {
      saving = false;
      submitBtn.disabled = false;
    }
  };

  const remove = async () => {
    if (!await confirmDialog(`Xóa "${task.title}"?`, { confirmLabel: 'Xóa', danger: true })) return;
    try {
      await deleteTask(task.id);
      invalidateTaskCache([task.task_date]);
      toast('Đã xóa công việc.');
      closeModal();
      await rerender();
    } catch (err) {
      fail(err);
    }
  };

  openModal(h('form', { class: 'form task-form', onsubmit: save },
    h('header', { class: 'task-form-header' },
      h('h2', {}, mode === 'reschedule' ? 'Dời lịch công việc' : task ? 'Sửa công việc' : 'Công việc mới'),
      h('button', {
        type: 'button',
        class: 'ghost task-form-close',
        'aria-label': 'Đóng cửa sổ',
        onclick: closeModal,
      }, '×'),
    ),
    h('div', { class: 'form-grid week-task-time-grid' },
      field('Ngày', f.date),
      field('Giờ bắt đầu', f.start),
      h('label', { class: 'week-time-field' },
        h('span', { class: 'week-time-label' },
          h('span', { class: 'week-time-label-text' }, 'Kết thúc dự kiến'),
          f.part,
        ),
        f.end,
      ),
    ),
    mode === 'reschedule' ? null : field('Công việc', f.title),
    mode === 'reschedule' ? null : h('div', { class: 'category-field' },
      h('span', {}, 'Nhóm việc'),
      categoryPicker.control,
    ),
    mode === 'reschedule' ? null : h('div', { class: 'roadmap-field' },
      h('span', {}, 'Thuộc roadmap'),
      f.roadmap,
    ),
    mode === 'reschedule' ? null : field('Ghi chú', f.notes),
    h('div', { class: 'actions task-form-actions' },
      task && mode === 'edit'
        ? h('button', { type: 'button', class: 'danger task-form-delete', onclick: remove }, 'Xóa')
        : h('span', { class: 'task-form-actions-spacer', 'aria-hidden': 'true' }),
      h('div', { class: 'task-form-actions-main' },
        h('button', { type: 'button', onclick: closeModal }, 'Hủy'),
        submitBtn,
      ),
    ),
  ));
}
