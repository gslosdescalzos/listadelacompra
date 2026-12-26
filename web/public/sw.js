// Guarda la web (no los datos, que van por la API) para abrirla sin cobertura.
// La página se pide siempre a la red, y la copia solo se usa si la red falla o tarda.
const CACHE = 'web'
const MAX_FILES = 60

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

async function put(request, response) {
  const cache = await caches.open(CACHE)
  await cache.put(request, response)
  const keys = await cache.keys()
  // Ficheros de versiones antiguas: se van los que llevan más tiempo.
  for (const k of keys.filter((k) => new URL(k.url).pathname.startsWith('/assets/')).slice(0, Math.max(0, keys.length - MAX_FILES))) await cache.delete(k)
}

async function page(event) {
  const cached = await caches.match('/', { ignoreVary: true })
  const network = fetch(event.request).then((res) => {
    if (res.ok) event.waitUntil(put('/', res.clone()))
    return res
  })
  if (!cached) return network
  network.catch(() => {})
  const late = new Promise((resolve) => setTimeout(resolve, 2500, cached))
  return Promise.race([network.catch(() => cached), late])
}

async function file(event) {
  const cached = await caches.match(event.request, { ignoreVary: true })
  if (cached) return cached
  const res = await fetch(event.request)
  if (res.ok) event.waitUntil(put(event.request, res.clone()))
  return res
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== location.origin) return
  if (event.request.mode === 'navigate') event.respondWith(page(event))
  else if (/^\/(assets|brand)\//.test(url.pathname)) event.respondWith(file(event))
})
