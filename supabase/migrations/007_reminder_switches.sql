alter table reminder_settings
  add column if not exists weekly_plan_enabled boolean not null default true,
  add column if not exists daily_digest_enabled boolean not null default true,
  add column if not exists event_reminder_enabled boolean not null default true,
  add column if not exists task_end_reminder_enabled boolean not null default true,
  add column if not exists followup_enabled boolean not null default true,
  add column if not exists evening_summary_enabled boolean not null default true,
  add column if not exists report_enabled boolean not null default true;
