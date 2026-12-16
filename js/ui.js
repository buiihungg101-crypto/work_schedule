// Tiện ích DOM dùng chung. Không có thư viện ngoài.
import { addDays, fromISODate, fmtFull, toISODate } from './utils/time.js';
import { indexById, nodePath } from './utils/roadmap.js';

let activeDatePicker = null;
let datePickerListenersBound = false;
let activeRoadmapPicker = null;
let roadmapPickerListenersBound = false;
let activeSelectPicker = null;
let appDialogQueue = Promise.resolve();

// h('div', { class: 'x', onclick: fn }, child1, [child2, child3])
export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2), value);
    } else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, String(value));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

// Nhãn bao quanh một control: field('Ngày', input)
export function field(text, control) {
  return h('label', {}, h('span', {}, text), control);
}

export function selectPicker({ value, options, label, fallbackValue = Object.keys(options)[0] }) {
  const optionEntries = Object.entries(options);
  let selectedValue = Object.hasOwn(options, value) ? value : fallbackValue;
  const input = h('input', { type: 'hidden', value: selectedValue });
  const currentLabel = h('span', { class: 'category-select-label' });
  const arrow = h('span', { class: 'category-select-arrow', 'aria-hidden': 'true' });
  const optionButtons = [];
  let isOpen = false;
  let outsidePointerDown = null;
  const id = `select-picker-${Math.random().toString(36).slice(2)}`;
  const list = h('div', {
    id: `${id}-options`,
    class: 'category-select-options hidden',
    role: 'listbox',
    'aria-label': `Chọn ${label.toLocaleLowerCase('vi')}`,
  }, optionEntries.map(([optionValue, optionLabel]) => {
    const option = h('button', {
      type: 'button',
      class: `category-select-option${optionValue === selectedValue ? ' selected' : ''}`,
      'data-value': optionValue,
      role: 'option',
      'aria-selected': String(optionValue === selectedValue),
      tabindex: '-1',
    }, optionLabel);
    option.addEventListener('click', () => choose(optionValue));
    optionButtons.push(option);
    return option;
  }));
  const trigger = h('button', {
    type: 'button',
    class: 'category-select-trigger',
    role: 'combobox',
    'aria-label': label,
    'aria-haspopup': 'listbox',
    'aria-expanded': 'false',
    'aria-controls': `${id}-options`,
    onclick: () => (isOpen ? close() : open()),
  },
  h('span', { class: 'category-select-current' }, currentLabel),
  arrow);
  const menu = h('div', { class: 'category-select-menu hidden' }, list);
  const control = h('div', { class: 'category-select' }, input, trigger, menu);

  const updateSelection = () => {
    input.value = selectedValue;
    currentLabel.textContent = options[selectedValue];
    trigger.setAttribute('aria-label', `${label}: ${options[selectedValue]}`);
    optionButtons.forEach((option) => {
      const selected = option.dataset.value === selectedValue;
      option.classList.toggle('selected', selected);
      option.setAttribute('aria-selected', String(selected));
    });
  };
  const setValue = (optionValue) => {
    if (!Object.hasOwn(options, optionValue)) {
      throw new RangeError(`Giá trị không hợp lệ cho ${label}.`);
    }
    selectedValue = optionValue;
    updateSelection();
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const close = (restoreFocus = false) => {
    if (!isOpen) return;
    isOpen = false;
    menu.classList.add('hidden');
    list.classList.add('hidden');
    trigger.setAttribute('aria-expanded', 'false');
    if (outsidePointerDown) {
      document.removeEventListener('pointerdown', outsidePointerDown, true);
      outsidePointerDown = null;
    }
    if (activeSelectPicker?.root === control) activeSelectPicker = null;
    if (restoreFocus) trigger.focus();
  };
  const open = () => {
    activeSelectPicker?.close();
    isOpen = true;
    menu.classList.remove('hidden');
    list.classList.remove('hidden');
    trigger.setAttribute('aria-expanded', 'true');
    activeSelectPicker = { root: control, close };
    outsidePointerDown = (event) => {
      if (!control.contains(event.target)) close();
    };
    document.addEventListener('pointerdown', outsidePointerDown, true);
    optionButtons.find((option) => option.dataset.value === selectedValue)?.focus();
  };
  function choose(optionValue) {
    setValue(optionValue);
    close(true);
  }

  control.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      close(true);
      return;
    }
    if (event.target === trigger && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      if (!isOpen) open();
      return;
    }
    const index = optionButtons.indexOf(event.target);
    if (index < 0) return;
    let nextIndex = index;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      nextIndex = Math.min(index + 1, optionButtons.length - 1);
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      nextIndex = Math.max(index - 1, 0);
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = optionButtons.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    optionButtons[nextIndex]?.focus();
  });
  control.addEventListener('focusout', () => {
    setTimeout(() => {
      if (!control.contains(document.activeElement)) close();
    }, 0);
  });
  updateSelection();
  return { input, control, setValue };
}

function showAppDialog({
  kind,
  title,
  message,
  value = '',
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy',
  confirmClass = 'primary',
  inputLabel = 'Nội dung',
}) {
  const result = appDialogQueue.then(() => new Promise((resolve) => {
    const previousFocus = document.activeElement;
    const id = `app-dialog-${Math.random().toString(36).slice(2)}`;
    let settled = false;
    const finish = (answer) => {
      if (settled) return;
      settled = true;
      overlay.remove();
      if (previousFocus?.isConnected) previousFocus.focus();
      resolve(answer);
    };
    const input = kind === 'prompt'
      ? h('input', {
        type: 'text',
        class: 'app-dialog-input',
        'aria-label': inputLabel,
        value: String(value ?? ''),
        autocomplete: 'off',
      })
      : null;
    const cancelButton = h('button', {
      type: 'button',
      onclick: () => finish(kind === 'prompt' ? null : false),
    }, cancelLabel);
    const confirmButton = h('button', {
      type: 'submit',
      class: confirmClass,
    }, confirmLabel);
    const overlay = h('div', {
      class: 'app-dialog-overlay',
      onclick: (event) => {
        if (event.target === overlay) finish(kind === 'prompt' ? null : false);
      },
    },
      h('section', {
        class: 'app-dialog',
        role: kind === 'prompt' ? 'dialog' : 'alertdialog',
        'aria-modal': 'true',
        'aria-labelledby': `${id}-title`,
        'aria-describedby': `${id}-message`,
      },
        h('h2', { id: `${id}-title` }, title),
        h('p', { id: `${id}-message`, class: 'app-dialog-message' }, message),
        h('form', {
          class: 'app-dialog-form',
          onsubmit: (event) => {
            event.preventDefault();
            finish(kind === 'prompt' ? input.value : true);
          },
        },
          input,
          h('div', { class: 'app-dialog-actions' }, cancelButton, confirmButton),
        ),
      ),
    );
    const dialog = overlay.firstElementChild;
    overlay.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(kind === 'prompt' ? null : false);
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = [...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled)')];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    document.body.append(overlay);
    if (input) input.focus();
    else cancelButton.focus();
  }));
  appDialogQueue = result.then(() => undefined, () => undefined);
  return result;
}

export function confirmDialog(message, options = {}) {
  return showAppDialog({
    kind: 'confirm',
    title: options.title ?? 'Xác nhận',
    message,
    confirmLabel: options.confirmLabel ?? 'Xác nhận',
    cancelLabel: options.cancelLabel ?? 'Hủy',
    confirmClass: options.danger ? 'danger primary' : 'primary',
  });
}

export function promptDialog(message, options = {}) {
  return showAppDialog({
    kind: 'prompt',
    title: options.title ?? 'Nhập thông tin',
    message,
    value: options.value ?? '',
    confirmLabel: options.confirmLabel ?? 'Xác nhận',
    cancelLabel: options.cancelLabel ?? 'Hủy',
    inputLabel: options.inputLabel ?? options.title ?? message,
  });
}

export function calendarPicker({
  value,
  ariaLabel = 'Chọn ngày',
  className = '',
  trigger = null,
  onChange = null,
} = {}) {
  if (typeof value !== 'string') throw new Error('Ngày phải có định dạng YYYY-MM-DD hợp lệ.');
  const parsedValue = fromISODate(value);
  if (Number.isNaN(parsedValue.getTime()) || toISODate(parsedValue) !== value) {
    throw new Error('Ngày phải có định dạng YYYY-MM-DD hợp lệ.');
  }
  if (!datePickerListenersBound) {
    document.addEventListener('pointerdown', (event) => {
      if (activeDatePicker
        && (!activeDatePicker.root.isConnected || !activeDatePicker.root.contains(event.target))) {
        activeDatePicker.close();
      }
    });
    window.addEventListener('scroll', () => activeDatePicker?.close(), { passive: true });
    window.addEventListener('resize', () => activeDatePicker?.close());
    datePickerListenersBound = true;
  }

  let selectedValue = value;
  let focusedValue = value;
  let displayedMonth = new Date(parsedValue.getFullYear(), parsedValue.getMonth(), 1);
  const id = `date-picker-${Math.random().toString(36).slice(2)}`;
  const wrapper = h('div', { class: `date-picker-control ${className}`.trim() });
  const triggerButton = trigger ?? h('button', {
    type: 'button',
    class: 'date-picker-trigger',
    'aria-label': `${ariaLabel}: ${fmtFull(parsedValue)}`,
  });
  triggerButton.setAttribute('aria-haspopup', 'dialog');
  triggerButton.setAttribute('aria-expanded', 'false');
  triggerButton.setAttribute('aria-controls', id);
  const panel = h('div', {
    id,
    class: 'date-picker-popover hidden',
    role: 'dialog',
    'aria-label': ariaLabel,
  });

  const close = () => {
    panel.classList.add('hidden');
    triggerButton.setAttribute('aria-expanded', 'false');
    if (activeDatePicker?.root === wrapper) activeDatePicker = null;
  };

  const choose = (date) => {
    selectedValue = toISODate(date);
    focusedValue = selectedValue;
    displayedMonth = new Date(date.getFullYear(), date.getMonth(), 1);
    if (!trigger) {
      triggerButton.replaceChildren(
        h('span', {}, fmtFull(date)),
        h('span', { class: 'date-picker-trigger-icon', 'aria-hidden': 'true' }, '▦'),
      );
      triggerButton.setAttribute('aria-label', `${ariaLabel}: ${fmtFull(date)}`);
    }
    close();
    triggerButton.focus();
    onChange?.(selectedValue);
  };

  const shiftMonth = (amount) => {
    const currentDay = fromISODate(focusedValue).getDate();
    displayedMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() + amount, 1);
    const lastDay = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth() + 1, 0).getDate();
    focusedValue = toISODate(new Date(
      displayedMonth.getFullYear(),
      displayedMonth.getMonth(),
      Math.min(currentDay, lastDay),
    ));
    renderPanel();
    panel.querySelector(`[data-date="${focusedValue}"]`)?.focus();
  };

  const renderPanel = () => {
    const firstOfMonth = new Date(displayedMonth.getFullYear(), displayedMonth.getMonth(), 1);
    const gridStart = addDays(firstOfMonth, -((firstOfMonth.getDay() + 6) % 7));
    const monthTitle = new Intl.DateTimeFormat('vi-VN', {
      month: 'long',
      year: 'numeric',
    }).format(displayedMonth);
    const days = Array.from({ length: 42 }, (_, index) => {
      const date = addDays(gridStart, index);
      const key = toISODate(date);
      const classes = ['date-picker-day'];
      if (date.getMonth() !== displayedMonth.getMonth()) classes.push('is-outside-month');
      if (key === toISODate(new Date())) classes.push('is-today');
      if (key === selectedValue) classes.push('is-selected');
      return h('button', {
        type: 'button',
        class: classes.join(' '),
        'data-date': key,
        tabindex: key === focusedValue ? 0 : -1,
        'aria-label': fmtFull(date),
        'aria-pressed': key === selectedValue ? 'true' : 'false',
        onclick: () => choose(date),
        onfocus: () => { focusedValue = key; },
      }, String(date.getDate()));
    });

    panel.replaceChildren(
      h('div', { class: 'date-picker-heading' },
        h('button', {
          type: 'button',
          class: 'date-picker-month-nav',
          'aria-label': 'Tháng trước',
          onclick: () => shiftMonth(-1),
        }, '‹'),
        h('strong', {}, monthTitle),
        h('button', {
          type: 'button',
          class: 'date-picker-month-nav',
          'aria-label': 'Tháng sau',
          onclick: () => shiftMonth(1),
        }, '›'),
      ),
      h('div', { class: 'date-picker-weekdays', 'aria-hidden': 'true' },
        ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((day) => h('span', {}, day)),
      ),
      h('div', { class: 'date-picker-days' }, days),
      h('div', { class: 'date-picker-footer' },
        h('button', {
          type: 'button',
          class: 'date-picker-today',
          onclick: () => choose(new Date()),
        }, 'Hôm nay'),
      ),
    );
  };

  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      triggerButton.focus();
      return;
    }
    const movement = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (!movement) return;
    event.preventDefault();
    const current = fromISODate(document.activeElement.dataset.date ?? focusedValue);
    const next = addDays(current, movement);
    focusedValue = toISODate(next);
    if (next.getMonth() !== displayedMonth.getMonth()
      || next.getFullYear() !== displayedMonth.getFullYear()) {
      displayedMonth = new Date(next.getFullYear(), next.getMonth(), 1);
      renderPanel();
    }
    panel.querySelector(`[data-date="${focusedValue}"]`)?.focus();
  });

  triggerButton.addEventListener('click', () => {
    if (!panel.classList.contains('hidden')) {
      close();
      return;
    }
    if (activeDatePicker) activeDatePicker.close();
    renderPanel();
    panel.classList.remove('hidden');
    const triggerRect = triggerButton.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    const margin = 12;
    const desiredLeft = wrapper.classList.contains('week-date')
      ? triggerRect.left + (triggerRect.width - panelRect.width) / 2
      : triggerRect.left;
    const left = Math.max(margin, Math.min(
      desiredLeft,
      window.innerWidth - panelRect.width - margin,
    ));
    let top = triggerRect.bottom + 6;
    if (top + panelRect.height > window.innerHeight - margin) {
      top = triggerRect.top - panelRect.height - 6;
    }
    panel.style.left = `${left}px`;
    panel.style.top = `${Math.max(margin, Math.min(top, window.innerHeight - panelRect.height - margin))}px`;
    triggerButton.setAttribute('aria-expanded', 'true');
    activeDatePicker = { root: wrapper, close };
    panel.querySelector(`[data-date="${focusedValue}"]`)?.focus();
  });

  if (!trigger) {
    triggerButton.replaceChildren(
      h('span', {}, fmtFull(parsedValue)),
      h('span', { class: 'date-picker-trigger-icon', 'aria-hidden': 'true' }, '▦'),
    );
  }
  wrapper.append(triggerButton, panel);
  Object.defineProperty(wrapper, 'value', {
    get: () => selectedValue,
    set: (next) => {
      const date = fromISODate(next);
      if (Number.isNaN(date.getTime()) || toISODate(date) !== next) {
        throw new Error('Ngày phải có định dạng YYYY-MM-DD hợp lệ.');
      }
      choose(date);
    },
  });
  return wrapper;
}

export function roadmapPicker(nodes, selectedId = '') {
  if (!roadmapPickerListenersBound) {
    document.addEventListener('pointerdown', (event) => {
      if (activeRoadmapPicker
        && (!activeRoadmapPicker.root.isConnected
          || !activeRoadmapPicker.root.contains(event.target))) {
        activeRoadmapPicker.close();
      }
    });
    roadmapPickerListenersBound = true;
  }

  const byId = indexById(nodes);
  const id = `roadmap-picker-${Math.random().toString(36).slice(2)}`;
  const select = h('select', {
    class: 'hidden',
    tabindex: '-1',
    'aria-hidden': 'true',
  },
  h('option', { value: '' }, 'Không thuộc roadmap'),
  nodes.map((node) => h('option', { value: node.id }, node.title)));
  const input = h('input', {
    type: 'search',
    class: 'roadmap-picker-input',
    placeholder: 'Tìm bài học, chương hoặc đường dẫn…',
    autocomplete: 'off',
    role: 'combobox',
    'aria-label': 'Tìm mục Roadmap',
    'aria-autocomplete': 'list',
    'aria-expanded': 'false',
    'aria-controls': `${id}-list`,
  });
  const selectedTitle = h('strong', { class: 'roadmap-picker-selected-title' });
  const selectedPath = h('small', { class: 'roadmap-picker-selected-path' });
  const selectedSummary = h('div', { class: 'roadmap-picker-selected hidden' },
    h('div', { class: 'roadmap-picker-selected-copy' }, selectedTitle, selectedPath),
    h('button', {
      type: 'button',
      class: 'roadmap-picker-clear',
      'aria-label': 'Bỏ liên kết Roadmap',
      title: 'Bỏ liên kết Roadmap',
    }, '×'),
  );
  const list = h('div', {
    id: `${id}-list`,
    class: 'roadmap-picker-list',
    role: 'listbox',
    'aria-label': 'Gợi ý Roadmap',
  });
  const panel = h('div', { class: 'roadmap-picker-popover hidden' }, list);
  const wrapper = h('div', { class: 'roadmap-picker' },
    select,
    h('div', { class: 'roadmap-picker-control' },
      input,
      h('span', { class: 'roadmap-picker-icon', 'aria-hidden': 'true' }),
    ),
    selectedSummary,
    panel,
  );

  let selectedValue = nodes.some((node) => node.id === selectedId) ? selectedId : '';
  let search = '';
  let skipFocusOpen = false;
  const normalize = (value) => String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('vi');

  const updateSelection = () => {
    const node = byId.get(selectedValue);
    selectedSummary.classList.toggle('hidden', !node);
    if (node) {
      selectedTitle.textContent = node.title;
      selectedPath.textContent = node.parent_id
        ? nodePath(node.parent_id, byId)
        : 'Mục gốc';
    }
    select.value = selectedValue;
  };

  const close = () => {
    panel.classList.add('hidden');
    input.setAttribute('aria-expanded', 'false');
    input.value = '';
    search = '';
    if (activeRoadmapPicker?.root === wrapper) activeRoadmapPicker = null;
  };

  const choose = (value) => {
    selectedValue = value;
    search = '';
    input.value = '';
    updateSelection();
    close();
    select.dispatchEvent(new Event('change', { bubbles: true }));
    if (document.activeElement !== input) {
      skipFocusOpen = true;
      input.focus();
      skipFocusOpen = false;
    }
  };

  const renderOptions = () => {
    const query = normalize(search.trim());
    const noLink = h('button', {
      type: 'button',
      class: `roadmap-picker-option${selectedValue ? '' : ' is-selected'}`,
      role: 'option',
      'aria-selected': selectedValue ? 'false' : 'true',
      tabindex: '-1',
      onclick: () => choose(''),
    },
    h('strong', { class: 'roadmap-picker-option-title' }, 'Không thuộc roadmap'),
    h('small', { class: 'roadmap-picker-option-path' }, 'Xóa liên kết với Roadmap'));
    const matchingNodes = nodes.filter((node) => {
      const fullPath = nodePath(node.id, byId);
      return !query || normalize(`${node.title} ${fullPath}`).includes(query);
    });
    const options = matchingNodes.map((node) => {
      const path = node.parent_id ? nodePath(node.parent_id, byId) : 'Mục gốc';
      const selected = node.id === selectedValue;
      const option = h('button', {
        type: 'button',
        class: `roadmap-picker-option${selected ? ' is-selected' : ''}`,
        role: 'option',
        'aria-selected': selected ? 'true' : 'false',
        tabindex: '-1',
        onclick: () => choose(node.id),
      },
      h('strong', { class: 'roadmap-picker-option-title' }, node.title),
      h('small', { class: 'roadmap-picker-option-path' }, path));
      option.addEventListener('pointerdown', (event) => event.preventDefault());
      return option;
    });
    noLink.addEventListener('pointerdown', (event) => event.preventDefault());
    list.replaceChildren(noLink, ...options);
    if (!options.length) {
      list.append(h('p', { class: 'roadmap-picker-empty' }, 'Không tìm thấy mục phù hợp.'));
    }
  };

  const open = () => {
    if (activeRoadmapPicker && activeRoadmapPicker.root !== wrapper) {
      activeRoadmapPicker.close();
    }
    renderOptions();
    panel.classList.remove('hidden');
    input.setAttribute('aria-expanded', 'true');
    activeRoadmapPicker = { root: wrapper, close };
  };

  input.addEventListener('focus', () => {
    if (skipFocusOpen) return;
    open();
  });
  input.addEventListener('click', open);
  input.addEventListener('input', () => {
    search = input.value;
    open();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.classList.contains('hidden')) {
      event.preventDefault();
      close();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (panel.classList.contains('hidden')) open();
      list.querySelector('.roadmap-picker-option')?.focus();
    }
  });
  list.addEventListener('keydown', (event) => {
    const options = [...list.querySelectorAll('.roadmap-picker-option')];
    const index = options.indexOf(document.activeElement);
    let nextIndex = index;
    if (event.key === 'ArrowDown') nextIndex = Math.min(index + 1, options.length - 1);
    else if (event.key === 'ArrowUp') {
      if (index <= 0) {
        event.preventDefault();
        input.focus();
        return;
      }
      nextIndex = index - 1;
    }
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = options.length - 1;
    else if (event.key === 'Escape') {
      event.preventDefault();
      close();
      skipFocusOpen = true;
      input.focus();
      skipFocusOpen = false;
      return;
    } else return;
    event.preventDefault();
    options[nextIndex]?.focus();
  });
  wrapper.addEventListener('focusout', () => {
    setTimeout(() => {
      if (!wrapper.contains(document.activeElement)) close();
    }, 0);
  });
  selectedSummary.querySelector('button').addEventListener('click', () => {
    choose('');
    input.focus();
  });

  updateSelection();
  Object.defineProperty(wrapper, 'value', {
    get: () => selectedValue,
    set: (next) => {
      selectedValue = nodes.some((node) => node.id === next) ? next : '';
      updateSelection();
    },
  });
  wrapper.addEventListener('change', (event) => {
    if (event.target === select) selectedValue = select.value;
  });
  return wrapper;
}

let toastTimer = null;
export function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

export function fail(err) {
  console.error(err);
  toast(err?.message ?? String(err));
}

export function openModal(node) {
  const modal = document.getElementById('modal');
  const modalBody = document.getElementById('modal-body');
  modalBody.classList.toggle('is-wide', node.classList.contains('task-form'));
  modalBody.replaceChildren(node);
  modal.classList.remove('hidden');
}

export function closeModal() {
  document.getElementById('modal').classList.add('hidden');
  const modalBody = document.getElementById('modal-body');
  modalBody.classList.remove('is-wide');
  modalBody.replaceChildren();
}

export function isModalOpen() {
  return !document.getElementById('modal').classList.contains('hidden');
}

export function setActiveTab(name) {
  document.querySelectorAll('#tabs button, #secondary-tabs button').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === name);
  });
}

export function showChrome(visible) {
  document.getElementById('topbar').classList.toggle('hidden', !visible);
}
