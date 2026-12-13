-- Store manually entered actual time without guessing values for old tasks.
alter table weekly_tasks
  add column actual_minutes integer,
  add constraint weekly_tasks_actual_minutes_nonnegative
    check (actual_minutes is null or actual_minutes >= 0);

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
  v_actual_min int;
  v_actual_tasks int;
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
    coalesce(sum(extract(epoch from (end_time - start_time)) / 60) filter (where status = 'done'), 0)::int,
    coalesce(sum(actual_minutes) filter (where status = 'done'), 0)::int,
    count(*) filter (where status = 'done' and actual_minutes is not null)
  into v_total, v_done, v_missed, v_resched, v_planned, v_done_min, v_actual_min, v_actual_tasks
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
    'minutes', jsonb_build_object(
      'planned', v_planned,
      'done', v_done_min,
      'actual', v_actual_min,
      'actual_tasks', v_actual_tasks
    ),
    'roadmap', jsonb_build_object(
      'total', coalesce(v_lessons, 0),
      'done', coalesce(v_lessons_done, 0),
      'percent', coalesce(v_percent, 0),
      'delta', coalesce(v_percent - v_prev, 0)
    )
  );
end;
$$;
