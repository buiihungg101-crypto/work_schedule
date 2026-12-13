create index if not exists weekly_tasks_user_roadmap_idx
  on public.weekly_tasks (user_id, roadmap_node_id)
  where roadmap_node_id is not null;

create or replace function public.sync_roadmap_completion_from_task()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status = 'done' and new.roadmap_node_id is not null then
    update public.roadmap_nodes
    set status = 'done'
    where id = new.roadmap_node_id
      and user_id = new.user_id
      and status <> 'done';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_weekly_task_sync_roadmap_completion on public.weekly_tasks;
create trigger trg_weekly_task_sync_roadmap_completion
  after insert or update of status, roadmap_node_id on public.weekly_tasks
  for each row
  when (new.status = 'done' and new.roadmap_node_id is not null)
  execute function public.sync_roadmap_completion_from_task();

update public.roadmap_nodes node
set status = 'done'
where node.status <> 'done'
  and exists (
    select 1
    from public.weekly_tasks task
    where task.user_id = node.user_id
      and task.roadmap_node_id = node.id
      and task.status = 'done'
  );
