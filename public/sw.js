// Generated build identity and complete static shell for local editing/export.
const VERSION = '__BUILD_VERSION__';
const PRECACHE = '__PRECACHE_URLS__';
const CACHE = 'chordcut-shell-' + VERSION;
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(PRECACHE);
    })(),
  );
  // Never skipWaiting: an update must not replace assets under active edits/jobs.
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Keep this build and one preceding shell for offline recovery/rollback.
      const names = (await caches.keys()).filter((name) => name.startsWith('chordcut-shell-'));
      const previous = names.filter((name) => name !== CACHE).at(-1);
      await Promise.all(
        names
          .filter((name) => name !== CACHE && name !== previous)
          .map((name) => caches.delete(name)),
      );
      // Auto-sync is deferred. Drop only its obsolete downloads after the normal
      // waiting update activates; OPFS projects/exports and retained shells stay.
      await Promise.all(
        ['transformers-cache', 'chordcut-runtime-v1'].map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  const { request } = event,
    url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    // Serve a coherent immutable shell until the next normal activation. A new
    // page cannot accidentally save a different build's index into this cache.
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const cached = await cache.match('/index.html');
        if (!cached) return fetch(request);
        // Static hosts may canonicalize /index.html to /. Navigation requests
        // reject a cached redirected response (ERR_FAILED), even while online.
        // Keep the cached bytes/policies, without forwarding its redirect flag.
        return cached.redirected
          ? new Response(cached.body, {
              status: cached.status,
              statusText: cached.statusText,
              headers: cached.headers,
            })
          : cached;
      }),
    );
  } else if (PRECACHE.includes(url.pathname)) {
    event.respondWith(
      caches
        .open(CACHE)
        .then(
          async (cache) => (await cache.match(request, { ignoreVary: true })) || fetch(request),
        ),
    );
  }
});
