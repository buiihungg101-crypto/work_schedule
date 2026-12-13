// Cài đặt nhắc việc, thông báo trên thiết bị và tài khoản.
import { DEFAULT_SETTINGS, getSettings, saveSettings, saveTheme } from '../db.js';
import { h, toast, fail, confirmDialog, openModal, closeModal } from '../ui.js';
import {
  enablePush, getActiveServiceWorkerRegistration, isIOS, isStandalone, pushSupported,
} from '../push.js';
import { supabase } from '../supabase.js';
import { applyTheme, getCurrentTheme, THEMES } from '../themes.js';

const WEEK_DAYS = [
  [1, 'Thứ 2'], [2, 'Thứ 3'], [3, 'Thứ 4'], [4, 'Thứ 5'],
  [5, 'Thứ 6'], [6, 'Thứ 7'], [7, 'Chủ nhật'],
];
const TIME_PATTERN = '(?:[01]\\d|2[0-3]):[0-5]\\d';
let unsavedChanges = false;

export function hasUnsavedChanges() {
  return unsavedChanges;
}

export function discardUnsavedChanges() {
  unsavedChanges = false;
}

export async function render(root) {
  const [settings, sessionResult] = await Promise.all([getSettings(), supabase.auth.getSession()]);
  if (sessionResult.error) throw sessionResult.error;
  if (!settings) throw new Error('Chưa có cài đặt. Tải lại trang để tạo cài đặt mặc định.');

  const select = (options, value) => h('select', {},
    options.map(([optionValue, text]) => h('option', {
      value: optionValue,
      selected: Number(value) === optionValue ? true : null,
    }, text)),
  );
  const timeInput = (value) => h('input', {
    type: 'text',
    class: 'settings-time',
    inputmode: 'text',
    pattern: TIME_PATTERN,
    maxlength: 5,
    placeholder: '20:00',
    autocomplete: 'off',
    value: value.slice(0, 5),
    required: true,
    title: 'Nhập giờ theo định dạng 24 giờ, ví dụ 20:00.',
  });
  const numberInput = (value, min, max) => h('input', {
    type: 'number',
    min,
    max,
    step: 1,
    value,
    required: true,
  });
  const f = {
    weekly_plan_day: select(WEEK_DAYS, settings.weekly_plan_day),
    weekly_plan_time: timeInput(settings.weekly_plan_time),
    weekly_plan_repeat_minutes: numberInput(settings.weekly_plan_repeat_minutes, 15, 240),
    daily_digest_time: timeInput(settings.daily_digest_time),
    evening_summary_time: timeInput(settings.evening_summary_time),
    event_reminder_time: timeInput(settings.event_reminder_time),
    report_day: select(WEEK_DAYS, settings.report_day),
    report_time: timeInput(settings.report_time),
    followup_minutes: numberInput(settings.followup_minutes, 5, 120),
  };
  const toggles = {};
  const syncRules = [];

  function settingsField(label, control) {
    return h('label', { class: 'settings-field' },
      h('span', {}, label),
      control,
    );
  }

  function reminderRule(key, label, description, controls = []) {
    const enabled = h('input', {
      type: 'checkbox',
      checked: settings[key] ? true : null,
      'aria-label': label,
    });
    const content = controls.length
      ? h('div', { class: 'settings-rule-fields' }, controls)
      : null;
    const rule = h('section', { class: 'settings-rule' },
      h('div', { class: 'settings-rule-heading' },
        h('label', { class: 'settings-switch' },
          enabled,
          h('span', {}, label),
        ),
        description ? h('small', { class: 'muted' }, description) : null,
      ),
      content,
    );
    const sync = () => {
      controls.forEach((control) => { control.disabled = !enabled.checked; });
      rule.classList.toggle('is-disabled', !enabled.checked);
    };
    enabled.addEventListener('change', sync);
    toggles[key] = enabled;
    syncRules.push(sync);
    sync();
    return rule;
  }

  const overlapWarning = h('p', {
    class: 'settings-overlap-warning hidden',
    role: 'status',
  });

  let dirty = false;
  let saving = false;
  let saveButton;
  const setDirty = (value = true) => {
    dirty = value;
    unsavedChanges = value;
    saveButton.disabled = !dirty || saving;
    saveButton.textContent = saving ? 'Đang lưu…' : dirty ? 'Lưu thay đổi' : 'Lưu cài đặt';
    saveButton.classList.toggle('has-changes', dirty);
  };

  const collectSettings = () => {
    const values = {
      weekly_plan_enabled: toggles.weekly_plan_enabled.checked,
      weekly_plan_day: Number(f.weekly_plan_day.value),
      weekly_plan_time: f.weekly_plan_time.value.trim(),
      weekly_plan_repeat_minutes: Number(f.weekly_plan_repeat_minutes.value),
      daily_digest_enabled: toggles.daily_digest_enabled.checked,
      daily_digest_time: f.daily_digest_time.value.trim(),
      event_reminder_enabled: toggles.event_reminder_enabled.checked,
      event_reminder_time: f.event_reminder_time.value.trim(),
      task_end_reminder_enabled: toggles.task_end_reminder_enabled.checked,
      followup_enabled: toggles.followup_enabled.checked,
      followup_minutes: Number(f.followup_minutes.value),
      evening_summary_enabled: toggles.evening_summary_enabled.checked,
      evening_summary_time: f.evening_summary_time.value.trim(),
      report_enabled: toggles.report_enabled.checked,
      report_day: Number(f.report_day.value),
      report_time: f.report_time.value.trim(),
    };
    const times = [
      ['weekly_plan_time', 'weekly_plan_enabled'],
      ['daily_digest_time', 'daily_digest_enabled'],
      ['event_reminder_time', 'event_reminder_enabled'],
      ['evening_summary_time', 'evening_summary_enabled'],
      ['report_time', 'report_enabled'],
    ];
    for (const [key, toggleKey] of times) {
      if (!values[toggleKey] && parseTimeMinutes(values[key]) === null) {
        values[key] = settings[key].slice(0, 5);
      }
    }
    if (!values.weekly_plan_enabled
      && (!Number.isSafeInteger(values.weekly_plan_repeat_minutes)
        || values.weekly_plan_repeat_minutes < 15 || values.weekly_plan_repeat_minutes > 240)) {
      values.weekly_plan_repeat_minutes = settings.weekly_plan_repeat_minutes;
    }
    if (!values.followup_enabled
      && (!Number.isSafeInteger(values.followup_minutes)
        || values.followup_minutes < 5 || values.followup_minutes > 120)) {
      values.followup_minutes = settings.followup_minutes;
    }
    return values;
  };
  let baseline;
  const refreshDirty = () => setDirty(JSON.stringify(collectSettings()) !== baseline);

  const validate = (values) => {
    const times = [
      ['weekly_plan_time', 'weekly_plan_enabled', 'Giờ nhắc lên lịch tuần sau'],
      ['daily_digest_time', 'daily_digest_enabled', 'Giờ tổng hợp buổi sáng'],
      ['event_reminder_time', 'event_reminder_enabled', 'Giờ nhắc sự kiện'],
      ['evening_summary_time', 'evening_summary_enabled', 'Giờ tổng kết buổi tối'],
      ['report_time', 'report_enabled', 'Giờ báo cáo cuối tuần'],
    ];
    for (const [key, toggleKey, label] of times) {
      if (!values[toggleKey]) continue;
      if (!new RegExp(`^${TIME_PATTERN}$`).test(values[key])) {
        fail(new Error(`${label}: nhập giờ 24h theo định dạng HH:mm.`));
        f[key].focus();
        return false;
      }
    }
    if (values.weekly_plan_enabled
      && (!Number.isSafeInteger(values.weekly_plan_repeat_minutes)
        || values.weekly_plan_repeat_minutes < 15 || values.weekly_plan_repeat_minutes > 240)) {
      fail(new Error('Khoảng nhắc lên lịch phải từ 15 đến 240 phút.'));
      f.weekly_plan_repeat_minutes.focus();
      return false;
    }
    if (values.followup_enabled
      && (!Number.isSafeInteger(values.followup_minutes)
        || values.followup_minutes < 5 || values.followup_minutes > 120)) {
      fail(new Error('Khoảng nhắc lại phải từ 5 đến 120 phút.'));
      f.followup_minutes.focus();
      return false;
    }
    return true;
  };

  const updateOverlapWarning = () => {
    const weeklyTime = parseTimeMinutes(f.weekly_plan_time.value);
    const reportTime = parseTimeMinutes(f.report_time.value);
    const sameDay = f.weekly_plan_day.value === f.report_day.value;
    const gap = weeklyTime !== null && reportTime !== null
      ? Math.abs(weeklyTime - reportTime)
      : null;
    const repeatMinutes = Number(f.weekly_plan_repeat_minutes.value);
    const repeatsBeforeReport = weeklyTime !== null && reportTime !== null
      && reportTime >= weeklyTime
      && Number.isSafeInteger(repeatMinutes)
      && repeatMinutes > 0
      && reportTime - weeklyTime >= repeatMinutes;
    const shouldWarn = toggles.weekly_plan_enabled.checked
      && toggles.report_enabled.checked
      && sameDay
      && ((gap !== null && gap <= 60) || repeatsBeforeReport);
    if (shouldWarn) {
      overlapWarning.textContent = repeatsBeforeReport
        ? `Nhắc lên lịch có thể lặp lại mỗi ${repeatMinutes} phút trước giờ báo cáo nếu chưa xác nhận.`
        : gap
          ? `Giờ nhắc lên lịch và báo cáo cách nhau ${gap} phút trong cùng ngày.`
          : 'Giờ nhắc lên lịch và báo cáo đang trùng nhau.';
      overlapWarning.classList.remove('hidden');
    } else {
      overlapWarning.classList.add('hidden');
    }
  };

  const save = async (event) => {
    event.preventDefault();
    if (saving) return;
    const values = collectSettings();
    if (!validate(values)) return;
    saving = true;
    setDirty(dirty);
    const submitted = JSON.stringify(values);
    try {
      await saveSettings(values);
      Object.assign(settings, values);
      baseline = submitted;
      saving = false;
      refreshDirty();
      toast(dirty ? 'Đã lưu. Còn thay đổi chưa lưu.' : 'Đã lưu cài đặt.');
    } catch (err) {
      saving = false;
      refreshDirty();
      fail(err);
    }
  };

  const restoreDefaults = () => {
    for (const [key, control] of Object.entries(f)) {
      const value = String(DEFAULT_SETTINGS[key]);
      control.value = key.endsWith('_time') ? value.slice(0, 5) : value;
    }
    for (const [key, control] of Object.entries(toggles)) {
      control.checked = DEFAULT_SETTINGS[key];
    }
    syncRules.forEach((sync) => sync());
    updateOverlapWarning();
    refreshDirty();
    toast('Đã đặt lại biểu mẫu. Bấm Lưu thay đổi để áp dụng.');
  };

  saveButton = h('button', {
    type: 'submit',
    class: 'primary settings-save',
    disabled: true,
  }, 'Lưu cài đặt');
  const form = h('form', {
    class: 'form card settings-form',
    onsubmit: save,
    oninput: () => { refreshDirty(); updateOverlapWarning(); },
    onchange: () => { refreshDirty(); updateOverlapWarning(); },
  },
    h('section', { class: 'settings-group' },
      h('h2', {}, 'Nhắc lên lịch tuần sau'),
      reminderRule(
        'weekly_plan_enabled',
        'Bật nhắc lên lịch tuần sau',
        'Lặp lại đến khi xác nhận đã lên lịch.',
        [
          settingsField('Thứ', f.weekly_plan_day),
          settingsField('Giờ (24h)', f.weekly_plan_time),
          settingsField('Nhắc lại sau (phút)', f.weekly_plan_repeat_minutes),
        ],
      ),
      overlapWarning,
    ),
    h('section', { class: 'settings-group' },
      h('h2', {}, 'Nhắc việc hằng ngày'),
      reminderRule(
        'daily_digest_enabled',
        'Tổng hợp buổi sáng',
        'Tóm tắt công việc và sự kiện trong ngày.',
        [settingsField('Gửi lúc (24h)', f.daily_digest_time)],
      ),
      reminderRule(
        'event_reminder_enabled',
        'Nhắc sự kiện',
        'Nhắc các sự kiện đến hạn theo số ngày đã chọn.',
        [settingsField('Gửi lúc (24h)', f.event_reminder_time)],
      ),
      reminderRule(
        'task_end_reminder_enabled',
        'Nhắc xác nhận khi công việc kết thúc',
        'Gửi thông báo khi công việc kết thúc và cần xác nhận.',
      ),
      reminderRule(
        'followup_enabled',
        'Nhắc lại việc chờ xác nhận',
        'Khoảng cách giữa các lần nhắc lại nếu việc chưa được xác nhận.',
        [settingsField('Nhắc lại sau (phút)', f.followup_minutes)],
      ),
      reminderRule(
        'evening_summary_enabled',
        'Tổng kết buổi tối',
        'Chỉ gửi khi còn công việc chờ xác nhận.',
        [settingsField('Gửi lúc (24h)', f.evening_summary_time)],
      ),
    ),
    h('section', { class: 'settings-group' },
      h('h2', {}, 'Báo cáo cuối tuần'),
      reminderRule(
        'report_enabled',
        'Gửi thông báo báo cáo cuối tuần',
        'Báo cáo vẫn được tạo để xem trong mục Báo cáo.',
        [
          settingsField('Thứ', f.report_day),
          settingsField('Giờ (24h)', f.report_time),
        ],
      ),
    ),
    h('div', { class: 'settings-actions' },
      h('button', {
        type: 'button',
        class: 'ghost settings-reset',
        onclick: restoreDefaults,
      }, 'Khôi phục mặc định'),
      saveButton,
    ),
  );

  baseline = JSON.stringify(collectSettings());
  updateOverlapWarning();

  const user = sessionResult.data?.session?.user;
  const activeTheme = h('p', { class: 'muted settings-theme-current' },
    `Đang dùng: ${getCurrentTheme().name}`,
  );
  root.replaceChildren(h('div', { class: 'settings-layout' },
    form,
    h('aside', { class: 'settings-sidebar' },
      h('section', { class: 'card settings-card' },
        h('h2', {}, 'Thông báo trên thiết bị này'),
        pushBlock(),
      ),
      h('section', { class: 'card settings-card settings-theme-card' },
        h('h2', {}, 'Giao diện'),
        activeTheme,
        h('p', { class: 'muted settings-theme-note' },
          'Giao diện được lưu trên tài khoản và đồng bộ trên các thiết bị.',
        ),
        h('button', {
          type: 'button',
          class: 'primary',
          onclick: () => openThemePicker(activeTheme),
        }, 'Chọn giao diện'),
      ),
      h('section', { class: 'card settings-card settings-account' },
        h('h2', {}, 'Tài khoản'),
        h('p', { class: 'muted' }, user?.email ?? 'Phiên đăng nhập đang hoạt động'),
        h('button', {
          type: 'button',
          class: 'danger',
          onclick: async () => {
            if (!await confirmDialog('Bạn có chắc muốn đăng xuất khỏi tài khoản này?', {
              confirmLabel: 'Đăng xuất',
              danger: true,
            })) return;
            try {
              const { error } = await supabase.auth.signOut();
              if (error) throw error;
            } catch (err) {
              fail(err);
            }
          },
        }, 'Đăng xuất'),
      ),
    ),
  ));
}

function openThemePicker(activeTheme) {
  let savingTheme = false;
  const options = THEMES.map((theme) => {
    const selected = getCurrentTheme().id === theme.id;
    const palette = h('span', { class: 'theme-choice-palette', 'aria-hidden': 'true' });
    [
      theme.colors.background,
      theme.colors.surface,
      theme.colors.text,
      theme.colors.primary,
      theme.colors.secondary,
      theme.colors.tertiary,
    ].filter(Boolean).forEach((color) => {
      const swatch = h('i', {});
      swatch.style.backgroundColor = color;
      palette.append(swatch);
    });
    return h('button', {
      type: 'button',
      class: `theme-choice${selected ? ' is-selected' : ''}`,
      'aria-pressed': String(selected),
      onclick: async () => {
        if (savingTheme) return;
        savingTheme = true;
        const previousTheme = getCurrentTheme();
        applyTheme(theme.id);
        activeTheme.textContent = `Đang dùng: ${theme.name}`;
        try {
          await saveTheme(theme.id);
          closeModal();
          toast(`Đã lưu giao diện ${theme.name} cho tài khoản.`);
        } catch (err) {
          applyTheme(previousTheme.id);
          activeTheme.textContent = `Đang dùng: ${previousTheme.name}`;
          fail(err);
        } finally {
          savingTheme = false;
        }
      },
    },
      h('span', { class: 'theme-choice-name' }, theme.name),
      palette,
      selected ? h('small', {}, 'Đang dùng') : null,
    );
  });
  openModal(h('section', { class: 'theme-picker' },
    h('header', { class: 'theme-picker-header' },
      h('h2', {}, 'Chọn giao diện'),
      h('button', {
        type: 'button',
        class: 'ghost',
        'aria-label': 'Đóng',
        onclick: closeModal,
      }, '×'),
    ),
    h('p', { class: 'muted theme-picker-note' }, 'Chọn một trong chín chủ đề màu.'),
    h('div', { class: 'theme-picker-options' }, options),
  ));
}

function parseTimeMinutes(value) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hours, minutesValue] = value.split(':').map(Number);
  return hours * 60 + minutesValue;
}

function pushBlock() {
  const status = h('p', { class: 'settings-push-state', role: 'status' }, 'Đang kiểm tra…');
  const hint = h('p', { class: 'muted settings-push-hint' });
  const actions = h('div', { class: 'settings-push-actions' });

  const setStatus = (text, kind) => {
    status.textContent = text;
    status.className = `settings-push-state ${kind}`;
  };

  const enableButton = () => h('button', {
    type: 'button',
    class: 'primary',
    onclick: async () => {
      try {
        await enablePush();
        toast('Đã bật thông báo trên thiết bị này.');
        await refreshStatus();
      } catch (err) {
        fail(err);
        await refreshStatus().catch(fail);
      }
    },
  }, 'Bật thông báo');

  const testButton = () => h('button', {
    type: 'button',
    class: 'ghost',
    onclick: async () => {
      try {
        const registration = await getActiveServiceWorkerRegistration();
        await registration.showNotification('Thông báo thử', {
          body: 'Thông báo trên thiết bị đang hoạt động.',
          icon: './icons/icon-192.png',
          tag: 'test-notification',
        });
        toast('Đã gửi thông báo thử.');
      } catch (err) {
        fail(err);
      }
    },
  }, 'Gửi thông báo thử');

  async function refreshStatus() {
    actions.replaceChildren();
    if (isIOS() && !isStandalone()) {
      setStatus('Chưa bật', 'is-pending');
      hint.textContent = 'Trên iPhone: thêm app vào Màn hình chính rồi mở từ icon đó để bật thông báo.';
      return;
    }
    if (!pushSupported()) {
      setStatus('Không hỗ trợ', 'is-unavailable');
      hint.textContent = 'Trình duyệt này không hỗ trợ thông báo đẩy.';
      return;
    }
    if (Notification.permission === 'denied') {
      setStatus('Bị chặn', 'is-blocked');
      hint.textContent = 'Hãy cho phép thông báo trong cài đặt quyền của trang ở trình duyệt.';
      return;
    }
    if (Notification.permission !== 'granted') {
      setStatus('Chưa bật', 'is-pending');
      hint.textContent = 'Cho phép thông báo để nhận nhắc việc ngay cả khi app đã đóng.';
      actions.append(enableButton());
      return;
    }

    const registration = await getActiveServiceWorkerRegistration();
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      setStatus('Đã kích hoạt', 'is-active');
      hint.textContent = 'Thiết bị này đã đăng ký nhận thông báo.';
      actions.append(testButton());
    } else {
      setStatus('Được cấp quyền, chưa kích hoạt', 'is-pending');
      hint.textContent = 'Hoàn tất đăng ký thiết bị để nhận thông báo đẩy.';
      actions.append(enableButton());
    }
  }

  refreshStatus().catch((err) => {
    setStatus('Không thể kiểm tra', 'is-blocked');
    hint.textContent = 'Không lấy được trạng thái thông báo của trình duyệt.';
    fail(err);
  });
  return h('div', { class: 'settings-push' }, status, hint, actions);
}
