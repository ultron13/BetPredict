import { RefreshCw, CircleCheck, CircleX, CircleDashed, TriangleAlert } from 'lucide-react'
import { Panel, ICON } from '../components/ui.jsx'
import { fmtDateTime, fmtAgo } from '../lib/format.js'

const STALE_HOURS = 26 // the cron runs daily; allow a little slack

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

export default function Health({ health, slate, slateOrigin, origins, retainedDates: dates, stats, onRefresh, now: nowProp }) {
  // Freshness is measured at the last health check (pure render; Re-check updates it).
  const now = nowProp ?? (health?.checkedAt ? Date.parse(health.checkedAt) : null)
  const ageH = slate && now ? (now - new Date(slate.generatedAt).getTime()) / 3_600_000 : null
  const api = health?.reachable
  const redis = api ? health.redis : null
  return (
    <div className="page page--health">
      <Panel
        title="Service checks"
        meta={health ? `Checked ${fmtDateTime(health.checkedAt)}` : 'Not checked yet'}
        actions={<button type="button" className="btn" onClick={onRefresh}><RefreshCw {...ICON} size={14} /> Re-check</button>}
      >
        <ul className="checks">
          <Check
            state={api ? 'ok' : 'bad'}
            label="API server"
            detail={api ? `Responding (HTTP ${health.httpStatus})` : 'Not reachable — the app is using static snapshots'}
          />
          <Check
            state={redis === true ? 'ok' : redis === false ? 'bad' : 'unknown'}
            label="Redis store"
            detail={redis === true ? 'Connected (PING ok)' : redis === false ? 'API reports Redis is down' : 'Unknown — API not reachable'}
          />
          <Check
            state={slateOrigin === 'live' ? 'ok' : slateOrigin === 'static' ? 'warn' : 'unknown'}
            label="Slate data"
            detail={slateOrigin === 'live' ? 'Served live from Redis' : slateOrigin === 'static' ? 'Served from the static snapshot' : 'Not loaded'}
          />
          <Check
            state={ageH == null ? 'unknown' : ageH > STALE_HOURS ? 'warn' : 'ok'}
            label="Data freshness"
            detail={slate ? `Slate built ${fmtDateTime(slate.generatedAt)} (${fmtAgo(slate.generatedAt, now ?? undefined)})${ageH > STALE_HOURS ? ' — older than one daily cycle' : ''}` : '—'}
          />
          <Check
            state={origins.stats === 'unavailable' ? 'warn' : 'ok'}
            label="Statistics"
            detail={stats ? `${origins.stats === 'live' ? 'Live' : 'Snapshot'}, computed ${fmtDateTime(stats.updatedAt)}` : 'Unavailable — settlement snapshots not found'}
          />
          <Check
            state={dates.length ? 'ok' : 'warn'}
            label="Retained history"
            detail={dates.length ? `${dates.length} day${dates.length === 1 ? '' : 's'} retained (limit 31)` : 'No history index available'}
          />
        </ul>
      </Panel>
    </div>
  )
}
