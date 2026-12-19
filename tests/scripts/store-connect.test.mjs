// V-8: a Redis that cannot be reached must not hang a request or a Vercel Function. Before
// V-8 the first connection followed the whole reconnect schedule: 39 s against a closed port.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { createServer } from 'node:net'
import { createClient } from 'redis'
import { clientOptions, FIRST_CONNECT_RETRIES, RECONNECT_RETRIES, CONNECT_TIMEOUT_MS } from '../../scripts/lib/store.mjs'

const saved = process.env.REDIS_URL
afterEach(() => {
  if (saved === undefined) delete process.env.REDIS_URL
  else process.env.REDIS_URL = saved
  vi.resetModules()
  vi.restoreAllMocks()
})

/** A localhost port with nothing listening on it. */
async function closedPort() {
  const srv = createServer()
  await new Promise((r) => srv.listen(0, '127.0.0.1', () => r(undefined)))
  const { port } = /** @type {import('node:net').AddressInfo} */ (srv.address())
  await new Promise((r) => srv.close(r))
  return port
}

describe('V-8 clientOptions', () => {
  it('fails fast while disconnected and bounds the connect time', () => {
    const o = clientOptions('redis://h:6379', { connected: false })
    expect(o.disableOfflineQueue).toBe(true)
    expect(o.socket.connectTimeout).toBe(CONNECT_TIMEOUT_MS)
  })

  it('a client that never connected gives up after FIRST_CONNECT_RETRIES retries', () => {
    const { reconnectStrategy } = clientOptions('redis://h:6379', { connected: false }).socket
    // node-redis passes 0 after the first failure.
    for (let r = 0; r < FIRST_CONNECT_RETRIES; r++) expect(typeof reconnectStrategy(r)).toBe('number')
    expect(reconnectStrategy(FIRST_CONNECT_RETRIES)).toEqual(new Error('redis: unreachable'))
  })

  it('a client that was connected retries short outages longer, with a capped delay', () => {
    const state = { connected: true }
    const { reconnectStrategy } = clientOptions('redis://h:6379', state).socket
    expect(reconnectStrategy(1)).toBe(200)
    expect(reconnectStrategy(RECONNECT_RETRIES - 1)).toBe(3000)
    expect(reconnectStrategy(RECONNECT_RETRIES)).toEqual(new Error('redis: giving up reconnecting'))
  })

  it('rediss:// URLs use TLS (managed Redis such as Upstash), redis:// does not', () => {
    const tls = createClient(clientOptions('rediss://default:pw@example.upstash.io:6379', { connected: false }))
    expect(tls.options?.socket).toMatchObject({ tls: true, host: 'example.upstash.io' })
    const plain = createClient(clientOptions('redis://127.0.0.1:6379', { connected: false }))
    expect(plain.options?.socket?.tls).toBeFalsy()
  })
})

describe('V-8 getClient against an unreachable Redis', () => {
  it('rejects within a second instead of 39 s, and the next call tries again', async () => {
    process.env.REDIS_URL = `redis://127.0.0.1:${await closedPort()}`
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { getClient } = await import('../../scripts/lib/store.mjs')
    for (let i = 0; i < 2; i++) {
      const t = Date.now()
      await expect(getClient()).rejects.toThrow('redis: unreachable')
      expect(Date.now() - t).toBeLessThan(1000)
    }
  })
})
