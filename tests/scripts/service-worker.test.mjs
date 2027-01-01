// The offline worker (iteration 148): the network first, what was saved only without a connection.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { worker, retiredWorker, workerSource, retiredSource, offlineFiles, SAVED_HEADER, SAVED_URLS } from '../../scripts/lib/service-worker.mjs'
import { offlineWorker } from '../../scripts/lib/service-worker-plugin.mjs'
import { mixedUrl, slateUrls } from '../../src/lib/api.js'

const ORIGIN = 'https://bp.test'
const pathOf = (/** @type {unknown} */ r) => { const u = new URL(typeof r === 'string' ? r : /** @type {Request} */ (r).url, ORIGIN); return u.pathname + u.search }
const json = (/** @type {unknown} */ body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const down = async () => { throw new TypeError('Failed to fetch') }

/** A browser's side of a worker. @param {(path: string) => Promise<Response>} net */
function browser(net) {
  /** @type {Map<string, Map<string, Response>>} */
  const stores = new Map()
  const handlers = /** @type {Record<string, (e: unknown) => void>} */ ({})
  const state = { net, unregistered: false }
  const self = {
    addEventListener: (/** @type {string} */ type, /** @type {(e: unknown) => void} */ fn) => { handlers[type] = fn },
    location: { origin: ORIGIN },
    fetch: vi.fn((/** @type {unknown} */ r) => state.net(pathOf(r))),
    caches: {
      keys: async () => [...stores.keys()],
      delete: async (/** @type {string} */ n) => stores.delete(n),
      open: async (/** @type {string} */ n) => {
        const store = stores.get(n) ?? new Map()
        stores.set(n, store)
        return {
          addAll: async (/** @type {unknown[]} */ rs) => {
            const got = await Promise.all(rs.map(async (r) => /** @type {const} */ ([pathOf(r), await state.net(pathOf(r))])))
            if (got.some(([, r]) => !r.ok)) throw new TypeError('Request failed')
            for (const [k, r] of got) store.set(k, r)
          },
          put: async (/** @type {unknown} */ k, /** @type {Response} */ r) => { store.set(pathOf(k), r) },
          match: async (/** @type {unknown} */ k) => store.get(pathOf(k))?.clone(),
          keys: async () => [...store.keys()].map((k) => ({ url: ORIGIN + k })),
          delete: async (/** @type {unknown} */ k) => store.delete(pathOf(k)),
        }
      },
    },
    skipWaiting: vi.fn(async () => {}),
    clients: { claim: vi.fn(async () => {}), matchAll: vi.fn(async () => /** @type {unknown[]} */ ([])), openWindow: vi.fn(async () => {}) },
    registration: { navigationPreload: { enable: vi.fn(async () => {}) }, unregister: async () => (state.unregistered = true), showNotification: vi.fn(async () => {}) },
  }
  const life = async (/** @type {string} */ type, /** @type {object} */ event = {}) => {
    /** @type {Promise<unknown>[]} */
    const waits = []
    handlers[type]({ ...event, waitUntil: (/** @type {Promise<unknown>} */ p) => waits.push(p) })
    await Promise.all(waits)
  }
  /** Null when the worker leaves the request to the browser. @param {string} path */
  const ask = async (path, { mode = 'cors', method = 'GET', preload = /** @type {Response | undefined} */ (undefined) } = {}) => {
    /** @type {Promise<Response> | null} */
    let answer = null
    /** @type {Promise<unknown>[]} */
    const waits = []
    handlers.fetch({ request: { url: new URL(path, ORIGIN).href, mode, method }, preloadResponse: Promise.resolve(preload), respondWith: (/** @type {Promise<Response>} */ p) => { answer = p }, waitUntil: (/** @type {Promise<unknown>} */ p) => waits.push(p) })
    const res = await /** @type {Promise<Response> | null} */ (answer)
    await Promise.all(waits)
    return res
  }
  return { self: /** @type {Parameters<typeof worker>[0]} */ (/** @type {unknown} */ (self)), raw: self, stores, state, life, ask }
}

const [SAVED_URL, MIXED_URL] = SAVED_URLS
const config = (version = 'v1', files = ['/assets/index-a.js']) => ({ version, files, savedUrls: SAVED_URLS, savedHeader: SAVED_HEADER })
const site = async (/** @type {string} */ p) => (p === SAVED_URL ? json({ day: 1 }) : new Response(`net ${p}`))
async function installed(net = site) {
  const b = browser(net)
  worker(b.self, config())
  await b.life('install')
  await b.life('activate')
  return b
}

describe('the offline worker', () => {
  it('saves the request the app makes', () => expect(SAVED_URLS).toEqual([slateUrls(null).api, mixedUrl()]))

  it('opens any page, its files and the last matches without a connection, saying when they were saved', async () => {
    const b = await installed()
    b.state.net = down
    expect(await (await b.ask('/predictions?q=x', { mode: 'navigate' }))?.text()).toBe('net /')
    expect(await (await b.ask('/assets/index-a.js'))?.text()).toBe('net /assets/index-a.js')
    const saved = await b.ask(SAVED_URL)
    expect(await saved?.json()).toEqual({ day: 1 })
    expect(Date.parse(saved?.headers.get(SAVED_HEADER) ?? '')).toBeGreaterThan(Date.now() - 60_000)
  })

  it('uses the network whenever there is one, and saves the newest matches', async () => {
    const b = await installed()
    b.state.net = async (p) => (p === SAVED_URL ? json({ day: 2 }) : new Response(`new ${p}`))
    expect(await (await b.ask('/', { mode: 'navigate' }))?.text()).toBe('new /')
    expect(await (await b.ask('/', { mode: 'navigate', preload: new Response('early') }))?.text()).toBe('early')
    const live = await b.ask(SAVED_URL)
    expect(live?.headers.get(SAVED_HEADER)).toBeNull()
    expect(await live?.json()).toEqual({ day: 2 })
    b.state.net = down
    expect(await (await b.ask(SAVED_URL))?.json()).toEqual({ day: 2 })
  })

  it('deletes the saved matches when the server refuses for a break, and passes the refusal on (iteration 203)', async () => {
    const b = await installed()
    expect(b.stores.get('bp-matches')?.size).toBe(1)
    b.state.net = async () => json({ type: 'urn:betpredict:problem:self_excluded' }, 403)
    const res = await b.ask(SAVED_URL)
    expect(res?.status).toBe(403)
    expect(await res?.json()).toEqual({ type: 'urn:betpredict:problem:self_excluded' })
    expect(b.stores.has('bp-matches')).toBe(false)
    b.state.net = down
    await expect(b.ask(SAVED_URL)).rejects.toThrow('Failed to fetch')
  })

  it('passes on the server’s refusals and errors, and never saves them', async () => {
    const b = await installed()
    for (const status of [403, 503]) {
      b.state.net = async () => json({ error: 'x' }, status)
      expect((await b.ask(SAVED_URL))?.status).toBe(status)
    }
    b.state.net = async () => new Response('<html>', { headers: { 'Content-Type': 'text/html' } })
    await b.ask(SAVED_URL)
    b.state.net = down
    expect(await (await b.ask(SAVED_URL))?.json()).toEqual({ day: 1 })
  })

  it('leaves everything else to the browser: accounts, other days, other sites, and anything that is not a read', async () => {
    const b = await installed()
    for (const p of ['/api/auth/session', '/api/slips', '/api/slate?date=2026-12-01&legs=packed&mixed=apart', '/api/stats', '/favicon.svg', 'https://other.test/assets/a.js']) expect(await b.ask(p), p).toBeNull()
    expect(await b.ask(SAVED_URL, { method: 'POST' })).toBeNull()
    expect(await b.ask('/api/account/export', { mode: 'navigate' })).toBeNull()
    expect([...b.stores.keys()]).toEqual(['bp-files-v1', 'bp-matches'])
  })

  it('without a saved copy fails as the network did', async () => {
    const b = browser(down)
    worker(b.self, config())
    await expect(b.ask('/', { mode: 'navigate' })).rejects.toThrow('Failed to fetch')
    await expect(b.ask(SAVED_URL)).rejects.toThrow('Failed to fetch')
  })

  it('does not take over when a file is missing, and does when only the matches are', async () => {
    const half = browser(async (p) => new Response('', { status: p.startsWith('/assets') ? 404 : 200 }))
    worker(half.self, config())
    await expect(half.life('install')).rejects.toThrow()
    expect(half.raw.skipWaiting).not.toHaveBeenCalled()
    const noDay = await installed(async (p) => { if (p === SAVED_URL) return down(); return new Response('ok') })
    expect(noDay.raw.skipWaiting).toHaveBeenCalled()
  })

  it('keeps the mixed accumulators once opened, apart from the day, and drops what an earlier version saved (iteration 194)', async () => {
    const b = await installed(async (p) => (p === SAVED_URL ? json({ day: 1 }) : p === MIXED_URL ? json({ mixed: 1 }) : new Response(`net ${p}`)))
    b.state.net = down
    await expect(b.ask(MIXED_URL)).rejects.toThrow('Failed to fetch') // never opened: not downloaded ahead
    b.state.net = async () => json({ mixed: 2 })
    await b.ask(MIXED_URL)
    await (await b.self.caches.open('bp-matches')).put('/api/slate?legs=packed', json({ old: 1 }))
    await b.life('activate')
    b.state.net = down
    expect(await (await b.ask(MIXED_URL))?.json()).toEqual({ mixed: 2 })
    expect(await (await b.ask(SAVED_URL))?.json()).toEqual({ day: 1 })
    expect(b.stores.get('bp-matches')?.size).toBe(2)
  })

  it('a new version drops the old files, keeps the matches and touches nobody else’s store', async () => {
    const b = await installed()
    b.stores.set('other', new Map())
    worker(b.self, config('v2'))
    b.raw.fetch.mockClear()
    await b.life('install')
    expect(b.raw.fetch).not.toHaveBeenCalled() // the saved matches are there already
    await b.life('activate')
    expect([...b.stores.keys()].sort()).toEqual(['bp-files-v2', 'bp-matches', 'other'])
  })

  it('can be retired: what it saved goes, and so does it', async () => {
    const b = await installed()
    b.stores.set('other', new Map())
    retiredWorker(b.self)
    await b.life('install')
    await b.life('activate')
    expect([...b.stores.keys()]).toEqual(['other'])
    expect(b.state.unregistered).toBe(true)
  })
})

describe('the build', () => {
  /** @type {string | null} */
  let dir = null
  afterEach(async () => { if (dir) await rm(dir, { recursive: true }) })

  it('the emitted text runs on its own', () => {
    for (const src of [workerSource({ version: 'v', files: [] }), retiredSource()]) {
      const on = vi.fn()
      runInNewContext(src, { self: { addEventListener: on } })
      expect(on).toHaveBeenCalledWith('install', expect.any(Function))
    }
  })

  it('lists scripts, styles and Latin fonts, not Admin, the assistant or other alphabets', () => {
    expect(offlineFiles(['index-a.js', 'index-b.css', 'Admin-c.js', 'AssistantPanel-d.js', 'barlow-latin-400-normal-x_-1.woff2', 'barlow-latin-400-normal-x.woff', 'barlow-latin-ext-400-normal-x.woff2', 'Results-e.js']))
      .toEqual(['/assets/Results-e.js', '/assets/barlow-latin-400-normal-x_-1.woff2', '/assets/index-a.js', '/assets/index-b.css'])
  })

  it('writes sw.js with a version that follows the page and its files', async () => {
    dir = await mkdtemp(join(tmpdir(), 'sw-'))
    await mkdir(join(dir, 'assets'))
    await writeFile(join(dir, 'assets', 'index-a.js'), '')
    const run = async (/** @type {string} */ html, opts = {}) => {
      await writeFile(join(/** @type {string} */ (dir), 'index.html'), html)
      const p = /** @type {{ configResolved: (c: unknown) => void, closeBundle: () => void }} */ (/** @type {unknown} */ (offlineWorker(opts)))
      p.configResolved({ build: { outDir: dir } })
      p.closeBundle()
      return readFile(join(/** @type {string} */ (dir), 'sw.js'), 'utf8')
    }
    const one = await run('one')
    expect(one).toContain('/assets/index-a.js')
    expect(await run('one')).toBe(one)
    expect(await run('two')).not.toBe(one)
    expect(await run('two', { retired: true })).toBe(retiredSource())
  })
})

describe('a notice sent while the site is closed (iteration 151)', () => {
  const worked = () => { const b = browser(site); worker(b.self, config()); return b }
  it('is shown, also when it cannot be read: a browser wants every one shown', async () => {
    const b = worked()
    await b.life('push', { data: { json: () => ({ title: 'Arsenal v Chelsea', body: 'Soon.', url: '/predictions', tag: 'matches' }) } })
    expect(b.raw.registration.showNotification).toHaveBeenLastCalledWith('Arsenal v Chelsea', { body: 'Soon.', tag: 'matches', icon: '/icon-192.png', data: { url: '/predictions' } })
    await b.life('push', { data: { json: () => { throw new SyntaxError('x') } } })
    expect(b.raw.registration.showNotification).toHaveBeenLastCalledWith('BetPredict', expect.objectContaining({ body: 'Open BetPredict to see your notice.' }))
  })
  it('opens its page when pressed, in the open tab if there is one, and never another site', async () => {
    const b = worked()
    const press = (/** @type {string} */ url) => b.life('notificationclick', { notification: { close: vi.fn(), data: { url } } })
    await press('/accumulators')
    expect(b.raw.clients.openWindow).toHaveBeenLastCalledWith(`${ORIGIN}/accumulators`)
    await press('https://evil.test/')
    expect(b.raw.clients.openWindow).toHaveBeenLastCalledWith(ORIGIN)
    const tab = { focus: vi.fn(async () => {}), navigate: vi.fn(async () => {}) }
    b.raw.clients.matchAll.mockResolvedValue([tab])
    await press('/predictions?teams=followed')
    expect(tab.focus).toHaveBeenCalled()
    expect(tab.navigate).toHaveBeenCalledWith(`${ORIGIN}/predictions?teams=followed`)
    expect(b.raw.clients.openWindow).toHaveBeenCalledTimes(2)
  })
})
