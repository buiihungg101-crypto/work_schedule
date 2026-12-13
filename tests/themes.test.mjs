import assert from 'node:assert/strict';
import test from 'node:test';

import { applyTheme, getTheme } from '../js/themes.js';

test('applying a theme updates the document tokens and browser theme color', () => {
  const originalDocument = globalThis.document;
  const style = {
    colorScheme: '',
    values: new Map(),
    setProperty(name, value) {
      this.values.set(name, value);
    },
  };
  const root = { dataset: {}, style };
  const meta = {
    content: '',
    setAttribute(name, value) {
      if (name === 'content') this.content = value;
    },
  };
  globalThis.document = {
    documentElement: root,
    querySelector: () => meta,
  };

  try {
    const theme = applyTheme('forest-calm');
    assert.equal(root.dataset.theme, 'forest-calm');
    assert.equal(style.colorScheme, 'light');
    assert.equal(style.values.get('--bg'), theme.colors.background);
    assert.equal(style.values.get('--primary'), theme.colors.primary);
    assert.equal(meta.content, theme.colors.background);
  } finally {
    globalThis.document = originalDocument;
  }
});

test('unknown themes fail explicitly', () => {
  assert.throws(() => getTheme('not-a-theme'), /Không tìm thấy giao diện/);
});
