// The web client's side of Idempotency-Key (src/lib/http.js, src/lib/accumulators.js): keyed
// requests carry the header and are retried once when the network fails; others are not.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { apiCall, idempotencyKey, ApiError } from '../../src/lib/http.js'
import { remoteAccumulators } from '../../src/lib/accumulators.js'

const ok = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
afterEach(() => vi.unstubAllGlobals())

describe('idempotencyKey', () => {
  it('makes a key the server accepts from any parts', () => {
    expect(idempotencyKey('acca-create', 'm3x9k2abc')).toBe('acca-create:m3x9k2abc')
    expect(idempotencyKey('a', 'b c/d')).toBe('a:b-c-d-')
    expect(idempotencyKey('x', 'y'.repeat(300))).toHaveLength(128)
    for (const k of [idempotencyKey('a'), idempotencyKey('acca-create', 'é ü')]) expect(k).toMatch(/^[A-Za-z0-9._:-]{8,128}$/)
  })
})

describe('apiCall with an idempotency key', () => {
  it('sends the header and retries once after a network failure', async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(ok({ id: 'srv' }, 201))
    vi.stubGlobal('fetch', fetch)
    expect(await apiCall('POST', '/api/accumulators', { a: 1 }, { idempotencyKey: 'acca-create:x1', retryDelayMs: 0 })).toEqual({ id: 'srv' })
    expect(fetch).toHaveBeenCalledTimes(2)
    for (const [, opts] of fetch.mock.calls) expect(opts.headers['Idempotency-Key']).toBe('acca-create:x1')
  })

  it('gives up after the one retry', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('offline'))
    vi.stubGlobal('fetch', fetch)
    await expect(apiCall('POST', '/x', {}, { idempotencyKey: 'some-key-1', retryDelayMs: 0 })).rejects.toMatchObject({ status: 0 })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('never retries an unkeyed request, and sends no header', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('offline'))
    vi.stubGlobal('fetch', fetch)
    await expect(apiCall('POST', '/x', {})).rejects.toBeInstanceOf(ApiError)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0][1].headers).not.toHaveProperty('Idempotency-Key')
  })

  it('does not retry an HTTP error (the server answered)', async () => {
    const fetch = vi.fn().mockResolvedValue(ok({ error: 'limit', message: 'Too many.' }, 409))
    vi.stubGlobal('fetch', fetch)
    await expect(apiCall('POST', '/x', {}, { idempotencyKey: 'some-key-2', retryDelayMs: 0 })).rejects.toMatchObject({ status: 409, code: 'limit' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})

describe('creating a saved accumulator', () => {
  it('is keyed by its local id, so a lost answer cannot save it twice', async () => {
    const fetch = vi.fn(async (/** @type {string} */ _url, /** @type {{ headers: Record<string, string> }} */ _init) => ok({ id: 'srv', name: 'X', legs: [], createdAt: 'c' }, 201))
    vi.stubGlobal('fetch', fetch)
    await remoteAccumulators.create({ id: 'm3x9k2abc', name: 'X', legs: [] })
    expect(fetch.mock.calls[0][1].headers['Idempotency-Key']).toBe('acca-create:m3x9k2abc')
    await remoteAccumulators.create({ name: 'Y', legs: [] })
    expect(fetch.mock.calls[1][1].headers).not.toHaveProperty('Idempotency-Key')
  })
})
