// HTTP helpers for the ingestion scripts: timeouts, bounded retries with backoff,
// and a concurrency-capped pool so source sites are fetched politely.

export const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'

const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Whether a failure is worth retrying: network errors, timeouts, 5xx, 408 and 429. Other
 * 4xx (gone, forbidden, not found) will not change on a retry, so they fail at once.
 * @param {{ status?: number | null }} err
 */
export const retryable = (err) => err.status == null || err.status >= 500 || err.status === 408 || err.status === 429

// Retries per host since the last takeRetries(), for the job record (B10).
/** @type {Record<string, number>} */
let retriesByHost = {}
const hostOf = (/** @type {string} */ url) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '?' } }
/** Retries made per host since the last call; resets the count. */
export const takeRetries = () => { const r = retriesByHost; retriesByHost = {}; return r }

/** The largest body the helpers read (iteration 82, code review F5): the biggest page read is about 1 MB. */
export const MAX_BODY_BYTES = 8 * 1024 * 1024

/** @param {number} max */
const tooLarge = (max) => Object.assign(new Error(`response larger than ${max} bytes`), { status: 413 })

/**
 * The body as text, refusing more than `maxBytes` (a 413-status error, not retried). Read from
 * the stream so an oversized body is dropped as soon as it passes the cap.
 * @param {Pick<Response, 'text'> & { body?: ReadableStream<Uint8Array> | null, headers?: { get(k: string): string | null } }} res
 * @param {number} maxBytes
 */
export async function readCapped(res, maxBytes) {
  const declared = Number(res.headers?.get('content-length') ?? NaN)
  if (declared > maxBytes) throw tooLarge(maxBytes)
  if (!res.body || typeof res.body.getReader !== 'function') {
    const text = await res.text()
    if (Buffer.byteLength(text) > maxBytes) throw tooLarge(maxBytes)
    return text
  }
  const reader = res.body.getReader()
  /** @type {Uint8Array[]} */
  const parts = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) { await reader.cancel().catch(() => {}); throw tooLarge(maxBytes) }
    parts.push(value)
  }
  return Buffer.concat(parts).toString('utf8')
}

/**
 * Fetch with a hard timeout and bounded retries with linear backoff. Returns `read(res)` for a
 * 2xx response (the Response itself by default); otherwise throws, with `status` set for HTTP
 * errors. `read` runs inside the timeout, so a body that arrives slowly is aborted like a slow
 * answer (iteration 82, code review F5: the timer used to stop at the headers).
 * @template [T=Response]
 * @param {string} url
 * @param {FetchOpts} [opts]
 * @param {(res: Response) => Promise<T> | T} [read]
 * @returns {Promise<T>}
 */
export async function fetchWithRetry(url, { retries = 2, timeoutMs = 20000, backoffMs = Number(process.env.HTTP_BACKOFF_MS ?? 800), headers = {} } = {}, read = (res) => /** @type {T} */ (/** @type {unknown} */ (res))) {
  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), timeoutMs)
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en', ...headers }, signal: ctrl.signal })
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status })
      // A body still arriving when the timer fires: the abort errors the stream; this race also
      // covers a reader that does not watch the signal.
      return await Promise.race([read(res), new Promise((_, rej) => {
        if (ctrl.signal.aborted) rej(timedOut(timeoutMs))
        ctrl.signal.addEventListener('abort', () => rej(timedOut(timeoutMs)), { once: true })
      })])
    } catch (err) {
      if (attempt >= retries || !retryable(/** @type {{ status?: number }} */ (err))) throw err
      const h = hostOf(url)
      retriesByHost[h] = (retriesByHost[h] ?? 0) + 1
      await sleep(backoffMs * (attempt + 1))
    } finally {
      clearTimeout(t)
    }
  }
}

/** @param {number} ms */
const timedOut = (ms) => new Error(`timed out after ${ms} ms`)

/**
 * @typedef {{ retries?: number, timeoutMs?: number, backoffMs?: number, headers?: Record<string, string>, maxBytes?: number }} FetchOpts
 */

/** The body as text, read within the timeout and capped at `maxBytes`. @param {string} url @param {FetchOpts} [opts] */
export const getHtml = (url, opts = {}) => fetchWithRetry(url, opts, (res) => readCapped(res, opts.maxBytes ?? MAX_BODY_BYTES))
/** The parsed body; callers check its shape. @param {string} url @param {FetchOpts} [opts] */
export const getJson = async (url, opts) => JSON.parse(await getHtml(url, opts))

/**
 * Run async tasks with a concurrency cap; failed tasks yield nothing.
 * @template T, R
 * @param {T[]} items
 * @param {number} limit
 * @param {(item: T) => Promise<R>} worker
 * @returns {Promise<NonNullable<R>[]>}
 */
export async function pool(items, limit, worker) {
  /** @type {Array<R | null>} */
  const out = []
  let i = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++
      try { out[idx] = await worker(items[idx]) } catch { out[idx] = null }
    }
  })
  await Promise.all(runners)
  return out.filter(/** @returns {v is NonNullable<R>} */ (v) => v != null)
}
