// Lịch tháng và năm: sự kiện và công việc theo ngày.
import {
  listEvents, createEvent, updateEvent, deleteEvent, listTasks,
} from '../db.js';
import {
  h, field, openModal, closeModal, toast, fail, calendarPicker, confirmDialog,
} from '../ui.js';
import {
  toISODate, fromISODate, addDays, mondayOf, pad, fmtShort, fmtFull,
} from '../utils/time.js';

const MONTH_NAMES = Array.from({ length: 12 }, (_, i) => `Tháng ${i + 1}`);
const WEEKDAY_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const TASK_CATEGORY_LABEL = {
  study: 'Học tập',
  work: 'Công việc',
  family: 'Gia đình',
  roadmap: 'Roadmap',
  other: 'Khác',
};

let mode = 'month';
let cursor = new Date();
cursor.setDate(1);
let selectedDayKey = toISODate(new Date());
let renderVersion = 0;
const rangeCache = new Map();

export async function render(root, { refresh = true } = {}) {
  const version = ++renderVersion;
  if (refresh) rangeCache.clear();

  const controls = toolbar(root);
  const content = mode === 'month'
    ? await monthView(root, version)
    : await yearView(root, version);
  if (version !== renderVersion) return;
  root.replaceChildren(controls, ...content);
}

async function redraw(root) {
  await render(root, { refresh: false });
}

function invalidateCalendarCache() {
  rangeCache.clear();
}

async function loadCalendarRange(start, end) {
  const key = `${start}:${end}`;
  if (rangeCache.has(key)) return rangeCache.get(key);

  const request = Promise.all([
    listEvents(start, end),
    listTasks(start, end),
  ]).then(([events, tasks]) => ({ events, tasks }));
  rangeCache.set(key, request);
  try {
    return await request;
  } catch (err) {
    if (rangeCache.get(key) === request) rangeCache.delete(key);
    throw err;
  }
}

function shift(amount) {
  if (mode === 'month') cursor = new Date(cursor.getFullYear(), cursor.getMonth() + amount, 1);
  else cursor = new Date(cursor.getFullYear() + amount, 0, 1);
  selectedDayKey = null;
}

function toolbar(root) {
  const title = mode === 'month'
    ? `${MONTH_NAMES[cursor.getMonth()]} ${cursor.getFullYear()}`
    : `Năm ${cursor.getFullYear()}`;
  const go = (fn) => async () => {
    fn();
    try { await redraw(root); } catch (err) { fail(err); }
  };
  const yearInput = h('input', {
    type: 'number',
    min: 1900,
    max: 9999,
    value: cursor.getFullYear(),
    'aria-label': 'Năm',
  });
  const monthSelect = mode === 'month'
    ? h('select', { 'aria-label': 'Tháng' }, MONTH_NAMES.map((name, month) => h('option', {
      value: month,
      selected: month === cursor.getMonth() ? true : null,
    }, name)))
    : null;
  const picker = h('div', { class: 'calendar-picker hidden' },
    monthSelect ? field('Tháng', monthSelect) : null,
    field('Năm', yearInput),
    h('button', {
      type: 'button',
      class: 'primary',
      onclick: async () => {
        const year = Number(yearInput.value);
        if (!Number.isInteger(year) || year < 1900 || year > 9999) {
          toast('Năm phải nằm trong khoảng 1900–9999.');
          return;
        }
        cursor = new Date(year, monthSelect ? Number(monthSelect.value) : 0, 1);
        selectedDayKey = null;
        try { await redraw(root); } catch (err) { fail(err); }
      },
    }, 'Đi tới'),
  );
  const titleButton = h('button', {
    class: 'calendar-title',
    type: 'button',
    'aria-expanded': 'false',
    onclick: (event) => {
      const open = picker.classList.toggle('hidden') === false;
      event.currentTarget.setAttribute('aria-expanded', String(open));
    },
  }, title, h('span', { 'aria-hidden': 'true' }, '▾'));
  const titleWrap = h('div', { class: 'calendar-title-wrap' }, titleButton, picker);

  return h('div', { class: 'toolbar calendar-toolbar' },
    h('div', { class: 'seg calendar-mode' },
      h('button', {
        class: mode === 'month' ? 'active' : null,
        onclick: go(() => { mode = 'month'; }),
      }, 'Tháng'),
      h('button', {
        class: mode === 'year' ? 'active' : null,
        onclick: go(() => { mode = 'year'; }),
      }, 'Năm'),
    ),
    h('div', { class: 'calendar-nav' },
      h('button', { type: 'button', 'aria-label': 'Thời gian trước', onclick: go(() => shift(-1)) }, '‹'),
      titleWrap,
      h('button', { type: 'button', 'aria-label': 'Thời gian tiếp theo', onclick: go(() => shift(1)) }, '›'),
      h('button', {
        type: 'button',
        class: 'calendar-today',
        onclick: go(() => {
          const today = new Date();
          cursor = new Date(today.getFullYear(), mode === 'month' ? today.getMonth() : 0, 1);
          selectedDayKey = toISODate(today);
        }),
      }, 'Hôm nay'),
    ),
    h('button', {
      class: 'primary calendar-add-event',
      onclick: () => openEventForm(root, selectedDayKey ?? toISODate(new Date())),
    }, '+ Sự kiện'),
  );
}

function group(list, keyFn) {
  const map = new Map();
  for (const item of list) {
    const key = keyFn(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
}

function itemsForDay(eventsByDay, tasksByDay, key) {
  const tasks = (tasksByDay.get(key) ?? []).map((task) => ({ type: 'task', item: task }));
  const events = (eventsByDay.get(key) ?? []).map((event) => ({ type: 'event', item: event }));
  return [
    ...tasks.sort((a, b) => a.item.start_time.localeCompare(b.item.start_time)),
    ...events,
  ];
}

async function monthView(root, version) {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const start = mondayOf(first);
  const end = addDays(start, 41);
  const { events, tasks } = await loadCalendarRange(toISODate(start), toISODate(end));
  if (version !== renderVersion) return [];
  const eventsByDay = group(events, (event) => event.event_date);
  const tasksByDay = group(tasks.filter((task) => task.status !== 'cancelled'), (task) => task.task_date);
  const todayKey = toISODate(new Date());

  if (selectedDayKey && (selectedDayKey < toISODate(start) || selectedDayKey > toISODate(end))) {
    selectedDayKey = null;
  }
  const cells = Array.from({ length: 42 }, (_, index) => {
    const date = addDays(start, index);
    const key = toISODate(date);
    const items = itemsForDay(eventsByDay, tasksByDay, key);
    const classes = ['day'];
    if (date.getMonth() !== cursor.getMonth()) classes.push('other');
    if (key === todayKey) classes.push('today');
    if (key === selectedDayKey) classes.push('selected');
    const visible = items.slice(0, 3);
    return h('div', {
      class: classes.join(' '),
      role: 'button',
      tabindex: 0,
      'aria-label': `${fmtFull(date)}, ${items.length} mục`,
      onclick: () => selectDay(root, key),
      onkeydown: (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          selectDay(root, key);
        }
      },
    },
      h('div', { class: 'day-heading' },
        h('span', { class: 'day-num' }, String(date.getDate())),
        h('span', { class: 'day-add', 'aria-hidden': 'true' }, '+'),
      ),
      h('div', { class: 'day-items' },
        visible.map((entry) => monthItem(entry)),
        items.length > visible.length
          ? h('small', { class: 'day-more' }, `+${items.length - visible.length} nữa`)
          : null,
      ),
    );
  });

  const monthKey = `${cursor.getFullYear()}-${pad(cursor.getMonth() + 1)}`;
  const monthEvents = events.filter((event) => event.event_date.startsWith(monthKey));
  const monthTasks = tasks.filter((task) => task.task_date.startsWith(monthKey)
    && task.status !== 'cancelled');
  const busiest = findBusiestDay(monthEvents, monthTasks);
  return [
    h('div', { class: 'calendar-summary' },
      h('span', {}, `${monthEvents.length} sự kiện · ${monthTasks.length} công việc`),
      busiest
        ? h('button', {
          type: 'button',
          class: 'calendar-summary-link',
          onclick: () => selectDay(root, busiest.key),
        }, `Ngày bận nhất: ${fmtShort(fromISODate(busiest.key))} · ${busiest.count} mục`)
        : h('span', { class: 'muted' }, 'Chưa có mục nào trong tháng'),
      selectedDayKey
        ? h('a', {
          class: 'calendar-week-link',
          href: `?view=week&date=${encodeURIComponent(selectedDayKey)}`,
        }, 'Xem tuần của ngày chọn')
        : null,
    ),
    h('div', { class: 'calendar-layout' },
      h('div', { class: 'month-grid' },
        WEEKDAY_SHORT.map((day) => h('div', { class: 'mh' }, day)),
        cells,
      ),
      dayPanel(root, selectedDayKey, eventsByDay, tasksByDay),
    ),
  ];
}

function monthItem(entry) {
  if (entry.type === 'event') {
    return h('div', {
      class: 'day-event day-event-type',
      title: `Sự kiện cả ngày · ${entry.item.title}`,
    }, `Sự kiện · ${entry.item.title}`);
  }
  const category = entry.item.category ?? 'other';
  const overnightLabel = entry.item.end_time < entry.item.start_time ? ' (+1 ngày)' : '';
  return h('div', {
    class: `day-event day-task category-${category}`,
    title: `Công việc ${entry.item.start_time.slice(0, 5)}–${entry.item.end_time.slice(0, 5)}${overnightLabel} · ${entry.item.title}`,
  }, `${entry.item.start_time.slice(0, 5)} · ${entry.item.title}`);
}

function findBusiestDay(events, tasks) {
  const counts = new Map();
  for (const item of [...events, ...tasks]) {
    const key = item.event_date ?? item.task_date;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))[0] ?? null;
}

function dayPanel(root, key, eventsByDay, tasksByDay) {
  if (!key) {
    return h('aside', { class: 'calendar-day-panel calendar-day-empty' },
      h('h2', {}, 'Chi tiết ngày'),
      h('p', { class: 'muted' }, 'Chọn một ngày trên lịch để xem lịch trình và thêm sự kiện.'),
    );
  }
  const events = eventsByDay.get(key) ?? [];
  const tasks = tasksByDay.get(key) ?? [];
  const titleInput = h('input', {
    type: 'text',
    placeholder: 'Tên sự kiện cả ngày',
    'aria-label': 'Tên sự kiện mới',
    required: true,
  });
  const taskList = tasks.length
    ? h('div', { class: 'calendar-panel-items' },
      tasks.map((task) => h('div', {
        class: `calendar-panel-item task-item category-${task.category ?? 'other'}`,
      },
        h('strong', {}, task.title),
        h('small', {}, `${task.start_time.slice(0, 5)}–${task.end_time.slice(0, 5)}`
          + `${task.end_time < task.start_time ? ' · qua ngày hôm sau' : ''}`
          + ` · ${TASK_CATEGORY_LABEL[task.category] ?? 'Khác'}`),
      )),
    )
    : h('p', { class: 'calendar-no-items' }, 'Không có công việc được lên lịch.');
  const eventList = events.length
    ? h('div', { class: 'calendar-panel-items' },
      events.map((event) => h('button', {
        type: 'button',
        class: 'calendar-panel-item event-item',
        onclick: () => openEventForm(root, key, event),
      },
        h('strong', {}, event.title),
        h('small', {}, 'Sự kiện cả ngày'),
        event.notes ? h('small', {}, event.notes) : null,
        h('small', {}, `Nhắc trước ${event.remind_days} ngày`),
      )),
    )
    : h('p', { class: 'calendar-no-items' }, 'Không có sự kiện trong ngày này.');
  const quickAdd = h('form', {
    class: 'calendar-quick-add',
    onsubmit: async (event) => {
      event.preventDefault();
      const title = titleInput.value.trim();
      if (!title) {
        titleInput.focus();
        return;
      }
      try {
        await createEvent({
          event_date: key,
          title,
          notes: null,
          remind_days: 3,
        });
        invalidateCalendarCache();
        toast('Đã thêm sự kiện.');
        await redraw(root);
      } catch (err) {
        fail(err);
      }
    },
  },
    titleInput,
    h('button', { type: 'submit', class: 'primary' }, 'Thêm'),
    h('button', {
      type: 'button',
      onclick: () => openEventForm(root, key),
    }, 'Tùy chọn'),
  );
  return h('aside', { class: 'calendar-day-panel' },
    h('div', { class: 'calendar-panel-heading' },
      h('div', {},
        h('p', { class: 'muted' }, 'Lịch trình'),
        h('h2', {}, fmtFull(fromISODate(key))),
      ),
      h('a', {
        class: 'calendar-week-link',
        href: `?view=week&date=${encodeURIComponent(key)}`,
      }, 'Tuần'),
    ),
    h('p', { class: 'calendar-panel-caption' },
      'Công việc có khung giờ; sự kiện được ghi nhận theo ngày.',
    ),
    h('section', { class: 'calendar-panel-section' },
      h('h3', {}, `Công việc (${tasks.length})`),
      taskList,
    ),
    h('section', { class: 'calendar-panel-section' },
      h('h3', {}, `Sự kiện trong ngày (${events.length})`),
      eventList,
    ),
    h('section', { class: 'calendar-quick-add-section' },
      h('h3', {}, 'Thêm sự kiện cả ngày'),
      quickAdd,
    ),
  );
}

function selectDay(root, key) {
  selectedDayKey = key;
  redraw(root).catch(fail);
}

async function yearView(root, version) {
  const year = cursor.getFullYear();
  const { events, tasks } = await loadCalendarRange(`${year}-01-01`, `${year}-12-31`);
  if (version !== renderVersion) return [];
  const eventsByMonth = group(events, (event) => event.event_date.slice(0, 7));
  const tasksByMonth = group(tasks.filter((task) => task.status !== 'cancelled'), (task) => task.task_date.slice(0, 7));
  const daysWithItems = new Set([
    ...events.map((event) => event.event_date),
    ...tasks.filter((task) => task.status !== 'cancelled').map((task) => task.task_date),
  ]);
  const todayKey = toISODate(new Date());

  return [h('div', { class: 'year-grid' },
    Array.from({ length: 12 }, (_, month) => {
      const monthKey = `${year}-${pad(month + 1)}`;
      const monthEvents = eventsByMonth.get(monthKey) ?? [];
      const monthTasks = tasksByMonth.get(monthKey) ?? [];
      const first = new Date(year, month, 1);
      const start = mondayOf(first);
      const miniDays = Array.from({ length: 42 }, (_, index) => {
        const date = addDays(start, index);
        const key = toISODate(date);
        const hasItems = daysWithItems.has(key);
        const isCurrentMonth = date.getMonth() === month;
        return h('button', {
          type: 'button',
          class: `mini-day${isCurrentMonth ? '' : ' other'}${key === todayKey ? ' today' : ''}${hasItems ? ' has-items' : ''}`,
          'aria-label': fmtFull(date),
          title: fmtFull(date),
          onclick: () => {
            mode = 'month';
            cursor = new Date(date.getFullYear(), date.getMonth(), 1);
            selectedDayKey = key;
            redraw(root).catch(fail);
          },
        }, String(date.getDate()));
      });
      return h('section', { class: 'year-month' },
        h('button', {
          type: 'button',
          class: 'mini-month-title',
          onclick: () => {
            mode = 'month';
            cursor = first;
            selectedDayKey = null;
            redraw(root).catch(fail);
          },
        },
          h('strong', {}, MONTH_NAMES[month]),
          h('small', {}, `${monthEvents.length} sự kiện · ${monthTasks.length} việc`),
        ),
        h('div', { class: 'mini-calendar' },
          WEEKDAY_SHORT.map((day) => h('span', { class: 'mini-weekday' }, day)),
          miniDays,
        ),
      );
    }),
  )];
}

function openEventForm(root, dateKey, event = null) {
  const f = {
    date: calendarPicker({
      value: event?.event_date ?? dateKey,
      ariaLabel: 'Ngày sự kiện',
    }),
    title: h('input', { type: 'text', placeholder: 'Tên sự kiện', value: event?.title ?? '', required: true }),
    notes: h('textarea', { rows: 4 }, event?.notes ?? ''),
    remind: h('select', {}, [2, 3].map((n) => h('option', {
      value: n,
      selected: (event?.remind_days ?? 3) === n ? true : null,
    }, `Nhắc trước ${n} ngày`))),
  };

  const save = async (e) => {
    e.preventDefault();
    const payload = {
      event_date: f.date.value,
      title: f.title.value.trim(),
      notes: f.notes.value.trim() || null,
      remind_days: Number(f.remind.value),
    };
    try {
      if (event) await updateEvent(event.id, payload);
      else await createEvent(payload);
      invalidateCalendarCache();
      toast('Đã lưu sự kiện.');
      closeModal();
      await redraw(root);
    } catch (err) {
      fail(err);
    }
  };

  const remove = async () => {
    if (!await confirmDialog(`Xóa sự kiện "${event.title}"?`, {
      confirmLabel: 'Xóa sự kiện',
      danger: true,
    })) return;
    try {
      await deleteEvent(event.id);
      invalidateCalendarCache();
      toast('Đã xóa sự kiện.');
      closeModal();
      await redraw(root);
    } catch (err) {
      fail(err);
    }
  };

  openModal(h('form', { class: 'form', onsubmit: save },
    h('h2', {}, event ? 'Sửa sự kiện' : 'Sự kiện mới'),
    field('Ngày', f.date),
    field('Tên sự kiện', f.title),
    field('Ghi chú: cần làm gì trong ngày này', f.notes),
    field('Nhắc trước', f.remind),
    h('div', { class: 'actions' },
      event ? h('button', { type: 'button', class: 'danger', onclick: remove }, 'Xóa') : null,
      h('button', { type: 'button', onclick: closeModal }, 'Hủy'),
      h('button', { type: 'submit', class: 'primary' }, 'Lưu'),
    ),
  ));
}
