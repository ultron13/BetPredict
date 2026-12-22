/**
 * In-process request metrics, rendered in the Prometheus text format (GET /api/metrics).
 *
 * Counters and a latency histogram per method + route template + status. Labels use the
 * route template (/api/accumulators/:id), never the raw path, so ids cannot blow up the
 * number of series. Per process: with several API processes, scrape each one (the usual
 * Prometheus model). No dependency: the format is a few lines of text.
 */
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { BOT_REASONS } from './bot-guard.mjs'
import { CLIENT_ERROR_KINDS } from './client-errors.mjs'

/** Reasons a sign-in or password check fails (B-40); each starts at 0 so rate() works at once. */
export const AUTH_FAILURE_REASONS = ['credentials', 'code', 'disabled', 'throttled']

export const BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]

const esc = (/** @type {unknown} */ v) => String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')
const labels = (/** @type {Record<string, unknown>} */ o) => `{${Object.entries(o).map(([k, v]) => `${k}="${esc(v)}"`).join(',')}}`

/** @typedef {{ method: string, route: string, status: number | string, count: number, sum: number, buckets: number[] }} Series */
/** An extra gauge row for render(): [name, help, value]; a null value is left out. */
/** @typedef {[string, string, number | null | undefined]} Gauge */

/** @param {{ now?: () => number }} [opts] */
export function createMetrics({ now = () => performance.now() } = {}) {
  /** @type {Map<string, Series>} */
  const series = new Map()
  /** @type {Map<string, number>} */
  const authFailures = new Map(AUTH_FAILURE_REASONS.map((r) => [r, 0]))
  /** @type {Map<string, number>} */
  const botRefusals = new Map(BOT_REASONS.map((r) => [r, 0]))
  /** @type {Map<string, number>} */
  const clientErrors = new Map(CLIENT_ERROR_KINDS.map((k) => [k, 0]))
  const started = Date.now()
  const loop = monitorEventLoopDelay({ resolution: 20 })
  loop.enable()

  return {
    now,
    /**
     * One finished request: seconds = its duration.
     * @param {string} method @param {string} route @param {number | string} status @param {number} seconds
     */
    observe(method, route, status, seconds) {
      const key = `${method}\u0000${route}\u0000${status}`
      let s = series.get(key)
      if (!s) {
        s = { method, route, status, count: 0, sum: 0, buckets: BUCKETS.map(() => 0) }
        series.set(key, s)
      }
      s.count += 1
      s.sum += seconds
      const row = s
      BUCKETS.forEach((b, i) => { if (seconds <= b) row.buckets[i] = (row.buckets[i] ?? 0) + 1 })
    },

    /** One failed sign-in or password check (B-40). Unknown reasons are not counted. */
    /** @param {string} reason */
    authFailure(reason) {
      const n = authFailures.get(reason)
      if (n !== undefined) authFailures.set(reason, n + 1)
    },

    /** One request the bot guard refused, or would refuse in log mode (server/bot-guard.mjs). */
    /** @param {string} reason */
    botRefusal(reason) {
      const n = botRefusals.get(reason)
      if (n !== undefined) botRefusals.set(reason, n + 1)
    },

    /** One browser crash report accepted (server/client-errors.mjs). Unknown kinds are not counted. */
    /** @param {string} kind */
    clientError(kind) {
      const n = clientErrors.get(kind)
      if (n !== undefined) clientErrors.set(kind, n + 1)
    },

    /** The text exposition. `gauges` are extra [name, help, value] rows (null values are left out). */
    /** @param {Gauge[]} [gauges] */
    render(gauges = []) {
      /** @type {string[]} */
      const out = []
      out.push('# HELP bp_http_requests_total API requests by method, route template and status.')
      out.push('# TYPE bp_http_requests_total counter')
      for (const s of series.values()) out.push(`bp_http_requests_total${labels({ method: s.method, route: s.route, status: s.status })} ${s.count}`)
      out.push('# HELP bp_auth_failures_total Failed sign-ins and password checks by reason.')
      out.push('# TYPE bp_auth_failures_total counter')
      for (const [reason, n] of authFailures) out.push(`bp_auth_failures_total${labels({ reason })} ${n}`)
      out.push('# HELP bp_bot_refusals_total Public prediction reads refused as automated, by reason (counted in log mode too).')
      out.push('# TYPE bp_bot_refusals_total counter')
      for (const [reason, n] of botRefusals) out.push(`bp_bot_refusals_total${labels({ reason })} ${n}`)
      out.push('# HELP bp_client_errors_total Crashes reported by users\' browsers, by kind.')
      out.push('# TYPE bp_client_errors_total counter')
      for (const [kind, n] of clientErrors) out.push(`bp_client_errors_total${labels({ kind })} ${n}`)
      out.push('# HELP bp_http_request_duration_seconds API request duration.')
      out.push('# TYPE bp_http_request_duration_seconds histogram')
      for (const s of series.values()) {
        const l = { method: s.method, route: s.route, status: s.status }
        BUCKETS.forEach((b, i) => out.push(`bp_http_request_duration_seconds_bucket${labels({ ...l, le: b })} ${s.buckets[i]}`))
        out.push(`bp_http_request_duration_seconds_bucket${labels({ ...l, le: '+Inf' })} ${s.count}`)
        out.push(`bp_http_request_duration_seconds_sum${labels(l)} ${s.sum}`)
        out.push(`bp_http_request_duration_seconds_count${labels(l)} ${s.count}`)
      }
      const mem = process.memoryUsage()
      const p99 = loop.percentile(99) / 1e9
      for (const [name, help, value] of /** @type {Gauge[]} */ ([
        ['bp_process_uptime_seconds', 'Seconds since this API process started.', (Date.now() - started) / 1000],
        ['bp_process_resident_memory_bytes', 'Resident set size.', mem.rss],
        ['bp_process_heap_used_bytes', 'V8 heap in use.', mem.heapUsed],
        ['bp_event_loop_delay_p99_seconds', 'Event loop delay, 99th percentile since start.', Number.isFinite(p99) ? p99 : 0],
        ...gauges,
      ])) {
        if (value == null || !Number.isFinite(Number(value))) continue
        out.push(`# HELP ${name} ${help}`, `# TYPE ${name} gauge`, `${name} ${Number(value)}`)
      }
      return out.join('\n') + '\n'
    },

    stop() { loop.disable() },
  }
}

/**
 * The label for a finished request: its route template, or a fixed bucket for everything else.
 * @param {{ route?: { path?: unknown }, baseUrl?: string, originalUrl?: string, url?: string }} req
 */
export function routeLabel(req) {
  if (req.route?.path) return `${req.baseUrl ?? ''}${req.route.path}`
  // Answered by a router's own middleware (e.g. sign-in required): the router's mount point,
  // a fixed set like the route templates.
  if (req.baseUrl && req.baseUrl !== '/api') return `${req.baseUrl}/*`
  return String(req.originalUrl ?? req.url ?? '').startsWith('/api') ? '/api/other' : 'static'
}
