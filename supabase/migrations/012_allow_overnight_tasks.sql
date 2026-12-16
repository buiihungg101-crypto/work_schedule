alter table public.weekly_tasks
  drop constraint if exists task_time_order;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.weekly_tasks'::regclass
      and conname = 'task_time_not_equal'
  ) then
    alter table public.weekly_tasks
      add constraint task_time_not_equal check (start_time <> end_time);
  end if;
end;
$$;
