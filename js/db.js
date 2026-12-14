// Toàn bộ truy vấn dữ liệu. Các view chỉ gọi hàm trong file này, không gọi supabase trực tiếp.
// user_id được lấy tự động từ auth.uid() (cột default), nên không cần truyền khi insert.
import { supabase } from './supabase.js';

const unwrap = async (query) => {
  const { data, error } = await query;
  if (error) throw error;
  return data;
};

export async function currentUserId() {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error) throw error;
  return user.id;
}

// ---------- Công việc trong tuần ----------
export const listTasks = (from, to) => unwrap(
  supabase.from('weekly_tasks').select('*')
    .gte('task_date', from).lte('task_date', to)
    .order('task_date').order('start_time'),
);
export const createTask = (payload) => unwrap(
  supabase.from('weekly_tasks').insert(payload).select().single(),
);
export const createTasks = (payloads) => {
  if (!payloads.length) return Promise.resolve([]);
  return unwrap(supabase.from('weekly_tasks').insert(payloads).select());
};
export const updateTask = (id, patch) => unwrap(
  supabase.from('weekly_tasks').update(patch).eq('id', id).select().single(),
);
export const deleteTask = (id) => unwrap(
  supabase.from('weekly_tasks').delete().eq('id', id),
);

// ---------- Sự kiện tháng/năm ----------
export const listEvents = (from, to) => unwrap(
  supabase.from('events').select('*')
    .gte('event_date', from).lte('event_date', to)
    .order('event_date'),
);
export const createEvent = (payload) => unwrap(
  supabase.from('events').insert(payload).select().single(),
);
export const updateEvent = (id, patch) => unwrap(
  supabase.from('events').update(patch).eq('id', id).select().single(),
);
export const deleteEvent = (id) => unwrap(
  supabase.from('events').delete().eq('id', id),
);

// ---------- Roadmap ----------
export const listRoadmapNodes = () => unwrap(
  supabase.from('roadmap_nodes').select('*').order('created_at', { ascending: true }),
);
export const createRoadmapNode = (payload) => unwrap(
  supabase.from('roadmap_nodes').insert(payload).select().single(),
);
export const updateRoadmapNode = (id, patch) => unwrap(
  supabase.from('roadmap_nodes').update(patch).eq('id', id).select().single(),
);
export const deleteRoadmapNode = (id) => unwrap(
  supabase.from('roadmap_nodes').delete().eq('id', id),
);

// ---------- Ghi chú ----------
export const listFolders = () => unwrap(
  supabase.from('folders').select('*').order('name'),
);
export const createFolder = (name) => unwrap(
  supabase.from('folders').insert({ name }).select().single(),
);
export const deleteFolder = (id) => unwrap(
  supabase.from('folders').delete().eq('id', id),
);
export const listNotes = () => unwrap(
  supabase.from('notes').select('*')
    .order('pinned', { ascending: false })
    .order('updated_at', { ascending: false }),
);
export const createNote = (payload) => unwrap(
  supabase.from('notes').insert(payload).select().single(),
);
export const updateNote = (id, patch) => unwrap(
  supabase.from('notes').update(patch).eq('id', id).select().single(),
);
export const deleteNote = (id) => unwrap(
  supabase.from('notes').delete().eq('id', id),
);

// ---------- Báo cáo ----------
export const listReports = () => unwrap(
  supabase.from('weekly_reports').select('*').order('week_start', { ascending: false }),
);
export async function listReportReflections(reportIds) {
  if (!reportIds.length) return [];
  return unwrap(
    supabase.from('weekly_report_reflections')
      .select('report_id, body, updated_at')
      .in('report_id', reportIds),
  );
}
export async function saveReportReflection(reportId, body) {
  const user_id = await currentUserId();
  return unwrap(
    supabase.from('weekly_report_reflections')
      .upsert({ user_id, report_id: reportId, body }, { onConflict: 'user_id,report_id' })
      .select().single(),
  );
}
export async function buildReport(weekStart) {
  const user_id = await currentUserId();
  const { data, error } = await supabase.rpc('build_weekly_report', {
    p_user: user_id,
    p_week: weekStart,
  });
  if (error) throw error;
  return data;
}
export async function createReport(weekStart, data) {
  const user_id = await currentUserId();
  const { data: report, error } = await supabase.from('weekly_reports')
    .insert({ user_id, week_start: weekStart, data })
    .select().single();
  if (error?.code === '23505') return null;
  if (error) throw error;
  return report;
}

// ---------- Cài đặt nhắc việc ----------
export const DEFAULT_SETTINGS = {
  weekly_plan_enabled: true,
  weekly_plan_day: 7,
  weekly_plan_time: '20:00',
  weekly_plan_repeat_minutes: 60,
  daily_digest_enabled: true,
  daily_digest_time: '07:00',
  event_reminder_enabled: true,
  task_end_reminder_enabled: true,
  followup_enabled: true,
  evening_summary_enabled: true,
  evening_summary_time: '21:00',
  event_reminder_time: '07:00',
  report_enabled: true,
  report_day: 7,
  report_time: '19:00',
  followup_minutes: 30,
};

export const getSettings = () => unwrap(
  supabase.from('reminder_settings').select('*').maybeSingle(),
);

export async function ensureSettings() {
  const existing = await getSettings();
  if (existing) return existing;
  const user_id = await currentUserId();
  return unwrap(
    supabase.from('reminder_settings').insert({ user_id, ...DEFAULT_SETTINGS }).select().single(),
  );
}

export async function saveSettings(patch) {
  const user_id = await currentUserId();
  return unwrap(
    supabase.from('reminder_settings').update(patch).eq('user_id', user_id).select().single(),
  );
}

export async function saveTheme(themeId) {
  const user_id = await currentUserId();
  return unwrap(
    supabase.from('reminder_settings')
      .update({ theme_id: themeId })
      .eq('user_id', user_id)
      .select('theme_id')
      .single(),
  );
}

// ---------- Xác nhận đã lên lịch tuần ----------
export async function isWeekConfirmed(weekStart) {
  const row = await unwrap(
    supabase.from('week_confirmations').select('week_start')
      .eq('week_start', weekStart).maybeSingle(),
  );
  return !!row;
}

export async function confirmWeek(weekStart) {
  const user_id = await currentUserId();
  return unwrap(
    supabase.from('week_confirmations')
      .upsert({ user_id, week_start: weekStart }, { onConflict: 'user_id,week_start', ignoreDuplicates: true }),
  );
}

// ---------- Đăng ký thông báo đẩy ----------
export async function saveSubscription({ endpoint, p256dh, auth }) {
  const user_id = await currentUserId();
  return unwrap(
    supabase.from('push_subscriptions')
      .upsert({ user_id, endpoint, p256dh, auth_secret: auth }, { onConflict: 'endpoint' }),
  );
}
