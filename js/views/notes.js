// Ghi chú: thư mục, danh sách và vùng soạn thảo.
import {
  listFolders, createFolder, deleteFolder, listNotes, createNote, updateNote, deleteNote,
} from '../db.js';
import { h, toast, fail, confirmDialog, promptDialog } from '../ui.js';
import { formatDateTime } from '../utils/time.js';

const UNFILED = '__unfiled__';
const PINNED = '__pinned__';
const state = { folderId: null, noteId: null, query: '', sort: 'updated' };
const pendingSaves = new Map();
let notesDataPromise = null;
let renderVersion = 0;

export async function render(root, { refresh = true } = {}) {
  const version = ++renderVersion;
  if (refresh) {
    invalidateNotesCache();
    if (!(await flushAllNoteSaves())) return;
  }
  const [folders, notes] = await loadNotesData();
  if (version !== renderVersion) return;
  const selected = notes.find((note) => note.id === state.noteId) ?? null;
  const listEl = h('div', { class: 'note-items' });
  fillList(listEl, notes, root);

  const search = h('input', {
    type: 'search',
    class: 'notes-search',
    placeholder: 'Tìm ghi chú',
    value: state.query,
    'aria-label': 'Tìm ghi chú',
    oninput: (event) => {
      state.query = event.target.value;
      fillList(listEl, notes, root);
    },
  });
  const sort = h('select', {
    class: 'notes-sort',
    'aria-label': 'Sắp xếp ghi chú',
    onchange: (event) => {
      state.sort = event.target.value;
      fillList(listEl, notes, root);
    },
  },
    h('option', { value: 'updated', selected: state.sort === 'updated' ? true : null }, 'Mới cập nhật'),
    h('option', { value: 'title', selected: state.sort === 'title' ? true : null }, 'Tiêu đề A–Z'),
  );
  const refreshList = (updatedNote) => {
    if (updatedNote) {
      const current = notes.find((note) => note.id === updatedNote.id);
      if (current) Object.assign(current, updatedNote);
    }
    fillList(listEl, notes, root);
  };
  const activeFolder = folders.find((folder) => folder.id === state.folderId) ?? null;

  root.replaceChildren(h('div', { class: 'notes' },
    h('aside', { class: `notes-side card${folders.length > 5 ? ' has-many-folders' : ''}` },
      h('div', { class: 'notes-side-heading' },
        h('strong', {}, 'Thư mục'),
        h('button', {
          type: 'button',
          class: 'folder-add',
          'aria-label': 'Tạo thư mục',
          onclick: () => newFolder(root),
        },
          h('span', { class: 'folder-add-icon', 'aria-hidden': 'true' }, '+'),
          h('span', { class: 'folder-add-label' }, 'Thư mục'),
        ),
      ),
      h('div', { class: 'notes-folder-strip' },
        h('div', { class: 'notes-folder-options' },
          folderButton('Tất cả', null),
          folderButton('Chưa phân loại', UNFILED),
          folderButton('Đã ghim', PINNED),
          folders.length ? h('div', { class: 'notes-folder-divider' }, 'Thư mục của tôi') : null,
          folders.map(folderItem),
        ),
      ),
      h('div', { class: 'notes-folder-picker-row' },
        folderPicker(),
        activeFolder ? folderDeleteButton(activeFolder) : null,
      ),
    ),
    h('section', { class: 'notes-list card' },
      h('div', { class: 'notes-list-heading' },
        h('div', { class: 'notes-list-controls' },
          search,
          h('button', {
            type: 'button',
            class: 'primary notes-add',
            onclick: () => newNote(root),
          }, '+ Ghi chú'),
        ),
        notes.length
          ? h('div', { class: 'notes-list-filters' },
            sort,
            h('small', { class: 'muted' }, `${notes.filter(matches).length} ghi chú`),
          )
          : null,
      ),
      listEl,
    ),
    selected
      ? editor(selected, folders, root, refreshList)
      : emptyEditor(root),
  ));

  function folderButton(label, folderId, isFolder = false) {
    const count = folderCount(folderId, notes);
    return h('button', {
      type: 'button',
      class: `row notes-folder-row${state.folderId === folderId ? ' active' : ''}${isFolder ? ' user-folder' : ''}`,
      onclick: async () => {
        if (!(await flushNoteSave(state.noteId))) return;
        state.folderId = folderId;
        state.noteId = null;
        try { await redraw(root); } catch (err) { fail(err); }
      },
    },
      isFolder ? h('span', { class: 'folder-icon', 'aria-hidden': 'true' }) : null,
      h('span', { class: 'notes-folder-label', title: label }, label),
      folderId === PINNED
        ? h('span', { class: 'notes-folder-mark', 'aria-hidden': 'true' }, '★')
        : null,
      count ? h('span', { class: 'notes-folder-count' }, count) : null,
    );
  }

  function folderItem(folder) {
    const active = state.folderId === folder.id;
    return h('div', { class: `notes-folder-item${active ? ' active' : ''}` },
      folderButton(folder.name, folder.id, true),
      active ? folderDeleteButton(folder) : null,
    );
  }

  function folderDeleteButton(folder) {
    return h('button', {
      type: 'button',
      class: 'danger folder-delete',
      'aria-label': `Xóa thư mục ${folder.name}`,
      title: `Xóa thư mục ${folder.name}`,
      onclick: () => removeFolder(root, folder),
    }, h('span', { class: 'folder-delete-icon', 'aria-hidden': 'true' }, '×'));
  }

  function folderPicker() {
    return h('select', {
      class: 'notes-folder-picker',
      'aria-label': 'Chọn thư mục ghi chú',
      onchange: async (event) => {
        const previousFolder = state.folderId;
        if (!(await flushNoteSave(state.noteId))) {
          event.target.value = previousFolder ?? '';
          return;
        }
        state.folderId = event.target.value || null;
        state.noteId = null;
        try { await redraw(root); } catch (err) { fail(err); }
      },
    },
      h('option', {
        value: '',
        selected: state.folderId === null ? true : null,
      }, `Tất cả (${folderCount(null, notes)})`),
      h('option', {
        value: UNFILED,
        selected: state.folderId === UNFILED ? true : null,
      }, `Chưa phân loại (${folderCount(UNFILED, notes)})`),
      h('option', {
        value: PINNED,
        selected: state.folderId === PINNED ? true : null,
      }, `Đã ghim (${folderCount(PINNED, notes)})`),
      folders.map((folder) => h('option', {
        value: folder.id,
        selected: state.folderId === folder.id ? true : null,
      }, `${folder.name} (${folderCount(folder.id, notes)})`)),
    );
  }
}

function folderCount(folderId, notes) {
  if (folderId === null) return notes.length;
  if (folderId === UNFILED) return notes.filter((note) => (note.folder_id ?? null) === null).length;
  if (folderId === PINNED) return notes.filter((note) => note.pinned).length;
  return notes.filter((note) => note.folder_id === folderId).length;
}

async function redraw(root) {
  await render(root, { refresh: false });
}

async function loadNotesData() {
  if (!notesDataPromise) {
    const request = Promise.all([listFolders(), listNotes()]);
    const cached = request.catch((err) => {
      if (notesDataPromise === cached) notesDataPromise = null;
      throw err;
    });
    notesDataPromise = cached;
  }
  return notesDataPromise;
}

function invalidateNotesCache() {
  notesDataPromise = null;
}

function matches(note) {
  if (state.folderId === UNFILED && (note.folder_id ?? null) !== null) return false;
  if (state.folderId === PINNED && !note.pinned) return false;
  if (state.folderId !== null && state.folderId !== UNFILED && state.folderId !== PINNED
    && note.folder_id !== state.folderId) return false;
  const query = state.query.trim().toLocaleLowerCase('vi');
  if (!query) return true;
  return `${note.title ?? ''} ${note.body ?? ''}`.toLocaleLowerCase('vi').includes(query);
}

function fillList(container, notes, root) {
  const visible = notes.filter(matches);
  visible.sort((a, b) => {
    const pinnedFirst = Number(b.pinned) - Number(a.pinned);
    if (pinnedFirst) return pinnedFirst;
    if (state.sort === 'title') {
      return (a.title || 'Không có tiêu đề').localeCompare(b.title || 'Không có tiêu đề', 'vi');
    }
    return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
  });

  if (!visible.length) {
    const empty = state.query.trim()
      ? h('div', { class: 'notes-list-empty' },
        h('span', { class: 'notes-empty-icon', 'aria-hidden': 'true' }, '⌕'),
        h('strong', {}, 'Không tìm thấy ghi chú'),
        h('small', { class: 'muted' }, 'Thử từ khóa khác hoặc xóa nội dung tìm kiếm.'),
        h('button', {
          type: 'button',
          class: 'ghost',
          onclick: () => {
            state.query = '';
            redraw(root).catch(fail);
          },
        }, 'Xóa tìm kiếm'),
      )
      : h('div', { class: 'notes-list-empty' },
        h('span', { class: 'notes-empty-icon', 'aria-hidden': 'true' }, '✎'),
        h('strong', {}, emptyFolderTitle()),
        h('small', { class: 'muted' }, 'Tạo ghi chú đầu tiên để bắt đầu lưu ý tưởng và bài học.'),
        h('button', {
          type: 'button',
          class: 'primary',
          onclick: () => newNote(root),
        }, '+ Ghi chú'),
      );
    container.replaceChildren(empty);
    return;
  }
  container.replaceChildren(...visible.map((note) => noteRow(note, root)));
}

function emptyFolderTitle() {
  if (state.folderId === UNFILED) return 'Chưa có ghi chú chưa phân loại';
  if (state.folderId === PINNED) return 'Chưa có ghi chú được ghim';
  return state.folderId ? 'Thư mục này chưa có ghi chú' : 'Chưa có ghi chú';
}

function noteRow(note, root) {
  return h('button', {
    type: 'button',
    class: `note-row ${state.noteId === note.id ? 'active' : ''}`,
    onclick: async () => {
      if (!(await flushNoteSave(state.noteId))) return;
      state.noteId = note.id;
      try { await redraw(root); } catch (err) { fail(err); }
    },
  },
    h('span', { class: 'note-row-heading' },
      h('strong', { title: note.title || 'Không có tiêu đề' }, note.title || 'Không có tiêu đề'),
      note.pinned ? h('span', { class: 'note-pin-mark', 'aria-label': 'Đã ghim' }, '★') : null,
    ),
    h('small', { class: 'muted' }, formatDateTime(note.updated_at)),
    h('small', { class: 'note-preview' }, (note.body ?? '').slice(0, 100).replace(/\n/g, ' ')),
  );
}

function emptyEditor(root) {
  return h('section', { class: 'note-editor note-editor-empty card' },
    h('span', { class: 'note-empty-icon', 'aria-hidden': 'true' }, '✎'),
    h('h2', {}, 'Chọn hoặc tạo ghi chú'),
    h('p', { class: 'muted' }, 'Ghi chú của bạn sẽ được lưu tự động khi đang nhập.'),
    h('button', {
      type: 'button',
      class: 'primary',
      onclick: () => newNote(root),
    }, '+ Ghi chú mới'),
  );
}

function editor(note, folders, root, refreshList) {
  const title = h('input', {
    type: 'text',
    class: 'note-title',
    value: note.title ?? '',
    placeholder: 'Tiêu đề',
    'aria-label': 'Tiêu đề ghi chú',
    oninput: () => scheduleSave(),
  });
  const body = h('textarea', {
    class: 'note-body',
    placeholder: 'Bắt đầu viết ghi chú…',
    'aria-label': 'Nội dung ghi chú',
  }, note.body ?? '');
  const folder = h('select', { class: 'note-folder-select', 'aria-label': 'Thư mục ghi chú' },
    h('option', { value: '' }, 'Chưa phân loại'),
    folders.map((item) => h('option', {
      value: item.id,
      selected: note.folder_id === item.id ? true : null,
    }, item.name)),
  );
  const status = h('small', { class: 'note-save-status', role: 'status' },
    `Đã lưu · ${formatUpdatedAt(note.updated_at)}`,
  );
  const updatedAt = h('small', { class: 'note-updated-at' }, `Cập nhật ${formatUpdatedAt(note.updated_at)}`);
  const scheduleSave = ({ refresh = true } = {}) => {
    const updatedNote = {
      title: title.value,
      body: body.value,
      folder_id: folder.value || null,
    };
    status.textContent = 'Đang lưu…';
    if (refresh) refreshList({ ...note, ...updatedNote });
    queueNoteSave(note.id, updatedNote, status, (saved) => {
      Object.assign(note, saved);
      updatedAt.textContent = `Cập nhật ${formatUpdatedAt(saved.updated_at)}`;
      refreshList(note);
      invalidateNotesCache();
    });
  };
  body.addEventListener('input', scheduleSave);
  folder.addEventListener('change', async () => {
    const previousFilter = state.folderId;
    const previousFolder = note.folder_id ?? null;
    const nextFolder = folder.value || null;
    scheduleSave({ refresh: false });
    if (state.folderId !== null && state.folderId !== PINNED) {
      state.folderId = nextFolder ?? UNFILED;
    }
    if (await flushNoteSave(note.id)) {
      try { await redraw(root); } catch (err) { fail(err); }
      return;
    }
    state.folderId = previousFilter;
    folder.value = previousFolder ?? '';
    try { await redraw(root); } catch (err) { fail(err); }
  });

  const pin = h('button', {
    type: 'button',
    class: `ghost note-action${note.pinned ? ' active' : ''}`,
    'aria-pressed': note.pinned ? 'true' : 'false',
    onclick: async () => {
      if (!(await flushNoteSave(note.id))) return;
      try {
        await updateNote(note.id, { pinned: !note.pinned });
        invalidateNotesCache();
        await redraw(root);
      } catch (err) {
        fail(err);
      }
    },
  }, note.pinned ? '★ Đã ghim' : '☆ Ghim');
  const remove = h('button', {
    type: 'button',
    class: 'danger note-action',
    onclick: async () => {
      if (!await confirmDialog('Xóa ghi chú này?', { confirmLabel: 'Xóa', danger: true })) return;
      if (!(await flushNoteSave(note.id))) return;
      try {
        await deleteNote(note.id);
        invalidateNotesCache();
        state.noteId = null;
        toast('Đã xóa ghi chú.');
        await redraw(root);
      } catch (err) {
        fail(err);
      }
    },
  }, 'Xóa');

  const formatting = h('div', { class: 'note-format-toolbar', role: 'toolbar', 'aria-label': 'Định dạng ghi chú' },
    formatButton('B', 'In đậm', () => wrapSelection(body, '**', '**')),
    formatButton('• Danh sách', 'Tạo danh sách', () => prefixSelectedLines(body, '- ')),
    formatButton('` Code', 'Code nội dòng', () => wrapSelection(body, '`', '`')),
    formatButton('{ } Khối code', 'Chèn khối code', () => wrapSelection(body, '```\n', '\n```')),
    formatButton('☐ Checklist', 'Chèn checklist', () => prefixSelectedLines(body, '- [ ] ')),
  );

  return h('section', { class: 'note-editor card' },
    h('div', { class: 'note-editor-header' },
      h('div', { class: 'note-title-area' },
        title,
        h('div', { class: 'note-metadata' },
          h('label', { class: 'note-folder-field' },
            h('span', {}, 'Thư mục'),
            folder,
          ),
          updatedAt,
        ),
      ),
      h('div', { class: 'note-editor-actions' }, status, pin, remove),
    ),
    formatting,
    body,
  );
}

function formatButton(label, title, action) {
  return h('button', {
    type: 'button',
    class: 'ghost note-format-button',
    title,
    'aria-label': title,
    onclick: action,
  }, label);
}

function wrapSelection(textarea, prefix, suffix) {
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const selected = textarea.value.slice(start, end);
  const insertion = `${prefix}${selected}${suffix}`;
  textarea.value = `${textarea.value.slice(0, start)}${insertion}${textarea.value.slice(end)}`;
  if (selected) {
    textarea.setSelectionRange(start + prefix.length, start + prefix.length + selected.length);
  } else {
    const position = start + prefix.length;
    textarea.setSelectionRange(position, position);
  }
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  textarea.focus();
}

function prefixSelectedLines(textarea, prefix) {
  const selectionStart = textarea.selectionStart;
  const selectionEnd = textarea.selectionEnd;
  const lineStart = textarea.value.lastIndexOf('\n', selectionStart - 1) + 1;
  const selection = textarea.value.slice(selectionStart, selectionEnd);
  const lineEnd = selectionEnd === selectionStart
    ? textarea.value.indexOf('\n', selectionStart) === -1
      ? textarea.value.length
      : textarea.value.indexOf('\n', selectionStart)
    : selectionEnd;
  const content = selection || textarea.value.slice(lineStart, lineEnd);
  const updated = content.split('\n').map((line) => `${prefix}${line}`).join('\n');
  textarea.value = `${textarea.value.slice(0, lineStart)}${updated}${textarea.value.slice(lineEnd)}`;
  textarea.setSelectionRange(lineStart, lineStart + updated.length);
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  textarea.focus();
}

function queueNoteSave(noteId, payload, status, onSaved) {
  let entry = pendingSaves.get(noteId);
  if (!entry) {
    entry = {
      timer: null,
      pending: null,
      promise: null,
      statuses: new Set(),
      onSaved: new Set(),
    };
    pendingSaves.set(noteId, entry);
  }
  entry.pending = payload;
  entry.statuses.add(status);
  entry.onSaved.add(onSaved);
  clearTimeout(entry.timer);
  entry.timer = setTimeout(() => {
    flushNoteSave(noteId);
  }, 650);
}

async function flushNoteSave(noteId) {
  const entry = pendingSaves.get(noteId);
  if (!entry) return true;
  clearTimeout(entry.timer);
  entry.timer = null;
  if (entry.promise) return entry.promise;

  entry.promise = (async () => {
    let succeeded = true;
    try {
      while (entry.pending) {
        const payload = entry.pending;
        entry.pending = null;
        const saved = await updateNote(noteId, payload);
        const statusText = `Đã lưu · ${formatUpdatedAt(saved.updated_at)}`;
        for (const status of entry.statuses) {
          if (status.isConnected) status.textContent = statusText;
        }
        entry.statuses.clear();
        for (const onSaved of entry.onSaved) onSaved(saved);
        entry.onSaved.clear();
      }
    } catch (err) {
      succeeded = false;
      entry.pending = null;
      clearTimeout(entry.timer);
      entry.timer = null;
      for (const status of entry.statuses) {
        if (status.isConnected) status.textContent = 'Lỗi lưu';
      }
      entry.statuses.clear();
      entry.onSaved.clear();
      fail(err);
    } finally {
      entry.promise = null;
      clearTimeout(entry.timer);
      entry.timer = null;
      if (entry.pending) {
        entry.timer = setTimeout(() => flushNoteSave(noteId), 0);
      } else {
        pendingSaves.delete(noteId);
      }
    }
    return succeeded;
  })();
  return entry.promise;
}

async function flushAllNoteSaves() {
  let succeeded = true;
  for (const noteId of [...pendingSaves.keys()]) {
    if (!(await flushNoteSave(noteId))) succeeded = false;
  }
  return succeeded;
}

function formatUpdatedAt(value) {
  if (!value) return 'Chưa có';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Chưa có';
  return formatDateTime(date, { dateStyle: 'short', timeStyle: 'short' });
}

async function newNote(root) {
  if (!(await flushNoteSave(state.noteId))) return;
  const folderId = state.folderId && state.folderId !== UNFILED && state.folderId !== PINNED
    ? state.folderId
    : null;
  try {
    const note = await createNote({ title: '', body: '', folder_id: folderId });
    invalidateNotesCache();
    if (state.folderId === PINNED) state.folderId = UNFILED;
    state.noteId = note.id;
    state.query = '';
    await redraw(root);
    root.querySelector('.note-title')?.focus();
  } catch (err) {
    fail(err);
  }
}

async function newFolder(root) {
  const name = await promptDialog('Đặt tên cho thư mục mới.', {
    title: 'Tạo thư mục',
    inputLabel: 'Tên thư mục',
    confirmLabel: 'Tạo thư mục',
  });
  if (!name?.trim()) return;
  if (!(await flushNoteSave(state.noteId))) return;
  try {
    const folder = await createFolder(name.trim());
    invalidateNotesCache();
    state.folderId = folder.id;
    state.noteId = null;
    await redraw(root);
  } catch (err) {
    fail(err);
  }
}

async function removeFolder(root, folder) {
  if (!await confirmDialog(
    `Xóa thư mục "${folder.name}"? Ghi chú bên trong sẽ chuyển sang Chưa phân loại.`,
    { confirmLabel: 'Xóa thư mục', danger: true },
  )) return;
  if (!(await flushNoteSave(state.noteId))) return;
  try {
    await deleteFolder(folder.id);
    invalidateNotesCache();
    state.folderId = UNFILED;
    toast('Đã xóa thư mục. Ghi chú được chuyển sang Chưa phân loại.');
    await redraw(root);
  } catch (err) {
    fail(err);
  }
}
