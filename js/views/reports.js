// Tuần hiện tại là dữ liệu trực tiếp; các tuần đã chốt là snapshot bất biến.
import {
  buildReport,
  createReport,
  listReports,
  listReportReflections,
  listTasks,
  saveReportReflection,
} from '../db.js';
import { h, toast, fail, confirmDialog } from '../ui.js';
import {
  addDays,
  formatDateTime,
  fmtShort,
  fromISODate,
  mondayOf,
  toISODate,
} from '../utils/time.js';
import {
  categoryMinutes,
  formatHours,
  formatPercent,
  reportWeekKey,
  reportTrend,
  signed,
} from '../utils/reports.js';

const CATEGORY_LABELS = {
  study: 'Học tập',
  work: 'Công việc',
  family: 'Gia đình',
  roadmap: 'Roadmap',
  other: 'Khác',
};

let renderVersion = 0;

const shiftWeek = (weekStart, weeks) =>
  toISODate(addDays(fromISODate(weekStart), weeks * 7));
const hours = (minutes) => `${formatHours(minutes)} giờ`;
const percentage = (value, total) => formatPercent(value, total);
const actualHours = (data) => (
  data.minutes.actual_tasks ? Number(data.minutes.actual) / 60 : null
);

function storedCategoryMinutes(data) {
  if (data.categories && !Array.isArray(data.categories)) return data.categories;
  const categories = data.minutes.by_category;
  if (!Array.isArray(categories) || !categories.length) return null;
  return Object.fromEntries(categories.map((item) => [item.category, Number(item.minutes) || 0]));
}

async function loadWeekTasks(weekStart) {
  const end = toISODate(addDays(fromISODate(weekStart), 6));
  const tasks = await listTasks(weekStart, end);
  return tasks.filter((task) => task.status !== 'cancelled');
}

function trendElement(value) {
  return value
    ? h('small', { class: `trend trend-${value.tone}` }, value.text)
    : null;
}

function stat(label, value, sub, trendValue = null) {
  return h('div', { class: 'stat' },
    h('small', { class: 'muted' }, label),
    h('strong', {}, value),
    trendElement(trendValue),
    h('small', { class: 'muted' }, sub),
  );
}

function categoryBar(minutesByCategory) {
  if (!minutesByCategory) {
    return h('p', { class: 'muted' }, 'Báo cáo này chưa có dữ liệu phân bổ theo nhóm.');
  }
  const entries = Object.entries(minutesByCategory).filter(([, minutes]) => Number(minutes) > 0);
  const total = entries.reduce((sum, [, minutes]) => sum + Number(minutes), 0);
  if (!total) return h('p', { class: 'muted' }, 'Chưa có việc hoàn thành có thời lượng.');

  const segments = entries.map(([key, minutes]) => {
    const label = CATEGORY_LABELS[key] ?? CATEGORY_LABELS.other;
    const segment = h('span', {
      class: `cat-seg bar-${key}`,
      title: `${label}: ${hours(minutes)}`,
    });
    segment.style.flex = String(minutes);
    return segment;
  });

  return h('div', { class: 'cat-block' },
    h('div', {
      class: 'cat-bar',
      role: 'img',
      'aria-label': 'Phân bổ thời gian theo nhóm việc',
    }, segments),
    h('ul', { class: 'cat-legend' }, entries.map(([key, minutes]) => h('li', {},
      h('span', { class: `cat-dot bar-${key}` }),
      `${CATEGORY_LABELS[key] ?? CATEGORY_LABELS.other} · ${hours(minutes)} · ${Math.round((minutes / total) * 100)}%`,
    ))),
  );
}

function weekBody(data, previous, categories) {
  const prior = previous ?? null;
  const completionRate = data.tasks.total > 0 ? data.tasks.completion_rate : null;
  const previousCompletionRate = prior?.tasks.total > 0 ? prior.tasks.completion_rate : null;
  const roadmapRate = data.roadmap.total > 0 ? data.roadmap.percent : null;
  const previousRoadmapRate = prior?.roadmap?.total > 0 ? prior.roadmap.percent : null;
  const missedTrend = reportTrend(
    data.tasks.total > 0 ? data.tasks.missed : null,
    prior?.tasks.total > 0 ? prior.tasks.missed : null,
    {
      unit: 'việc',
      lowerIsBetter: true,
    },
  );
  return h('div', { class: 'report-body' },
    h('div', { class: 'stats' },
      stat(
        'Hoàn thành',
        percentage(data.tasks.completion_rate, data.tasks.total),
        `${data.tasks.done}/${data.tasks.total} việc`,
        reportTrend(completionRate, previousCompletionRate, { unit: 'điểm %' }),
      ),
      stat(
        'Thời gian thực tế',
        data.minutes.actual_tasks ? hours(data.minutes.actual) : '—',
        `${data.minutes.actual_tasks ?? 0}/${data.tasks.done} việc có ghi nhận · `
          + `ước tính ${hours(data.minutes.done)} / kế hoạch ${hours(data.minutes.planned)}`,
        reportTrend(actualHours(data), prior ? actualHours(prior) : null, { unit: 'giờ' }),
      ),
      stat(
        'Roadmap',
        percentage(data.roadmap.percent, data.roadmap.total),
        `${data.roadmap.done}/${data.roadmap.total} bài`,
        reportTrend(roadmapRate, previousRoadmapRate, { unit: 'điểm %' }),
      ),
      stat(
        'Bỏ lỡ',
        `${data.tasks.missed}`,
        `Dời ${data.tasks.rescheduled} việc`,
        missedTrend,
      ),
    ),
    h('h3', { class: 'cat-title' }, 'Phân bổ theo nhóm việc'),
    h('small', { class: 'muted cat-note' },
      'Chỉ tính việc đã xong; ưu tiên thời gian thực tế và dùng thời lượng dự kiến khi chưa có số thực tế.',
    ),
    categoryBar(categories),
    h('div', { class: 'report-insights' },
      missedBreakdown(data.tasks.outcomes_by_part ?? []),
      estimateInsight(data),
      roadmapBranches(data.roadmap.branches ?? []),
    ),
  );
}

function currentCard(weekStart, data, previous, categories, {
  live,
  report,
  reflection,
  onSave,
  onExport,
}) {
  const partial = data.is_partial ?? isReportPartial(weekStart);
  return h('article', { class: 'card report' },
    h('div', { class: 'report-head' },
      h('h2', {}, `Tuần từ ${fmtShort(fromISODate(weekStart))}`),
      h('span', {
        class: live ? 'report-live-badge' : 'report-partial-badge',
      }, live ? 'Đang chạy · chưa chốt' : partial ? 'Báo cáo tạm' : 'Đã chốt'),
      h('button', {
        type: 'button',
        class: 'report-export',
        onclick: onExport,
      }, 'Tải Markdown'),
    ),
    partial && !live
      ? h('p', { class: 'report-partial-note' },
        'Snapshot được tạo trước khi tuần kết thúc; dữ liệu về sau không được tự động cộng thêm.',
      )
      : null,
    weekBody(data, previous, categories),
    report ? reflectionEditor(reflection?.body ?? '', reflection?.updated_at, onSave) : null,
  );
}

function historyItem(report, previous, reflection, onSave, onExport) {
  const data = report.data;
  const key = reportWeekKey(report.week_start);
  const dateLabel = key ? fmtShort(fromISODate(key)) : String(report.week_start);
  const timeText = data.minutes.actual_tasks
    ? hours(data.minutes.actual)
    : 'chưa có giờ thực tế';
  return h('details', { class: 'card history' },
    h('summary', {},
      `Tuần từ ${dateLabel} · hoàn thành ${percentage(data.tasks.completion_rate, data.tasks.total)} · ${timeText}`,
    ),
    h('div', { class: 'history-body' },
      h('div', { class: 'report-card-heading' },
        h('span', { class: 'muted' }, data.is_partial ? 'Báo cáo tạm' : 'Snapshot đã chốt'),
        h('button', {
          type: 'button',
          class: 'report-export',
          onclick: onExport,
        }, 'Tải Markdown'),
      ),
      weekBody(data, previous, storedCategoryMinutes(data)),
      reflectionEditor(reflection?.body ?? '', reflection?.updated_at, onSave),
    ),
  );
}

function trendChart(reports) {
  const recent = reports.slice(0, 8).reverse();
  const maxActual = Math.max(1, ...recent.map((report) => Number(report.data.minutes.actual) || 0));
  return h('section', { class: 'card report-trend' },
    h('div', { class: 'report-section-heading' },
      h('h2', {}, 'Xu hướng theo tuần'),
      h('span', { class: 'muted' }, 'Tối đa 8 tuần gần nhất'),
    ),
    h('div', { class: 'report-trend-legend' },
      h('span', { class: 'report-legend-completion' }, 'Hoàn thành'),
      h('span', { class: 'report-legend-actual' }, 'Giờ thực tế'),
    ),
    h('div', { class: 'report-trend-list' }, recent.map((report) => {
      const data = report.data;
      const key = reportWeekKey(report.week_start);
      const rateWidth = Math.min(100, Math.max(0, Number(data.tasks.completion_rate) || 0));
      const actual = Number(data.minutes.actual) || 0;
      return h('div', { class: 'report-trend-row' },
        h('small', { class: 'report-trend-date' }, key ? fmtShort(fromISODate(key)) : String(report.week_start)),
        h('div', { class: 'report-trend-metric' },
          h('span', {}, percentage(data.tasks.completion_rate, data.tasks.total)),
          h('div', { class: 'report-trend-track', 'aria-label': 'Tỷ lệ hoàn thành' },
            h('div', { class: 'report-trend-fill report-trend-fill-completion', style: `width:${rateWidth}%` }),
          ),
        ),
        h('div', { class: 'report-trend-metric' },
          h('span', {}, data.minutes.actual_tasks ? `${formatHours(actual)} giờ` : '—'),
          h('div', { class: 'report-trend-track', 'aria-label': 'Thời gian thực tế' },
            h('div', {
              class: 'report-trend-fill report-trend-fill-actual',
              style: `width:${Math.min(100, actual / maxActual * 100)}%`,
            }),
          ),
        ),
      );
    })),
  );
}

function missedBreakdown(parts) {
  return h('section', { class: 'report-insight' },
    h('h3', {}, 'Việc bỏ lỡ / dời theo buổi'),
    parts.length
      ? h('div', { class: 'report-part-list' }, parts.map((part) =>
        h('div', { class: 'report-part-row' },
          h('strong', {}, part.part),
          h('span', {}, `Bỏ lỡ ${part.missed} · Dời ${part.rescheduled}`),
        ),
      ))
      : h('p', { class: 'muted report-no-data' }, 'Không có việc bỏ lỡ hoặc dời lịch.'),
  );
}

function estimateInsight(data) {
  const delta = data.minutes.average_actual_delta;
  const text = delta === null || delta === undefined
    ? 'Chưa đủ dữ liệu thực tế để so sánh.'
    : `Thực tế trung bình ${signed(delta, ' phút')} so với thời lượng dự kiến mỗi việc đã xong.`;
  return h('section', { class: 'report-insight' },
    h('h3', {}, 'Độ chính xác ước tính'),
    h('p', { class: 'report-insight-copy' }, text),
    h('small', { class: 'muted' },
      `Dự kiến ${data.tasks.total ? hours(data.minutes.planned) : '—'} · `
      + `đã xong ${data.tasks.done ? hours(data.minutes.done) : '—'}`,
    ),
  );
}

function roadmapBranches(branches) {
  return h('section', { class: 'report-insight' },
    h('h3', {}, 'Tiến độ roadmap theo nhánh'),
    branches.length
      ? h('div', { class: 'report-branch-list' }, branches.map((branch) => {
        const percent = Number(branch.percent);
        return h('div', { class: 'report-branch-row' },
          h('div', { class: 'report-branch-label' },
            h('span', { title: branch.title }, branch.title),
            h('small', {}, `${branch.done}/${branch.total} · ${percentage(branch.percent, branch.total)}`),
          ),
          h('div', { class: 'report-category-track' },
            h('div', {
              class: 'report-category-fill report-branch-fill',
              style: `width:${Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0}%`,
            }),
          ),
        );
      }))
      : h('p', { class: 'muted report-no-data' }, 'Chưa có nhánh roadmap.'),
  );
}

function reflectionEditor(body, updatedAt, onSave) {
  const status = h('small', { class: 'muted report-reflection-status' },
    updatedAt ? `Đã lưu ${formatDateTime(updatedAt)}` : 'Chưa có nhận xét',
  );
  const textarea = h('textarea', {
    rows: 3,
    maxlength: 10000,
    placeholder: 'Điều gì hiệu quả tuần này? Tuần sau bạn muốn điều chỉnh gì?',
  });
  textarea.value = body;

  return h('form', {
    class: 'report-reflection',
    onsubmit: async (event) => {
      event.preventDefault();
      const button = event.currentTarget.querySelector('button[type="submit"]');
      button.disabled = true;
      status.textContent = 'Đang lưu…';
      try {
        await onSave(textarea.value);
        status.textContent = `Đã lưu ${formatDateTime(new Date())}`;
        toast('Đã lưu nhận xét tuần.');
      } catch (err) {
        status.textContent = 'Lưu nhận xét thất bại';
        fail(err);
      } finally {
        button.disabled = false;
      }
    },
  },
  h('label', {}, h('span', {}, 'Nhận xét tuần này'), textarea),
  h('div', { class: 'report-reflection-actions' },
    status,
    h('button', { type: 'submit' }, 'Lưu nhận xét'),
  ));
}

function isReportPartial(weekStart) {
  const weekEnd = addDays(fromISODate(weekStart), 6);
  return toISODate(new Date()) <= toISODate(weekEnd);
}

function downloadMarkdown(weekStart, data, categories, reflection) {
  const key = reportWeekKey(weekStart);
  const categoryMinutesByKey = categories ?? storedCategoryMinutes(data);
  const categoryLines = categoryMinutesByKey
    ? Object.entries(categoryMinutesByKey)
      .filter(([, minutes]) => Number(minutes) > 0)
      .map(([category, minutes]) =>
        `- ${CATEGORY_LABELS[category] ?? CATEGORY_LABELS.other}: ${hours(minutes)}`)
    : ['- Chưa có dữ liệu phân bổ theo nhóm'];
  const branchLines = (data.roadmap.branches ?? []).map((branch) =>
    `- ${branch.title}: ${branch.done}/${branch.total} (${percentage(branch.percent, branch.total)})`);
  const lines = [
    `# Báo cáo tuần từ ${fmtShort(fromISODate(key))}`,
    '',
    (data.is_partial ?? isReportPartial(weekStart))
      ? '> Báo cáo tạm thời; tuần chưa kết thúc.'
      : '',
    '',
    '## Tổng quan',
    `- Công việc hoàn thành: ${percentage(data.tasks.completion_rate, data.tasks.total)} (${data.tasks.done}/${data.tasks.total})`,
    `- Thời gian thực tế: ${data.minutes.actual_tasks ? hours(data.minutes.actual) : 'Chưa ghi nhận'}`,
    `- Roadmap: ${percentage(data.roadmap.percent, data.roadmap.total)} (${data.roadmap.done}/${data.roadmap.total})`,
    `- Bỏ lỡ: ${data.tasks.missed} · Dời lịch: ${data.tasks.rescheduled}`,
    '',
    '## Phân bổ theo nhóm việc',
    ...categoryLines,
    '',
    '## Roadmap theo nhánh',
    ...(branchLines.length ? branchLines : ['- Chưa có nhánh roadmap']),
    '',
    '## Nhận xét',
    reflection?.body?.trim() || 'Chưa có nhận xét.',
    '',
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `bao-cao-tuan-${key}.md`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export async function render(root) {
  const version = ++renderVersion;
  const thisWeek = toISODate(mondayOf(new Date()));
  const prevWeek = shiftWeek(thisWeek, -1);
  const reports = await listReports();
  const byWeek = new Map(reports.map((report) => [reportWeekKey(report.week_start), report]));
  const currentReport = byWeek.get(thisWeek) ?? null;
  const isLive = !currentReport;
  const previousSnapshot = byWeek.get(prevWeek)?.data ?? null;

  const [liveData, thisTasks, previousData, reflections] = await Promise.all([
    isLive ? buildReport(thisWeek) : null,
    isLive ? loadWeekTasks(thisWeek) : [],
    previousSnapshot ?? buildReport(prevWeek),
    listReportReflections(reports.map((report) => report.id)),
  ]);
  if (version !== renderVersion) return;

  const currentData = currentReport?.data ?? liveData;
  const reportCategories = storedCategoryMinutes(currentData);
  const comparisonPrevious = {
    ...previousData,
    roadmap: previousSnapshot?.roadmap ?? null,
  };
  const currentCategories = reportCategories
    ?? (isLive ? categoryMinutes(thisTasks) : null);
  const reflectionByReport = new Map(reflections.map((reflection) => [reflection.report_id, reflection]));
  let currentReflection = currentReport
    ? reflectionByReport.get(currentReport.id)
    : null;
  const onSaveCurrent = currentReport
    ? async (body) => {
      const saved = await saveReportReflection(currentReport.id, body);
      reflectionByReport.set(currentReport.id, saved);
      currentReflection = saved;
    }
    : null;

  const history = reports
    .filter((report) => reportWeekKey(report.week_start) !== thisWeek)
    .sort((a, b) => reportWeekKey(b.week_start).localeCompare(reportWeekKey(a.week_start)));
  const trendReports = currentReport
    ? reports
    : [{ week_start: thisWeek, data: currentData }, ...reports]
      .sort((a, b) => reportWeekKey(b.week_start).localeCompare(reportWeekKey(a.week_start)));

  const nodes = [
    h('div', { class: 'toolbar report-toolbar' },
      h('div', { class: 'report-toolbar-copy' },
        h('strong', {}, 'Báo cáo cuối tuần'),
        h('small', { class: 'muted' }, 'Tuần hiện tại cập nhật trực tiếp cho đến khi được chốt.'),
      ),
      h('button', {
        class: 'primary',
        disabled: !isLive,
        onclick: () => generate(root, thisWeek),
      }, isLive ? 'Chốt báo cáo tuần này' : 'Báo cáo tuần này đã được chốt'),
    ),
    trendReports.length > 1 ? trendChart(trendReports) : null,
    currentCard(thisWeek, currentData, comparisonPrevious, currentCategories, {
      live: isLive,
      report: currentReport,
      reflection: currentReflection,
      onSave: onSaveCurrent,
      onExport: () => downloadMarkdown(thisWeek, currentData, currentCategories, currentReflection),
    }),
    history.length ? h('h3', { class: 'history-title' }, 'Các tuần đã chốt') : null,
    history.map((report) => {
      const key = reportWeekKey(report.week_start);
      const prior = byWeek.get(shiftWeek(key, -1))?.data ?? null;
      let reflection = reflectionByReport.get(report.id);
      return historyItem(
        report,
        prior,
        reflection,
        async (body) => {
          const saved = await saveReportReflection(report.id, body);
          reflectionByReport.set(report.id, saved);
          reflection = saved;
        },
        () => downloadMarkdown(report.week_start, report.data, storedCategoryMinutes(report.data), reflection),
      );
    }),
  ];
  root.replaceChildren(...nodes.flat().filter(Boolean));
}

async function generate(root, weekStart) {
  try {
    if (isReportPartial(weekStart) && !await confirmDialog(
      'Tuần này chưa kết thúc. Chốt ngay sẽ lưu snapshot tạm thời, không thể tạo lại. Tiếp tục?',
      { title: 'Chốt báo cáo tạm thời', confirmLabel: 'Chốt báo cáo' },
    )) return;
    const data = await buildReport(weekStart);
    const report = await createReport(weekStart, data);
    toast(report ? 'Đã chốt báo cáo tuần này.' : 'Báo cáo đã tồn tại; snapshot được giữ nguyên.');
    await render(root);
  } catch (err) {
    fail(err);
  }
}
