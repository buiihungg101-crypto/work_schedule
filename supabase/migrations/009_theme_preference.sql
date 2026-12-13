alter table public.reminder_settings
  add column if not exists theme_id text not null default 'ocean-tech';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'reminder_settings_theme_id_check'
      and conrelid = 'public.reminder_settings'::regclass
  ) then
    alter table public.reminder_settings
      add constraint reminder_settings_theme_id_check
      check (theme_id in (
        'ocean-tech',
        'soft-minimal',
        'sunset-coral',
        'forest-calm',
        'purple-gradient',
        'neutral-blue',
        'vintage-sepia',
        'retro-70s',
        'dusty-rose-vintage'
      ));
  end if;
end;
$$;
