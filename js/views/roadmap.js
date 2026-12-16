// Roadmap học tập: dự án → khóa học → chương → bài học.
import {
  listRoadmapNodes, createRoadmapNode, updateRoadmapNode, deleteRoadmapNode,
} from '../db.js';
import { h, field, openModal, closeModal, toast, fail, confirmDialog, selectPicker } from '../ui.js';
import { ROOT, buildChildren, indexById, summarize } from '../utils/roadmap.js';

const KIND_LABEL = { project: 'Dự án', course: 'Khóa học', chapter: 'Chương', lesson: 'Bài học' };
const STATUS_LABEL = { todo: 'Chưa học', done: 'Đã xong', skipped: 'Bỏ qua' };
const CHILD_KINDS = {
  project: ['course'],
  course: ['chapter', 'lesson'],
  chapter: ['lesson'],
  lesson: [],
};
const FILTERS = [
  { key: 'all', label: 'Tất cả' },
  { key: 'todo', label: 'Chưa xong' },
  { key: 'done', label: 'Đã xong' },
];

let expandedIds = new Set();
let expansionInitialized = false;
let activeFilter = 'all';
let nodesPromise = null;
let renderVersion = 0;

export async function render(root, { refresh = true } = {}) {
  const version = ++renderVersion;
  if (refresh) nodesPromise = null;
  const nodes = await loadNodes();
  if (version !== renderVersion) return;
  const children = buildChildren(nodes);
  const byId = indexById(nodes);
  const parentIds = nodes.filter((node) => children.get(node.id)?.length).map((node) => node.id);
  if (!expansionInitialized) {
    expandedIds = new Set(parentIds);
    expansionInitialized = true;
  } else {
    const nodeIds = new Set(nodes.map((node) => node.id));
    expandedIds = new Set([...expandedIds].filter((id) => nodeIds.has(id)));
  }
  const visibleIds = matchingNodeIds(nodes, children, activeFilter);
  const overall = summarize(nodes);
  const completedLessons = estimatedLessonTotals(nodes, children);
  const allExpanded = parentIds.every((id) => expandedIds.has(id));

  root.replaceChildren(
    h('section', { class: 'card roadmap-overview' },
      h('div', { class: 'roadmap-overview-heading' },
        h('div', {},
          h('h2', { class: 'roadmap-overall-title' }, `Tiến độ tổng thể: ${overall.percent}%`),
          h('p', { class: 'muted roadmap-overall-count' }, `${overall.done}/${overall.total} bài`),
        ),
        completedLessons.count
          ? h('div', { class: 'roadmap-time-total' },
            h('strong', {}, `${completedLessons.done}/${completedLessons.total} phút`),
            h('small', {}, `ước tính đã hoàn thành · ${(completedLessons.total / 60).toFixed(1)} giờ tổng`),
          )
          : null,
      ),
      h('div', { class: 'bar' }, h('span', { style: `width:${overall.percent}%` })),
    ),
    h('div', { class: 'toolbar roadmap-toolbar' },
      h('div', { class: 'seg roadmap-filter', role: 'group', 'aria-label': 'Lọc trạng thái' },
        FILTERS.map(({ key, label }) => h('button', {
          type: 'button',
          class: activeFilter === key ? 'active' : null,
          'aria-pressed': activeFilter === key ? 'true' : 'false',
          onclick: () => {
            activeFilter = key;
            if (key !== 'all') {
              for (const id of parentIds) expandedIds.add(id);
            }
            redraw(root).catch(fail);
          },
        }, label)),
      ),
      h('button', {
        type: 'button',
        class: 'ghost roadmap-expand-all',
        disabled: parentIds.length === 0,
        onclick: () => {
          expandedIds = allExpanded ? new Set() : new Set(parentIds);
          redraw(root).catch(fail);
        },
      }, allExpanded ? 'Thu gọn tất cả' : 'Mở tất cả'),
      h('button', {
        class: 'primary roadmap-add-project',
        onclick: () => openNodeForm(root, { parentId: null, nodes }),
      }, '+ Dự án'),
    ),
    h('div', { class: 'tree' },
      renderChildren(root, nodes, children, byId, ROOT, visibleIds),
    ),
  );
}

async function redraw(root) {
  await render(root, { refresh: false });
}

async function loadNodes() {
  if (!nodesPromise) {
    const request = listRoadmapNodes();
    const cached = request.catch((err) => {
      if (nodesPromise === cached) nodesPromise = null;
      throw err;
    });
    nodesPromise = cached;
  }
  return nodesPromise;
}

function invalidateNodesCache() {
  nodesPromise = null;
}

function matchingNodeIds(nodes, children, filter) {
  if (filter === 'all') return new Set(nodes.map((node) => node.id));
  const visible = new Set();
  const visit = (node) => {
    const kids = children.get(node.id) ?? [];
    const hasVisibleChild = kids.map(visit).some(Boolean);
    const matches = kids.length === 0
      && (filter === 'done' ? node.status === 'done' : node.status !== 'done');
    if (matches || hasVisibleChild) visible.add(node.id);
    return matches || hasVisibleChild;
  };
  (children.get(ROOT) ?? []).forEach(visit);
  return visible;
}

function estimatedLessonTotals(nodes, children) {
  const lessons = nodes.filter((node) =>
    node.kind === 'lesson'
    && !children.get(node.id)?.length
    && node.status !== 'skipped'
    && node.estimated_minutes !== null
    && node.estimated_minutes !== undefined
    && Number.isFinite(Number(node.estimated_minutes))
    && Number(node.estimated_minutes) > 0,
  );
  const total = lessons.reduce((sum, node) => sum + Number(node.estimated_minutes), 0);
  const done = lessons
    .filter((node) => node.status === 'done')
    .reduce((sum, node) => sum + Number(node.estimated_minutes), 0);
  return { count: lessons.length, done, total };
}

function renderChildren(root, nodes, children, byId, parentKey, visibleIds, depth = 0) {
  return (children.get(parentKey) ?? [])
    .filter((node) => visibleIds.has(node.id))
    .map((node) => {
      const kids = children.get(node.id) ?? [];
      const visibleKids = kids.filter((child) => visibleIds.has(child.id));
      const progress = kids.length ? summarize(nodes, node.id) : null;
      const expanded = expandedIds.has(node.id);
      return h('div', { class: 'node-block' },
        nodeRow(root, nodes, byId, node, depth, progress, visibleKids.length > 0, expanded),
        expanded
          ? h('div', { class: 'node-children' },
            renderChildren(root, nodes, children, byId, node.id, visibleIds, depth + 1),
          )
          : null,
      );
    });
}

function nodeRow(root, nodes, byId, node, depth, progress, hasVisibleChildren, expanded) {
  const hasChildren = hasVisibleChildren;
  const mayAddChild = (CHILD_KINDS[node.kind] ?? []).length > 0;
  const parentNode = byId.get(node.parent_id) ?? null;
  const openEdit = () => openNodeForm(root, { node, nodes, parentNode });
  const addChild = () => openNodeForm(root, { parentId: node.id, parentNode: node, nodes });
  const editAction = () => h('button', {
    type: 'button',
    class: 'ghost',
    onclick: openEdit,
  }, 'Sửa');
  const addAction = () => h('button', {
    type: 'button',
    class: 'ghost',
    onclick: addChild,
  }, '+ Mục con');
  const removeAction = () => h('button', {
    type: 'button',
    class: 'danger',
    onclick: () => removeNode(root, node),
  }, 'Xóa');
  return h('div', {
    class: `node node-row ${node.status}`,
    'data-depth': depth,
  },
    hasChildren
      ? h('button', {
        type: 'button',
        class: 'node-toggle',
        'aria-label': `${expanded ? 'Thu gọn' : 'Mở rộng'} ${node.title}`,
        'aria-expanded': expanded ? 'true' : 'false',
        disabled: !hasVisibleChildren,
        onclick: () => {
          if (expanded) expandedIds.delete(node.id);
          else expandedIds.add(node.id);
          redraw(root).catch(fail);
        },
      }, expanded ? '▾' : '▸')
      : h('span', { class: 'node-toggle-spacer', 'aria-hidden': 'true' }),
    !hasChildren && (node.status === 'done' || node.status === 'todo')
      ? h('label', { class: 'node-checkbox-control' },
        h('input', {
          type: 'checkbox',
          checked: node.status === 'done' ? true : null,
          'aria-label': `${node.status === 'done' ? 'Đánh dấu chưa xong' : 'Đánh dấu đã xong'}: ${node.title}`,
          onchange: async (event) => {
            try {
              await updateRoadmapNode(node.id, { status: event.target.checked ? 'done' : 'todo' });
              invalidateNodesCache();
              await redraw(root);
            } catch (err) {
              fail(err);
            }
          },
        }),
      )
      : h('span', { class: 'node-status-spacer', 'aria-hidden': 'true' }),
    h('span', { class: `node-kind kind-${node.kind}` }, KIND_LABEL[node.kind] ?? ''),
    h('span', { class: 'node-title', title: node.title }, node.title),
    node.estimated_minutes !== null && node.estimated_minutes !== undefined
      ? h('small', { class: 'node-estimate' }, `${node.estimated_minutes} phút`)
      : null,
    node.status === 'skipped' ? h('small', { class: 'node-skipped' }, STATUS_LABEL.skipped) : null,
    progress && progress.total
      ? h('div', {
        class: 'node-progress',
        title: `${progress.done}/${progress.total} bài đã xong (${progress.percent}%)`,
      },
        h('span', { class: 'node-progress-count' }, `${progress.done}/${progress.total} (${progress.percent}%)`),
        h('span', { class: 'node-progress-bar' },
          h('span', { style: `width:${progress.percent}%` }),
        ),
      )
      : null,
    h('div', { class: 'node-actions' },
      editAction(),
      mayAddChild ? addAction() : null,
    ),
    h('details', { class: 'node-action-menu' },
      h('summary', { 'aria-label': `Thao tác ${node.title}` }, '•••'),
      h('div', { class: 'node-action-menu-items' },
        editAction(),
        mayAddChild ? addAction() : null,
        removeAction(),
      ),
    ),
  );
}

async function removeNode(root, node, closeDialog = false) {
  if (!await confirmDialog(`Xóa "${node.title}" và toàn bộ mục con?`, {
    confirmLabel: 'Xóa mục',
    danger: true,
  })) return;
  try {
    await deleteRoadmapNode(node.id);
    invalidateNodesCache();
    expandedIds.delete(node.id);
    toast('Đã xóa.');
    if (closeDialog) closeModal();
    await redraw(root);
  } catch (err) {
    fail(err);
  }
}

function suggestedKinds(parentNode, node, nodes) {
  const parent = parentNode ?? (node?.parent_id
    ? nodes.find((item) => item.id === node.parent_id) ?? null
    : null);
  const kinds = parent ? [...(CHILD_KINDS[parent.kind] ?? [])] : ['project'];
  if (node?.kind && !kinds.includes(node.kind)) kinds.push(node.kind);
  return {
    kinds,
    suggested: node?.kind ?? kinds[0] ?? 'lesson',
    parent,
  };
}

function openNodeForm(root, { node = null, parentId = null, parentNode = null, nodes = [] } = {}) {
  const suggestion = suggestedKinds(parentNode, node, nodes);
  const kindPicker = selectPicker({
    value: suggestion.suggested,
    options: Object.fromEntries(suggestion.kinds.map((kind) => [kind, KIND_LABEL[kind]])),
    label: 'Loại',
  });
  const statusPicker = selectPicker({
    value: node?.status ?? 'todo',
    options: STATUS_LABEL,
    label: 'Trạng thái',
  });
  const f = {
    kind: kindPicker.input,
    title: h('input', { type: 'text', value: node?.title ?? '', required: true, placeholder: 'Tên' }),
    minutes: h('input', { type: 'number', min: '0', step: '1', value: node?.estimated_minutes ?? '', placeholder: 'Ví dụ: 90' }),
    status: statusPicker.input,
  };
  const parentKind = suggestion.parent?.kind;
  const kindHint = parentKind
    ? `Gợi ý dưới ${KIND_LABEL[parentKind]}: ${(CHILD_KINDS[parentKind] ?? []).map((kind) => KIND_LABEL[kind]).join(' hoặc ') || 'không thêm cấp con'}.`
    : 'Mục ở cấp cao nhất thường là dự án.';
  const canAddAnother = !node && parentKind === 'chapter';

  const save = async (event, addAnother = false) => {
    event.preventDefault();
    const title = f.title.value.trim();
    const estimatedMinutes = f.minutes.value.trim() ? Number(f.minutes.value) : null;
    if (!title) {
      fail(new Error('Nhập tên mục.'));
      f.title.focus();
      return;
    }
    if (estimatedMinutes !== null
      && (!Number.isSafeInteger(estimatedMinutes) || estimatedMinutes < 0)) {
      fail(new Error('Thời gian ước tính phải là số nguyên không âm.'));
      f.minutes.focus();
      return;
    }
    const payload = {
      kind: f.kind.value,
      title,
      status: f.status.value,
      estimated_minutes: estimatedMinutes,
    };
    try {
      if (node) await updateRoadmapNode(node.id, payload);
      else {
        await createRoadmapNode({ ...payload, parent_id: parentId });
        if (parentId) expandedIds.add(parentId);
      }
      invalidateNodesCache();
      if (addAnother) {
        f.title.value = '';
        f.minutes.value = '';
        statusPicker.setValue('todo');
        toast('Đã lưu bài học. Có thể nhập bài tiếp theo.');
        await redraw(root);
        f.title.focus();
        return;
      }
      toast('Đã lưu.');
      closeModal();
      await redraw(root);
    } catch (err) {
      fail(err);
    }
  };

  openModal(h('form', { class: 'form', onsubmit: (event) => save(event) },
    h('h2', {}, node ? 'Sửa mục' : 'Mục mới'),
    field('Loại', kindPicker.control),
    h('small', { class: 'muted roadmap-kind-hint' }, kindHint),
    field('Tên', f.title),
    field('Thời gian ước tính (phút)', f.minutes),
    field('Trạng thái', statusPicker.control),
    h('div', { class: 'actions' },
      canAddAnother
        ? h('button', {
          type: 'button',
          class: 'roadmap-save-next',
          onclick: (event) => save(event, true),
        }, 'Lưu & thêm tiếp')
        : null,
      node ? h('button', { type: 'button', class: 'danger', onclick: () => removeNode(root, node, true) }, 'Xóa') : null,
      h('button', { type: 'button', onclick: closeModal }, 'Hủy'),
      h('button', { type: 'submit', class: 'primary' }, 'Lưu'),
    ),
  ));
}
