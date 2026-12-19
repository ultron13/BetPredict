// Controlled network for pipeline tests: a fetch stub that routes by URL.
import { vi } from 'vitest'

const respond = (body, status = 200, headers = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: (k) => headers[k.toLowerCase()] ?? null },
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
})

/**
 * routes: array of [matcher (string prefix | RegExp), handler (url) => body | {status, body, headers} | Error]
 * Unmatched URLs return 404. Returns the vi.fn so tests can inspect calls.
 */
export function stubNetwork(routes) {
  const fn = vi.fn(async (/** @type {string | URL} */ url, /** @type {{ headers?: Record<string, string> } & Record<string, unknown>} */ _init = {}) => {
    const u = String(url)
    for (const [m, h] of routes) {
      if (typeof m === 'string' ? u.startsWith(m) : m.test(u)) {
        const out = typeof h === 'function' ? await h(u) : h
        if (out instanceof Error) throw out
        if (out && typeof out === 'object' && 'status' in out && 'body' in out) return respond(out.body, out.status, out.headers)
        return respond(out)
      }
    }
    return respond('not found', 404)
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

// ---- HTML fixtures shaped like the real pages ----
export const bettingexpertHtml = (sport, fixtures) =>
  `<html><body>${fixtures
    .map(([slug, time, home, away]) => `<a href="/${sport}/${slug}"><div class="font-os x">${time}</div><div class="font-ms truncate a">${home}</div><div class="font-ms truncate b">${away}</div></a>`)
    .join('\n')}<a href="/${sport}/events">events</a></body></html>`

export const sportsMoleIndex = (pairs) =>
  pairs.map(([h, a]) => `<a href="/football/premier-league/preview/${h}-vs-${a}-prediction-team-news-lineups_1.html">x</a>`).join('')

export const sportsMoleArticle = (home, hg, ag, away) => `<p>Preview text</p><p>We say: ${home} ${hg}-${ag} ${away}</p>`

export const sportskeedaIndex = (pairs) =>
  pairs.map(([h, a]) => `<a href="/football/${h}-vs-${a}-prediction-betting-tips-1-jan">x</a>`).join('')
