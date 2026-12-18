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

/** Reasons a sign-in or password check fails (B-40); each starts at 0 so rate() works at once. */
export const AUTH_FAILURE_REASONS = ['credentials', 'code', 'disabled', 'throttled']

export const BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]

const esc = (v) => String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')
const labels = (o) => `{${Object.entries(o).map(([k, v]) => `${k}="${esc(v)}"`).join(',')}}`

export function createMetrics({ now = () => performance.now() } = {}) {
  const series = new Map()
  const authFailures = new Map(AUTH_FAILURE_REASONS.map((r) => [r, 0]))
  const botRefusals = new Map(BOT_REASONS.map((r) => [r, 0]))
  const started = Date.now()
  const loop = monitorEventLoopDelay({ resolution: 20 })
  loop.enable()

  return {
    now,
    /** One finished request: seconds = its duration. */
    observe(method, route, status, seconds) {
      const key = `${method}\u0000${route}\u0000${status}`
      let s = series.get(key)
      if (!s) {
        s = { method, route, status, count: 0, sum: 0, buckets: BUCKETS.map(() => 0) }
        series.set(key, s)
      }
      s.count += 1
      s.sum += seconds
      BUCKETS.forEach((b, i) => { if (seconds <= b) s.buckets[i] += 1 })
    },

    /** One failed sign-in or password check (B-40). Unknown reasons are not counted. */
    authFailure(reason) {
      if (authFailures.has(reason)) authFailures.set(reason, authFailures.get(reason) + 1)
    },

    /** One request the bot guard refused, or would refuse in log mode (server/bot-guard.mjs). */
    botRefusal(reason) {
      if (botRefusals.has(reason)) botRefusals.set(reason, botRefusals.get(reason) + 1)
    },

    /** The text exposition. `gauges` are extra [name, help, value] rows (null values are left out). */
    render(gauges = []) {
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
      for (const [name, help, value] of [
        ['bp_process_uptime_seconds', 'Seconds since this API process started.', (Date.now() - started) / 1000],
        ['bp_process_resident_memory_bytes', 'Resident set size.', mem.rss],
        ['bp_process_heap_used_bytes', 'V8 heap in use.', mem.heapUsed],
        ['bp_event_loop_delay_p99_seconds', 'Event loop delay, 99th percentile since start.', Number.isFinite(p99) ? p99 : 0],
        ...gauges,
      ]) {
        if (value == null || !Number.isFinite(Number(value))) continue
        out.push(`# HELP ${name} ${help}`, `# TYPE ${name} gauge`, `${name} ${Number(value)}`)
      }
      return out.join('\n') + '\n'
    },

    stop() { loop.disable() },
  }
}

/** The label for a finished request: its route template, or a fixed bucket for everything else. */
export function routeLabel(req) {
  if (req.route?.path) return `${req.baseUrl ?? ''}${req.route.path}`
  // Answered by a router's own middleware (e.g. sign-in required): the router's mount point,
  // a fixed set like the route templates.
  if (req.baseUrl && req.baseUrl !== '/api') return `${req.baseUrl}/*`
  return String(req.originalUrl ?? req.url ?? '').startsWith('/api') ? '/api/other' : 'static'
}
