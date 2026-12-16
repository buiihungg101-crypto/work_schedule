# Quản lý thời gian và công việc

Ứng dụng web (PWA) cho một người dùng. Chạy trên iPhone (thêm vào màn hình chính) và Windows (Chrome hoặc Edge). Backend là Supabase, thông báo đẩy qua Web Push.

## Cấu trúc thư mục

```
time-manager/
├── README.md
├── index.html                  # Khung HTML, thanh tab, modal, toast
├── manifest.json               # Thông tin PWA (tên, icon, chế độ standalone)
├── sw.js                       # Service worker: cache app shell, nhận push
├── css/
│   └── styles.css              # Giao diện (lưới tuần, thẻ, lịch, roadmap, ghi chú)
├── icons/                      # Đặt icon-192.png và icon-512.png vào đây
├── js/
│   ├── config.js               # URL, anon key, VAPID public key (điền trước khi chạy)
│   ├── supabase.js             # Khởi tạo Supabase client
│   ├── app.js                  # Khởi động, đăng nhập, router, realtime
│   ├── ui.js                   # Hàm tiện ích DOM, modal, toast
│   ├── db.js                   # Toàn bộ truy vấn dữ liệu
│   ├── push.js                 # Đăng ký service worker và Web Push
│   ├── utils/
│   │   ├── time.js             # Ngày giờ, buổi trong ngày, khung giờ trống
│   │   ├── roadmap.js          # Cây roadmap, tiến độ theo số bài
│   │   └── reports.js         # Tính phân bổ nhóm việc và xu hướng báo cáo
│   └── views/
│       ├── auth.js             # Đăng nhập bằng link qua email
│       ├── week.js             # Lịch tuần: lưới theo buổi
│       ├── calendar.js         # Lịch tháng và năm, sự kiện
│       ├── roadmap.js          # Dự án → khóa học → chương → bài học
│       ├── notes.js            # Ghi chú kiểu Apple Notes
│       ├── reports.js          # Báo cáo cuối tuần
│       └── settings.js         # Giờ nhắc, bật thông báo, đăng xuất
└── supabase/
    ├── migrations/
    │   ├── 001_init.sql            # Bảng, RLS, trigger, hàm báo cáo tuần
    │   ├── 002_cron.sql            # Lịch gọi Edge Function mỗi 5 phút
    │   ├── 003_data_integrity.sql          # Ràng buộc quan hệ dữ liệu cùng chủ sở hữu
    │   ├── 004_actual_task_minutes.sql     # Lưu thời gian thực tế của công việc
    │   ├── 005_immutable_weekly_reports.sql # Chỉ cho phép tạo/đọc báo cáo, không ghi đè
    │   ├── 006_task_categories.sql         # Nhóm màu cho thẻ công việc
    │   ├── 007_reminder_switches.sql       # Công tắc cho từng loại nhắc
    │   ├── 008_report_enhancements.sql     # So sánh, phân bổ, nhận xét báo cáo
    │   ├── 009_theme_preference.sql        # Lưu giao diện theo tài khoản
    │   ├── 010_sync_roadmap_task_completion.sql # Đồng bộ hoàn thành công việc với roadmap
    │   ├── 011_wrap_weekly_task_duration.sql # Tính thời lượng báo cáo qua nửa đêm
    │   └── 012_allow_overnight_tasks.sql # Cho phép công việc kéo dài qua nửa đêm
    └── functions/
        └── send-reminders/
            └── index.ts        # Tính và gửi tất cả thông báo
```

## Cài đặt

### 1. Supabase

1. Tạo project trên supabase.com. Lấy **Project URL** và **anon key** trong *Project Settings → API*.
2. Vào *SQL Editor*, chạy `supabase/migrations/001_init.sql`.
3. Bật đăng nhập email (Authentication → Providers → Email). Mặc định đã bật.
4. Tạo secret cho lịch nhắc. Dùng một chuỗi ngẫu nhiên dài và lưu lại để cấu hình cron cùng Edge Function:
   ```sql
   select vault.create_secret('REPLACE_WITH_A_RANDOM_SECRET', 'cron_secret');
   ```
   Thay placeholder bằng chuỗi ngẫu nhiên dài. Không dùng nguyên giá trị mẫu hoặc lưu secret thật trong source code.
   Nếu trước đây đã dùng giá trị secret ghi trong README cũ, hãy thay nó trong Vault và cập nhật `CRON_SECRET` của Edge Function.
5. Sửa URL trong `supabase/migrations/002_cron.sql` (thay `YOUR-PROJECT`), rồi chạy file này trong SQL Editor.
6. Chạy `supabase/migrations/003_data_integrity.sql` trong SQL Editor.
7. Chạy `supabase/migrations/004_actual_task_minutes.sql` để bổ sung thời gian thực tế.
8. Chạy `supabase/migrations/005_immutable_weekly_reports.sql` để khóa bản chụp báo cáo.
9. Chạy `supabase/migrations/006_task_categories.sql` để thêm nhóm việc cho lịch tuần.
10. Chạy `supabase/migrations/007_reminder_switches.sql` để bật/tắt riêng từng loại nhắc.
11. Chạy `supabase/migrations/008_report_enhancements.sql` để bổ sung phân tích và nhận xét báo cáo.
12. Chạy `supabase/migrations/009_theme_preference.sql` để lưu và đồng bộ giao diện trên các thiết bị.
13. Chạy `supabase/migrations/010_sync_roadmap_task_completion.sql` để tự hoàn thành mục roadmap khi công việc liên kết được đánh dấu xong.
14. Chạy `supabase/migrations/011_wrap_weekly_task_duration.sql` để tính thời lượng báo cáo đúng với cột `time`, kể cả khoảng qua nửa đêm.
15. Chạy `supabase/migrations/012_allow_overnight_tasks.sql` để cho phép công việc kết thúc vào ngày hôm sau.

Nếu `001_init.sql` và `002_cron.sql` đã được chạy trước đó, **không chạy lại**; chỉ chạy các migration còn thiếu theo thứ tự, mỗi file một lần.
Nếu chạy `008` bị lỗi giữa chừng, có thể chạy lại toàn bộ file đã cập nhật; các constraint, bảng, trigger và policy đã có sẽ được xử lý an toàn.

### 2. Khóa VAPID (Web Push)

```
npx web-push generate-vapid-keys
```

Giữ lại public key và private key.

### 3. Frontend

1. Mở `js/config.js`, điền `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `VAPID_PUBLIC_KEY`.
2. Thêm `icons/icon-192.png` và `icons/icon-512.png`.
3. Đưa cả thư mục (trừ `supabase/`) lên hosting HTTPS: GitHub Pages, Netlify hoặc Vercel. Web Push bắt buộc HTTPS.

### 4. Edge Function

Cài Supabase CLI, đăng nhập và liên kết project:

```
npx supabase login
npx supabase link --project-ref YOUR-PROJECT-REF
```

Đặt secret (dùng cùng giá trị `CRON_SECRET` với bước 1.4):

```
npx supabase secrets set VAPID_PUBLIC=... VAPID_PRIVATE=... VAPID_SUBJECT=mailto:ban@example.com CRON_SECRET=CHUỖI_NGẪU_NHIÊN_DÀI
```

Triển khai function (không verify JWT, vì lịch gọi bằng `x-cron-secret`):

```
npx supabase functions deploy send-reminders --no-verify-jwt
```

Sau khi cập nhật mã Edge Function hoặc áp dụng migration `007_reminder_switches.sql` / `008_report_enhancements.sql`, triển khai lại function để các công tắc nhắc và nội dung báo cáo mới được áp dụng.

### 5. Dùng trên iPhone

1. Mở URL của app trong Safari.
2. Chia sẻ → **Thêm vào Màn hình chính**. Mở app từ icon đó.
3. Đăng nhập bằng email và mật khẩu, hoặc yêu cầu gửi magic link qua email.
4. Vào *Cài đặt* → **Bật thông báo**, rồi chấp nhận quyền thông báo.

Trên Windows: mở URL bằng Chrome hoặc Edge, đăng nhập bằng mật khẩu hoặc magic link, rồi bật thông báo nếu cần.

## Ghi chú kỹ thuật

- **Múi giờ:** Edge Function tính lịch theo `Asia/Ho_Chi_Minh` (cố định trong `index.ts`). Giao diện hiển thị theo múi giờ của thiết bị.
- **Trùng lịch:** chỉ cảnh báo khi lưu, không chặn. Nếu giờ kết thúc sớm hơn giờ bắt đầu, công việc kết thúc vào ngày hôm sau; giờ kết thúc không được trùng giờ bắt đầu.
- Báo cáo và nhắc việc tính đúng thời điểm kết thúc của công việc qua nửa đêm.
- **Nhóm việc:** lịch tuần phân màu theo Học tập, Công việc, Gia đình, Roadmap hoặc Khác. Sau khi áp dụng migration `006_task_categories.sql`, chọn nhóm trong form công việc.
- **Báo cáo:** tuần hiện tại hiển thị trực tiếp đến khi người dùng chốt; `weekly_reports` sau khi tạo là snapshot bất biến. Nhận xét được lưu riêng trong `weekly_report_reflections`. So sánh tuần trước, phân bổ nhóm việc và chi tiết theo buổi bắt đầu sau migration `008_report_enhancements.sql`.
- **Offline:** service worker cache giao diện. Dữ liệu cần mạng. Thư viện Supabase tải từ esm.sh nên lần đầu cần mạng.
- **Bảo mật:** RLS bật trên mọi bảng. Edge Function dùng service role và chỉ chạy khi có đúng `x-cron-secret`. Không đưa service role key vào frontend.
- **Gói miễn phí Supabase:** project tạm dừng sau khoảng 7 ngày không hoạt động. Lịch cron gọi function mỗi 5 phút, thường đủ để giữ project hoạt động. Hãy kiểm tra lại giới hạn trên trang chính thức.

## Luồng hoạt động hiện tại

1. Ứng dụng khởi động từ `index.html`, kiểm tra phiên Supabase và yêu cầu đăng nhập bằng email/mật khẩu hoặc magic link.
2. Sau đăng nhập, người dùng được đưa đến view theo `?view=` (mặc định là lịch tuần). Dữ liệu được đọc/ghi qua Supabase; Realtime tự làm mới lịch tuần, sự kiện và roadmap.
3. Công việc hoàn thành có thể đồng bộ trạng thái sang node Roadmap được liên kết. Công việc quá giờ được Edge Function chuyển sang trạng thái chờ xác nhận.
4. `pg_cron` gọi Edge Function mỗi 5 phút để chạy các nhắc việc và tạo snapshot báo cáo tuần; Web Push chuyển thông báo đến thiết bị đã đăng ký.
5. Chi tiết các nhánh xử lý, dữ liệu và giới hạn offline được ghi trong [process.md](./process.md).
