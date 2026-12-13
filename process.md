# PROCESS.md: Bàn giao dự án "Quản lý thời gian và công việc"

Cập nhật: 2026-12-13. Tài liệu này tổng hợp toàn bộ bối cảnh, quyết định, trạng thái và việc còn lại. Đọc kèm `README.md` trong thư mục dự án để có hướng dẫn cài đặt từng bước.

---

## 1. Tổng quan

- **Mục tiêu:** ứng dụng quản lý thời gian và công việc cho một người dùng duy nhất.
- **Nền tảng:** PWA (web app có thể thêm vào Màn hình chính). Chạy trên iPhone (Safari → Thêm vào Màn hình chính) và Windows (Chrome hoặc Edge).
- **Ngôn ngữ giao diện:** tiếng Việt.
- **Chủ dự án:** người dùng cuối, dùng máy Windows, không có Mac và không có Apple Developer Program trả phí.
- **Kiến trúc:**
  - Frontend tĩnh: HTML, CSS, JavaScript ES modules, không có bước build.
  - Backend: Supabase gồm Postgres, Auth (email và mật khẩu, hoặc magic link), Realtime, Edge Functions, pg_cron, Vault.
  - Thông báo: Web Push qua VAPID, gửi từ Edge Function.

---

## 2. Tính năng

| Module | Nội dung chính |
|---|---|
| Điều hướng | Giữ nội dung hiện tại trong khi tab mới tải, khóa tương tác tạm thời và thay nội dung khi sẵn sàng; khi tải lỗi thì giữ lại nội dung cũ. Đăng xuất xóa nội dung ngay. |
| Lịch tuần | Lưới theo buổi (hàng) và thứ (cột). Chuyển tuần chỉ thay lưới sau khi dữ liệu tải xong; dữ liệu theo khoảng tuần và Roadmap được cache khi đang ở tab, làm mới khi mở tab hoặc dữ liệu liên quan thay đổi. Cảnh báo trùng giờ trong ngày, dùng lại dữ liệu tuần đang xem để kiểm tra khi lưu. "Thêm công việc" chọn hôm nay nếu nằm trong tuần, nếu không chọn thứ Hai của tuần đó. Thẻ công việc mở được bằng chuột hoặc bàn phím. |
| Công việc | Ngày, giờ bắt đầu, giờ kết thúc dự kiến, buổi (tự tính theo giờ bắt đầu), tên, ghi chú, liên kết Roadmap tùy chọn bằng ô tìm kiếm có gợi ý (chọn được dự án, khóa học, chương hoặc bài học). Các trạng thái: Đã lên lịch, Đang làm, Xong, Chờ xác nhận, Đã dời, Bỏ lỡ, Đã hủy. Khi công việc có liên kết được đánh dấu Xong, mục roadmap tương ứng cũng được đánh dấu hoàn thành. |
| Xác nhận tuần sau | Nút "Xác nhận đã lên lịch" cho tuần kế tiếp. Dừng nhắc lên lịch khi đã xác nhận. |
| Lịch tháng/năm | Sự kiện có ngày, tên, ghi chú, số ngày nhắc trước (2 hoặc 3). Xem theo tháng (lưới 6 tuần) hoặc theo năm. |
| Roadmap | Cây: dự án → khóa học → chương → bài học. Tiến độ tổng thể và từng nhánh tính theo số bài đã xong. Bài "Bỏ qua" không tính vào mẫu số. Bộ lọc và đóng/mở nhánh dùng dữ liệu cache; làm mới khi mở tab hoặc sửa cây. |
| Ghi chú | Kiểu Apple Notes: thư mục, danh sách, tìm kiếm, ghim, checklist (`- [ ]`), tự lưu sau 700 ms. Đổi bộ lọc/chọn ghi chú dùng cache; làm mới sau khi lưu dữ liệu hoặc mở tab. |
| Báo cáo | Tuần hiện tại hiển thị trực tiếp đến khi chốt; lịch sử thu gọn theo tuần. Báo cáo có so sánh tuần trước, phân bổ nhóm việc, việc bỏ lỡ theo buổi và tiến độ theo nhánh roadmap. Snapshot bất biến; nhận xét lưu riêng. |
| Cài đặt | Giờ nhắc lên lịch tuần (thứ, giờ, khoảng lặp), tổng hợp buổi sáng, tổng kết buổi tối, nhắc sự kiện, nhắc lại việc chờ xác nhận, báo cáo cuối tuần. Bật thông báo. Đăng xuất. |

---

## 3. Cấu trúc thư mục

```
time-manager/
├── README.md                     Hướng dẫn cài đặt từng bước
├── process.md                    Tài liệu bàn giao này
├── index.html                    Khung app, thanh tab, modal, toast
├── manifest.json                 Cấu hình PWA (icon 192 và 512)
├── sw.js                         Service worker: cache giao diện, nhận Web Push
├── css/styles.css                Giao diện, có chế độ tối
├── icons/                        icon-192.png và icon-512.png (hiện đều là 512 px)
├── js/
│   ├── config.js                 SUPABASE_URL, SUPABASE_ANON_KEY (publishable), VAPID_PUBLIC_KEY
│   ├── supabase.js               Khởi tạo Supabase client
│   ├── app.js                    Khởi động, kiểm tra đăng nhập, router tab, realtime
│   ├── ui.js                     Tạo DOM (h), modal, toast, field
│   ├── db.js                     Toàn bộ truy vấn dữ liệu
│   ├── push.js                   Đăng ký service worker và Web Push
│   ├── utils/time.js             Ngày giờ, buổi trong ngày, khung trống, trùng giờ
│   ├── utils/roadmap.js          Cây roadmap, tiến độ, đường dẫn
│   ├── utils/reports.js          Phân bổ nhóm việc, xu hướng và định dạng báo cáo
│   └── views/
│       ├── auth.js               Đăng nhập bằng email và mật khẩu, hoặc gửi magic link
│       ├── week.js               Lưới tuần, form công việc, dời lịch
│       ├── calendar.js           Lịch tháng và năm, sự kiện
│       ├── roadmap.js            Cây roadmap, checkbox, form mục
│       ├── notes.js              Ghi chú và thư mục
│       ├── reports.js            Danh sách báo cáo, tạo báo cáo thủ công
│       └── settings.js           Giờ nhắc, bật thông báo, đăng xuất
└── supabase/
    ├── migrations/
    │   ├── 001_init.sql           10 bảng, RLS, trigger updated_at, hàm build_weekly_report
    │   ├── 002_cron.sql           Lịch pg_cron gọi Edge Function mỗi 5 phút
    │   ├── 003_data_integrity.sql          Ràng buộc liên kết dữ liệu cùng chủ sở hữu và cài đặt nhắc
    │   ├── 004_actual_task_minutes.sql     Ghi nhận số phút thực tế của công việc
    │   ├── 005_immutable_weekly_reports.sql Chặn cập nhật/xóa bản chụp báo cáo
    │   ├── 006_task_categories.sql         Thêm nhóm việc và màu cho thẻ lịch
    │   ├── 007_reminder_switches.sql       Công tắc bật/tắt từng loại nhắc
    │   └── 008_report_enhancements.sql     Phân tích báo cáo và nhận xét riêng
    └── functions/send-reminders/index.ts   Tính và gửi 7 loại thông báo
```

---

## 4. Mô hình dữ liệu

Tất cả bảng đều có `user_id` mặc định là `auth.uid()` và RLS: `auth.uid() = user_id`. Trừ `reminder_log` không có policy, chỉ service role truy cập.

| Bảng | Cột chính |
|---|---|
| `roadmap_nodes` | id, user_id, parent_id (tự tham chiếu), kind (project/course/chapter/lesson), title, estimated_minutes, status (todo/done/skipped), sort_order |
| `weekly_tasks` | id, task_date, start_time, end_time (end > start), part_of_day (sang/trua/chieu/toi/dem), category, title, notes, roadmap_node_id, status, actual_minutes, end_notified_at, followup_sent_at |
| `events` | id, event_date, title, notes, remind_days (2 hoặc 3) |
| `folders` | id, name |
| `notes` | id, folder_id, title, body, pinned |
| `reminder_settings` | user_id (PK), weekly_plan_day (1–7), weekly_plan_time, weekly_plan_repeat_minutes, weekly_plan_last_sent_at, daily_digest_time, evening_summary_time, event_reminder_time, report_day, report_time, followup_minutes |
| `week_confirmations` | (user_id, week_start) PK |
| `weekly_reports` | id, user_id, week_start, data (jsonb), unique (user_id, week_start) |
| `weekly_report_reflections` | (user_id, report_id) PK; nhận xét riêng, không sửa snapshot |
| `push_subscriptions` | id, endpoint (unique), p256dh, auth_secret |
| `reminder_log` | (user_id, key) PK. Dùng để không gửi trùng thông báo. |

Hàm `build_weekly_report(p_user, p_week)` trả về jsonb gồm `tasks`, `minutes`, `roadmap`, so sánh tuần trước và cờ `is_partial`; được gọi từ cả app lẫn Edge Function. `minutes.done` là tổng thời lượng ước tính của các việc đã xong; `minutes.actual` chỉ cộng số phút thực tế người dùng đã nhập. `actual_minutes` để trống với dữ liệu cũ, không suy đoán hoặc backfill từ thời lượng ước tính.

---

## 5. Luồng thông báo (Edge Function `send-reminders`)

pg_cron gọi function mỗi 5 phút, kèm header `x-cron-secret`. Function dùng múi giờ `Asia/Ho_Chi_Minh` (cố định trong code).

1. **Nhắc lên lịch tuần sau:** đến đúng thứ và giờ đã đặt, nếu tuần sau chưa được xác nhận thì gửi. Lặp lại theo khoảng `weekly_plan_repeat_minutes`.
2. **Tổng hợp buổi sáng:** một lần mỗi ngày, liệt kê số việc, số sự kiện và 3 việc đầu tiên.
3. **Nhắc sự kiện:** với mỗi sự kiện, nếu `0 ≤ (ngày sự kiện − hôm nay) ≤ remind_days` thì gửi, mỗi ngày một lần.
4. **Đến giờ kết thúc:** công việc đang "Đã lên lịch" hoặc "Đang làm" có giờ kết thúc đã qua sẽ chuyển sang "Chờ xác nhận"; thông báo có thể tắt riêng.
5. **Nhắc lại:** công việc "Chờ xác nhận" và chưa nhắc lại, sau `followup_minutes` sẽ được nhắc một lần nếu bật `followup_enabled`.
6. **Tổng kết buổi tối:** nếu có việc đang chờ xác nhận trong ngày, gửi một thông báo nếu bật `evening_summary_enabled`.
7. **Báo cáo cuối tuần:** vào ngày và giờ đã đặt, nếu chưa có báo cáo tuần thì gọi `build_weekly_report` và lưu vào `weekly_reports`; thông báo tóm tắt có thể tắt riêng. Snapshot trước khi tuần kết thúc được đánh dấu tạm.

Mỗi thông báo dùng `claim(key)` vào `reminder_log` trước khi gửi, nên lần gọi lặp không gây gửi trùng. Subscription hết hạn (404 hoặc 410) sẽ bị xóa.

Các loại nhắc có cờ độc lập trong `reminder_settings`; migration `007_reminder_switches.sql` mặc định bật toàn bộ để giữ hành vi cũ.

---

## 6. Trạng thái triển khai

Theo báo cáo của chủ dự án tại thời điểm bàn giao:

- [x] Tạo project Supabase. Project ref: `dpwuqqdagdxazvmqarts`. Tên project: "hungafftool101-hash's Project" (tổ chức "time-manager").
- [x] Chạy `001_init.sql`.
- [x] Tạo secret `cron_secret` trong Vault.
- [x] Chạy `002_cron.sql`. Kết quả trả về job ID `1`.
- [x] Chạy các migration `003` đến `005` trên Supabase (xác nhận thành công ngày 2026-12-13).
- [ ] Chưa chạy `006_task_categories.sql` trên Supabase.
- [ ] Chưa chạy `007_reminder_switches.sql` trên Supabase; cần chạy migration rồi deploy lại `send-reminders` để dùng công tắc nhắc.
- [ ] Chưa chạy `008_report_enhancements.sql` trên Supabase; migration này bổ sung dữ liệu phân tích và bảng nhận xét báo cáo.
- [x] Tạo khóa VAPID bằng `npx web-push generate-vapid-keys`.
- [x] `npx supabase link --project-ref dpwuqqdagdxazvmqarts` thành công trong thư mục `time-manager`.
- [x] Đặt secrets: `VAPID_PUBLIC`, `VAPID_PRIVATE`, `VAPID_SUBJECT`, `CRON_SECRET`.
- [x] Deploy `send-reminders` với `--no-verify-jwt`.
- [x] Điền `js/config.js`.
- [x] Thêm `icons/icon-192.png` và `icons/icon-512.png` (hiện cùng là ảnh 512 px).
- [x] Thêm `http://localhost:8080` vào Redirect URLs trong Supabase. Chạy thử bằng `python -m http.server 8080`.
- [x] Sửa `js/views/auth.js` để đăng nhập bằng email và mật khẩu.
- [ ] Chưa xác nhận: lệnh `curl` gọi function trả về `{"ok":true,...}`. Chưa xác nhận lần chạy cron đầu tiên có status 200.
- [ ] Chưa kiểm thử end-to-end trên trình duyệt.
- [ ] Chưa đưa lên hosting HTTPS.
- [ ] Chưa kiểm thử trên iPhone.

---

## 7. Việc cần làm tiếp theo

**Cập nhật nền dữ liệu trước khi chạy source mới:**
1. Đã chạy `003_data_integrity.sql` đến `005_immutable_weekly_reports.sql` trên Supabase thành công.
2. Chạy `006_task_categories.sql` trong SQL Editor của Supabase một lần trước khi dùng bản giao diện có nhóm việc.
3. Các công việc đã xong từ trước không có `actual_minutes`; chỉ các việc được nhập số phút khi đánh dấu xong mới đóng góp vào tổng thời gian thực tế.

**Kiểm tra kỹ thuật:**
1. Gọi function bằng `curl.exe` và kỳ vọng `{"ok":true,"now":"...","sent":{}}`. Nếu `forbidden`, `CRON_SECRET` không khớp với Vault.
2. Chạy `select * from cron.job;` và `select status_code, content from net._http_response order by id desc limit 5;` sau khoảng 5 phút. Kỳ vọng status 200.
3. Đăng nhập trên `localhost:8080`, tạo vài công việc, kiểm tra lưới, ô trống và cảnh báo trùng giờ.
4. Thử bật thông báo trên Chrome (localhost) và kiểm tra thông báo đến.

**Icon:** manifest khai báo `icon-192.png` là `192x192`, nhưng file hiện là 512 px. Sửa `sizes` trong `manifest.json` thành `512x512` hoặc thu nhỏ file thành 192 px.

**Hosting (khi sẵn sàng):**
1. Đưa thư mục `time-manager` lên GitHub Pages, Netlify hoặc Vercel.
2. Trong Supabase, *Authentication → URL Configuration*: thêm URL production vào Site URL và Redirect URLs.
3. Mở trên iPhone bằng Safari, thêm vào Màn hình chính, bật thông báo.

**Phát triển thêm (theo thứ tự đã thống nhất):**
- Hoàn thiện và kiểm thử lịch tháng/năm kèm nhắc sự kiện.
- Báo cáo cuối tuần trên giao diện (đã có, cần kiểm thử).
- Các hạn chế đã biết: kéo thả hoặc đổi kích thước công việc, rich text cho ghi chú, offline đầy đủ, công việc qua nửa đêm, nhiều múi giờ.
- Cân nhắc thêm test tự động cho `utils/time.js` và `utils/roadmap.js`, vì đây là phần logic thuần.

---

## 8. Quyết định thiết kế đã chốt

- **Không làm app native iOS** vì không có Mac và không muốn trả 99 USD/năm. Dùng PWA.
- **Thông báo khi đóng app** dùng Web Push. Trên iPhone chỉ hoạt động khi app đã được thêm vào Màn hình chính (iOS 16.4 trở lên). Độ trễ vài giây đến vài phút, không đảm bảo tức thì.
- **Backend Supabase gói miễn phí.** Project tạm dừng sau khoảng 7 ngày không hoạt động. Lịch cron 5 phút giúp project luôn hoạt động.
- **Buổi trong ngày** tính theo giờ bắt đầu: sáng 05–11, trưa 11–13, chiều 13–18, tối 18–22, đêm 22–05.
- **Tiến độ roadmap** tính theo số bài, không tính theo thời gian ước tính. Trường `estimated_minutes` vẫn giữ để lên lịch và dự đoán.
- **Công việc không tự động bị đánh dấu "Bỏ lỡ".** Chỉ chuyển sang "Chờ xác nhận" tự động. Việc bỏ lỡ do người dùng quyết định.
- **Báo cáo là bản chụp** trong `weekly_reports`, không đổi khi dữ liệu gốc thay đổi.
- **Đăng nhập:** email và mật khẩu là chính. Magic link là phương án dự phòng.
- **Múi giờ:** UI theo múi giờ của thiết bị. Edge Function theo `Asia/Ho_Chi_Minh`.
- **Công việc không kéo qua nửa đêm.** Giờ kết thúc phải sau giờ bắt đầu trong cùng ngày.

---

## 9. Bảo mật và bí mật

| Giá trị | Vị trí | Ghi chú |
|---|---|---|
| Publishable key | `js/config.js` | Công khai được, RLS kiểm soát quyền truy cập |
| VAPID public key | `js/config.js`, secret `VAPID_PUBLIC` | Công khai được |
| VAPID private key | Secret `VAPID_PRIVATE` | Bí mật, không đưa vào frontend |
| `CRON_SECRET` | Vault `cron_secret` và secret `CRON_SECRET` | Hai nơi phải giống nhau |
| Secret key (service role) | Edge Function tự nhận biến môi trường | Không đưa vào frontend, không commit |
| Mật khẩu database | Trình quản lý mật khẩu của chủ dự án | Không ghi trong tài liệu này |

**Không commit lên GitHub:** `VAPID_PRIVATE`, `CRON_SECRET`, secret key, mật khẩu database. Nếu đưa lên GitHub, nên thêm `.gitignore` và kiểm tra `js/config.js` trước khi push.

Giá trị secret cố định từng xuất hiện trong hướng dẫn cài đặt đã được thay bằng placeholder. Nếu giá trị cũ từng được dùng thật, hãy thay nó trong Vault và cập nhật `CRON_SECRET` của Edge Function trước khi đưa source lên remote.

RLS bật trên mọi bảng. `reminder_log` không có policy, nên chỉ service role truy cập được.

---

## 10. Lệnh thường dùng

Tất cả lệnh `npx supabase` phải chạy từ thư mục gốc `time-manager` (thư mục có `supabase/`).

```
# Chạy app trên máy
python -m http.server 8080

# Deploy function
npx supabase functions deploy send-reminders --no-verify-jwt

# Đặt hoặc cập nhật secret
npx supabase secrets set VAPID_PUBLIC=... VAPID_PRIVATE=... VAPID_SUBJECT=mailto:... CRON_SECRET=...

# Gọi thử function (PowerShell hoặc Command Prompt)
curl.exe -X POST https://dpwuqqdagdxazvmqarts.supabase.co/functions/v1/send-reminders -H "x-cron-secret: CRON_SECRET" -H "Content-Type: application/json" -d "{}"
```

Trong SQL Editor của Supabase:

```sql
select * from cron.job;
select status_code, content from net._http_response order by id desc limit 5;
select name from vault.decrypted_secrets;
```

---

## 11. Sự cố đã gặp và cách xử lý

| Triệu chứng | Nguyên nhân | Cách xử lý |
|---|---|---|
| `Entrypoint path does not exist` khi deploy | Chạy lệnh từ thư mục không có `supabase/` (ví dụ bên trong `send-reminders/` hoặc thư mục home) | `cd` về thư mục `time-manager` rồi chạy lại |
| `WARNING: Docker is not running` | Cảnh báo, không chặn deploy | Bỏ qua khi deploy. Docker chỉ cần khi chạy function cục bộ |
| `For security purposes, you can only request this after 25 seconds` | Giới hạn gửi magic link | Chờ 25 giây, hoặc dùng đăng nhập bằng mật khẩu |
| `Email not confirmed` khi đăng nhập | Tài khoản tạo bằng Sign up chưa xác nhận email | Vào *Authentication → Users*, xác nhận thủ công, hoặc tạo bằng *Add user* và tick **Auto Confirm User** |
| Link email quay về trang không đăng nhập được | Thiếu địa chỉ trong Redirect URLs | Thêm URL vào *URL Configuration* |
| Function trả về `forbidden` | `CRON_SECRET` trong Edge Function khác giá trị trong Vault | Đặt lại secret `CRON_SECRET` cho khớp với Vault |
| Function trả về 404 từ cron | URL trong `002_cron.sql` sai hoặc chưa deploy | Kiểm tra `YOUR-PROJECT` đã thay, và function đã deploy |
| Icon không hiện trên Chrome | Kích thước trong manifest không khớp file | Sửa `sizes` hoặc thu nhỏ file |
| Thông báo không hiện trên iPhone | App chưa được thêm vào Màn hình chính | Thêm vào Màn hình chính, mở từ icon, bật thông báo |

---

## 12. Cách bàn giao và tiếp nhận

Người tiếp nhận nên:

1. Đọc `process.md` này để nắm bối cảnh và quyết định.
2. Đọc `README.md` để nắm các bước cài đặt.
3. Mở `js/config.js` và `supabase/functions/send-reminders/index.ts` để hiểu cách kết nối.
4. Làm các mục trong phần 7, bắt đầu từ kiểm tra kỹ thuật.
5. Cập nhật phần 6 khi một mục hoàn thành.

`003_data_integrity.sql` bổ sung khóa ngoại ghép để các mục roadmap, công việc và ghi chú không thể liên kết tới bản ghi thuộc người dùng khác; đồng thời yêu cầu khoảng lặp và khoảng nhắc lại lớn hơn 0. `004_actual_task_minutes.sql` thêm số phút thực tế và cập nhật hàm báo cáo. `005_immutable_weekly_reports.sql` chỉ cho phép người dùng đọc và chèn bản chụp, không cập nhật hoặc xóa. `007_reminder_switches.sql` thêm các cờ bật/tắt nhắc, mặc định bật để giữ hành vi hiện tại. `008_report_enhancements.sql` bổ sung so sánh và dữ liệu phân tích theo nhóm/buổi/nhánh, cùng bảng nhận xét riêng có RLS; không thay đổi tính bất biến của `weekly_reports`. Chạy từng migration một lần theo thứ tự sau các migration đã áp dụng. Nếu có dữ liệu liên kết chéo người dùng hoặc khoảng nhắc không hợp lệ từ trước, migration `003` sẽ báo lỗi và cần rà soát dữ liệu trước khi chạy lại.

Khi thay đổi schema tiếp theo, tạo file migration mới thay vì sửa migration đã chạy.
