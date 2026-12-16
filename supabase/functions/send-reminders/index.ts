// Edge Function: tính và gửi mọi thông báo nhắc việc.
// Được gọi mỗi 5 phút bởi pg_cron (xem 002_cron.sql). Mọi giờ đều theo TZ bên dưới.
//
// Các loại thông báo:
//   1. Nhắc lên lịch tuần sau (lặp lại đến khi xác nhận)
//   2. Tổng hợp buổi sáng
//   3. Nhắc sự kiện trước N ngày và mỗi ngày trong khoảng đó
//   4. Đến giờ kết thúc công việc → chuyển sang "Chờ xác nhận"
//   5. Nhắc lại sau X phút nếu vẫn chờ xác nhận
//   6. Tổng kết buổi tối
//   7. Báo cáo cuối tuần (lưu vào weekly_reports)

import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const TZ = 'Asia/Ho_Chi_Minh';

webpush.setVapidDetails(
  Deno.env.get('VAPID_SUBJECT') ?? 'mailto:you@example.com',
  Deno.env.get('VAPID_PUBLIC')!,
  Deno.env.get('VAPID_PRIVATE')!,
);

// Service role: bỏ qua RLS, chỉ dùng trong function này.
const db = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false } },
);

interface Settings {
  user_id: string;
  weekly_plan_enabled: boolean;
  weekly_plan_day: number;
  weekly_plan_time: string;
  weekly_plan_repeat_minutes: number;
  weekly_plan_last_sent_at: string | null;
  daily_digest_enabled: boolean;
  daily_digest_time: string;
  evening_summary_enabled: boolean;
  evening_summary_time: string;
  event_reminder_enabled: boolean;
  event_reminder_time: string;
  task_end_reminder_enabled: boolean;
  followup_enabled: boolean;
  report_day: number;
  report_enabled: boolean;
  report_time: string;
  followup_minutes: number;
}

interface Sub {
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth_secret: string;
}

interface Payload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

interface Now {
  date: string;      // YYYY-MM-DD theo TZ
  minutes: number;   // phút trong ngày theo TZ
  isoDow: number;    // 1 = Thứ 2 … 7 = Chủ nhật
  iso: string;       // thời điểm UTC hiện tại
}

// ---------- Thời gian ----------
function localNow(): Now {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  });
  const p = Object.fromEntries(fmt.formatToParts(new Date()).map((x) => [x.type, x.value]));
  const dow: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    minutes: Number(p.hour) * 60 + Number(p.minute),
    isoDow: dow[p.weekday] ?? 0,
    iso: new Date().toISOString(),
  };
}

const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Thứ 2 của tuần chứa date.
function mondayOf(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const offset = (d.getUTCDay() + 6) % 7;
  return addDays(date, -offset);
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

// ---------- Gửi thông báo ----------
async function pushTo(subs: Sub[], payload: Payload) {
  await Promise.allSettled(subs.map(async (s) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth_secret } },
        JSON.stringify(payload),
      );
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode;
      // 404 hoặc 410: đăng ký đã hết hạn, xóa đi.
      if (code === 404 || code === 410) {
        await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint);
      }
    }
  }));
}

// Ghi nhận đã gửi một lần. Trả về false nếu key này đã tồn tại (đã gửi trước đó).
async function claim(userId: string, key: string): Promise<boolean> {
  const { error } = await db.from('reminder_log').insert({ user_id: userId, key });
  return !error;
}

// ---------- Logic cho một người dùng ----------
async function runForUser(s: Settings, subs: Sub[], now: Now): Promise<string[]> {
  const sent: string[] = [];

  const notify = async (key: string, payload: Payload) => {
    if (!(await claim(s.user_id, key))) return;
    await pushTo(subs, payload);
    sent.push(key);
  };

  // 1. Nhắc lên lịch tuần sau, lặp lại đến khi đã xác nhận
  const nextMonday = addDays(mondayOf(now.date), 7);
  if (s.weekly_plan_enabled
    && now.isoDow === s.weekly_plan_day
    && now.minutes >= toMin(s.weekly_plan_time)) {
    const { data: confirmed } = await db.from('week_confirmations')
      .select('week_start')
      .eq('user_id', s.user_id)
      .eq('week_start', nextMonday)
      .maybeSingle();
    const last = s.weekly_plan_last_sent_at ? Date.parse(s.weekly_plan_last_sent_at) : 0;
    const due = Date.now() - last >= s.weekly_plan_repeat_minutes * 60_000;
    if (!confirmed && due) {
      await pushTo(subs, {
        title: 'Lên lịch tuần sau',
        body: `Hãy xếp lịch cho tuần từ ${nextMonday}.`,
        url: './?view=week',
        tag: 'weekly-plan',
      });
      sent.push('weekly-plan');
      await db.from('reminder_settings')
        .update({ weekly_plan_last_sent_at: now.iso })
        .eq('user_id', s.user_id);
    }
  }

  // 2. Tổng hợp buổi sáng
  if (s.daily_digest_enabled && now.minutes >= toMin(s.daily_digest_time)) {
    await notify(`digest:${now.date}`, await digestPayload(s.user_id, now.date));
  }

  // 3. Nhắc sự kiện: từ D − N đến D, mỗi ngày một lần
  if (s.event_reminder_enabled && now.minutes >= toMin(s.event_reminder_time)) {
    const { data: events } = await db.from('events')
      .select('id, title, event_date, remind_days')
      .eq('user_id', s.user_id)
      .gte('event_date', now.date)
      .lte('event_date', addDays(now.date, 3));
    for (const e of events ?? []) {
      const diff = daysBetween(now.date, e.event_date);
      if (diff >= 0 && diff <= e.remind_days) {
        await notify(`event:${e.id}:${now.date}`, {
          title: e.title,
          body: diff === 0 ? 'Hôm nay' : `Còn ${diff} ngày`,
          url: './?view=calendar',
          tag: `event-${e.id}`,
        });
      }
    }
  }

  // 4. Đến giờ kết thúc công việc
  const { data: running } = await db.from('weekly_tasks')
    .select('id, title, task_date, start_time, end_time')
    .eq('user_id', s.user_id)
    .gte('task_date', addDays(now.date, -1))
    .lte('task_date', now.date)
    .in('status', ['planned', 'in_progress']);
  for (const t of running ?? []) {
    const endDate = t.end_time < t.start_time ? addDays(t.task_date, 1) : t.task_date;
    if (endDate > now.date || (endDate === now.date && toMin(t.end_time) > now.minutes)) continue;
    if (!(await claim(s.user_id, `task-end:${t.id}`))) continue;
    await db.from('weekly_tasks')
      .update({ status: 'awaiting_confirm', end_notified_at: now.iso })
      .eq('id', t.id);
    if (s.task_end_reminder_enabled) {
      await pushTo(subs, {
        title: 'Đến giờ kiểm tra',
        body: `"${t.title}" đã đến giờ dự kiến. Bạn xong chưa?`,
        url: './?view=week',
        tag: `task-${t.id}`,
      });
      sent.push(`task-end:${t.id}`);
    }
  }

  // 5. Nhắc lại sau X phút nếu vẫn chờ xác nhận (chỉ một lần)
  if (s.followup_enabled) {
    const { data: waiting } = await db.from('weekly_tasks')
      .select('id, title, end_notified_at')
      .eq('user_id', s.user_id)
      .eq('status', 'awaiting_confirm')
      .is('followup_sent_at', null)
      .gte('task_date', addDays(now.date, -1));
    for (const t of waiting ?? []) {
      if (!t.end_notified_at) continue;
      const elapsed = Date.now() - Date.parse(t.end_notified_at);
      if (elapsed < s.followup_minutes * 60_000) continue;
      if (!(await claim(s.user_id, `task-followup:${t.id}`))) continue;
      await db.from('weekly_tasks')
        .update({ followup_sent_at: now.iso })
        .eq('id', t.id);
      await pushTo(subs, {
        title: 'Nhắc lại',
        body: `"${t.title}" vẫn đang chờ xác nhận.`,
        url: './?view=week',
        tag: `task-${t.id}`,
      });
      sent.push(`task-followup:${t.id}`);
    }
  }

  // 6. Tổng kết buổi tối
  if (s.evening_summary_enabled && now.minutes >= toMin(s.evening_summary_time)) {
    const { count } = await db.from('weekly_tasks')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', s.user_id)
      .gte('task_date', addDays(now.date, -1))
      .lte('task_date', now.date)
      .eq('status', 'awaiting_confirm');
    if ((count ?? 0) > 0) {
      await notify(`evening:${now.date}`, {
        title: 'Tổng kết hôm nay',
        body: `${count} việc đang chờ bạn xác nhận.`,
        url: './?view=week',
      });
    }
  }

  // 7. Báo cáo cuối tuần
  if (now.isoDow === s.report_day && now.minutes >= toMin(s.report_time)) {
    const weekStart = mondayOf(now.date);
    const { data: existing, error: existingError } = await db.from('weekly_reports')
      .select('id')
      .eq('user_id', s.user_id)
      .eq('week_start', weekStart)
      .maybeSingle();
    if (existingError) throw existingError;
    if (!existing) {
      const { data: report, error } = await db.rpc('build_weekly_report', {
        p_user: s.user_id,
        p_week: weekStart,
      });
      if (error) throw error;
      if (report) {
        const { error: insertError } = await db.from('weekly_reports').insert({
          user_id: s.user_id,
          week_start: weekStart,
          data: report,
        });
        if (insertError?.code !== '23505') {
          if (insertError) throw insertError;
          if (s.report_enabled) {
            const taskRate = report.tasks.completion_rate;
            const roadmapRate = report.roadmap.percent;
            await notify(`report:${weekStart}`, {
              title: 'Báo cáo tuần',
              body: `${taskRate === null ? 'Chưa có việc' : `${taskRate}% việc hoàn thành`}`
                + ` · roadmap ${roadmapRate === null ? 'chưa có bài' : `${roadmapRate}%`}`
                + (report.is_partial ? ' · báo cáo tạm' : ''),
              url: './?view=reports',
            });
          }
        }
      }
    }
  }

  return sent;
}

async function digestPayload(userId: string, date: string): Promise<Payload> {
  const { data: tasks } = await db.from('weekly_tasks')
    .select('title, start_time')
    .eq('user_id', userId)
    .eq('task_date', date)
    .neq('status', 'cancelled')
    .order('start_time');
  const { data: events } = await db.from('events')
    .select('title')
    .eq('user_id', userId)
    .eq('event_date', date);

  const taskList = tasks ?? [];
  const eventList = events ?? [];
  const preview = taskList.slice(0, 3).map((t) => `${t.start_time.slice(0, 5)} ${t.title}`);
  const body = `${taskList.length} việc, ${eventList.length} sự kiện hôm nay.`
    + (preview.length ? ` ${preview.join('; ')}` : '');
  return { title: 'Hôm nay', body, url: './?view=week', tag: 'digest' };
}

// ---------- Điểm vào ----------
Deno.serve(async (req) => {
  if (req.headers.get('x-cron-secret') !== Deno.env.get('CRON_SECRET')) {
    return new Response('forbidden', { status: 403 });
  }

  const now = localNow();
  const { data: settingsRows } = await db.from('reminder_settings').select('*');
  const { data: subRows } = await db.from('push_subscriptions')
    .select('user_id, endpoint, p256dh, auth_secret');

  const result: Record<string, string[]> = {};
  for (const s of (settingsRows ?? []) as Settings[]) {
    const subs = ((subRows ?? []) as Sub[]).filter((x) => x.user_id === s.user_id);
    if (subs.length === 0) continue;
    result[s.user_id] = await runForUser(s, subs, now);
  }

  return Response.json({ ok: true, now: now.date, sent: result });
});
