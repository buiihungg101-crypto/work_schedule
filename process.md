# Luồng hoạt động và bàn giao dự án

Cập nhật: 2026-12-16. Tài liệu này được đối chiếu với source hiện có. Hướng dẫn cài đặt Supabase chi tiết nằm trong [README.md](./README.md).

## 1. Tóm tắt

Đây là ứng dụng PWA quản lý lịch tuần, sự kiện, roadmap học tập, ghi chú, báo cáo và nhắc việc cho tài khoản Supabase đã đăng nhập. Frontend là HTML/CSS/JavaScript ES modules tĩnh, không có bước build; Supabase cung cấp Auth, Postgres, RLS, Realtime và RPC. Một Edge Function chạy định kỳ bằng `pg_cron` để xử lý nhắc việc và báo cáo ngay cả khi giao diện đã đóng. Dữ liệu nghiệp vụ được tải/lưu qua Supabase; service worker chỉ hỗ trợ app shell và Web Push, không lưu dữ liệu ghi chú offline.

## 2. Kiến trúc

| Thành phần | Trách nhiệm |
|---|---|
| `index.html`, `css/styles.css`, `manifest.json` | Khung ứng dụng, giao diện responsive và cấu hình PWA. |
| `js/app.js` | Khởi tạo ứng dụng, phiên đăng nhập, chuyển màn hình, lưu trạng thái render và đăng ký Realtime. |
| `js/supabase.js`, `js/config.js` | Tạo Supabase client bằng URL và publishable key; cung cấp public VAPID key cho Web Push. |
| `js/db.js` | Lớp truy vấn dữ liệu duy nhất cho các view; lỗi từ truy vấn được ném lên cho view xử lý. |
| `js/ui.js` | Tạo DOM an toàn, modal, hộp thoại, bộ chọn ngày/roadmap và toast. |
| `js/views/` | Các màn hình đăng nhập, lịch tuần, lịch tháng/năm, roadmap, ghi chú, báo cáo và cài đặt. |
| `js/utils/` | Logic thuần về thời gian, lịch tuần, roadmap và định dạng/tính toán báo cáo. |
| `sw.js`, `js/push.js` | Cache app shell, đăng ký service worker, đăng ký subscription Web Push và hiển thị thông báo. |
| `supabase/migrations/` | Schema, RLS, constraints, RPC, trigger và cấu hình dữ liệu theo thứ tự 001–012. |
| `supabase/functions/send-reminders/index.ts` | Xử lý nhắc việc và chốt báo cáo; chạy với service role ở phía server. |
| `tests/` | Kiểm thử các hàm tiện ích báo cáo, theme, thời gian và lịch tuần. |

Không có `package.json` hoặc cấu hình build trong repo. Frontend nạp Supabase JS từ `esm.sh`; các migration được áp dụng trong Supabase và Edge Function được deploy bằng Supabase CLI.

## 3. Khởi động, đăng nhập và chuyển màn hình

1. `index.html` nạp `js/app.js` dưới dạng ES module.
2. `boot()` áp dụng theme ban đầu, gắn sự kiện điều hướng/modal, đăng ký service worker (lỗi đăng ký được ghi ra console), rồi lấy phiên Supabase hiện tại.
3. Chưa đăng nhập: giao diện chuyển sang màn hình xác thực. Đăng nhập hỗ trợ email/mật khẩu và magic link qua email.
4. Đã đăng nhập: ứng dụng lấy hoặc tạo dòng `reminder_settings`, áp dụng theme tài khoản, đọc `?view=` (mặc định là `week`), và hiển thị view tương ứng.
5. Router chỉ nhận các view đã đăng ký; giá trị không hợp lệ quay về `week`. Khi render, view cũ được giữ lại và khóa tương tác cho đến khi view mới sẵn sàng; nếu render lỗi, nội dung cũ được khôi phục và lỗi được báo. Rời `settings` khi còn thay đổi chưa lưu cần xác nhận.
6. Sau khi đăng nhập, một subscription Realtime duy nhất theo dõi `weekly_tasks`, `events` và `roadmap_nodes`. Thay đổi sẽ trì hoãn render lại 400 ms; việc refresh bị bỏ qua khi modal đang mở hoặc đang ở màn hình auth. Ghi chú, báo cáo và cài đặt được tải lại khi mở view, không nằm trong danh sách bảng Realtime này.

## 4. Các luồng nghiệp vụ chính

### 4.1 Lịch tuần và công việc

`week.render()` tải công việc của tuần đang xem, tuần kế tiếp, roadmap và trạng thái xác nhận tuần. Lưới hiển thị 7 ngày theo các buổi Sáng/Trưa/Chiều/Tối/Đêm; công việc kéo qua ranh giới buổi được hiển thị thành các đoạn, còn khoảng trống đủ dài có nút thêm nhanh.

- Tạo/sửa công việc kiểm tra tên và giờ 24 giờ; giờ kết thúc sớm hơn giờ bắt đầu được hiểu là ngày hôm sau, giờ kết thúc bằng giờ bắt đầu bị từ chối. `part_of_day` tự tính theo giờ bắt đầu.
- Trùng giờ chỉ hiện cảnh báo xác nhận, không chặn lưu. Dời lịch tạo công việc mới ở trạng thái `planned`, sau đó cập nhật việc cũ thành `rescheduled`.
- Đánh dấu `done` yêu cầu nhập số phút thực tế không âm. Các trạng thái còn lại có thể đặt từ bảng chi tiết; tự động chuyển sang `awaiting_confirm` được xử lý ở backend.
- Sao chép tuần dùng bộ đệm trong bộ nhớ của trình duyệt. Chỉ các việc không phải `cancelled`/`rescheduled` được sao chép; bản sao chuyển về `planned`, bỏ `actual_minutes`. Dán sẽ thêm, không ghi đè lịch đích.
- Xác nhận tuần ghi một dòng `week_confirmations` theo `week_start` của thứ Hai tuần kế tiếp, để Edge Function ngừng nhắc tuần đó.

### 4.2 Lịch tháng/năm và sự kiện

View lịch tải đồng thời `events` và `weekly_tasks` theo khoảng ngày. Lịch tháng có bảng chi tiết ngày, thao tác thêm/sửa/xóa sự kiện cả ngày và liên kết sang tuần chứa ngày chọn; lịch năm đánh dấu ngày có mục. Công việc bị hủy không hiển thị trong lịch. Sự kiện cho phép nhắc trước 2 hoặc 3 ngày.

### 4.3 Roadmap

Roadmap là cây `project → course → chapter → lesson`, có lọc trạng thái, đóng/mở nhánh, ước tính thời lượng và tiến độ theo các nút lá. Nút `skipped` không nằm trong mẫu số. Khi công việc có `roadmap_node_id` được tạo hoặc cập nhật sang `done`, trigger ở migration 010 tự chuyển roadmap node được liên kết sang `done`; chiều đồng bộ ngược không được cài đặt.

### 4.4 Ghi chú

Ghi chú và thư mục được lưu trong Supabase. View hỗ trợ tìm kiếm, lọc thư mục/chưa phân loại/đã ghim, ghim, định dạng Markdown cơ bản và xóa. Thay đổi nội dung được debounce 650 ms rồi lưu; thao tác chuyển ghi chú, đổi bộ lọc hoặc rời view sẽ cố gắng flush các lần lưu đang chờ. Khi lưu thất bại, trạng thái báo lỗi và thao tác điều hướng liên quan bị dừng. Không có IndexedDB hay cơ chế đồng bộ ghi chú offline trong source.

### 4.5 Báo cáo

Tuần hiện tại hiển thị dữ liệu trực tiếp qua RPC `build_weekly_report` cho tới khi có snapshot. Người dùng có thể chốt thủ công; nếu tuần chưa kết thúc, UI yêu cầu xác nhận snapshot tạm. Bản ghi `weekly_reports` có unique `(user_id, week_start)` và chính sách RLS chỉ cho đọc/chèn, nên snapshot đã tạo không được sửa/xóa bởi client thông thường. Nhận xét được lưu riêng trong `weekly_report_reflections`; giao diện còn có lịch sử, so sánh tuần trước, phân bổ thời gian, roadmap theo nhánh và tải Markdown.

## 5. Nhắc việc và tác vụ nền

Migration 002 lập lịch gọi Edge Function mỗi 5 phút. Request phải có `x-cron-secret` khớp secret `CRON_SECRET`; function dùng múi giờ `Asia/Ho_Chi_Minh` và service role. Các loại xử lý:

1. **Lên lịch tuần sau:** từ thứ/giờ cấu hình trở đi; lặp theo `weekly_plan_repeat_minutes` cho tới khi có xác nhận. Mốc lần gửi gần nhất lưu ở `reminder_settings`.
2. **Tổng hợp buổi sáng:** tối đa một lần/ngày, gồm số công việc, số sự kiện và tối đa ba công việc đầu ngày.
3. **Nhắc sự kiện:** gửi mỗi ngày trong khoảng từ ngày sự kiện trừ `remind_days` đến ngày diễn ra, theo giờ cấu hình.
4. **Kết thúc công việc:** các việc `planned`/`in_progress` trong ngày đã qua `end_time` chuyển thành `awaiting_confirm`; thông báo đẩy có thể tắt riêng.
5. **Nhắc lại:** nếu bật, việc còn `awaiting_confirm` được nhắc một lần sau `followup_minutes`.
6. **Tổng kết buổi tối:** nếu bật và còn việc trong ngày chờ xác nhận, gửi tối đa một lần/ngày.
7. **Báo cáo:** đến `report_day`/`report_time`, function tạo snapshot tuần hiện tại nếu chưa có. `report_enabled` chỉ điều khiển thông báo báo cáo; phần tạo snapshot vẫn chạy khi tắt thông báo.

Các subscription hết hạn với HTTP 404/410 được xóa. Trình duyệt phải cấp quyền thông báo; trên iPhone yêu cầu iOS hỗ trợ Web Push và app được mở từ biểu tượng đã thêm vào Màn hình chính. Nút “Gửi thông báo thử” chỉ kiểm tra thông báo cục bộ của thiết bị, không kiểm tra đường gửi từ Edge Function.

## 6. Dữ liệu, quyền truy cập và lưu ý vận hành

- Dữ liệu nghiệp vụ thuộc người dùng đăng nhập; RLS ràng buộc theo `auth.uid()`. Migration 003 bổ sung ràng buộc cùng chủ sở hữu cho quan hệ roadmap và thư mục. `reminder_log` không có policy cho người dùng thông thường, chỉ backend dùng service role truy cập.
- `weekly_reports` là snapshot; nhận xét tách riêng. `actual_minutes` là dữ liệu nhập thủ công, không được suy ra ngược cho công việc cũ.
- Báo cáo tính thời lượng cột `time` theo vòng 24 giờ. Edge Function xác định đúng ngày kết thúc để gửi nhắc cho công việc qua nửa đêm.
- Theme và cài đặt nhắc lưu trong `reminder_settings`. `ensureSettings()` tạo giá trị mặc định khi chưa có dòng cài đặt.
- Thứ tự migration là `001_init.sql` đến `012_allow_overnight_tasks.sql`; không sửa migration đã áp dụng, tạo migration mới cho thay đổi schema. Trạng thái đã chạy trên Supabase không thể kết luận chỉ từ source.
- `js/config.js` chỉ chứa URL, publishable key và public VAPID key. `SUPABASE_SERVICE_ROLE_KEY`, `VAPID_PRIVATE` và `CRON_SECRET` phải được giữ ở server/Supabase secrets, không đưa vào frontend.
- Service worker dùng cache-first cho tài nguyên cùng origin và làm mới cache từ network; các request ngoài origin như Supabase/esm.sh không được cache. Đây không phải chế độ offline cho dữ liệu.

## 7. Findings và điểm cần lưu ý

- **Trung bình — độ tin cậy thông báo:** `claim()` coi mọi lỗi insert `reminder_log` như trường hợp đã claim; `pushTo()` dùng `Promise.allSettled` và không trả lỗi gửi thông báo thường gặp lên luồng chính. Do claim được ghi trước khi gửi, lỗi gửi có thể làm thông báo bị đánh dấu đã xử lý và không được thử lại. Xem `supabase/functions/send-reminders/index.ts:118-139`.
- **Trung bình — lỗi truy vấn Edge Function:** một số truy vấn lấy settings và subscription không kiểm tra trường `error`; lỗi có thể dẫn tới lần chạy trả kết quả thiếu thay vì thất bại rõ ràng. Các truy vấn dữ liệu sự kiện/công việc cũng cần được kiểm tra tương tự. Xem `supabase/functions/send-reminders/index.ts:336-338` và các truy vấn trong `runForUser()` từ dòng 142.
- **Đã xác nhận — giới hạn offline:** cache chỉ bao phủ app shell cùng origin; dữ liệu, xác thực và thư viện Supabase từ CDN cần mạng. Các mô tả cũ về ghi chú IndexedDB/offline không phản ánh source hiện tại.
- **Chưa xác định:** trạng thái triển khai hiện tại của migrations, cron, secrets, Edge Function, hosting và kiểm thử thiết bị thật cần được xác nhận trong Supabase/hosting; không thể suy ra từ repository.

## 8. Kiểm thử và phạm vi đọc

Chạy các kiểm thử hiện có bằng `node --test` từ thư mục gốc. Chúng bao phủ tiện ích báo cáo, theme, thời gian và lịch tuần; chưa có kiểm thử tích hợp cho Auth, truy vấn Supabase, render view, Realtime hay Edge Function.

| Phạm vi | Trạng thái |
|---|---|
| `index.html`, `manifest.json`, `sw.js`, `css/styles.css` | Đã đọc toàn bộ |
| `js/app.js`, `config.js`, `supabase.js`, `db.js`, `ui.js`, `push.js`, `themes.js` | Đã đọc toàn bộ |
| `js/utils/*.js`, `js/views/*.js` | Đã đọc toàn bộ |
| `supabase/functions/send-reminders/index.ts`, `supabase/migrations/*.sql` (001–012) | Đã đọc toàn bộ |
| `tests/*.mjs` | Đã đọc toàn bộ |
| `README.md`, `process.md`, `Ứng dụng quản lý thời gian và công việc kiến trúc và tài nguyên.txt` | Đã đọc; tài liệu được xem là mô tả cần đối chiếu với source |
| `icons/*.png` | Bỏ qua: ảnh nhị phân, không chứa luồng xử lý |
| `.git` | Bỏ qua: dữ liệu nội bộ của Git |

## 9. Câu hỏi còn mở

- Những migration nào đã thực sự được áp dụng trên project Supabase đang dùng?
- Cron có gọi đúng URL Edge Function và secrets có khớp với nhau không?
- Hosting HTTPS, callback URL đăng nhập và Web Push đã được kiểm thử trên các thiết bị mục tiêu chưa?
- Có cần cải thiện xử lý lỗi/gửi lại thông báo nền để tránh mất nhắc khi nhà cung cấp push hoặc database tạm lỗi không?
