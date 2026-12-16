import assert from 'node:assert/strict';
import test from 'node:test';

import { buildChildren, ROOT } from '../js/utils/roadmap.js';

test('buildChildren sorts each sibling group by creation time, not title or sort_order', () => {
  const nodes = [
    {
      id: 'later',
      parent_id: null,
      title: 'Bài 1',
      sort_order: 0,
      created_at: '2026-12-16T10:02:00.000Z',
    },
    {
      id: 'earlier',
      parent_id: null,
      title: 'Bài 5',
      sort_order: 0,
      created_at: '2026-12-16T10:01:00.000Z',
    },
    {
      id: 'child-later',
      parent_id: 'earlier',
      title: 'Mục 1',
      sort_order: 0,
      created_at: '2026-12-16T10:04:00.000Z',
    },
    {
      id: 'child-earlier',
      parent_id: 'earlier',
      title: 'Mục 5',
      sort_order: 0,
      created_at: '2026-12-16T10:03:00.000Z',
    },
  ];

  const children = buildChildren(nodes);

  assert.deepEqual(children.get(ROOT).map(({ id }) => id), ['earlier', 'later']);
  assert.deepEqual(
    children.get('earlier').map(({ id }) => id),
    ['child-earlier', 'child-later'],
  );
});
