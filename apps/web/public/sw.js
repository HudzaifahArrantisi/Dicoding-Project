const OFFLINE_CACHE = 'daisuki-offline-v2'
const OFFLINE_URL = '/offline.html'
const OFFLINE_ASSETS = [OFFLINE_URL, '/icons/404.png']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(OFFLINE_CACHE).then((cache) => cache.addAll(OFFLINE_ASSETS)),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith('daisuki-offline-') && key !== OFFLINE_CACHE,
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // Serve cached offline mascot illustration when server is unreachable
  if (url.pathname === '/icons/404.png') {
    event.respondWith(
      fetch(request).catch(
        async () => (await caches.match('/icons/404.png')) ?? Response.error(),
      ),
    )
    return
  }

  // Only navigation gets a fallback. API responses and authenticated pages are never cached.
  if (request.mode !== 'navigate') return

  event.respondWith(
    fetch(request).catch(
      async () => (await caches.match(OFFLINE_URL)) ?? Response.error(),
    ),
  )
})
