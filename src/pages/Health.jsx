import { RefreshCw, CircleCheck, CircleX, CircleDashed, TriangleAlert } from 'lucide-react'
import { Panel, ICON } from '../components/ui.jsx'
import { fmtDateTime, fmtAgo } from '../lib/format.js'
import { useAuth } from '../hooks/useAuth.js'

// Without the API (static snapshot) there is no objective to read: a slate older than one
// daily cycle is flagged. With it, the server's objectives (server/slo.mjs) grade the pipeline:
// the slate is rebuilt hourly and expected within 90 min (live 2026-12-14: this page called a
// slate fine until it was 26 h old, and did not show settlement or the backup at all).
const STALE_HOURS = 26
/**
 * @typedef {{ status: string, minutes?: number | null, count?: number | null, note?: string | null, target?: string }} Objective one of server/slo.mjs's objectives
 * @typedef {{ reachable: boolean, checkedAt: string, httpStatus?: number, status?: string, redis?: boolean | null,
 *   slo?: { objectives?: Record<string, Objective | undefined> } | null }} HealthReport what loadHealth returns
 * @typedef {'ok' | 'warn' | 'bad' | 'unknown'} CheckState
 */

/** @type {Record<string, CheckState>} */
const SLO_STATE = { ok: 'ok', warn: 'warn', breach: 'bad', unknown: 'unknown', off: 'unknown' }

/** "18 min", "3 h 5 min", "18 h". */
/** @param {number} min */
export function fmtMinutes(min) {
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m && h < 10 ? `${h} h ${m} min` : `${h} h`
}

/**
 * A pipeline objective as a check row: its state and a sentence with the target.
 * @param {Objective | null | undefined} o @param {string} what
 * @returns {{ state: CheckState, detail: string } | null}
 */
export function sloCheck(o, what) {
  if (!o) return null
  if (o.minutes == null) return { state: SLO_STATE[o.status] ?? 'unknown', detail: o.note ? o.note[0].toUpperCase() + o.note.slice(1) : 'Not measured' }
  const missed = o.status === 'warn' || o.status === 'breach'
  return { state: SLO_STATE[o.status] ?? 'unknown', detail: `${what} ${fmtMinutes(o.minutes)} ago; target: ${o.target}${missed ? ' (missed)' : ''}` }
}

/** @param {{ state: CheckState, label: string, detail: string }} props */
function Check({ state, label, detail }) {
  const Icon = state === 'ok' ? CircleCheck : state === 'bad' ? CircleX : state === 'warn' ? TriangleAlert : CircleDashed
  return (
    <li className={`check check--${state}`}>
      <Icon {...ICON} size={18} />
      <div>
        <p className="check-label">{label}</p>
        <p className="check-detail">{detail}</p>
      </div>
    </li>
  )
}

/**
 * @typedef {{ health?: HealthReport | null, slate?: { generatedAt?: string } | null, slateOrigin?: string | null,
 *   origins?: Record<string, string>, retainedDates?: unknown[] | null, stats?: { updatedAt?: string | null } | null,
 *   onRefresh?: () => void, now?: number | null }} HealthProps
 */

/** @type {Record<CheckState, string>} */
const SUMMARY = {
  ok: 'Everything is working.',
  warn: 'BetPredict is working, but some data is late or missing.',
  bad: 'BetPredict has a problem right now. It is usually brief: try again in a few minutes.',
  unknown: 'Checking…',
}

/**
 * What a visitor needs to know, in plain words (H-1, 2026-12-22: the page listed Redis pings and a
 * missing backup to everyone): does it work, are the predictions fresh, are results coming in.
 * @param {Pick<HealthProps, 'health' | 'slate' | 'slateOrigin' | 'now'>} p
 * @returns {{ state: CheckState, checks: Array<{ state: CheckState, label: string, detail: string }> }}
 */
export function visitorStatus({ health, slate, slateOrigin, now: nowProp }) {
  const labels = ['BetPredict service', 'Predictions', 'Results']
  if (!health) return { state: 'unknown', checks: labels.map((label) => ({ state: 'unknown', label, detail: 'Checking…' })) }
  const now = nowProp ?? Date.parse(health.checkedAt)
  const down = !health.reachable
  const failing = !down && ((health.httpStatus ?? 0) >= 500 || health.redis === false)
  const slo = down ? null : health.slo?.objectives
  const minutes = slo?.slate?.minutes ?? (slate?.generatedAt ? Math.max(0, Math.round((now - Date.parse(slate.generatedAt)) / 60_000)) : null)
  const slateLate = slo?.slate?.minutes != null ? ['warn', 'breach'].includes(slo.slate.status) : minutes != null && minutes > STALE_HOURS * 60
  const empty = slo?.matches?.count === 0
  const settled = slo?.settlement
  const ago = (/** @type {number} */ min) => (min < 1 ? 'just now' : `${fmtMinutes(min)} ago`)
  const settleLate = settled?.status === 'warn' || settled?.status === 'breach'
  const saved = slateOrigin === 'static' ? ' You are seeing the last saved copy.' : ''
  /** @type {CheckState[]} */
  const states = [
    down || failing ? 'bad' : 'ok',
    empty ? 'warn' : minutes == null ? 'unknown' : slateLate ? 'warn' : 'ok',
    settled?.minutes == null ? 'unknown' : settleLate ? 'warn' : 'ok',
  ]
  const details = [
    down ? `Cannot be reached.${saved}` : failing ? `Not working properly.${saved}` : 'Working',
    empty ? 'No matches are listed right now' : minutes == null ? 'Not known right now' : `Updated ${ago(minutes)}${slateLate ? ', later than usual' : ''}`,
    settled?.minutes == null ? 'Not known right now' : `Checked ${ago(settled.minutes)}${settleLate ? ', later than usual: finished matches may still show as pending' : ''}`,
  ]
  const state = states.includes('bad') ? 'bad' : states.includes('warn') ? 'warn' : 'ok'
  return { state, checks: labels.map((label, i) => ({ state: states[i], label, detail: details[i] })) }
}

/** The status page: plain checks for everyone, and the technical ones below them for administrators. */
/** @param {HealthProps} props */
export default function Health(props) {
  const auth = useAuth()
  const { state, checks } = visitorStatus(props)
  return (
    <div className="page page--health">
      <Panel
        title="Is BetPredict working?"
        meta={props.health ? `Checked ${fmtDateTime(props.health.checkedAt)}` : 'Not checked yet'}
        actions={<button type="button" className="btn" onClick={props.onRefresh}><RefreshCw {...ICON} size={14} /> Check again</button>}
      >
        <p role="status"><strong>{state === 'ok' && checks.some((c) => c.state === 'unknown') ? 'BetPredict is working. One check has no answer yet.' : SUMMARY[state]}</strong></p>
        <ul className="checks">{checks.map((c) => <Check key={c.label} {...c} />)}</ul>
      </Panel>
      {auth?.user?.role === 'admin' && <ServiceChecks {...props} />}
    </div>
  )
}

/** Every technical check, for administrators. */
/** @param {HealthProps} props */
export function ServiceChecks({ health, slate, slateOrigin, origins, retainedDates: dates = [], stats, now: nowProp }) {
  // Freshness is measured at the last health check (pure render; Re-check updates it).
  const now = nowProp ?? (health?.checkedAt ? Date.parse(health.checkedAt) : null)
  const ageH = slate?.generatedAt && now ? (now - new Date(slate.generatedAt).getTime()) / 3_600_000 : null
  // Not checked yet (health, statistics and the dates index arrive together): each row says it
  // is checking, not that the API is unreachable (live 2026-12-15, a slow first check).
  const checking = !health && !origins?.stats
  const api = health?.reachable
  // An answer with an error status (live 2026-12-15: "Responding (HTTP 503)" was marked fine).
  const failing = Boolean(api && (health?.httpStatus ?? 0) >= 500)
  const redis = api ? health?.redis : null
  const slo = api ? health?.slo?.objectives : null
  const slateSlo = sloCheck(slo?.slate, slate ? `Slate built ${fmtDateTime(slate.generatedAt)},` : 'Slate built')
  const settleSlo = sloCheck(slo?.settlement, 'Last successful settle run')
  const backupSlo = sloCheck(slo?.backup, 'Last successful backup')
  return (
    <Panel title="Service checks" meta="Technical details, shown to administrators only.">
      <ul className="checks">
        <Check
          state={checking ? 'unknown' : api ? (failing ? 'warn' : 'ok') : 'bad'}
          label="API server"
          detail={checking ? 'Checking…' : api ? (failing ? `Responding with an error (HTTP ${health?.httpStatus}${health?.status ? `, ${health.status}` : ''})` : `Responding (HTTP ${health?.httpStatus})`) : `Not reachable${slateOrigin === 'static' ? ' — the app is using static snapshots' : ''}`}
        />
        <Check
          state={redis === true ? 'ok' : redis === false ? 'bad' : 'unknown'}
          label="Redis store"
          detail={checking ? 'Checking…' : redis === true ? 'Connected (PING ok)' : redis === false ? 'API reports Redis is down' : api ? 'Not reported by the API' : 'Unknown — API not reachable'}
        />
        <Check
          state={slateOrigin === 'live' ? 'ok' : slateOrigin === 'static' ? 'warn' : 'unknown'}
          label="Slate data"
          detail={slateOrigin === 'live' ? 'Served live from Redis' : slateOrigin === 'static' ? 'Served from the static snapshot' : 'Not loaded'}
        />
        {slateSlo ? (
          <Check state={slateSlo.state} label="Data freshness" detail={slateSlo.detail} />
        ) : (
          <Check
            state={ageH == null ? 'unknown' : ageH > STALE_HOURS ? 'warn' : 'ok'}
            label="Data freshness"
            detail={slate ? `Slate built ${fmtDateTime(slate.generatedAt)} (${fmtAgo(slate.generatedAt, now ?? undefined)})${ageH != null && ageH > STALE_HOURS ? ' — older than one daily cycle' : ''}` : '—'}
          />
        )}
        {/* While checking, the settle and backup rows hold their place: they used to appear
            with the answer and push the list down (CLS 0.12 on a phone, 2026-12-18). */}
        {settleSlo ? <Check state={settleSlo.state} label="Settlement" detail={settleSlo.detail} /> : checking && <Check state="unknown" label="Settlement" detail="Checking…" />}
        {backupSlo ? <Check state={backupSlo.state} label="Backup" detail={backupSlo.detail} /> : checking && <Check state="unknown" label="Backup" detail="Checking…" />}
        <Check
          state={checking ? 'unknown' : origins?.stats === 'unavailable' ? 'warn' : 'ok'}
          label="Statistics"
          detail={checking ? 'Loading…' : stats ? `${origins?.stats === 'live' ? 'Live' : 'Snapshot'}, computed ${fmtDateTime(stats.updatedAt)}` : 'Unavailable — settlement snapshots not found'}
        />
        <Check
          state={checking ? 'unknown' : dates?.length ? 'ok' : 'warn'}
          label="Retained history"
          detail={checking ? 'Loading…' : dates?.length ? `${dates.length} day${dates.length === 1 ? '' : 's'} retained (limit 31)` : 'No history index available'}
        />
      </ul>
    </Panel>
  )
}
