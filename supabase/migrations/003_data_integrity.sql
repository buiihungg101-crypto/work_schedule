-- Strengthen ownership boundaries for relationships between user-owned rows.
-- Keep 001_init.sql immutable because it may already be applied remotely.

alter table roadmap_nodes
  add constraint roadmap_nodes_user_id_id_key unique (user_id, id);

alter table folders
  add constraint folders_user_id_id_key unique (user_id, id);

alter table roadmap_nodes
  add constraint roadmap_nodes_parent_same_user_fk
  foreign key (user_id, parent_id)
  references roadmap_nodes (user_id, id)
  on delete cascade;

-- Defer these checks so the existing single-column SET NULL foreign keys can run first.
alter table weekly_tasks
  add constraint weekly_tasks_roadmap_same_user_fk
  foreign key (user_id, roadmap_node_id)
  references roadmap_nodes (user_id, id)
  deferrable initially deferred;

alter table notes
  add constraint notes_folder_same_user_fk
  foreign key (user_id, folder_id)
  references folders (user_id, id)
  deferrable initially deferred;

alter table reminder_settings
  add constraint reminder_settings_weekly_repeat_positive
  check (weekly_plan_repeat_minutes > 0);

alter table reminder_settings
  add constraint reminder_settings_followup_positive
  check (followup_minutes > 0);
