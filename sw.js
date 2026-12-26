// Keeps the app's own files on the phone, so it opens at once, even on a weak signal. Staff data is never stored here.
// Change this number with every release: a new version is downloaded whole, then used from the next time the app opens.
const CACHE = 'hrms-26';
const FILES = ['./', './styles.css', './app.js', './api.js', './config.js', './payslip.js', './pdf.js', './letters.js', './themes.js', './logo.js', './journey.js',
  './vendor/supabase.js', './app.webmanifest', './icon-192.png'];
self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await Promise.all(FILES.map(async f => {
    const res = await fetch(`${f}?v=${CACHE}`, { cache: 'reload' });
    if (!res.ok) throw new Error(f);
    await cache.put(f, res);
  }));
})()));
// Sent by the app once it has finished opening, so one page never gets files from two versions.
self.addEventListener('message', e => { if (e.data === 'use-new-version') self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('hrms-') && k !== CACHE) await caches.delete(k);
  await clients.claim();
})()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(e.request);
    if (res.ok) cache.put(e.request, res.clone()); // such as the Excel tool, the first time it is used
    return res;
  })());
});
