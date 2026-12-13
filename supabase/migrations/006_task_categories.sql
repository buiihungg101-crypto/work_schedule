alter table weekly_tasks
  add column category text not null default 'other'
  check (category in ('study', 'work', 'family', 'roadmap', 'other'));
