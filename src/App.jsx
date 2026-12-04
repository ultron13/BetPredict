import { useCallback, useMemo, useState } from 'react'
import {
  LayoutDashboard, ListChecks, Trophy, Users, History, ChartNoAxesCombined, Database, Activity, RefreshCw, Menu, X,
} from 'lucide-react'
import { useRouter } from './hooks/useRouter.js'
import { useAppData } from './hooks/useAppData.js'
import { enrichSlate, filtersFromParams, FILTER_DEFAULTS } from './lib/matches.js'
import { fmtDateLong, fmtAgo, localISODate } from './lib/format.js'
import { SlateContext } from './components/predictions.jsx'
import { IconButton, ErrorState, LoadingSkeleton, EmptyState, ICON } from './components/ui.jsx'
import Overview from './pages/Overview.jsx'
import Predictions from './pages/Predictions.jsx'
import Sports from './pages/Sports.jsx'
import Insights from './pages/Insights.jsx'
import Results from './pages/Results.jsx'
import Analytics from './pages/Analytics.jsx'
import Sources from './pages/Sources.jsx'
import Health from './pages/Health.jsx'

export const ROUTES = [
  { path: '/', label: 'Overview', Icon: LayoutDashboard, Page: Overview },
  { path: '/predictions', label: 'Predictions', Icon: ListChecks, Page: Predictions },
  { path: '/sports', label: 'Sports', Icon: Trophy, Page: Sports },
  { path: '/insights', label: 'Expert insights', Icon: Users, Page: Insights },
  { path: '/results', label: 'Results & history', Icon: History, Page: Results },
  { path: '/analytics', label: 'Performance', Icon: ChartNoAxesCombined, Page: Analytics },
  { path: '/sources', label: 'Data sources', Icon: Database, Page: Sources },
  { path: '/health', label: 'System health', Icon: Activity, Page: Health },
]

// Query params that survive moving between sections.
const CARRY = ['date']

function Sidebar({ path, go, open, onClose }) {
  return (
    <aside className={`sidebar ${open ? 'is-open' : ''}`} aria-label="Main navigation">
      <div className="brand">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className="brand-mark">
          <rect x="2" y="9" width="7" height="6" rx="1" /><rect x="10.5" y="9" width="3" height="6" rx="1" /><rect x="15" y="9" width="7" height="6" rx="1" />
        </svg>
        <span className="brand-name">BetPredict</span>
        <IconButton icon={X} label="Close menu" className="sidebar-close" onClick={onClose} />
      </div>
      <nav>
        <ul className="nav">
          {ROUTES.map(({ path: p, label, Icon }) => (
            <li key={p}>
              <a
                href={p}
                className={`nav-item ${path === p ? 'is-active' : ''}`}
                aria-current={path === p ? 'page' : undefined}
                onClick={(e) => { e.preventDefault(); go(p); onClose() }}
              >
                <Icon {...ICON} size={17} /> {label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <p className="sidebar-foot">18+ · Predictions are opinions, not guarantees. <a href="https://www.begambleaware.org" target="_blank" rel="noreferrer noopener">BeGambleAware.org</a></p>
    </aside>
  )
}

export default function App() {
  const router = useRouter()
  const { path, params, navigate, setParams } = router
  const date = params.get('date') || undefined
  const data = useAppData(date)
  const [menuOpen, setMenuOpen] = useState(false)

  const slate = data.slate.data
  const matches = useMemo(() => enrichSlate(slate, { todayISO: localISODate(), now: new Date() }), [slate])
  const sourcesMap = useMemo(() => slate?.sources || {}, [slate])
  const trackRecord = useMemo(() => {
    const p = data.stats?.predictions?.bySource
    return p && Object.keys(p).length ? p : data.stats?.bySource || {}
  }, [data.stats])
  const ctx = useMemo(() => ({ sources: sourcesMap, trackRecord, generatedAt: slate?.generatedAt }), [sourcesMap, trackRecord, slate?.generatedAt])

  // Dates for the navigator: the retained index, or just this slate if no index.
  const dates = useMemo(() => {
    if (data.dates.length) return data.dates
    return slate ? [{ date: slate.slateDate, total: slate.totals?.matches ?? 0, settled: 0, won: 0, lost: 0 }] : []
  }, [data.dates, slate])
  const currentDate = date || slate?.slateDate

  const filters = filtersFromParams(params)
  const setFilters = useCallback((patch) => setParams(patch, FILTER_DEFAULTS), [setParams])
  const setDate = useCallback((d) => setParams({ date: d === data.dates[0]?.date ? null : d }), [setParams, data.dates])
  const go = useCallback((p, extra = {}) => {
    const keep = Object.fromEntries(CARRY.map((k) => [k, params.get(k)]))
    navigate(p, { ...keep, ...extra })
  }, [navigate, params])

  const route = ROUTES.find((r) => r.path === path)
  const Page = route?.Page

  let body
  if (!route) {
    body = <EmptyState title="This page doesn't exist" action={<button type="button" className="btn" onClick={() => go('/')}>Go to overview</button>} />
  } else if (data.slate.status === 'error' && !slate) {
    body = <ErrorState error={data.slate.error} onRetry={data.refresh} />
  } else if (!slate) {
    body = <LoadingSkeleton rows={8} label="Loading predictions" />
  } else {
    body = (
      <Page
        matches={matches}
        slate={slate}
        stats={data.stats}
        dates={dates}
        date={currentDate}
        setDate={setDate}
        filters={filters}
        setFilters={setFilters}
        params={params}
        setParams={setParams}
        sourcesMap={sourcesMap}
        go={go}
        origin={data.slate.origin}
        health={data.health}
        slateOrigin={data.slate.origin}
        origins={data.origins}
        retainedDates={data.dates}
        onRefresh={data.refresh}
      />
    )
  }

  return (
    <SlateContext.Provider value={ctx}>
      <a href="#main" className="skip-link">Skip to content</a>
      <div className="shell">
        <Sidebar path={path} go={go} open={menuOpen} onClose={() => setMenuOpen(false)} />
        {menuOpen && <div className="scrim" onClick={() => setMenuOpen(false)} aria-hidden="true" />}
        <div className="workspace">
          <header className="topbar">
            <IconButton icon={Menu} label="Open menu" className="menu-btn" onClick={() => setMenuOpen(true)} />
            <div className="topbar-title">
              <h1>{route?.label ?? 'Not found'}</h1>
              {slate && <p className="topbar-sub">{fmtDateLong(slate.slateDate)}</p>}
            </div>
            <div className="topbar-status">
              {data.slate.status === 'loading' && slate && <span className="muted">Loading…</span>}
              {data.slate.origin && (
                <span className={`origin origin--${data.slate.origin}`} title={data.slate.origin === 'live' ? 'Served live from the API (Redis)' : 'Served from the static JSON snapshot'}>
                  <span className="origin-dot" aria-hidden="true" />
                  {data.slate.origin === 'live' ? 'Live' : 'Snapshot'}
                </span>
              )}
              {slate && <span className="muted updated">Updated {fmtAgo(slate.generatedAt)}</span>}
              <IconButton icon={RefreshCw} label="Refresh data" onClick={data.refresh} />
            </div>
          </header>
          <main id="main" className="content" tabIndex={-1}>{body}</main>
          <footer className="footer">
            <p>
              Gambling involves financial risk. Predictions are aggregated opinions, not guarantees, and past accuracy does not predict future
              results. Bookmaker probabilities are market prices, not expert views; model picks come from a transparent algorithm. 18+. Help at{' '}
              <a href="https://www.begambleaware.org" target="_blank" rel="noreferrer noopener">BeGambleAware.org</a>.
            </p>
          </footer>
        </div>
      </div>
    </SlateContext.Provider>
  )
}
