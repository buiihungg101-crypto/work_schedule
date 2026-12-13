-- Keep user-authored reflections separate from immutable weekly report snapshots.
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.weekly_reports'::regclass
      and conname = 'weekly_reports_user_report_unique'
  ) then
    alter table public.weekly_reports
      add constraint weekly_reports_user_report_unique unique (user_id, id);
  end if;
end;
$$;

create table if not exists weekly_report_reflections (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  report_id uuid not null,
  body text not null default '',
  updated_at timestamptz not null default now(),
  primary key (user_id, report_id),
  foreign key (user_id, report_id)
    references weekly_reports(user_id, id) on delete cascade
);

drop trigger if exists trg_report_reflections_touch on weekly_report_reflections;
create trigger trg_report_reflections_touch before update on weekly_report_reflections
  for each row execute function touch_updated_at();

alter table weekly_report_reflections enable row level security;

drop policy if exists "read own report reflections" on weekly_report_reflections;
create policy "read own report reflections" on weekly_report_reflections
  for select using (auth.uid() = user_id);

drop policy if exists "insert own report reflections" on weekly_report_reflections;
create policy "insert own report reflections" on weekly_report_reflections
  for insert with check (auth.uid() = user_id);

drop policy if exists "update own report reflections" on weekly_report_reflections;
create policy "update own report reflections" on weekly_report_reflections
  for update using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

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
  v_rescheduled int;
  v_planned int;
  v_done_minutes int;
  v_actual_minutes int;
  v_actual_tasks int;
  v_average_actual_delta numeric;
  v_categories jsonb;
  v_outcomes_by_part jsonb;
  v_lessons int;
  v_lessons_done int;
  v_percent numeric;
  v_previous_completion numeric;
  v_previous_missed int;
  v_previous_rescheduled int;
  v_previous_actual int;
  v_previous_total int;
  v_previous_done int;
  v_previous_actual_tasks int;
  v_previous_actual_sum int;
  v_previous_reported_roadmap numeric;
  v_previous_roadmap_total int;
  v_previous_roadmap numeric;
  v_branches jsonb;
  v_partial boolean;
begin
  select
    count(*),
    count(*) filter (where status = 'done'),
    count(*) filter (where status = 'missed'),
    count(*) filter (where status = 'rescheduled'),
    coalesce(sum(extract(epoch from (end_time - start_time)) / 60), 0)::int,
    coalesce(sum(extract(epoch from (end_time - start_time)) / 60)
      filter (where status = 'done'), 0)::int,
    coalesce(sum(actual_minutes) filter (where status = 'done'), 0)::int,
    count(*) filter (where status = 'done' and actual_minutes is not null),
    round(avg(
      actual_minutes - extract(epoch from (end_time - start_time)) / 60
    ) filter (where status = 'done' and actual_minutes is not null), 1)
  into v_total, v_done, v_missed, v_rescheduled, v_planned, v_done_minutes,
    v_actual_minutes, v_actual_tasks, v_average_actual_delta
  from weekly_tasks
  where user_id = p_user
    and task_date between p_week and p_week + 6
    and status <> 'cancelled';

  select coalesce(jsonb_agg(
    jsonb_build_object('category', category, 'minutes', minutes, 'tasks', tasks)
    order by minutes desc
  ), '[]'::jsonb)
  into v_categories
  from (
    select
      category,
      sum(coalesce(
        actual_minutes,
        extract(epoch from (end_time - start_time)) / 60
      ))::int as minutes,
      count(*)::int as tasks
    from weekly_tasks
    where user_id = p_user
      and task_date between p_week and p_week + 6
      and status = 'done'
      and coalesce(actual_minutes, extract(epoch from (end_time - start_time)) / 60) > 0
    group by category
  ) category_totals;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'part', part,
      'missed', missed,
      'rescheduled', rescheduled
    )
    order by part_order
  ), '[]'::jsonb)
  into v_outcomes_by_part
  from (
    select
      case
        when start_time < time '05:00' or start_time >= time '22:00' then 'Đêm'
        when start_time < time '11:00' then 'Sáng'
        when start_time < time '13:00' then 'Trưa'
        when start_time < time '18:00' then 'Chiều'
        else 'Tối'
      end as part,
      case
        when start_time < time '05:00' or start_time >= time '22:00' then 5
        when start_time < time '11:00' then 1
        when start_time < time '13:00' then 2
        when start_time < time '18:00' then 3
        else 4
      end as part_order,
      count(*) filter (where status = 'missed')::int as missed,
      count(*) filter (where status = 'rescheduled')::int as rescheduled
    from weekly_tasks
    where user_id = p_user
      and task_date between p_week and p_week + 6
      and status in ('missed', 'rescheduled')
    group by part, part_order
  ) outcomes;

  select
    count(*) filter (where n.status <> 'skipped'),
    count(*) filter (where n.status = 'done')
  into v_lessons, v_lessons_done
  from roadmap_nodes n
  where n.user_id = p_user
    and not exists (select 1 from roadmap_nodes c where c.parent_id = n.id);

  v_percent := round(v_lessons_done * 100.0 / nullif(v_lessons, 0), 1);

  select
    count(*),
    count(*) filter (where status = 'done'),
    count(*) filter (where status = 'missed'),
    count(*) filter (where status = 'rescheduled'),
    coalesce(sum(actual_minutes) filter (where status = 'done'), 0)::int,
    count(*) filter (where status = 'done' and actual_minutes is not null)
  into v_previous_total, v_previous_done, v_previous_missed,
    v_previous_rescheduled, v_previous_actual_sum, v_previous_actual_tasks
  from weekly_tasks
  where user_id = p_user
    and task_date between p_week - 7 and p_week - 1
    and status <> 'cancelled';

  if v_previous_total > 0 then
    v_previous_completion := round(v_previous_done * 100.0 / v_previous_total, 1);
    if v_previous_actual_tasks > 0 then
      v_previous_actual := v_previous_actual_sum;
    end if;
  else
    v_previous_missed := null;
    v_previous_rescheduled := null;
  end if;

  select
    nullif(data -> 'roadmap' ->> 'percent', '')::numeric,
    nullif(data -> 'roadmap' ->> 'total', '')::int
  into v_previous_reported_roadmap, v_previous_roadmap_total
  from weekly_reports
  where user_id = p_user and week_start = p_week - 7;
  if coalesce(v_previous_roadmap_total, 0) > 0 then
    v_previous_roadmap := v_previous_reported_roadmap;
  end if;

  with recursive tree(root_id, node_id, path) as (
    select n.id, n.id, array[n.id]
    from roadmap_nodes n
    where n.user_id = p_user and n.parent_id is null
    union all
    select tree.root_id, child.id, tree.path || child.id
    from tree
    join roadmap_nodes child on child.parent_id = tree.node_id
    where child.user_id = p_user and not child.id = any(tree.path)
  ),
  leaf_progress as (
    select
      tree.root_id,
      count(*) filter (where node.status <> 'skipped')::int as total,
      count(*) filter (where node.status = 'done')::int as done
    from tree
    join roadmap_nodes node on node.id = tree.node_id
    where not exists (
      select 1 from roadmap_nodes child
      where child.parent_id = node.id and child.user_id = p_user
    )
    group by tree.root_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', root.id,
    'title', root.title,
    'done', coalesce(progress.done, 0),
    'total', coalesce(progress.total, 0),
    'percent', case
      when coalesce(progress.total, 0) > 0
        then round(progress.done * 100.0 / progress.total, 1)
      else null
    end
  ) order by root.sort_order, root.title), '[]'::jsonb)
  into v_branches
  from roadmap_nodes root
  left join leaf_progress progress on progress.root_id = root.id
  where root.user_id = p_user and root.parent_id is null;

  v_partial := p_week + 6 >= (now() at time zone 'Asia/Ho_Chi_Minh')::date;

  return jsonb_build_object(
    'week_start', p_week,
    'is_partial', v_partial,
    'tasks', jsonb_build_object(
      'total', v_total,
      'done', v_done,
      'missed', v_missed,
      'rescheduled', v_rescheduled,
      'completion_rate', round(v_done * 100.0 / nullif(v_total, 0), 1),
      'outcomes_by_part', v_outcomes_by_part
    ),
    'minutes', jsonb_build_object(
      'planned', v_planned,
      'done', v_done_minutes,
      'actual', case when v_actual_tasks > 0 then v_actual_minutes else null end,
      'actual_tasks', v_actual_tasks,
      'average_actual_delta', v_average_actual_delta,
      'by_category', v_categories
    ),
    'roadmap', jsonb_build_object(
      'total', coalesce(v_lessons, 0),
      'done', coalesce(v_lessons_done, 0),
      'percent', v_percent,
      'delta', v_percent - v_previous_roadmap,
      'branches', v_branches
    ),
    'previous', jsonb_build_object(
      'completion_rate', v_previous_completion,
      'missed', v_previous_missed,
      'rescheduled', v_previous_rescheduled,
      'actual_minutes', v_previous_actual,
      'roadmap_percent', v_previous_roadmap
    )
  );
end;
$$;
