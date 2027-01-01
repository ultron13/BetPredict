import { describe, it, expect, vi, beforeEach } from 'vitest'

// In-memory stand-in for the node-redis client: just the commands the store uses.
const state = vi.hoisted(() => ({ kv: new Map(), zset: new Map(), hash: new Map(), read: 0, created: 0, failConnect: false, opts: null }))

vi.mock('redis', () => ({
  createClient: (opts) => {
    state.created++
    state.opts = opts
    const c = {
      isOpen: false,
      on: vi.fn(),
      async connect() {
        await new Promise((r) => setTimeout(r, 5))
        if (state.failConnect) throw new Error('ECONNREFUSED')
        c.isOpen = true
      },
      async quit() { c.isOpen = false },
      async ping() { return 'PONG' },
      async set(k, v, o) {
        if (o?.NX && state.kv.has(k)) return null
        state.kv.set(k, { v, ex: o?.KEEPTTL ? state.kv.get(k)?.ex : o?.EX, px: o?.PX })
        return 'OK'
      },
      async del(k) { return state.kv.delete(k) ? 1 : 0 },
      async get(k) { return state.kv.get(k)?.v ?? null },
      // RELEASE_LOCK_LUA (B-30), run as one step like Redis runs a script.
      async eval(script, { keys, arguments: args }) {
        if (script.includes('ZREVRANGE')) { // APPEND_POSTED_LUA; the integration test runs the real one
          const z = state.zset.get(keys[0]) || new Map()
          if (Math.max(0, ...z.values()) !== Number(args[0])) return 0
          state.kv.set(keys[1], { v: args[2], ex: Number(args[3]) })
          state.zset.set(keys[0], z.set(args[1], Number(args[0]) + 1))
          state.hash.set(keys[2], new Map(state.hash.get(keys[2])).set(args[4], String(Number(args[0]) + 1)))
          return 1
        }
        if (state.kv.get(keys[0])?.v !== args[0]) return 0
        state.kv.delete(keys[0])
        return 1
      },
      async *scanIterator({ MATCH }) {
        const re = new RegExp(`^${MATCH.replace('*', '.*')}$`)
        for (const k of [...state.kv.keys()]) if (re.test(k)) yield k
      },
      async mGet(keys) { return keys.map((k) => state.kv.get(k)?.v ?? null) },
      async zAdd(k, items) { const z = state.zset.get(k) || new Map(); for (const i of items) z.set(i.value, i.score); state.zset.set(k, z) },
      async hGet(k, f) { return state.hash.get(k)?.get(f) ?? null },
      async hLen(k) { return state.hash.get(k)?.size ?? 0 },
      async hSet(k, o) { state.hash.set(k, new Map([...(state.hash.get(k) ?? []), ...Object.entries(o)])) },
      async zCard(k) { return state.zset.get(k)?.size ?? 0 },
      async zRange(k, _a, _b, o) {
        if (o?.BY === 'SCORE') {
          const at = (/** @type {string} */ v) => (v === '+inf' ? Infinity : v === '-inf' ? -Infinity : Number(v.replace('(', '')))
          const [lo, hi] = o.REV ? [_b, _a] : [_a, _b]
          const rows = [...(state.zset.get(k) || new Map())].filter(([, s]) => s >= at(lo) && (hi.startsWith('(') ? s < at(hi) : s <= at(hi))).sort((x, y) => (o.REV ? y[1] - x[1] : x[1] - y[1])).map(([v]) => v).slice(0, o.LIMIT?.count)
          state.read += rows.length
          return rows
        }
        const entries = [...(state.zset.get(k) || new Map())].sort((x, y) => x[1] - y[1]).map(([v]) => v)
        return o?.REV ? entries.reverse() : entries
      },
      async zRem(k, member) { return state.zset.get(k)?.delete(member) ? 1 : 0 },
      async zRemRangeByScore(k, min, max) { let n = 0; const z = state.zset.get(k); if (z) for (const [v, s] of z) if (s >= min && s <= max) { z.delete(v); n++ } return n },
      async incr(k) { const n = Number(state.kv.get(k)?.v ?? 0) + 1; state.kv.set(k, { v: String(n) }); return n },
    }
    return c
  },
}))

const store = await import('../../scripts/lib/store.mjs')

/** A minimal slate with the shape stored-slate.mjs checks, for `date`. */
const slateFor = (date, extra = {}) => ({ slateDate: date, sports: [], ...extra })

beforeEach(async () => {
  await store.close()
  state.kv.clear()
  state.zset.clear()
  state.hash.clear()
  state.created = 0
  state.failConnect = false
})

describe('store', () => {
  it('shares one in-flight connection between concurrent callers', async () => {
    const [a, b] = await Promise.all([store.getClient(), store.getClient()])
    expect(a).toBe(b)
    expect(state.created).toBe(1)
    expect(await store.getClient()).toBe(a)
    expect(state.opts.disableOfflineQueue).toBe(true)
  })

  it('backs off reconnects and eventually gives up', () => {
    return store.getClient().then(() => {
      const strat = state.opts.socket.reconnectStrategy
      expect(strat(1)).toBe(200)
      expect(strat(100)).toBeInstanceOf(Error)
      expect(strat(20)).toBe(3000)
    })
  })

  it('surfaces connection failures and retries on the next call', async () => {
    state.failConnect = true
    await expect(store.getClient()).rejects.toThrow('ECONNREFUSED')
    state.failConnect = false
    await expect(store.getClient()).resolves.toBeTruthy()
    expect(state.created).toBe(2)
  })

  it('saves slates with the 31-day TTL and indexes them by day', async () => {
    const today = new Date().toISOString().slice(0, 10)
    await store.saveSlate(today, slateFor(today))
    expect(state.kv.get(`slate:${today}`).ex).toBe(31 * 86400)
    expect(await store.getSlate(today)).toEqual(slateFor(today))
    expect(await store.getSlate('2000-01-01')).toBeNull()
    expect(await store.listDates()).toEqual([today])
  })

  it('lists newest first, limits and prunes outside the retention window', async () => {
    const c = await store.getClient()
    await c.zAdd(store.INDEX, ['2026-10-01', '2026-11-20', '2026-12-01'].map((d) => ({ value: d, score: store.epochDay(d) })))
    expect(await store.listDates()).toEqual(['2026-12-01', '2026-11-20', '2026-10-01'])
    expect(await store.listDates(1)).toEqual(['2026-12-01'])
    await store.pruneOld('2026-12-01')
    expect(await store.listDates()).toEqual(['2026-12-01', '2026-11-20'])
  })

  it('stores slates Brotli-packed and still reads slates written as plain JSON (2026-12-17)', async () => {
    const big = slateFor('2026-12-17', { sports: [{ key: 'football', matches: Array.from({ length: 500 }, (_, i) => ({ id: `m${i}`, home: 'Arsenal', away: 'Chelsea', tips: ['1', 'X'] })) }] })
    await store.saveSlate('2026-12-17', big)
    const raw = state.kv.get('slate:2026-12-17').v
    expect(raw.startsWith(store.PACKED)).toBe(true)
    expect(raw.length).toBeLessThan(JSON.stringify(big).length / 10)
    expect(await store.getSlate('2026-12-17')).toEqual(big)
    await (await store.getClient()).set(store.KEY('2026-12-01'), JSON.stringify(slateFor('2026-12-01')))
    expect(await store.getSlate('2026-12-01')).toEqual(slateFor('2026-12-01'))
    expect(await store.getSlates(['2026-12-17', '2026-12-01'])).toEqual([big, slateFor('2026-12-01')])
    expect(await store.unpack(null)).toBeNull()
    expect(await store.unpack(await store.pack([1, 'a']))).toEqual([1, 'a'])
  })

  it('repacks slates stored as plain JSON, keeping their expiry and skipping packed ones', async () => {
    const c = await store.getClient()
    await c.set(store.KEY('2026-12-01'), JSON.stringify(slateFor('2026-12-01')), { EX: 99 })
    await store.saveSlate('2026-12-02', slateFor('2026-12-02'), { index: false })
    await c.set('slate:rev', '5')
    expect(await store.repackSlates()).toBe(1)
    expect(state.kv.get('slate:2026-12-01')).toMatchObject({ ex: 99 })
    expect(state.kv.get('slate:2026-12-01').v.startsWith(store.PACKED)).toBe(true)
    expect(await store.getSlates(['2026-12-01', '2026-12-02'])).toEqual([slateFor('2026-12-01'), slateFor('2026-12-02')])
    expect(await store.repackSlates()).toBe(0)
  })

  it('fetches several slates in one call, skipping expired ones', async () => {
    await (await store.getClient()).set(store.KEY('2026-12-01'), JSON.stringify(slateFor('2026-12-01')))
    expect(await store.getSlates(['2026-12-01', '2026-11-01'])).toEqual([slateFor('2026-12-01')])
    expect(await store.getSlates([])).toEqual([])
  })

  it('refuses to save a slate without the shape readers rely on (Phase 2)', async () => {
    await expect(store.saveSlate('2026-12-02', { d: 2 })).rejects.toThrow(/refusing to save the 2026-12-02 slate: slateDate is not a YYYY-MM-DD date; sports is not a list/)
    await expect(store.saveSlate('2026-12-02', slateFor('2026-12-03'))).rejects.toThrow(/not the date it is stored under/)
    expect(state.kv.has('slate:2026-12-02')).toBe(false)
    expect(await store.listDates()).toEqual([])
  })

  it('reads a malformed or unreadable stored slate as missing, and logs it (Phase 2)', async () => {
    const lines = []
    // shared/logger.mjs writes errors with console.error.
    const spy = vi.spyOn(console, 'error').mockImplementation((l) => { lines.push(String(l)) })
    try {
      const c = await store.getClient()
      await c.set(store.KEY('2026-12-01'), JSON.stringify({ slateDate: '2026-12-01', sports: [{ key: 'football' }] }))
      await c.set(store.KEY('2026-12-02'), `${store.PACKED}not-brotli`)
      await c.set(store.KEY('2026-12-03'), JSON.stringify(slateFor('2026-12-03')))
      expect(await store.getSlate('2026-12-01')).toBeNull()
      expect(await store.getSlate('2026-12-02')).toBeNull()
      expect(await store.getSlates(['2026-12-01', '2026-12-02', '2026-12-03'])).toEqual([slateFor('2026-12-03')])
    } finally {
      spy.mockRestore()
    }
    const log = lines.join('')
    expect(log).toContain('stored_slate_invalid')
    expect(log).toContain('football: matches is not a list')
    expect(log).toContain('stored_slate_unreadable')
  })

  it('archives a day of graded predictions with no expiry, and clears an emptied day (Phase 3)', async () => {
    const rows = [{ date: '2026-11-02', sport: 'football', league: 'L', source: 's', market: 'Match Result', grade: 'won', odds: 2, fixture: 'f' }]
    await store.saveLedgerDay('2026-11-02', rows)
    await store.saveLedgerDay('2026-11-01', [{ ...rows[0], date: '2026-11-01' }])
    await store.saveLedgerDay('2026-12-01', [{ ...rows[0], date: '2026-12-01' }])
    expect(state.kv.get(store.ARCHIVE_KEY('2026-11-02')).v.startsWith(store.PACKED)).toBe(true)
    expect(state.kv.get(store.ARCHIVE_KEY('2026-11-02')).ex).toBeUndefined()
    expect((await store.getLedgerArchive()).map((d) => d.date)).toEqual(['2026-11-01', '2026-11-02', '2026-12-01'])
    expect(await store.getLedgerArchive({ before: '2026-12-01' })).toEqual([
      { date: '2026-11-01', rows: [{ ...rows[0], date: '2026-11-01' }] },
      { date: '2026-11-02', rows },
    ])
    await store.saveLedgerDay('2026-11-02', [])
    expect(state.kv.has(store.ARCHIVE_KEY('2026-11-02'))).toBe(false)
    expect((await store.getLedgerArchive()).map((d) => d.date)).toEqual(['2026-11-01', '2026-12-01'])
    expect(await store.getLedgerArchive({ before: '2026-10-01' })).toEqual([])
  })

  it('skips an archived day that cannot be read, and logs it', async () => {
    const lines = []
    const spy = vi.spyOn(console, 'error').mockImplementation((l) => { lines.push(String(l)) })
    try {
      const c = await store.getClient()
      for (const [d, v] of [['2026-11-01', `${store.PACKED}not-brotli`], ['2026-11-02', JSON.stringify({ rows: 1 })], ['2026-11-03', JSON.stringify([])]]) {
        await c.set(store.ARCHIVE_KEY(d), v)
        await c.zAdd(store.ARCHIVE_INDEX, [{ score: store.epochDay(d), value: d }])
      }
      await c.zAdd(store.ARCHIVE_INDEX, [{ score: store.epochDay('2026-11-04'), value: '2026-11-04' }]) // listed, key gone
      expect(await store.getLedgerArchive()).toEqual([{ date: '2026-11-03', rows: [] }])
    } finally {
      spy.mockRestore()
    }
    const log = lines.join('')
    expect(log).toContain('ledger_archive_unreadable')
    expect(log).toContain('ledger_archive_invalid')
  })

  it('pings and closes cleanly', async () => {
    expect(await store.ping()).toBe(true)
    await store.close()
    await store.close()
    expect(store.RETAIN_DAYS).toBe(31)
    expect(store.TTL_SECONDS).toBe(2678400)
  })
})

describe('FRESH-03 refresh lock', () => {
  it('lets one holder take the lock, and only that holder release it', async () => {
    expect(await store.acquireLock('refresh', 'a', 60_000)).toBe(true)
    expect(state.kv.get('lock:refresh')).toMatchObject({ v: 'a', px: 60_000 })
    expect(await store.acquireLock('refresh', 'b', 60_000)).toBe(false)
    expect(await store.releaseLock('refresh', 'b')).toBe(false)
    expect(await store.releaseLock('refresh', 'a')).toBe(true)
    expect(await store.acquireLock('refresh', 'b', 1000)).toBe(true)
  })

  it('B-30: a lock that expires and is re-taken while the holder releases it is never deleted', async () => {
    expect(await store.acquireLock('refresh', 'a', 60_000)).toBe(true)
    const c = await store.getClient()
    const orig = { get: c.get, eval: c.eval }
    // After the first command the release sends, a's lock expires and b takes it.
    let raced = false
    for (const m of ['get', 'eval']) c[m] = async (...args) => {
      const v = await orig[m](...args)
      if (!raced) { raced = true; state.kv.delete('lock:refresh'); await store.acquireLock('refresh', 'b', 60_000) }
      return v
    }
    try {
      await store.releaseLock('refresh', 'a')
    } finally {
      Object.assign(c, orig)
    }
    expect(raced).toBe(true)
    expect(state.kv.get('lock:refresh')?.v).toBe('b')
  })
})

describe('slate revision and stored summaries (2026-12-15)', () => {
  it('every slate write bumps the revision; a prune that drops a day does too', async () => {
    expect(await store.getRev()).toBe(0)
    await store.saveSlate('2026-12-14', slateFor('2026-12-14'))
    await store.saveSlate('2026-12-16', slateFor('2026-12-16'), { index: false })
    expect(await store.getRev()).toBe(2)
    await store.pruneOld('2026-12-15') // nothing old enough
    expect(await store.getRev()).toBe(2)
    await store.saveSlate('2026-10-01', slateFor('2026-10-01')) // indexed, then pruned by its own save
    expect(await store.getRev()).toBe(4)
  })
  it('the revision moves only once a new day is listed (iteration 91)', async () => {
    const c = await store.getClient()
    const orig = c.incr
    /** @type {string[][]} */
    const listed = []
    c.incr = /** @type {typeof orig} */ (async (k) => { listed.push(await store.listDates()); return orig.call(c, k) })
    try {
      await store.saveSlate('2026-12-14', slateFor('2026-12-14'))
    } finally {
      c.incr = orig
    }
    expect(listed[0]).toEqual(['2026-12-14'])
  })
  it('stores and reads a summary for an hour at most', async () => {
    expect(await store.getSummary('stats')).toBeNull()
    await store.saveSummary('stats', { rev: 3, at: 1, value: { a: 1 } })
    expect(await store.getSummary('stats')).toEqual({ rev: 3, at: 1, value: { a: 1 } })
    expect(state.kv.get('summary:stats').ex).toBe(3600)
    expect(state.kv.get('summary:stats').v.startsWith(store.PACKED)).toBe(true)
  })
  it('reads a stored summary that is not { rev, at, value } as none', async () => {
    // @ts-expect-error: a revision that is not a number, on purpose
    await store.saveSummary('stats', { rev: 'x', at: 1, value: 1 })
    expect(await store.getSummary('stats')).toBeNull()
    state.kv.set('summary:stats', { v: JSON.stringify([1, 2]) })
    expect(await store.getSummary('stats')).toBeNull()
  })
})

describe('the record of posted accumulators (iteration 195)', () => {
  const entry = (n, hash) => ({ n, date: '2026-12-05', kind: /** @type {const} */ ('daily'), version: 1, recordedAt: '2026-12-05T00:01:00.000Z', postedAt: null, firstKickOff: null, unknownKickOffs: 0, accumulators: 1, content: 'c', hash, previous: null })
  it('keeps entries in order and each file exactly, for as long as its day', async () => {
    expect(await store.listPosted()).toEqual([])
    const text = '{\n "pick": "Atlético to win"\n}\n'
    expect(await store.appendPosted(entry(1, 'aa'), text)).toBe(true)
    expect(await store.appendPosted(entry(2, 'bb'), 'x')).toBe(true)
    expect((await store.listPosted()).map((e) => e.hash)).toEqual(['aa', 'bb'])
    expect(await store.getPostedFile('aa')).toBe(text)
    expect(state.kv.get('posted:file:aa').ex).toBe(store.TTL_SECONDS)
    expect(await store.getPostedFile('zz')).toBeNull()
  })
  it('reads only the end of a long list, and finds one entry without reading it (iteration 209)', async () => {
    const year = Array.from({ length: 1000 }, (_, i) => ({ ...entry(i + 1, `h${i + 1}`), date: new Date(Date.UTC(2026, 0, 1 + Math.floor(i / 4))).toISOString().slice(0, 10), recordedAt: new Date(Date.UTC(2026, 0, 1 + Math.floor(i / 4))).toISOString() }))
    state.zset.set('posted:log', new Map(year.map((e) => [JSON.stringify(e), e.n])))
    state.read = 0
    const recent = await store.listPosted('2026-08-20')
    expect(recent.filter((e) => e.date >= '2026-08-20').map((e) => e.n)).toEqual(year.filter((e) => e.date >= '2026-08-20').map((e) => e.n))
    expect(state.read).toBe(store.POSTED_PAGE)
    // A day further back than one page, and everything.
    expect((await store.listPosted('2026-05-01')).filter((e) => e.date === '2026-05-01')).toHaveLength(4)
    expect((await store.listPosted()).map((e) => e.n)).toEqual(year.map((e) => e.n))
    // Recorded before there was an index: filled by the first look-up, then one entry is read.
    expect((await store.getPosted('h7'))?.n).toBe(7)
    state.read = 0
    expect((await store.getPosted('h900'))?.n).toBe(900)
    expect(await store.getPosted('nope')).toBeNull()
    expect(state.read).toBe(1)
    await store.appendPosted(entry(1001, 'new'), 'x')
    expect((await store.getPosted('new'))?.n).toBe(1001)
  })
  it('a record that stopped long ago still gives its newest entry, which the next one follows', async () => {
    await store.appendPosted(entry(1, 'aa'), 'x')
    expect((await store.listPosted('2027-06-01')).map((e) => e.hash)).toEqual(['aa'])
  })
  it('refuses an entry whose place is taken, and writes nothing', async () => {
    await store.appendPosted(entry(1, 'aa'), 'x')
    expect(await store.appendPosted(entry(1, 'cc'), 'y')).toBe(false)
    expect(await store.listPosted()).toHaveLength(1)
    expect(await store.getPostedFile('cc')).toBeNull()
  })
})
