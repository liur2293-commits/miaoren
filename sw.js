// Offline support: the app shell is cached on install; the word bundle is refreshed from the network when possible;
// recordings are cached the first time they play.
const SHELL = 'miaoren-shell-mxex1qfr';
const AUDIO = 'miaoren-audio-v2';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js?v=mxex1qfr', 'js/store.js?v=mxex1qfr', 'js/crypto.js?v=mxex1qfr', 'js/queue.js?v=mxex1qfr', 'js/session.js?v=mxex1qfr', 'js/day.js?v=mxex1qfr', 'js/fsrs-wrap.js?v=mxex1qfr',
  'js/grade.js?v=mxex1qfr', 'js/options.js?v=mxex1qfr', 'js/sfx.js?v=mxex1qfr', 'js/haptics.js?v=mxex1qfr', 'js/audio.js?v=mxex1qfr', 'js/motion.js?v=mxex1qfr', 'js/intro.js?v=mxex1qfr', 'js/sent.js?v=mxex1qfr', 'js/groups.js?v=mxex1qfr', 'js/reading.js?v=mxex1qfr', 'js/vendor/ts-fsrs.mjs?v=mxex1qfr', 'js/vendor/gsap.min.js?v=mxex1qfr',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
// Drop caches from older versions. Also run on every app open, because the previous worker can still be
// finishing a cache write for the page that triggered the update and re-create its cache after activation.
const cleanup = () => caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== AUDIO).map((k) => caches.delete(k))));
self.addEventListener('activate', (e) => {
  e.waitUntil(cleanup().then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/a/')) {                       // recordings: cache first
    e.respondWith(caches.open(AUDIO).then(async (c) => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok) c.put(e.request, r.clone());
      return r;
    }));
    return;
  }
  // everything else: network first (so updates arrive), cache when offline
  // revalidate with the server so an update is picked up on the next open (GitHub Pages caches for 10 minutes)
  const req = e.request.mode === 'navigate' ? e.request : new Request(e.request.url, { cache: 'no-cache' });
  if (e.request.mode === 'navigate') e.waitUntil(cleanup());
  e.respondWith(fetch(req).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(SHELL).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(async () => {                                     // offline: only this version's files, never an older copy
    const c = await caches.open(SHELL);
    return (await c.match(e.request)) || (e.request.mode === 'navigate' && (await c.match('index.html'))) || Response.error();
  }));
});
