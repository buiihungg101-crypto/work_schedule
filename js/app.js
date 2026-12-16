// Điểm vào của ứng dụng: đăng nhập, router giữa các tab, realtime.
import { supabase } from './supabase.js';
import { registerServiceWorker } from './push.js';
import {
  closeModal, confirmDialog, fail, isModalOpen, setActiveTab, showChrome,
} from './ui.js';
import { ensureSettings } from './db.js';
import { applyTheme, DEFAULT_THEME } from './themes.js';
import * as auth from './views/auth.js';
import * as week from './views/week.js';
import * as calendar from './views/calendar.js';
import * as roadmap from './views/roadmap.js';
import * as notes from './views/notes.js';
import * as reports from './views/reports.js';
import * as settings from './views/settings.js';

const views = { auth, week, calendar, roadmap, notes, reports, settings };
let currentView = 'week';
let realtimeStarted = false;
let refreshTimer = null;
let renderVersion = 0;
let clearGeneration = 0;
let renderQueue = Promise.resolve();

async function show(name, { clear = false } = {}) {
  const view = views[name] ? name : 'week';
  if (currentView === 'settings' && settings.hasUnsavedChanges() && !clear) {
    if (view === currentView) return;
    if (!await confirmDialog('Bạn có thay đổi cài đặt chưa lưu. Rời trang và bỏ các thay đổi này?')) return;
    settings.discardUnsavedChanges();
  }
  if (clear) settings.discardUnsavedChanges();
  if (view !== 'auth') {
    const url = new URL(window.location.href);
    if (url.searchParams.get('view') !== view) {
      url.searchParams.set('view', view);
      window.history.replaceState(
        window.history.state,
        '',
        `${url.pathname}${url.search}${url.hash}`,
      );
    }
  }
  currentView = view;
  setActiveTab(view);
  const version = ++renderVersion;
  if (clear) {
    clearGeneration += 1;
    const root = document.getElementById('view');
    root.replaceChildren();
    root.inert = true;
    root.setAttribute('aria-busy', 'true');
  }
  const renderView = async () => {
    if (version !== renderVersion) return;
    const root = document.getElementById('view');
    if (clear) root.replaceChildren();
    const previousChildren = [...root.childNodes];
    const requestClearGeneration = clearGeneration;
    root.inert = true;
    root.setAttribute('aria-busy', 'true');
    try {
      await views[view].render(root);
      if (version !== renderVersion && requestClearGeneration === clearGeneration) {
        root.replaceChildren(...previousChildren);
      }
    } catch (err) {
      if (requestClearGeneration === clearGeneration) {
        root.replaceChildren(...previousChildren);
      }
      if (version === renderVersion) fail(err);
    } finally {
      if (version === renderVersion) {
        root.inert = false;
        root.removeAttribute('aria-busy');
      }
    }
  };
  renderQueue = renderQueue.then(renderView, renderView);
  await renderQueue;
}

async function enter(session) {
  if (!session) {
    applyTheme(DEFAULT_THEME);
    week.clearWeekCopyBuffer();
    showChrome(false);
    await show('auth', { clear: true });
    return;
  }
  showChrome(true);
  try {
    const userSettings = await ensureSettings();
    applyTheme(userSettings.theme_id || DEFAULT_THEME);
  } catch (err) {
    applyTheme(DEFAULT_THEME);
    fail(err);
  }
  const params = new URLSearchParams(window.location.search);
  const view = params.get('view') ?? 'week';
  if (view === 'week' && params.has('date')) week.setWeekDate(params.get('date'));
  await show(view);
  startRealtime();
}

// Khi dữ liệu đổi (kể cả từ thiết bị khác), vẽ lại view hiện tại.
// Bỏ qua khi đang mở modal để không làm mất nội dung đang nhập.
function startRealtime() {
  if (realtimeStarted) return;
  realtimeStarted = true;
  const refresh = () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      if (!isModalOpen() && currentView !== 'auth') show(currentView);
    }, 400);
  };
  supabase.channel('app-changes')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'weekly_tasks' }, refresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'events' }, refresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'roadmap_nodes' }, refresh)
    .subscribe();
}

function bindChrome() {
  window.addEventListener('beforeunload', (event) => {
    if (!settings.hasUnsavedChanges()) return;
    event.preventDefault();
    event.returnValue = '';
  });
  document.querySelectorAll('#tabs button, #secondary-tabs button').forEach((btn) => {
    btn.addEventListener('click', () => show(btn.dataset.view));
  });
  document.getElementById('modal').addEventListener('click', (e) => {
    if (e.target.id === 'modal') closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });
}

supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_IN') enter(session);
  if (event === 'SIGNED_OUT') enter(null);
});

async function boot() {
  applyTheme(document.documentElement.dataset.theme || DEFAULT_THEME);
  bindChrome();
  registerServiceWorker().catch((err) => console.warn('Service worker:', err));
  const { data: { session } } = await supabase.auth.getSession();
  await enter(session);
}

boot();
