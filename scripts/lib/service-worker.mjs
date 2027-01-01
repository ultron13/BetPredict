// The offline worker (iteration 148): the built site keeps its own files and the last day of
// matches a visitor loaded, so an installed BetPredict opens without a connection.
//
// The network always comes first: a page or the day's matches are read from what was saved only
// when the request cannot be made at all, and are deleted once the server says this browser is on a break
// (src/hooks/useAuth.js deletes them as the break starts). Saved matches carry the time they were saved
// (SAVED_HEADER), so the app says they are old. Nothing about an account is ever saved: /api
// requests other than the day's public matches are left alone.
//
// It also shows the notices a visitor asked to get while the site is closed (iteration 151).

export const WORKER_FILE = 'sw.js'
/** On a saved answer: when it was saved (ISO). Read by src/lib/api.js. */
export const SAVED_HEADER = 'X-BetPredict-Saved'
/** The requests that are saved, as the app makes them (src/lib/api.js): the day's matches, and its mixed accumulators once a visitor has opened them. */
export const SAVED_URLS = ['/api/slate?legs=packed&mixed=apart', '/api/slate?legs=packed&mixed=only']

/**
 * @typedef {{ waitUntil: (p: Promise<unknown>) => void }} LifeEvent
 * @typedef {LifeEvent & { request: Request, preloadResponse?: Promise<Response | undefined>, respondWith: (r: Promise<Response>) => void }} WorkerFetchEvent
 * @typedef {{
 *   addEventListener(type: 'install' | 'activate', fn: (e: LifeEvent) => void): void,
 *   addEventListener(type: 'fetch', fn: (e: WorkerFetchEvent) => void): void,
 *   addEventListener(type: 'push', fn: (e: LifeEvent & { data?: { json: () => unknown } | null }) => void): void,
 *   addEventListener(type: 'notificationclick', fn: (e: LifeEvent & { notification: { close: () => void, data?: { url?: string } | null } }) => void): void,
 *   location: { origin: string }, caches: CacheStorage, fetch: (r: Request | string, init?: RequestInit) => Promise<Response>,
 *   skipWaiting: () => Promise<void>, clients: { claim: () => Promise<void>, matchAll: (o: { type: 'window' }) => Promise<Array<{ focus: () => Promise<unknown>, navigate: (url: string) => Promise<unknown> }>>, openWindow: (url: string) => Promise<unknown> },
 *   registration: { showNotification: (title: string, o: NotificationOptions) => Promise<void>, navigationPreload?: { enable: () => Promise<void> }, unregister: () => Promise<boolean> } }} WorkerScope
 * @typedef {{ version: string, files: string[], savedUrls: string[], savedHeader: string }} WorkerConfig
 */

/**
 * The worker. Its source text is what the build emits, so it must use nothing from this module.
 * @param {WorkerScope} self @param {WorkerConfig} config
 */
export function worker(self, { version, files, savedUrls, savedHeader }) {
  const FILES = `bp-files-${version}`
  const MATCHES = 'bp-matches'

  const save = async (/** @type {string} */ url, /** @type {Response} */ res) => {
    if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return
    const body = await res.blob()
    const kept = new Response(body, { headers: { 'Content-Type': 'application/json', [savedHeader]: new Date().toISOString() } })
    await (await self.caches.open(MATCHES)).put(url, kept)
  }

  self.addEventListener('install', (e) => {
    e.waitUntil((async () => {
      const cache = await self.caches.open(FILES)
      // Every file or none: a failed one leaves the worker before this in charge.
      await cache.addAll([new Request(new URL('/', self.location.origin), { cache: 'reload' }), ...files])
      // The page that installed this loaded its matches before there was a worker to save them.
      const matches = await self.caches.open(MATCHES)
      const [day] = savedUrls
      if (!(await matches.match(day))) await self.fetch(day).then((res) => save(day, res)).catch(() => {})
      await self.skipWaiting()
    })())
  })

  self.addEventListener('activate', (e) => {
    e.waitUntil((async () => {
      for (const name of await self.caches.keys()) {
        if (name.startsWith('bp-') && name !== FILES && name !== MATCHES) await self.caches.delete(name)
      }
      // What an earlier version saved under an address the app no longer uses.
      const matches = await self.caches.open(MATCHES)
      for (const old of await matches.keys()) {
        const { pathname, search } = new URL(old.url)
        if (!savedUrls.includes(pathname + search)) await matches.delete(old)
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
    } else if (savedUrls.includes(url.pathname + url.search)) {
      const at = url.pathname + url.search
      e.respondWith((async () => {
        try {
          const res = await self.fetch(request)
          if (res.ok) e.waitUntil(save(at, res.clone()).catch(() => {}))
          // A break: what was saved before it goes (iteration 203). Any other refusal leaves it.
          else if (res.status === 403) e.waitUntil(res.clone().text().then((t) => (t.includes('self_excluded') ? self.caches.delete(MATCHES) : false)).catch(() => {}))
          return res
        } catch (err) {
          const saved = await (await self.caches.open(MATCHES)).match(at, { ignoreVary: true })
          if (saved) return saved
          throw err
        }
      })())
    }
  })

  self.addEventListener('push', (e) => {
    /** @type {{ title?: string, body?: string, url?: string, tag?: string }} */
    let m = {}
    try { m = /** @type {typeof m} */ (e.data?.json() ?? {}) } catch { /* shown without details: a browser wants every push shown */ }
    e.waitUntil(self.registration.showNotification(m.title || 'BetPredict', { body: m.body || 'Open BetPredict to see your notice.', tag: m.tag, icon: '/icon-192.png', data: { url: m.url } }))
  })

  self.addEventListener('notificationclick', (e) => {
    e.notification.close()
    e.waitUntil((async () => {
      const to = new URL(e.notification.data?.url || '/', self.location.origin)
      const url = to.origin === self.location.origin ? to.href : self.location.origin
      const [open] = await self.clients.matchAll({ type: 'window' })
      if (!open) return self.clients.openWindow(url)
      await open.focus()
      return open.navigate(url)
    })())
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
export const workerSource = (build) => `// Generated by scripts/lib/service-worker.mjs at build time.\n;(${worker})(self, ${JSON.stringify({ ...build, savedUrls: SAVED_URLS, savedHeader: SAVED_HEADER })})\n`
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
