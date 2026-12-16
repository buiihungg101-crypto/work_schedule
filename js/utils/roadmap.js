// Cây roadmap: dự án → khóa học → chương → bài học.
// Tiến độ tính theo số bài (nút lá) đã xong. Bài bỏ qua không nằm trong mẫu số.

export const ROOT = 'root';

// Map: parent_id (hoặc ROOT) → danh sách con theo thứ tự tạo.
export function buildChildren(nodes) {
  const map = new Map();
  for (const n of nodes) {
    const key = n.parent_id ?? ROOT;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(n);
  }
  for (const list of map.values()) {
    list.sort((a, b) => {
      const aCreatedAt = Date.parse(a.created_at);
      const bCreatedAt = Date.parse(b.created_at);
      return Number.isFinite(aCreatedAt) && Number.isFinite(bCreatedAt)
        ? aCreatedAt - bCreatedAt
        : 0;
    });
  }
  return map;
}

export function indexById(nodes) {
  return new Map(nodes.map((n) => [n.id, n]));
}

export function leafNodes(nodes) {
  const children = buildChildren(nodes);
  return nodes.filter((n) => !children.get(n.id)?.length);
}

// Tiến độ của toàn bộ cây (rootId = ROOT) hoặc của một nhánh.
export function summarize(nodes, rootId = ROOT) {
  const children = buildChildren(nodes);
  const byId = indexById(nodes);
  const picked = [];
  const walk = (id) => {
    for (const c of children.get(id) ?? []) {
      if (children.get(c.id)?.length) walk(c.id);
      else picked.push(c);
    }
  };
  if (rootId === ROOT) walk(ROOT);
  else if (children.get(rootId)?.length) walk(rootId);
  else if (byId.has(rootId)) picked.push(byId.get(rootId));

  const counted = picked.filter((n) => n.status !== 'skipped');
  const done = counted.filter((n) => n.status === 'done').length;
  const total = counted.length;
  return { done, total, percent: total ? Math.round((done / total) * 1000) / 10 : 0 };
}

// "Dự án › Khóa học › Bài học"
export function nodePath(id, byId) {
  const parts = [];
  let cur = byId.get(id);
  while (cur) {
    parts.unshift(cur.title);
    cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
  }
  return parts.join(' › ');
}
