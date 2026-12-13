-- Weekly reports are snapshots: authenticated users may read and insert, but not change or delete them.
drop policy if exists "own reports" on weekly_reports;

create policy "read own reports" on weekly_reports
  for select using (auth.uid() = user_id);

create policy "insert own reports" on weekly_reports
  for insert with check (auth.uid() = user_id);
