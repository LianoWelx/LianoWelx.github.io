const PREFIX = 'life-of-liano-admin-v';
const CACHE_NAME = PREFIX + '5';
const SHELL = [
  '/', '/styles.css', '/app.js', '/manifest.webmanifest', '/icon.svg',
  '/library.js', '/library.css', '/compare.js', '/compare.css',
  '/vendor/marked.min.js', '/vendor/purify.min.js', '/markdown.js', '/covers.js', '/cover-picker.js'
];
const IMAGES = [
  '/mark.png', '/images/jinghai-sunrise.webp', '/images/jinghai-aurora.webp',
  '/images/jinghai-day.webp', '/images/jinghai.webp', '/images/first-diary.webp',
  '/images/paper-sail.svg', '/images/after-rain.svg', '/images/orbit-night.svg'
];

// Only the public shell enters storage. Never replay cookies or OAuth referrers.
function asset(path) {
  return new Request(new URL(path, self.location.origin), {
    cache: 'no-cache', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer'
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME)
    .then(cache => cache.addAll(SHELL.map(asset)))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  // Take over subsequent requests without reloading a tab with unsaved work.
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE_NAME)
      .map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

async function networkFirst(request, event) {
  let response;
  try {
    response = await fetch(request);
  } catch (error) {
    const cached = await caches.match(request, { cacheName: CACHE_NAME });
    if (cached) return cached;
    throw error;
  }
  if (response.status === 200 && !/no-store|private/i.test(response.headers.get('cache-control'))) {
    const copy = response.clone();
    // Storage quotas must not prevent the live response from reaching the page.
    event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).catch(() => {}));
  }
  return response;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('authorization') || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.search || url.hash || url.username || url.password) return;

  // Vercel serves the same page under clean URLs and its /admin rewrite.
  const path = ['/admin', '/admin/', '/index', '/index.html'].includes(url.pathname) ? '/' : url.pathname;
  if (!SHELL.includes(path) && !IMAGES.includes(path) && !/^\/icons\/[\w-]+\.svg$/.test(path)) return;
  event.respondWith(networkFirst(asset(path), event));
});
