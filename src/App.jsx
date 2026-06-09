import { useEffect, useMemo, useState } from 'react'
import fallbackData from '../public/data/predictions.json'

const fmtDate = (iso) =>
  new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  })

const fmtShort = (iso) =>
  new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

const fmtUpdated = (iso) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

// Friendly label for the external match link based on its host.
function linkLabel(url) {
  if (url.includes('bettingexpert')) return 'bettingexpert'
  if (url.includes('sportsmole')) return 'SportsMole'
  if (url.includes('sportskeeda')) return 'Sportskeeda'
  if (url.includes('the-odds-api')) return 'The Odds API'
  return 'Preview'
}

// Headline call: prefer a real source over the algorithmic model, then by confidence.
function topTip(tips) {
  const rank = (s) => (s === 'model' ? 1 : 0)
  return [...tips].sort((a, b) => rank(a.source) - rank(b.source) || b.confidence - a.confidence)[0]
}

function Stars({ value }) {
  const full = Math.round(value)
  return (
    <span className="stars" aria-label={`${full} of 5 confidence`}>
      {'★★★★★'.slice(0, full)}
      <span className="stars-empty">{'★★★★★'.slice(full)}</span>
    </span>
  )
}

function SourceBadge({ id, sources }) {
  const s = sources[id] || { short: '?', color: '#888', name: id }
  return (
    <span className="src-badge" style={{ '--src': s.color }} title={s.name}>
      <span className="src-dot" />
      {s.short}
    </span>
  )
}

function ResultBadge({ result }) {
  if (!result) return <span className="result pending">⏳ Pending</span>
  if (result.status === 'won') return <span className="result won">✓ Won · {result.score}</span>
  if (result.status === 'lost') return <span className="result lost">✗ Lost · {result.score}</span>
  return <span className="result void">— Void · {result.score}</span>
}

function ProbBar({ probs, home, away, draws }) {
  if (!probs) return null
  const h = Math.round(probs.home * 100)
  const d = Math.round(probs.draw * 100)
  const a = Math.round(probs.away * 100)
  return (
    <div className="probwrap">
      <div className="probbar" role="img" aria-label={`Win probability ${home} ${h}%, ${away} ${a}%`}>
        <span className="p-home" style={{ width: `${h}%` }} />
        {draws && <span className="p-draw" style={{ width: `${d}%` }} />}
        <span className="p-away" style={{ width: `${a}%` }} />
      </div>
      <div className="problabels">
        <span>{h}%</span>
        {draws && <span>{d}% draw</span>}
        <span>{a}%</span>
      </div>
    </div>
  )
}

function MatchCard({ match, sources, draws }) {
  const [open, setOpen] = useState(false)
  const t = useMemo(() => topTip(match.tips), [match.tips])
  const settled = match.result && match.result.status !== undefined

  return (
    <article className={`card ${match.hasExpert ? 'card--expert' : ''} ${settled ? `card--${match.result.status}` : ''}`}>
      {match.hasExpert && !settled && <div className="expert-flag">★ Expert tips</div>}

      <div className="card-top">
        <div className="league">{match.league}</div>
        <div className="card-top-right">
          {settled ? <ResultBadge result={match.result} /> : <span className="kickoff">⏱ {match.kickoff}</span>}
        </div>
      </div>

      <div className="teams">
        <span className="team-name">{match.home}</span>
        <span className="vs">vs</span>
        <span className="team-name team--away">{match.away}</span>
      </div>

      <ProbBar probs={match.probs} home={match.home} away={match.away} draws={draws} />

      <div className="consensus">
        <div className="consensus-label">Top tip</div>
        <div className="consensus-pick">
          <span className="pick-market">{t.market}</span>
          <strong>{t.pick}</strong>
        </div>
        <div className="consensus-meta">
          <span className="src-inline"><SourceBadge id={t.source} sources={sources} /></span>
          <Stars value={t.confidence} />
          <span className="odds-pill">@ {t.odds.toFixed(2)}</span>
        </div>
      </div>

      {t.note && <p className="best-note">“{t.note}”</p>}

      <div className="card-actions">
        <button className="toggle" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? 'Hide' : 'Show'} all {match.tips.length} tips
          <span className={`chevron ${open ? 'up' : ''}`}>▾</span>
        </button>
        {match.link && match.link !== '#' && (
          <a className="be-link" href={match.link} target="_blank" rel="noreferrer">
            {linkLabel(match.link)} ↗
          </a>
        )}
      </div>

      {open && (
        <ul className="tip-list">
          {match.tips.map((tip, i) => (
            <li className="tip-row" key={i}>
              <SourceBadge id={tip.source} sources={sources} />
              <div className="tip-body">
                <span className="tip-market">{tip.market}</span>
                <span className="tip-pick">{tip.pick}</span>
              </div>
              <div className="tip-right">
                <Stars value={tip.confidence} />
                <span className="odds-pill sm">@ {tip.odds.toFixed(2)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </article>
  )
}

function StatsBar({ stats, sources }) {
  if (!stats || !stats.overall || stats.overall.settled === 0) return null
  const o = stats.overall
  const srcs = Object.entries(stats.bySource || {})
    .filter(([, v]) => v.settled > 0)
    .sort((a, b) => b[1].settled - a[1].settled)
  return (
    <section className="statsbar">
      <div className="stats-head">
        <div>
          <span className="stats-acc">{o.accuracy}%</span>
          <span className="stats-sub">hit rate · last {stats.windowDays} days</span>
        </div>
        <div className="stats-wl">
          <span className="wl-won">{o.won}W</span>
          <span className="wl-lost">{o.lost}L</span>
          <span className="wl-settled">{o.settled} settled</span>
        </div>
      </div>
      {srcs.length > 0 && (
        <div className="stats-sources">
          {srcs.map(([id, v]) => {
            const s = sources[id] || { short: id, color: '#888' }
            return (
              <div className="stat-src" key={id} title={`${s.name || id}: ${v.won}/${v.settled}`}>
                <span className="stat-src-name" style={{ color: s.color }}>{s.short}</span>
                <div className="stat-src-bar"><span style={{ width: `${v.accuracy ?? 0}%`, background: s.color }} /></div>
                <span className="stat-src-acc">{v.accuracy ?? '—'}%</span>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

const MARKET_FILTERS = [
  { id: 'all', label: 'All tips' },
  { id: 'settled', label: '✓ Settled' },
  { id: 'expert', label: '★ Expert tips' },
  { id: 'result', label: 'Match Result' },
]

export default function App() {
  const [data, setData] = useState(fallbackData)
  const [dates, setDates] = useState([])
  const [stats, setStats] = useState(null)
  const [selectedDate, setSelectedDate] = useState(fallbackData.slateDate)
  const [activeSport, setActiveSport] = useState(fallbackData.sports[0]?.key)
  const [market, setMarket] = useState('all')
  const [query, setQuery] = useState('')

  // Load history index + stats once from the live API (falls back to static JSON).
  useEffect(() => {
    const load = (paths, set) =>
      fetch(paths[0], { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .catch(() => fetch(paths[1], { cache: 'no-store' }).then((r) => r.ok && r.json()))
        .then((v) => v && set(v))
        .catch(() => {})
    load(['/api/dates', '/data/dates.json'], setDates)
    load(['/api/stats', '/data/stats.json'], setStats)
  }, [])

  // Load the slate for the selected date live from the API (static JSON fallback).
  useEffect(() => {
    const isToday = !dates.length || selectedDate === dates[0]?.date
    const apiUrl = `/api/slate${selectedDate ? `?date=${selectedDate}` : ''}`
    const staticUrl = isToday ? '/data/predictions.json' : `/data/history/${selectedDate}.json`
    fetch(apiUrl, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .catch(() => fetch(staticUrl, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject())))
      .then((fresh) => {
        setData(fresh)
        if (!fresh.sports.some((s) => s.key === activeSport)) setActiveSport(fresh.sports[0]?.key)
      })
      .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, dates])

  const sources = data.sources || {}
  const sport = data.sports.find((s) => s.key === activeSport) || data.sports[0]
  const draws = ['football', 'ice-hockey', 'handball'].includes(sport?.key)

  const visible = useMemo(() => {
    if (!sport) return []
    return sport.matches
      .filter((m) => {
        if (market === 'settled') return m.result
        if (market === 'expert') return m.hasExpert
        if (market === 'result') return m.tips.some((t) => /result|moneyline/i.test(t.market))
        return true
      })
      .filter((m) => {
        if (!query.trim()) return true
        return (m.home + ' ' + m.away).toLowerCase().includes(query.toLowerCase())
      })
  }, [sport, market, query])

  const isHistorical = dates.length && selectedDate !== dates[0]?.date

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">⚽</span>
          <span>Bet<strong>Predict</strong></span>
        </div>
        <nav className="topnav">
          <a className="active" href="#">Predictions</a>
          <a href="#">Results</a>
          <a href="#">How it works</a>
        </nav>
      </header>

      <section className="hero">
        <p className="hero-kicker">Multi-sport · aggregated daily · results tracked</p>
        <h1>{isHistorical ? 'Past Predictions' : "Today's Betting Predictions"}</h1>
        <p className="hero-date">
          {fmtDate(data.slateDate)}
          <span className="updated"> · auto-updated {fmtUpdated(data.generatedAt)}</span>
        </p>
        <div className="hero-stats">
          <div><b>{data.totals.sports}</b><span>sports</span></div>
          <div><b>{data.totals.matches}</b><span>matches</span></div>
          <div><b>{data.totals.tips}</b><span>predictions</span></div>
        </div>
        <div className="legend">
          {Object.entries(sources).map(([id, s]) => (
            <span className="legend-item" key={id}>
              <span className="legend-dot" style={{ background: s.color }} />
              {s.name}
            </span>
          ))}
        </div>
      </section>

      <StatsBar stats={stats} sources={sources} />

      {dates.length > 0 && (
        <nav className="datestrip" aria-label="History">
          {dates.map((d) => (
            <button
              key={d.date}
              className={`datechip ${d.date === selectedDate ? 'on' : ''}`}
              onClick={() => setSelectedDate(d.date)}
            >
              <span className="datechip-day">{d.date === dates[0].date ? 'Today' : fmtShort(d.date)}</span>
              {d.settled > 0 && <span className="datechip-wl">{d.won}-{d.lost}</span>}
            </button>
          ))}
        </nav>
      )}

      <nav className="sporttabs" aria-label="Sports">
        {data.sports.map((s) => (
          <button
            key={s.key}
            className={`sporttab ${s.key === activeSport ? 'on' : ''}`}
            onClick={() => { setActiveSport(s.key); setMarket('all') }}
          >
            <span className="sport-icon">{s.icon}</span>
            <span className="sport-name">{s.name}</span>
            <span className="sport-count">{s.count}</span>
          </button>
        ))}
      </nav>

      <div className="controls">
        <div className="filters">
          {MARKET_FILTERS.map((f) => (
            <button key={f.id} className={`chip ${market === f.id ? 'on' : ''}`} onClick={() => setMarket(f.id)}>
              {f.label}
            </button>
          ))}
        </div>
        <input
          className="search"
          placeholder={`Search ${sport?.name || ''} teams…`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <main className="grid">
        {visible.length === 0 ? (
          <p className="empty">No {sport?.name} matches match your filters.</p>
        ) : (
          visible.map((m) => <MatchCard key={m.id} match={m} sources={sources} draws={draws} />)
        )}
      </main>

      <footer className="footer">
        <p className="disclaimer">
          <strong>⚠ Gambling involves financial risk.</strong> Predictions are aggregated opinions, not
          guarantees — past accuracy doesn't predict future results. Real odds from The Odds API; football
          tips from SportsMole, Sportskeeda &amp; others; “Model” picks are a transparent algorithm. Never
          bet more than you can afford to lose. 18+. Help at{' '}
          <a href="https://www.begambleaware.org" target="_blank" rel="noreferrer">BeGambleAware.org</a>.
        </p>
        <p className="credits">
          Results settled daily against final scores · {stats?.windowDays ?? 31}-day history retained in Redis.
        </p>
      </footer>
    </div>
  )
}
