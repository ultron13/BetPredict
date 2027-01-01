import { Fragment, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import {
  LifeBuoy, LayoutDashboard, Percent, Scale, ListChecks, Trophy, Users, History, ChartNoAxesCombined, Database, Activity, RefreshCw, Menu, X, Layers, Sparkles, Calculator, Ticket, Sun, Moon, Search, Palette, RotateCw, Bot, ShieldCheck, Pencil,
} from 'lucide-react'
import { useRouter } from './hooks/useRouter.js'
import { LEGAL_PUBLISHED } from '../shared/pages.mjs'
import { useAppData, daysAhead } from './hooks/useAppData.js'
import { useFocusTrap } from './hooks/useFocusTrap.js'
import { enrichSlate, filtersFromParams, FILTER_DEFAULTS, visibleMatches } from './lib/matches.js'
import { fmtDateLong, fmtAgo } from './lib/format.js'
import { useSlateToday } from './hooks/useSlateToday.js'
import { useAutoRefresh } from './hooks/useAutoRefresh.js'
import StaleSlateNotice from './components/StaleSlateNotice.jsx'
import { isMissingSlate } from './lib/api.js'
import { SlateContext } from './components/predictions.jsx'
import { IconButton, ErrorState, LoadingSkeleton, EmptyState, ICON } from './components/ui.jsx'
import Overview from './pages/Overview.jsx'
import Predictions from './pages/Predictions.jsx'
import { lazyPage } from './lib/lazyPage.js'
// I-09: the first pages most visits open are in the main chunk; the other pages and the
// assistant load when first needed (the main chunk was 421.89 kB with all of them). The
// command palette (3 kB) stays: typing right after Ctrl+K must never be lost while it loads.
const Sports = lazyPage(() => import('./pages/Sports.jsx'))
const Insights = lazyPage(() => import('./pages/Insights.jsx'))
const Results = lazyPage(() => import('./pages/Results.jsx'))
const Analytics = lazyPage(() => import('./pages/Analytics.jsx'))
// Shown only for a date without a slate, so not in the main chunk (iteration 134).
/** @type {import('./lib/lazyPage.js').LazyPage<Parameters<typeof import('./components/MissingSlate.jsx').default>[0]>} */
const MissingSlate = lazyPage(() => import('./components/MissingSlate.jsx'))
const Legal = lazyPage(() => import('./pages/Legal.jsx'))
const HowWeGrade = lazyPage(() => import('./pages/HowWeGrade.jsx'))
const Calls = lazyPage(() => import('./pages/Calls.jsx'))
const Numbers = lazyPage(() => import('./pages/Numbers.jsx'))
const Sources = lazyPage(() => import('./pages/Sources.jsx'))
const SourceRecord = lazyPage(() => import('./pages/SourceRecord.jsx'))
const Health = lazyPage(() => import('./pages/Health.jsx'))
const Accumulators = lazyPage(() => import('./pages/Accumulators.jsx'))
const Builder = lazyPage(() => import('./pages/Builder.jsx'))
const Tracker = lazyPage(() => import('./pages/Tracker.jsx'))
const ResponsibleGambling = lazyPage(() => import('./pages/ResponsibleGambling.jsx'))
const Admin = lazyPage(() => import('./pages/Admin.jsx'))
const loadAssistant = () => import('./components/AssistantPanel.jsx')
const AssistantPanel = lazy(loadAssistant)
// Only people who track bets ("{}" is stored for the rest) or asked for notices ever see it.
const Notices = lazyParts(() => import('./components/Notices.jsx'), () => {
  try { return Boolean(window.localStorage['betpredict.notices'] || window.localStorage['betpredict.seen.v1']?.length > 2) } catch { return false }
})((m) => m.Notices)
import { RgLink, RG_PATH } from './components/rg.jsx'
import { AgeContext, AgeGate } from './components/AgeGate.jsx'
import { SlipContext, useSlipState } from './hooks/useSlip.js'
import { useLessData, useDataChoice, setDataChoice, DATA_CHOICES } from './hooks/useLessData.js'
import { useTheme, useThemeChoice, setThemeChoice, THEME_CHOICES } from './hooks/useTheme.js'
import { useOddsFormat, setOddsFormat } from './hooks/useOddsFormat.js'
import { assistantStatus } from './lib/assistantStatus.js'
import { AssistantFocusContext } from './lib/assistantFocus.js'
import { usePaletteShortcut } from './hooks/usePaletteShortcut.js'
// The command palette loads the first time it opens (Ctrl/⌘ K or "/"), not with the main chunk.
/** @typedef {Parameters<typeof import('./components/CommandPalette.jsx').CommandPalette>[0]} PaletteProps */
/** @type {import('./lib/lazyPage.js').LazyPage<PaletteProps>} */
const CommandPalette = lazyPage(() => import('./components/CommandPalette.jsx').then((m) => ({ default: m.CommandPalette })))
import { lazyParts } from './lib/lazyPart.jsx'
import AccountMenu from './components/AccountMenu.jsx'
import { AuthContext, useAuthState } from './hooks/useAuth.js'
// Loaded only while an account's break runs (Phase 4 self-exclusion), its terms are not accepted,
// or an administrator must turn on two-step sign-in.
/** @type {import('./lib/lazyPage.js').LazyPage<import('./components/HoldScreen.jsx').HoldProps>} */
const HoldScreen = lazyPage(() => import('./components/HoldScreen.jsx'))
const InstallApp = lazyParts(() => import('./components/InstallApp.jsx'), () => false)((m) => m.default)

/**
 * What /api/assistant says while an assistant is configured (src/lib/assistant.js assistantStatus).
 * @typedef {{ configured: boolean, model?: string, quotaUntil?: string | null }} AssistantStatus
 */
/**
 * Optional features: `assistant` is undefined until /api/assistant answers, then the status or null.
 * @typedef {{ assistant: AssistantStatus | null | undefined }} Features
 */

export const SITE_TITLE = 'BetPredict — Sports Prediction Intelligence'
/** The document title for a page: "Results & history · BetPredict"; the site's title without one. */
export const pageTitle = (/** @type {string | null | undefined} */ label) => (label ? `${label} · BetPredict` : SITE_TITLE)

/**
 * The menu's sections (X-3, 2026-12-22: it was one flat list). A route's `group` puts it under one;
 * a route without a group is not in them: Responsible gambling is pinned below, Service status is
 * linked from the footer, Source record from Data sources.
 */
const NAV_GROUPS = ['Today', 'Your bets', 'Track record', 'Administration']

export const ROUTES = [
  { path: '/', label: 'Overview', Icon: LayoutDashboard, Page: Overview, description: "Today's matches at a glance: your bets, BetPredict's accumulator and source agreement", group: 'Today' },
  { path: '/predictions', label: 'Predictions', Icon: ListChecks, Page: Predictions, description: "Every match, source and market of the day, with filters", group: 'Today' },
  { path: '/accumulators', label: 'Accumulators', Icon: Layers, Page: Accumulators, description: "BetPredict's daily accumulators, built from the strongest selections", group: 'Today' },
  { path: '/insights', label: 'Expert insights', Icon: Users, Page: Insights, description: "Where expert sources, the bookmaker market and the model agree or differ", group: 'Today' },
  { path: '/builder', label: 'Accumulator builder', Icon: Calculator, Page: Builder, description: "Build, price and save your own accumulators", slateLater: true, group: 'Your bets' },
  { path: '/tracker', label: 'Bet tracker', Icon: Ticket, Page: Tracker, description: "Your placed bets and BetPredict's accumulators, graded from final scores", slateOptional: true, group: 'Your bets' },
  { path: '/results', label: 'Results & history', Icon: History, Page: Results, description: "Settled results by date, with the daily record", group: 'Track record', slateLater: true },
  { path: '/analytics', label: 'Performance', Icon: ChartNoAxesCombined, Page: Analytics, description: "Hit rates by source, sport and market, with sample sizes", group: 'Track record' },
  { path: '/sports', label: 'Sports', Icon: Trophy, Page: Sports, description: "Coverage per sport, with each sport's settled record", group: 'Track record' },
  { path: '/calls', label: 'Your own calls', Icon: Pencil, Page: Calls, description: 'The chances you gave before kick-off, and how close they were', noSlate: true, group: 'Track record' },
  { path: '/how-we-grade', label: 'How we grade', Icon: Scale, Page: HowWeGrade, description: 'When picks are published, where results come from and how each pick is marked', noSlate: true, group: 'Track record' },
  { path: '/numbers', label: 'What the numbers mean', Icon: Percent, Page: Numbers, description: 'Chance, margin, value, closing prices and small samples, with worked examples', noSlate: true, group: 'Track record' },
  { path: '/sources', label: 'Data sources', Icon: Database, Page: Sources, description: "Each source of predictions, its status and what it contributed", group: 'Track record' },
  { path: '/source-record', label: 'Source record', Icon: Database, Page: SourceRecord, description: "How one source's picks have done, right and wrong", noSlate: true },
  { path: '/health', label: 'Service status', Icon: Activity, Page: Health, description: "Whether BetPredict is working and its data is up to date", slateOptional: true },
  // Administrators only (the API enforces it too); needs no slate, so it works when the data is broken.
  { path: '/admin', label: 'Admin', Icon: ShieldCheck, Page: Admin, description: 'Sources, fetch runs, refresh, data quality, users and assistant settings', requires: 'admin', noSlate: true, group: 'Administration' },
  { path: RG_PATH, label: 'Responsible gambling', Icon: LifeBuoy, Page: ResponsibleGambling, description: 'Staying in control, warning signs and free support', standalone: true },
]

/** The legal pages: drafts for administrators until published, then open to all, before the 18+ question too. */
const LEGAL_ROUTES = /** @type {Array<[string, string, string]>} */ ([['/privacy', 'Privacy', 'What we keep about you, and why'], ['/terms', 'Terms of use', 'The rules for using BetPredict'], ['/cookies', 'Cookies and browser storage', 'What the site keeps in your browser'], ['/paia', 'Access to information', 'How to ask for our records']])
  .map(([path, label, description]) => ({ path, label, description, Page: Legal, Icon: Scale, standalone: LEGAL_PUBLISHED, noSlate: true, requires: LEGAL_PUBLISHED ? undefined : 'admin', draft: !LEGAL_PUBLISHED }))
/**
 * @typedef {{ path: string, label: string, Icon: typeof Scale, Page: unknown, description: string, group?: string, requires?: string,
 *   draft?: boolean, noSlate?: boolean, standalone?: boolean, slateOptional?: boolean, slateLater?: boolean }} Route
 * @type {Route[]}
 */
const ALL_ROUTES = [...ROUTES, ...LEGAL_ROUTES]
/** Linked from the foot of every page; the legal pages once they are published. */
const FOOT_LINKS = [{ path: '/health', label: 'Service status' }, ...(LEGAL_PUBLISHED ? LEGAL_ROUTES : [])]

// Query params that survive moving between sections.
const CARRY = ['date']

/**
 * @param {{ path: string, go: (path: string) => void, open: boolean, onClose: () => void,
 *   features: Features & { admin?: boolean }, install: boolean }} props `install`: may offer to install the app
 */
function Sidebar({ path, go, open, onClose, features, install }) {
  const oddsFormat = useOddsFormat()
  const theme = useThemeChoice()
  const dataUse = useDataChoice()
  const lessData = useLessData()
  const ref = useRef(null)
  // Open only on small screens (the menu button): keep keyboard focus in the drawer.
  useFocusTrap(ref, open, onClose)
  // On a short screen the current page's entry can be out of sight in the list (UX review U6).
  useEffect(() => {
    const list = /** @type {HTMLElement | null | undefined} */ (/** @type {HTMLElement | null} */ (ref.current)?.querySelector('.nav-sections'))
    const on = /** @type {HTMLElement | null | undefined} */ (list?.querySelector('[aria-current]'))
    if (list && on) list.scrollTop = on.offsetTop - list.offsetTop - list.clientHeight / 2
  }, [path, open])
  const item = (/** @type {(typeof ROUTES)[number]} */ { path: p, label, Icon }) => (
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
  )
  return (
    <aside ref={ref} className={`sidebar ${open ? 'is-open' : ''}`} aria-label="Main navigation">
      <div className="brand">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className="brand-mark">
          <rect x="2" y="9" width="7" height="6" rx="1" /><rect x="10.5" y="9" width="3" height="6" rx="1" /><rect x="15" y="9" width="7" height="6" rx="1" />
        </svg>
        <span className="brand-name">BetPredict</span>
        <IconButton icon={X} label="Close menu" className="sidebar-close" onClick={onClose} />
      </div>
      <nav>
        <div className="nav-sections">
          {NAV_GROUPS.map((group) => {
            const routes = ROUTES.filter((r) => r.group === group && (!r.requires || features[/** @type {'admin'} */ (r.requires)]))
            const id = `nav-${group.toLowerCase().replace(' ', '-')}`
            return routes.length > 0 && (
              <Fragment key={group}>
                <p className="nav-heading" id={id}>{group}</p>
                <ul className="nav" aria-labelledby={id}>{routes.map(item)}</ul>
              </Fragment>
            )
          })}
        </div>
        <ul className="nav">{ROUTES.filter((r) => r.path === RG_PATH).map(item)}</ul>
      </nav>
      <label className="sidebar-odds">
        Odds format
        <select value={oddsFormat} onChange={(e) => setOddsFormat(e.target.value)}>
          <option value="decimal">Decimal (2.50)</option>
          <option value="fractional">Fractional (6/4)</option>
          <option value="american">American (+150)</option>
        </select>
      </label>
      <label className="sidebar-odds">
        Theme
        <select value={theme} onChange={(e) => setThemeChoice(e.target.value)}>
          {THEME_CHOICES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <label className="sidebar-odds">
        Data use
        <select value={dataUse} onChange={(e) => setDataChoice(e.target.value)} aria-describedby={lessData ? 'less-data' : undefined}>
          {DATA_CHOICES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      {lessData && <p id="less-data" className="sidebar-note">Using less data: plain fonts, and new results only when you refresh.</p>}
      {install && <InstallApp />}
      <p className="sidebar-foot">18+ · Predictions are opinions, not guarantees. <RgLink go={(p) => { go(p); onClose() }}>Get support</RgLink></p>
    </aside>
  )
}

export default function App() {
  const router = useRouter()
  const { path, params, navigate, setParams } = router
  const date = params.get('date') || undefined
  const data = useAppData(date, { settledFirst: path === '/results' })
  // The slate day as state: at midnight an open tab reloads, so the new day's slate (or the
  // stale-slate notice, until it is published) replaces yesterday's shown as "Today".
  const today = useSlateToday()
  const dayLoaded = useRef(today)
  const { refresh } = data
  useEffect(() => {
    if (today === dayLoaded.current) return
    dayLoaded.current = today
    refresh()
  }, [today, refresh])
  // Using less data, only a page that shows a saved copy or nothing refreshes by itself, when the connection is back.
  const lessData = useLessData()
  const still = lessData && data.slate.status === 'ready' && data.slate.origin !== 'saved'
  useAutoRefresh(refresh, { off: still })
  const [menuOpen, setMenuOpen] = useState(false)
  // Optional sections appear only when the server says they are backed by real data.
  // `assistant` is undefined until /api/assistant answers (the overview keeps the assistant's
  // quick action's room meanwhile, so its arrival does not move the page), then the status or null.
  const [features, setFeatures] = useState(/** @type {Features} */ ({ assistant: undefined }))
  useEffect(() => {
    const ctrl = new AbortController()
    assistantStatus({ signal: ctrl.signal }).then((/** @type {AssistantStatus} */ ai) => {
      if (!ctrl.signal.aborted) setFeatures({ assistant: ai.configured ? ai : null })
    })
    return () => ctrl.abort()
  }, [])
  // The free allowance used up (the status says until when): cleared at that time.
  const quotaUntil = features.assistant?.quotaUntil
  useEffect(() => {
    if (!quotaUntil) return undefined
    const t = setTimeout(() => setFeatures((f) => ({ assistant: f.assistant ? { ...f.assistant, quotaUntil: undefined } : null })), Math.min(2 ** 31 - 1, Math.max(0, Date.parse(quotaUntil) - Date.now())))
    return () => clearTimeout(t)
  }, [quotaUntil])
  const [assistantOpen, setAssistantOpen] = useState(false)
  // Each opening asks again whether the free allowance is used up: a tab loaded earlier in the
  // day would otherwise invite a question the server will refuse.
  useEffect(() => {
    if (!assistantOpen) return undefined
    const ctrl = new AbortController()
    assistantStatus({ signal: ctrl.signal }).then((/** @type {AssistantStatus} */ ai) => {
      if (ctrl.signal.aborted || !ai.configured) return
      setFeatures((f) => (f.assistant ? { assistant: { ...f.assistant, quotaUntil: ai.quotaUntil } } : f))
    })
    return () => ctrl.abort()
  }, [assistantOpen])
  const [paletteOpen, setPaletteOpen] = useState(false)
  usePaletteShortcut(setPaletteOpen)
  // Mounted from its first opening on, so closing it keeps its code and focus handling.
  const [paletteUsed, setPaletteUsed] = useState(false)
  if (paletteOpen && !paletteUsed) setPaletteUsed(true)
  // Fetch its code once the browser is idle, so the first Ctrl/⌘ K opens it at once.
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((fn) => setTimeout(fn, 2000))
    const cancel = window.cancelIdleCallback ?? clearTimeout
    const id = idle(() => { CommandPalette.preload().catch(() => {}) })
    return () => cancel(id)
  }, [])
  // Mounted from the first open on and kept, so a conversation survives closing the panel.
  const [assistantUsed, setAssistantUsed] = useState(false)
  if (assistantOpen && !assistantUsed) setAssistantUsed(true)
  // Fetch the assistant's code once the browser is idle, so opening it does not wait.
  useEffect(() => {
    if (!features.assistant) return undefined
    const idle = window.requestIdleCallback ?? ((fn) => setTimeout(fn, 2000))
    const cancel = window.cancelIdleCallback ?? clearTimeout
    const id = idle(() => { loadAssistant().catch(() => {}) })
    return () => cancel(id)
  }, [features.assistant])
  const [focus, setFocus] = useState(/** @type {import('./lib/assistantFocus.js').FocusMatch | null} */ (null))
  const focusMatch = useCallback((/** @type {import('./lib/assistantFocus.js').FocusMatch} */ m) => setFocus({ id: m.id, home: m.home, away: m.away }), [])
  const authApi = useAuthState()
  // A page that does not refresh still learns of a break started on another device (iteration 198).
  useAutoRefresh(authApi.recheck, { off: !still })
  const slipApi = useSlipState({ user: authApi.user, unreachable: authApi.unreachable })
  const age = useContext(AgeContext)
  // Pages behind a role are listed only for it (features.admin, like features.assistant).
  const allowed = useMemo(() => ({ ...features, admin: authApi.user?.role === 'admin' }), [features, authApi.user?.role])
  const { theme, toggle: toggleTheme } = useTheme()

  // Self-exclusion (Phase 4): while the account's break runs, every page but the support page
  // shows the break screen (the API refuses the account those routes anyway).
  // The API sends excludedUntil only while the break runs (server/auth.mjs publicUser); a tab
  // left open past the end shows the screen until the next reload.
  // Signed out, a break this browser carries (authApi.breakUntil) applies the same way.
  const breakUntil = authApi.user?.excludedUntil ?? authApi.breakUntil ?? null
  // Terms not accepted yet (iteration 136) hold the account's pages in the same way, after a break.
  const held = Boolean(breakUntil || authApi.user?.termsDue)

  // None while held: a tab open when the break began still has its matches (iterations 146 and 190).
  const slate = held ? null : data.slate.data
  const matches = useMemo(() => enrichSlate(slate, { todayISO: today, now: new Date() }), [slate, today])
  const sourcesMap = useMemo(() => /** @type {import('./components/predictions.jsx').SlateCtx['sources']} */ (slate?.sources || {}), [slate])
  const trackRecord = useMemo(() => {
    const p = data.stats?.predictions?.bySource
    return p && Object.keys(p).length ? p : data.stats?.bySource || {}
  }, [data.stats])
  const trackRecordByMarket = useMemo(() => data.stats?.predictions?.bySourceMarket ?? {}, [data.stats])
  const dependence = data.stats?.dependence ?? null
  const consensusModel = data.stats?.consensusModel ?? null
  // While the statistics load (2 s on a cold API), a tip's track record is "loading", not "No sample".
  const statsLoading = data.metaStatus === 'loading'
  const ctx = useMemo(() => ({ sources: sourcesMap, trackRecord, trackRecordByMarket, statsLoading, dependence, consensusModel, generatedAt: slate?.generatedAt, slateDate: slate?.slateDate }), [sourcesMap, trackRecord, trackRecordByMarket, statsLoading, dependence, consensusModel, slate?.generatedAt, slate?.slateDate])

  // Dates for the navigator: the retained index, or just this slate if no index.
  const dates = useMemo(() => {
    if (data.dates.length) return data.dates
    return slate ? [{ date: slate.slateDate, total: slate.totals?.matches ?? 0, settled: 0, won: 0, lost: 0 }] : []
  }, [data.dates, slate])
  const currentDate = date || slate?.slateDate

  const filters = filtersFromParams(params)
  const setFilters = useCallback((/** @type {Record<string, string | null>} */ patch) => setParams(patch, FILTER_DEFAULTS), [setParams])
  // Today's date (the newest retained one) is the default view and leaves the URL clean.
  const isNewest = useCallback((/** @type {string | null | undefined} */ d) => d === data.dates[0]?.date || d === today, [data.dates, today])
  // On Results no date means the latest day with results, so today is written out there.
  const setDate = useCallback((/** @type {string | null | undefined} */ d) => setParams({ date: isNewest(d) && path !== '/results' ? null : d }), [setParams, isNewest, path])
  const go = useCallback((/** @type {string} */ p, /** @type {Record<string, string | null | undefined>} */ extra = {}) => {
    const keep = Object.fromEntries(CARRY.map((k) => [k, isNewest(params.get(k)) ? null : params.get(k)]))
    navigate(p, { ...keep, ...extra })
  }, [navigate, params, isNewest])

  // A draft page does not exist for anyone but an administrator.
  const route = ALL_ROUTES.find((r) => r.path === path && (!r.draft || allowed.admin))
  // The router hands every page the same props bag; each page reads the ones it needs.
  // Undefined when no route matches: it is rendered only after the `!route` branch below.
  const Page = /** @type {import('react').ComponentType<Record<string, unknown>> & { preload?: () => Promise<unknown> }} */ (/** @type {unknown} */ (route?.Page))
  // Each page has its own title (WCAG 2.4.2): every page was titled "BetPredict — Sports
  // Prediction Intelligence" (2026-12-14), so tabs, history and screen readers could not tell
  // them apart. The age gate keeps the site's own title.
  const gated = Boolean(age && !age.confirmed && !route?.standalone)
  useEffect(() => { document.title = pageTitle(gated ? null : route?.label ?? 'Not found') }, [route, gated])
  // After moving to another page, focus its heading (2026-12-14: focus stayed on the sidebar
  // link and nothing announced the new page). Not on the first load, nor when only the date or
  // a filter changes. A frame later, so a closing menu's focus return cannot take it back.
  const headingRef = useRef(/** @type {HTMLHeadingElement | null} */ (null))
  const shownPath = useRef(path)
  useEffect(() => {
    if (shownPath.current === path) return undefined
    shownPath.current = path
    const id = requestAnimationFrame(() => {
      // A dialog opened meanwhile (the command palette, sign-in) keeps its focus.
      if (document.activeElement?.closest('[role="dialog"], [aria-modal="true"]')) return
      headingRef.current?.focus()
    })
    return () => cancelAnimationFrame(id)
  }, [path])
  // A lazy page starts downloading now, alongside the slate, not once the slate is in.
  useEffect(() => { Page?.preload?.().catch(() => {}) }, [Page])

  const commands = useMemo(() => [
    ...ALL_ROUTES.filter((r) => (!held || r.standalone) && (!r.requires || allowed[/** @type {'admin'} */ (r.requires)])).map((r) => ({
      id: `page:${r.path}`, group: 'Pages', label: r.label, Icon: r.Icon, keywords: `${r.path.slice(1)} ${r.description}${r.path === RG_PATH ? ' help problem stop addiction self-exclusion take a break' : ''}`, first: r.path === RG_PATH, hint: r.path === path ? 'Current page' : null, run: () => go(r.path),
    })),
    { id: 'act:theme', group: 'Actions', label: theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme', Icon: Palette, keywords: 'theme dark light mode', run: toggleTheme },
    ...(held ? [] : [{ id: 'act:refresh', group: 'Actions', label: 'Refresh data', Icon: RotateCw, keywords: 'reload update', run: data.refresh }]),
    ...(features.assistant && !held ? [{ id: 'act:assistant', group: 'Actions', label: 'Ask the assistant', Icon: Bot, keywords: 'ai chat question', run: () => setAssistantOpen(true) }] : []),
  ], [features, allowed, held, path, theme, toggleTheme, data.refresh, go])
  const openTeam = useCallback((/** @type {string} */ team) => go('/predictions', { q: team }), [go])

  // Arrived on the support page without confirming age, then navigated on: gate again.
  if (age && !age.confirmed && !route?.standalone) return <AgeGate onConfirm={age.confirm} />

  let body
  if (held && !route?.standalone) {
    body = <HoldScreen until={breakUntil} user={authApi.user} go={go} onSignOut={authApi.signOut} onAccepted={authApi.setUser} />
  } else if (!route) {
    body = <EmptyState title="This page doesn't exist" action={<button type="button" className="btn" onClick={() => go('/')}>Go to overview</button>} />
  } else if (route.requires === 'admin' && allowed.admin && authApi.user?.adminMfaRequired) {
    // ADMIN_REQUIRE_MFA on (off for now, owner 2026-12-12): the API refuses this admin until two-step sign-in is on.
    body = <HoldScreen twoStep go={go} onSignOut={authApi.signOut} onAccepted={authApi.setUser} />
  } else if (route.requires === 'admin' && !allowed.admin) {
    body = authApi.status === 'loading'
      ? <LoadingSkeleton rows={4} label="Checking your account" />
      : <EmptyState title="Administrators only">{authApi.user ? 'Your account does not have access to this page.' : 'Sign in with an administrator account to open this page.'}</EmptyState>
  } else if (route.standalone || route.noSlate) {
    // Pages that need no slate (support information) render even while data loads or fails.
    body = <Page go={go} params={params} path={path} />
  } else if (data.slate.status === 'error' && !slate && date && isMissingSlate(/** @type {import('./components/MissingSlate.jsx').LoadError} */ (data.slate.error))) {
    body = <MissingSlate date={date} error={/** @type {import('./components/MissingSlate.jsx').LoadError} */ (data.slate.error)} dates={data.metaStatus === 'loading' ? null : data.dates} upcoming={data.upcoming} onToday={() => setParams({ date: null })} />
  } else if (route.slateOptional && data.slate.status === 'error' && !slate) {
    // Service status is how one sees what is down, and the Bet tracker's bets are in this browser:
    // both render when the slate cannot load (live 2026-12-15: with the API down, each showed only
    // "Data could not be loaded").
    body = <Page slate={null} go={go} health={data.health} slateOrigin={data.slate.origin} origins={data.origins} retainedDates={data.dates} stats={data.stats} onRefresh={data.refresh} />
  } else if (data.slate.status === 'error' && !slate) {
    body = <ErrorState error={/** @type {{ details?: unknown[] } | null} */ (data.slate.error)} onRetry={data.refresh} />
  } else if (!slate && route.slateLater) {
    // Iteration 78: a page that draws its own parts while the slate loads (the Builder: the slip
    // needs no slate, only its picker does), so its largest paint does not wait for the slate.
    body = <Page slate={null} go={go} retainedDates={data.dates} dates={data.dates} date={date ?? data.autoDay} stats={data.stats} origins={data.origins} upcoming={data.upcoming} today={today} setDate={setDate}
      onAsk={features.assistant === undefined ? undefined : features.assistant ? () => setAssistantOpen(true) : null} />
  } else if (!slate) {
    body = <LoadingSkeleton rows={8} label="Loading predictions" />
  } else {
    body = (
      <Page
        matches={visibleMatches(matches, { slateDate: slate.slateDate, today, path })}
        allMatches={matches}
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
        upcoming={data.upcoming}
        aheadSlates={data.aheadSlates}
        days={daysAhead()}
        today={today}
        onRefresh={data.refresh}
        onAsk={features.assistant === undefined ? undefined : features.assistant ? () => setAssistantOpen(true) : null}
      />
    )
  }

  return (
    <AuthContext.Provider value={authApi}>
    <SlateContext.Provider value={ctx}>
    <SlipContext.Provider value={slipApi}>
    <AssistantFocusContext.Provider value={features.assistant ? focusMatch : null}>
      <a href="#main" className="skip-link">Skip to content</a>
      <div className={`shell ${assistantOpen ? 'has-assistant' : ''}`}>
        <Sidebar path={path} go={go} open={menuOpen} onClose={() => setMenuOpen(false)} features={allowed} install={!held} />
        {menuOpen && <div className="scrim" onClick={() => setMenuOpen(false)} aria-hidden="true" />}
        <div className="workspace">
          <header className="topbar">
            <IconButton icon={Menu} label="Open menu" className="menu-btn" onClick={() => setMenuOpen(true)} />
            <div className="topbar-title">
              <h1 ref={headingRef} tabIndex={-1}>{route?.label ?? 'Not found'}</h1>
              {(slate || route?.description) && (
                <p className="topbar-sub">
                  {slate && fmtDateLong(slate.slateDate)}
                  {route?.description && <span className="topbar-desc">{slate ? ' · ' : ''}{route.description}</span>}
                </p>
              )}
            </div>
            <div className="topbar-status">
              {data.slate.status === 'loading' && slate && <span className="muted">Loading…</span>}
              {data.slate.origin && !held && (
                <span className={`origin origin--${data.slate.origin}`} title={data.slate.origin === 'live' ? 'Live data' : data.slate.origin === 'saved' ? 'Saved on this device; you are offline' : 'A saved copy; live data cannot be reached'}>
                  <span className="origin-dot" aria-hidden="true" />
                  <span className="origin-label">{data.slate.origin === 'live' ? 'Live' : data.slate.origin === 'saved' ? 'Offline' : 'Snapshot'}</span>
                </span>
              )}
              {slate && <span className="muted updated">Updated {fmtAgo(slate.generatedAt)}</span>}
              <button type="button" className="palette-trigger" onClick={() => setPaletteOpen(true)} aria-keyshortcuts="Control+K Meta+K">
                <Search {...ICON} />
                <span className="sr-only">Search pages, actions and teams</span>
                <span className="palette-trigger-text" aria-hidden="true">Search</span> <kbd aria-hidden="true">Ctrl K</kbd>
              </button>
              {!held && <IconButton icon={RefreshCw} label="Refresh data" onClick={data.refresh} className="topbar-optional" />}
              <IconButton icon={theme === 'dark' ? Sun : Moon} label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} onClick={toggleTheme} className="topbar-optional" />
              {!held && <a
                href="/builder"
                className={`slip-link ${path === '/builder' ? 'is-active' : ''}`}
                onClick={(e) => { e.preventDefault(); go('/builder') }}
                aria-label={`Accumulator builder, ${slipApi.slip.legs.length} selection${slipApi.slip.legs.length === 1 ? '' : 's'}`}
              >
                <Calculator {...ICON} /> <span className="num">{slipApi.slip.legs.length}</span>
              </a>}
              <AccountMenu />
              {features.assistant === undefined && !held && <span className="icon-btn is-placeholder" aria-hidden="true" />}
              {features.assistant && !held && (
                <IconButton icon={Sparkles} label={assistantOpen ? 'Close assistant' : 'Ask the assistant'} active={assistantOpen} aria-expanded={assistantOpen} onClick={() => setAssistantOpen((o) => !o)} />
              )}
            </div>
          </header>
          {slate && <Notices slate={slate} today={today} aheadSlates={data.aheadSlates} go={go} path={path} quiet={route?.standalone} />}
          <main id="main" className="content" tabIndex={-1}>
            {/* Results opens on an earlier day on purpose; a saved copy still says so. */}
            {!date && slate && !(data.autoDay && data.slate.origin === 'live') && <StaleSlateNotice slateDate={slate.slateDate} today={today} origin={data.slate.origin} savedAt={data.slate.savedAt} onRefresh={data.refresh} />}
            <ErrorBoundary key={path} onHome={() => go('/')}>
              <Suspense fallback={<LoadingSkeleton rows={8} label="Loading the page" />}>{body}</Suspense>
            </ErrorBoundary>
          </main>
          {paletteUsed && (
            <Suspense fallback={null}>
              <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} matches={matches} onTeam={openTeam} held={held} breakUntil={breakUntil} />
            </Suspense>
          )}
          <footer className="footer">
            <p>
              Gambling involves financial risk. Predictions are aggregated opinions, not guarantees, and past accuracy does not predict future
              results. Bookmaker probabilities are market prices, not expert views; model picks come from a transparent algorithm. 18+.{' '}
              <RgLink go={go}>Responsible gambling and free support</RgLink>.
              {FOOT_LINKS.map((r) => <span key={r.path}> <a href={r.path} onClick={(e) => { e.preventDefault(); go(r.path) }}>{r.label}</a>.</span>)}
            </p>
          </footer>
        </div>
        {features.assistant && assistantUsed && !held && (
          <Suspense fallback={null}>
          <AssistantPanel
            open={assistantOpen}
            onClose={() => setAssistantOpen(false)}
            date={currentDate}
            focus={focus}
            onClearFocus={() => setFocus(null)}
            quotaUntil={features.assistant.quotaUntil ?? null}
            onOpenBuilder={() => go('/builder')}
            matches={matches}
            onOpenMatch={(m) => go('/predictions', { sport: m.sportKey, match: m.id })}
          />
          </Suspense>
        )}
      </div>
    </AssistantFocusContext.Provider>
    </SlipContext.Provider>
    </SlateContext.Provider>
    </AuthContext.Provider>
  )
}
