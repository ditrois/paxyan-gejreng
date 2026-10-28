// App-shell cache only. Project files use OPFS; inference assets use Transformers.js's Cache Storage.
const CACHE = 'chordcut-shell-v1';
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const response = await fetch('/index.html', { cache: 'reload' });
      if (!response.ok) throw new Error('App shell is unavailable');
      const html = await response.clone().text();
      await cache.put('/index.html', response);
      // The first document loads before this worker controls the page. Cache its entry assets explicitly.
      const entries = [...html.matchAll(/(?:src|href)="(\/assets\/[^\"]+)"/g)].map(
        (match) => match[1],
      );
      await cache.addAll(['/favicon.svg', ...entries]);
    })(),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            event.waitUntil(caches.open(CACHE).then((cache) => cache.put('/index.html', copy)));
          }
          return response;
        })
        .catch(() => caches.match('/index.html')),
    );
  } else if (url.pathname.startsWith('/assets/') || url.pathname === '/favicon.svg') {
    // Hashed, same-origin public assets are invariant across Origin request headers.
    event.respondWith(
      caches.match(request, { ignoreVary: true }).then(
        (hit) =>
          hit ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)));
            }
            return response;
          }),
      ),
    );
  }
});
