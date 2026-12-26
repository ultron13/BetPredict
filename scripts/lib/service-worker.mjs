// The offline worker (iteration 148): the built site keeps its own files and the last day of
// matches a visitor loaded, so an installed BetPredict opens without a connection.
//
// The network always comes first: a page or the day's matches are read from what was saved only
// when the request cannot be made at all. Saved matches carry the time they were saved
// (SAVED_HEADER), so the app says they are old. Nothing about an account is ever saved: /api
// requests other than the day's public matches are left alone.

export const WORKER_FILE = 'sw.js'
/** On a saved answer: when it was saved (ISO). Read by src/lib/api.js. */
export const SAVED_HEADER = 'X-BetPredict-Saved'
/** The one request that is saved: the day's matches as the app asks for them (src/lib/api.js slateUrls). */
export const SAVED_URL = '/api/slate?legs=packed'

/**
 * @typedef {{ waitUntil: (p: Promise<unknown>) => void }} LifeEvent
 * @typedef {LifeEvent & { request: Request, preloadResponse?: Promise<Response | undefined>, respondWith: (r: Promise<Response>) => void }} WorkerFetchEvent
 * @typedef {{
 *   addEventListener(type: 'install' | 'activate', fn: (e: LifeEvent) => void): void,
 *   addEventListener(type: 'fetch', fn: (e: WorkerFetchEvent) => void): void,
 *   location: { origin: string }, caches: CacheStorage, fetch: (r: Request | string, init?: RequestInit) => Promise<Response>,
 *   skipWaiting: () => Promise<void>, clients: { claim: () => Promise<void> },
 *   registration: { navigationPreload?: { enable: () => Promise<void> }, unregister: () => Promise<boolean> } }} WorkerScope
 * @typedef {{ version: string, files: string[], savedUrl: string, savedHeader: string }} WorkerConfig
 */

/**
 * The worker. Its source text is what the build emits, so it must use nothing from this module.
 * @param {WorkerScope} self @param {WorkerConfig} config
 */
export function worker(self, { version, files, savedUrl, savedHeader }) {
  const FILES = `bp-files-${version}`
  const MATCHES = 'bp-matches'

  const save = async (/** @type {Response} */ res) => {
    if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return
    const body = await res.blob()
    const kept = new Response(body, { headers: { 'Content-Type': 'application/json', [savedHeader]: new Date().toISOString() } })
    await (await self.caches.open(MATCHES)).put(savedUrl, kept)
  }

  self.addEventListener('install', (e) => {
    e.waitUntil((async () => {
      const cache = await self.caches.open(FILES)
      // Every file or none: a failed one leaves the worker before this in charge.
      await cache.addAll([new Request(new URL('/', self.location.origin), { cache: 'reload' }), ...files])
      // The page that installed this loaded its matches before there was a worker to save them.
      const matches = await self.caches.open(MATCHES)
      if (!(await matches.match(savedUrl))) await self.fetch(savedUrl).then(save).catch(() => {})
      await self.skipWaiting()
    })())
  })

  self.addEventListener('activate', (e) => {
    e.waitUntil((async () => {
      for (const name of await self.caches.keys()) {
        if (name.startsWith('bp-') && name !== FILES && name !== MATCHES) await self.caches.delete(name)
      }
      // The browser asks for the page while the worker starts, so opening a page is no slower.
      await self.registration.navigationPreload?.enable()
      await self.clients.claim()
    })())
  })

  self.addEventListener('fetch', (e) => {
    const { request } = e
    const url = new URL(request.url)
    if (request.method !== 'GET' || url.origin !== self.location.origin) return
    if (request.mode === 'navigate') {
      if (url.pathname.startsWith('/api')) return
      e.respondWith((async () => {
        try {
          return (await e.preloadResponse) ?? await self.fetch(request)
        } catch (err) {
          const page = await (await self.caches.open(FILES)).match('/', { ignoreVary: true })
          if (page) return page
          throw err
        }
      })())
    } else if (url.pathname.startsWith('/assets/')) {
      // Named by content: a saved one is the same file.
      e.respondWith((async () => (await (await self.caches.open(FILES)).match(url.pathname, { ignoreVary: true })) ?? self.fetch(request))())
    } else if (url.pathname + url.search === savedUrl) {
      e.respondWith((async () => {
        try {
          const res = await self.fetch(request)
          if (res.ok) e.waitUntil(save(res.clone()).catch(() => {}))
          return res
        } catch (err) {
          const saved = await (await self.caches.open(MATCHES)).match(savedUrl, { ignoreVary: true })
          if (saved) return saved
          throw err
        }
      })())
    }
  })
}

/**
 * Takes the worker out of every browser that has it, with what it saved (docs/OPERATIONS.md).
 * @param {WorkerScope} self
 */
export function retiredWorker(self) {
  self.addEventListener('install', (e) => e.waitUntil(self.skipWaiting()))
  self.addEventListener('activate', (e) => {
    e.waitUntil((async () => {
      for (const name of await self.caches.keys()) if (name.startsWith('bp-')) await self.caches.delete(name)
      await self.registration.unregister()
    })())
  })
}

/** The emitted file. @param {{ version: string, files: string[] }} build */
export const workerSource = (build) => `// Generated by scripts/lib/service-worker.mjs at build time.\n;(${worker})(self, ${JSON.stringify({ ...build, savedUrl: SAVED_URL, savedHeader: SAVED_HEADER })})\n`
export const retiredSource = () => `// Generated by scripts/lib/service-worker.mjs at build time.\n;(${retiredWorker})(self)\n`

/**
 * The built files to save: the scripts and styles, and the fonts for Latin text in the one format
 * browsers use. Admin and the assistant are useless offline, so they are left to load when opened.
 * @param {string[]} names file names in dist/assets
 */
export const offlineFiles = (names) => names
  .filter((f) => /\.(?:js|css)$/.test(f) ? !/^(?:Admin|AssistantPanel)-/.test(f) : /-latin-\d+-normal-[^.]*\.woff2$/.test(f))
  .sort()
  .map((f) => `/assets/${f}`)
