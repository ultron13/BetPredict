// Iteration 205: a Redis that holds its connections but stops answering. Before, every command waited for good,
// so did a connection that got no greeting, and accounts stayed away after the connection was replaced.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createServer } from 'node:net'

/** A stand-in for Redis: answers every command with `reply` until told to be silent. */
async function standIn() {
  const state = { silent: false, reply: '$-1\r\n', connections: 0 }
  /** @type {Set<import('node:net').Socket>} */
  const open = new Set()
  const srv = createServer((s) => {
    state.connections++
    open.add(s)
    s.on('error', () => {})
    s.on('close', () => open.delete(s))
    s.on('data', (d) => {
      if (state.silent) return
      const commands = d.toString().match(/\*\d+\r\n\$/g)?.length ?? 0
      s.write(state.reply.repeat(commands))
    })
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', () => r(undefined)))
  const { port } = /** @type {import('node:net').AddressInfo} */ (srv.address())
  return { state, open, url: `redis://127.0.0.1:${port}`, stop: () => { for (const s of open) s.destroy(); srv.close() } }
}

const saved = process.env.REDIS_URL
/** @type {Awaited<ReturnType<typeof standIn>>} */
let redis
/** @type {typeof import('../../scripts/lib/store.mjs')} */
let store
beforeEach(async () => {
  redis = await standIn()
  process.env.REDIS_URL = redis.url
  vi.resetModules()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  // Only the clock is ours: the sockets stay real.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  store = await import('../../scripts/lib/store.mjs')
})
afterEach(async () => {
  redis.stop()
  vi.useRealTimers()
  vi.restoreAllMocks()
  if (saved === undefined) delete process.env.REDIS_URL
  else process.env.REDIS_URL = saved
})
/** Lets the sockets deliver what is on its way. */
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)) }
/** @param {Promise<unknown>} p */
const outcome = (p) => p.then(() => 'answered', (/** @type {Error} */ e) => e.message)
const pass = async (ms = store.COMMAND_TIMEOUT_MS + 300) => { await settle(); await vi.advanceTimersByTimeAsync(ms); await settle() }

describe('a command without an answer', () => {
  it('fails at the limit with an error that reads as the database being away, and so do the others waiting', async () => {
    const { storeUnavailable } = await import('../../server/app.mjs')
    const c = await store.getClient()
    redis.state.silent = true
    /** @type {unknown[]} */
    const errors = []
    for (const p of [c.get('a'), c.multi().set('b', '1').del('c').exec(), (async () => { for await (const k of c.scanIterator()) void k })()]) p.catch((e) => errors.push(e))
    await pass(store.COMMAND_TIMEOUT_MS - 1000)
    expect(errors).toEqual([])
    await pass(1500)
    expect(errors).toHaveLength(3)
    expect(errors.map(storeUnavailable)).toEqual([true, true, true])
    expect(c.isOpen).toBe(false)
  })

  it('the next one connects afresh, and accounts come back with it', async () => {
    const { getDb } = await import('../../scripts/lib/db.mjs')
    expect(await (await getDb()).getUser('u-ann')).toBeNull()
    redis.state.silent = true
    const waiting = outcome(store.getSlate('2027-01-01'))
    await pass()
    expect(await waiting).toMatch(/^redis: no answer/)
    redis.state.silent = false
    expect(await outcome(store.getSlate('2027-01-01'))).toBe('redis: no answer a moment ago') // at once, not after a wait
    await pass(store.AWAY_MS)
    expect(await store.getSlate('2027-01-01')).toBeNull()
    expect(await (await getDb()).getUser('u-ann')).toBeNull()
    expect(redis.state.connections).toBe(2)
  })

  it('an answer that arrived while the process was busy still counts', async () => {
    const c = await store.getClient()
    redis.state.silent = true
    const waiting = outcome(c.get('a'))
    await settle()
    vi.advanceTimersByTime(store.COMMAND_TIMEOUT_MS) // the limit passes before the socket is read
    for (const s of redis.open) s.write('$-1\r\n')
    await settle()
    await vi.advanceTimersByTimeAsync(1000)
    expect(await waiting).toBe('answered')
    expect(c.isOpen).toBe(true)
  })
})

describe('a connection without a greeting', () => {
  it('fails at the limit, and the next try can work', async () => {
    redis.state.silent = true
    const first = outcome(store.getClient())
    await pass()
    expect(await first).toMatch(/^redis: no answer/)
    redis.state.silent = false
    await pass(store.AWAY_MS)
    expect((await store.getClient()).isOpen).toBe(true)
  })
})
