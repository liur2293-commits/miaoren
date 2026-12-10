// Offline support: the app shell is cached on install; the word bundle is refreshed from the network when possible;
// recordings are cached the first time they play.
const SHELL = 'miaoren-shell-mxhnrwej';
const AUDIO = 'miaoren-audio-v2';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js?v=mxhnrwej', 'js/store.js?v=mxhnrwej', 'js/crypto.js?v=mxhnrwej', 'js/queue.js?v=mxhnrwej', 'js/session.js?v=mxhnrwej', 'js/day.js?v=mxhnrwej', 'js/fsrs-wrap.js?v=mxhnrwej',
  'js/grade.js?v=mxhnrwej', 'js/options.js?v=mxhnrwej', 'js/sfx.js?v=mxhnrwej', 'js/haptics.js?v=mxhnrwej', 'js/audio.js?v=mxhnrwej', 'js/motion.js?v=mxhnrwej', 'js/intro.js?v=mxhnrwej', 'js/sent.js?v=mxhnrwej', 'js/groups.js?v=mxhnrwej', 'js/reading.js?v=mxhnrwej', 'js/vendor/ts-fsrs.mjs?v=mxhnrwej', 'js/vendor/gsap.min.js?v=mxhnrwej',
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

// The <audio> element asks for byte ranges, and a 206 reply cannot be stored in the cache, so recordings
// used to be fetched from the network on every play. Fetch the whole file once, keep it, and answer range
// requests from the stored copy.
async function audio(req) {
  const c = await caches.open(AUDIO);
  const key = req.url;
  let full = await c.match(key);
  if (!full) {
    const r = await fetch(key);                             // no Range header: the whole file, status 200
    if (!r.ok) return r;
    await c.put(key, r.clone()).catch(() => {});
    full = r;
  }
  const range = req.headers.get('range');
  const m = range && /bytes=(\d*)-(\d*)/.exec(range);
  if (!m) return full;
  const buf = await full.arrayBuffer();
  const size = buf.byteLength;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  return new Response(buf.slice(start, end + 1), { status: 206, headers: {
    'Content-Type': full.headers.get('Content-Type') || 'audio/mpeg',
    'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' } });
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/a/')) {                       // recordings: cache first
    e.respondWith(audio(e.request));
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
