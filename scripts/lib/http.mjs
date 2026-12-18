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

/**
 * Fetch with a hard timeout and bounded retries with linear backoff. Returns the Response
 * (2xx only); otherwise throws, with `status` set for HTTP errors.
 * @param {string} url
 * @param {FetchOpts} [opts]
 * @returns {Promise<Response>}
 */
export async function fetchWithRetry(url, { retries = 2, timeoutMs = 20000, backoffMs = Number(process.env.HTTP_BACKOFF_MS ?? 800), headers = {} } = {}) {
  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), timeoutMs)
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en', ...headers }, signal: ctrl.signal })
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status })
      return res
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

/**
 * @typedef {{ retries?: number, timeoutMs?: number, backoffMs?: number, headers?: Record<string, string> }} FetchOpts
 */

/** @param {string} url @param {FetchOpts} [opts] */
export const getHtml = async (url, opts) => (await fetchWithRetry(url, opts)).text()
/** The parsed body; callers check its shape. @param {string} url @param {FetchOpts} [opts] */
export const getJson = async (url, opts) => (await fetchWithRetry(url, opts)).json()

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
