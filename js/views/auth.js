// Đăng nhập bằng email và mật khẩu. Có thêm nút gửi link qua email làm phương án dự phòng.
import { supabase } from '../supabase.js';
import { h, field, toast, fail } from '../ui.js';

export async function render(root) {
  const email = h('input', {
    type: 'email',
    placeholder: 'Email',
    autocomplete: 'email',
    required: true,
  });
  const password = h('input', {
    type: 'password',
    placeholder: 'Mật khẩu',
    autocomplete: 'current-password',
    required: true,
  });

  const loginWithPassword = async (e) => {
    e.preventDefault();
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.value.trim(),
        password: password.value,
      });
      if (error) throw error;
    } catch (err) {
      fail(err);
    }
  };

  const sendMagicLink = async () => {
    if (!email.value.trim()) return fail(new Error('Nhập email trước.'));
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: email.value.trim(),
        options: { emailRedirectTo: window.location.href.split('?')[0] },
      });
      if (error) throw error;
      toast('Đã gửi link đăng nhập vào email.');
    } catch (err) {
      fail(err);
    }
  };

  root.append(
    h('section', { class: 'auth-shell' },
      h('div', { class: 'auth-story' },
        h('a', { class: 'auth-brand', href: './' },
          h('span', { class: 'brand-mark', 'aria-hidden': 'true' }, 'T'),
          'Thời gian',
        ),
        h('div', { class: 'auth-story-copy' },
          h('p', { class: 'auth-kicker' }, 'Không gian cá nhân'),
          h('h1', {}, 'Một tuần rõ ràng. Một ngày nhẹ hơn.'),
          h('p', {}, 'Sắp xếp công việc, mục tiêu học tập và những khoảng nghỉ trong cùng một lịch.'),
          h('div', { class: 'auth-rhythm', 'aria-hidden': 'true' },
            h('span', {}, '08:00'),
            h('i', { class: 'rhythm-study' }),
            h('i', { class: 'rhythm-break' }),
            h('i', { class: 'rhythm-work' }),
            h('i', { class: 'rhythm-open' }),
            h('span', {}, '18:00'),
          ),
          h('div', { class: 'auth-features' },
            h('span', {}, 'Lịch tuần'),
            h('span', {}, 'Roadmap'),
            h('span', {}, 'Ghi chú'),
          ),
        ),
      ),
      h('div', { class: 'auth-panel' },
        h('p', { class: 'auth-kicker' }, 'Đăng nhập'),
        h('h2', {}, 'Chào mừng trở lại'),
        h('p', { class: 'muted' }, 'Đăng nhập để mở lịch và dữ liệu cá nhân.'),
        h('form', { class: 'form', onsubmit: loginWithPassword },
          field('Email', email),
          field('Mật khẩu', password),
          h('button', { type: 'submit', class: 'primary' }, 'Đăng nhập'),
        ),
        h('button', { type: 'button', class: 'ghost magic-link', onclick: sendMagicLink }, 'Gửi link đăng nhập qua email'),
      ),
    ),
  );
}