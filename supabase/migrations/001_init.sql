-- 001_init.sql
-- Bảng dữ liệu, RLS, trigger cập nhật thời gian, và hàm tính báo cáo tuần.
-- Chạy trong SQL Editor của Supabase.

-- ---------- Roadmap (phải tạo trước weekly_tasks vì có khóa ngoại) ----------
create table roadmap_nodes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  parent_id uuid references roadmap_nodes(id) on delete cascade,
  kind text not null default 'lesson' check (kind in ('project', 'course', 'chapter', 'lesson')),
  title text not null,
  estimated_minutes int check (estimated_minutes is null or estimated_minutes >= 0),
  status text not null default 'todo' check (status in ('todo', 'done', 'skipped')),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- Công việc trong tuần ----------
create table weekly_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  task_date date not null,
  start_time time not null,
  end_time time not null,
  part_of_day text not null check (part_of_day in ('sang', 'trua', 'chieu', 'toi', 'dem')),
  title text not null,
  notes text,
  roadmap_node_id uuid references roadmap_nodes(id) on delete set null,
  status text not null default 'planned' check (status in (
    'planned', 'in_progress', 'done', 'awaiting_confirm', 'rescheduled', 'missed', 'cancelled'
  )),
  end_notified_at timestamptz,
  followup_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint task_time_order check (end_time > start_time)
);
create index weekly_tasks_user_date on weekly_tasks (user_id, task_date);

-- ---------- Sự kiện tháng/năm ----------
create table events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  event_date date not null,
  title text not null,
  notes text,
  remind_days int not null default 3 check (remind_days in (2, 3)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index events_user_date on events (user_id, event_date);

-- ---------- Ghi chú ----------
create table folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

create table notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  folder_id uuid references folders(id) on delete set null,
  title text not null default '',
  body text not null default '',
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- Cài đặt nhắc việc (một dòng cho mỗi người dùng) ----------
create table reminder_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  weekly_plan_day int not null default 7 check (weekly_plan_day between 1 and 7),
  weekly_plan_time time not null default '20:00',
  weekly_plan_repeat_minutes int not null default 60,
  weekly_plan_last_sent_at timestamptz,
  daily_digest_time time not null default '07:00',
  evening_summary_time time not null default '21:00',
  event_reminder_time time not null default '07:00',
  report_day int not null default 7 check (report_day between 1 and 7),
  report_time time not null default '19:00',
  followup_minutes int not null default 30
);

-- Tuần nào đã được xác nhận là đã lên lịch (dừng nhắc lên lịch cho tuần đó).
create table week_confirmations (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  week_start date not null,
  confirmed_at timestamptz not null default now(),
  primary key (user_id, week_start)
);

-- ---------- Báo cáo tuần (bản chụp, không đổi khi dữ liệu gốc thay đổi) ----------
create table weekly_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  week_start date not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  unique (user_id, week_start)
);

-- ---------- Đăng ký Web Push ----------
create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth_secret text not null,
  created_at timestamptz not null default now()
);

-- Nhật ký đã gửi, để không gửi trùng. Chỉ service role đọc và ghi.
create table reminder_log (
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- ---------- Trigger cập nhật updated_at ----------
create or replace function touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger trg_roadmap_touch before update on roadmap_nodes
  for each row execute function touch_updated_at();
create trigger trg_tasks_touch before update on weekly_tasks
  for each row execute function touch_updated_at();
create trigger trg_events_touch before update on events
  for each row execute function touch_updated_at();
create trigger trg_notes_touch before update on notes
  for each row execute function touch_updated_at();

-- ---------- Row Level Security ----------
alter table roadmap_nodes enable row level security;
alter table weekly_tasks enable row level security;
alter table events enable row level security;
alter table folders enable row level security;
alter table notes enable row level security;
alter table reminder_settings enable row level security;
alter table week_confirmations enable row level security;
alter table weekly_reports enable row level security;
alter table push_subscriptions enable row level security;
alter table reminder_log enable row level security;  -- không có policy: chỉ service role truy cập

create policy "own roadmap" on roadmap_nodes
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own tasks" on weekly_tasks
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own events" on events
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own folders" on folders
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own notes" on notes
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own settings" on reminder_settings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own confirmations" on week_confirmations
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own reports" on weekly_reports
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own subscriptions" on push_subscriptions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------- Hàm báo cáo tuần ----------
-- Trả về jsonb gồm: tasks, minutes, roadmap. Gọi từ app (RLS áp dụng) hoặc từ Edge Function (service role).
create or replace function build_weekly_report(p_user uuid, p_week date)
returns jsonb
language plpgsql
stable
security invoker
as $$
declare
  v_total int;
  v_done int;
  v_missed int;
  v_resched int;
  v_planned int;
  v_done_min int;
  v_lessons int;
  v_lessons_done int;
  v_percent numeric;
  v_prev numeric;
begin
  select
    count(*),
    count(*) filter (where status = 'done'),
    count(*) filter (where status = 'missed'),
    count(*) filter (where status = 'rescheduled'),
    coalesce(sum(extract(epoch from (end_time - start_time)) / 60), 0)::int,
    coalesce(sum(extract(epoch from (end_time - start_time)) / 60) filter (where status = 'done'), 0)::int
  into v_total, v_done, v_missed, v_resched, v_planned, v_done_min
  from weekly_tasks
  where user_id = p_user
    and task_date between p_week and p_week + 6
    and status <> 'cancelled';

  select
    count(*) filter (where n.status <> 'skipped'),
    count(*) filter (where n.status = 'done')
  into v_lessons, v_lessons_done
  from roadmap_nodes n
  where n.user_id = p_user
    and not exists (select 1 from roadmap_nodes c where c.parent_id = n.id);

  v_percent := round(v_lessons_done * 100.0 / nullif(v_lessons, 0), 1);

  select (data -> 'roadmap' ->> 'percent')::numeric
  into v_prev
  from weekly_reports
  where user_id = p_user and week_start = p_week - 7;

  return jsonb_build_object(
    'week_start', p_week,
    'tasks', jsonb_build_object(
      'total', v_total,
      'done', v_done,
      'missed', v_missed,
      'rescheduled', v_resched,
      'completion_rate', coalesce(round(v_done * 100.0 / nullif(v_total, 0), 1), 0)
    ),
    'minutes', jsonb_build_object('planned', v_planned, 'done', v_done_min),
    'roadmap', jsonb_build_object(
      'total', coalesce(v_lessons, 0),
      'done', coalesce(v_lessons_done, 0),
      'percent', coalesce(v_percent, 0),
      'delta', coalesce(v_percent - v_prev, 0)
    )
  );
end;
$$;
