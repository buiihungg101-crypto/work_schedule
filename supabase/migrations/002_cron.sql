-- 002_cron.sql
-- Gọi Edge Function send-reminders mỗi 5 phút.
-- Trước khi chạy:
--   1. Thay YOUR-PROJECT bằng project ref thật.
--   2. Đã tạo secret 'cron_secret' trong Vault (xem README, bước 1.4).

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Xóa job cũ nếu đã tồn tại (bỏ qua lỗi nếu chưa có).
do $$
begin
  perform cron.unschedule('send-reminders');
exception when others then
  null;
end $$;

select cron.schedule(
  'send-reminders',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://YOUR-PROJECT.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb
  );
  $$
);
