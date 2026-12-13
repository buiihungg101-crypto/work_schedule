// Đăng ký service worker và Web Push.
// Trên iPhone, Web Push chỉ hoạt động khi app đã được thêm vào màn hình chính (iOS 16.4+).
import { VAPID_PUBLIC_KEY } from './config.js';
import { saveSubscription } from './db.js';

export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

export function isIOS() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent);
}

export function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return null;
  return navigator.serviceWorker.register('./sw.js');
}

export async function getActiveServiceWorkerRegistration() {
  if (!('serviceWorker' in navigator)) {
    throw new Error('Trình duyệt này không hỗ trợ service worker.');
  }
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration?.active) {
    throw new Error('Service worker chưa hoạt động. Tải lại trang rồi thử lại.');
  }
  return registration;
}

export async function enablePush() {
  if (isIOS() && !isStandalone()) {
    throw new Error('Trên iPhone, hãy thêm app vào Màn hình chính rồi mở từ icon đó.');
  }
  if (!pushSupported()) throw new Error('Trình duyệt này không hỗ trợ thông báo.');

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Bạn chưa cho phép thông báo.');

  const registration = await getActiveServiceWorkerRegistration();
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
  }

  const json = subscription.toJSON();
  await saveSubscription({
    endpoint: json.endpoint,
    p256dh: json.keys.p256dh,
    auth: json.keys.auth,
  });
  return true;
}
