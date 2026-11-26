/* แอปหลังบ้าน SysRent OTP — รับแจ้งเตือน (Web Push) · ลงทะเบียนจาก components/AppInstallCard.tsx (scope /manage) */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// Chrome ต้องมี fetch handler ถึงจะให้ติดตั้งเป็นแอปได้ — ไม่แคชอะไร ส่งต่อเน็ตตามปกติ
self.addEventListener('fetch', () => {});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'แจ้งเตือน', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'แจ้งเตือนร้าน', {
    body: d.body || '',
    icon: '/api/pwa/icon?s=192',
    badge: '/api/pwa/icon?s=96',
    tag: d.tag || undefined,
    data: { url: d.url || '/manage' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/manage', self.location.origin).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = all.find((c) => c.url.startsWith(self.location.origin + '/manage'));
    if (open) { await open.focus(); if ('navigate' in open) await open.navigate(url).catch(() => {}); return; }
    await self.clients.openWindow(url);
  })());
});
