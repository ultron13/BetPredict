import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, waitFor, fireEvent, act } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import App from '../../src/App.jsx'
import { computeStats, summariseSlate } from '../../scripts/lib/stats.mjs'
import { slate, match, tip } from '../fixtures.mjs'

// ---------- data ----------
const settledWon = match({
  id: 'won', home: 'Bolton', away: 'Wigan', kickoff: '12:00',
  tips: [tip('sm', 'Match Result', 'Bolton to win'), tip('model', 'Match Result', 'Wigan to win', { odds: 2.1, oddsKind: 'model-fair', confidence: 3 })],
  result: { status: 'won', score: '2-0', tip: { source: 'sm', market: 'Match Result', pick: 'Bolton to win' }, tipResults: ['won', 'lost'], settledAt: '2026-12-04T22:00:00Z' },
})
const split = match({ id: 'split', home: 'Leeds', away: 'Hull', kickoff: '13:00', tips: [tip('sm', 'Match Result', 'Leeds to win'), tip('sk', 'Match Result', 'Hull to win'), tip('model', 'Match Result', 'Leeds to win')] })
const latest = slate('2026-12-04', [
  { key: 'football', name: 'Football', count: 3, matches: [match(), settledWon, split] },
  { key: 'basketball', name: 'Basketball', count: 1, matches: [match({ id: 'nba', home: 'Celtics', away: 'Knicks', probsSource: 'market', tips: [tip('oddsapi', 'Moneyline', 'Celtics to win', { odds: 1.5, oddsKind: 'bookmaker' })] })] },
], {
  ingest: {
    finishedAt: '2026-12-04T06:01:00Z',
    providers: {
      bettingexpert: { status: 'ok', count: 4, at: '2026-12-04T06:00:30Z' },
      sm: { status: 'error', count: 0, error: 'HTTP 503', at: '2026-12-04T06:00:10Z' },
      oddsapi: { status: 'skipped', count: 0, error: 'THE_ODDS_API_KEY not configured' },
      curated: { status: 'inactive', note: 'Curated tips apply to 2026-06-09 only' },
    },
  },
})
const older = slate('2026-12-03', [{ key: 'football', name: 'Football', count: 1, matches: [match({ id: 'old', home: 'Derby', away: 'Stoke', result: { status: 'lost', score: '0-1', tip: { source: 'model', market: 'Match Result', pick: 'Derby to win' }, settledAt: '2026-12-03T22:00:00Z' } })] }])
const SLATES = { '2026-12-04': latest, '2026-12-03': older }

const json = (body, status = 200) => ({ ok: status < 400, status, headers: { get: (/** @type {string} */ h) => (/type/i.test(h) ? 'application/json' : null) }, json: async () => body })
const html = () => ({ ok: true, status: 200, headers: { get: () => 'text/html' }, json: async () => { throw new Error('html') } })

function mockServer(mode = 'live', { stats = true } = {}) {
  const fn = vi.fn(async (url) => {
    const u = new URL(url, 'http://localhost')
    if (mode === 'down') throw new Error('offline')
    if (u.pathname.startsWith('/api/')) {
      if (mode !== 'live') return html()
      if (u.pathname === '/api/health') return json({ status: 'ok', redis: true })
      if (u.pathname === '/api/dates') return json(Object.values(SLATES).map((s) => summariseSlate(s)))
      if (u.pathname === '/api/stats') return stats ? json(computeStats(Object.values(SLATES), new Date('2026-12-04T23:00:00Z'), { days: Number(u.searchParams.get('days')) || 31 })) : json({ error: 'x' }, 500)
      if (u.pathname === '/api/slate') {
        const d = u.searchParams.get('date') || '2026-12-04'
        return SLATES[d] ? json(SLATES[d]) : json({ error: 'not_found' }, 404)
      }
    }
    if (u.pathname === '/data/predictions.json') return json(latest)
    if (u.pathname === '/data/history/2026-12-03.json') return json(older)
    return json({ error: 'missing' }, 404)
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

function renderAt(path) {
  window.history.replaceState(null, '', path)
  return render(<App />)
}
const nav = () => screen.getByRole('complementary', { name: 'Main navigation' })
const count = () => document.querySelector('.result-count')?.textContent ?? ''
const waitCount = (text) => waitFor(() => expect(count()).toContain(text))

beforeEach(() => { window.scrollTo = vi.fn(); Element.prototype.scrollIntoView = vi.fn() })
afterEach(() => vi.unstubAllGlobals())

describe('App — live API', () => {
  it("iteration 78: the Builder draws its slip while the slate loads; only the picker waits", async () => {
    const fn = mockServer()
    /** @type {(v?: unknown) => void} */
    let release = () => {}
    const held = new Promise((r) => { release = r })
    const live = fn.getMockImplementation()
    fn.mockImplementation(async (url) => {
      if (new URL(url, 'http://localhost').pathname === '/api/slate') await held
      return /** @type {NonNullable<typeof live>} */ (live)(url)
    })
    renderAt('/builder')
    expect(await screen.findByRole('heading', { level: 2, name: 'Your accumulator' })).toBeInTheDocument()
    expect(screen.getByText(/Combined odds multiply the selections' prices/)).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Loading the matches to pick from' })).toBeInTheDocument()
    expect(screen.queryByRole('status', { name: 'Loading predictions' })).toBeNull()
    release()
    await waitFor(() => expect(screen.queryByRole('status', { name: 'Loading the matches to pick from' })).toBeNull())
    expect(screen.getByRole('heading', { level: 2, name: 'Add selections' })).toBeInTheDocument()
  })

  it('loads the overview from the API with real figures and provider status', async () => {
    mockServer()
    renderAt('/')
    expect(screen.getByRole('status', { name: 'Loading predictions' })).toBeInTheDocument()
    expect(await screen.findByText(/^Hit rate, \d+ days?$/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument()
    expect(screen.getByText('Live')).toBeInTheDocument()
    const figs = screen.getAllByRole('definition')
    expect(figs.some((d) => d.textContent === '4')).toBe(true) // matches
    const hit = screen.getByText(/^Hit rate, \d+ days?$/).closest('.figure')
    await waitFor(() => expect(hit).toHaveTextContent('1 of 2')) // a small sample leads with the count (iteration 90)
    expect(hit).toHaveTextContent('50% of graded headline picks')
    expect(hit).not.toHaveClass('figure--lead')
    const sync = screen.getByRole('heading', { name: 'Recently updated sources' }).closest('section')
    // Newest first (bettingexpert 06:00:30, SportsMole 06:00:10); a provider with no run says so.
    const names = within(sync).getAllByRole('listitem').map((li) => li.querySelector('.sync-name').textContent)
    expect(names.slice(0, 2)).toEqual(['bettingexpert', 'SportsMole'])
    expect(within(sync).getAllByRole('listitem')[0].querySelector('time')).toHaveAttribute('dateTime', '2026-12-04T06:00:30Z')
    expect(within(sync).getAllByText('not run').length).toBeGreaterThan(0)
    expect(within(sync).getByText('Failed')).toBeInTheDocument()
    expect(within(sync).getByText('Not configured')).toBeInTheDocument()
    expect(within(sync).getAllByText('Not reported').length).toBeGreaterThan(0)
    expect(screen.getByText(/Experts split 1–1/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Recently settled' }).closest('section')).toHaveTextContent('Bolton v Wigan')
  })

  it('overview panel actions open their sections', async () => {
    mockServer()
    renderAt('/')
    await screen.findByText(/^Hit rate, \d+ days?$/)
    for (const [name, path] of [['Performance', '/analytics'], ['Details', '/sources'], ['Compare all', '/insights']]) {
      await userEvent.click(screen.getByRole('button', { name: new RegExp(name) }))
      expect(window.location.pathname).toBe(path)
      await userEvent.click(within(nav()).getByRole('link', { name: 'Overview' }))
    }
  })

  it('command palette: jumps to a page, switches theme, and searches a team on the slate', async () => {
    mockServer()
    renderAt('/')
    await screen.findByText(/^Hit rate, \d+ days?$/)
    await userEvent.click(screen.getByRole('button', { name: /Search pages, actions and teams/ }))
    await screen.findByRole('dialog') // the palette's code loads on first use
    await userEvent.keyboard('tracker{Enter}')
    expect(window.location.pathname).toBe('/tracker')
    expect(screen.getByRole('heading', { level: 1, name: 'Bet tracker' })).toBeInTheDocument()
    expect(screen.getByText(/Your placed bets and BetPredict's accumulators, graded/)).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const before = document.documentElement.dataset.theme
    await userEvent.keyboard('theme{Enter}')
    expect(document.documentElement.dataset.theme).not.toBe(before)

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    await userEvent.keyboard('wiga')
    expect(screen.getByRole('option', { name: /Wigan/ })).toHaveTextContent('Bolton v Wigan')
    await userEvent.keyboard('{Enter}')
    expect(window.location.pathname).toBe('/predictions')
    expect(new URLSearchParams(window.location.search).get('q')).toBe('Wigan')
    await waitCount('1 of')
  })

  it('overview empty states for a slate with no expert or settled matches', async () => {
    const plain = slate('2026-12-04')
    vi.stubGlobal('fetch', vi.fn(async (u) => (String(u).startsWith('/api/slate') ? json(plain) : html())))
    renderAt('/')
    expect(await screen.findByText('No expert verdicts on this day')).toBeInTheDocument()
    expect(screen.getByText('No results on this day yet')).toBeInTheDocument()
    // No statistics API here (a static host): the panels say they could not be loaded, not that nothing settled.
    expect(await screen.findAllByText('Statistics could not be loaded.')).toHaveLength(2)
  })

  it('navigates every section from the sidebar, keeping the date', async () => {
    mockServer()
    renderAt('/?date=2026-12-03')
    await screen.findByText(/^Hit rate, \d+ days?$/)
    expect(screen.getByRole('heading', { level: 1 })).not.toHaveFocus() // not on the first load
    for (const [label, path] of [['Predictions', '/predictions'], ['Sports', '/sports'], ['Expert insights', '/insights'], ['Results & history', '/results'], ['Performance', '/analytics'], ['Data sources', '/sources'], ['Overview', '/']]) {
      await userEvent.click(within(nav()).getByRole('link', { name: label }))
      expect(window.location.pathname).toBe(path)
      expect(window.location.search).toBe('?date=2026-12-03')
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(label)
      expect(document.title).toBe(`${label} · BetPredict`) // WCAG 2.4.2: each page its own title
      await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()) // focus moves to the new page
    }
    expect(within(nav()).getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')
    window.history.back()
    await waitFor(() => expect(window.location.pathname).toBe('/sources'))
    // X-3: the menu is in sections, with Responsible gambling outside them.
    const links = (name) => within(within(nav()).getByRole('list', { name })).getAllByRole('link').map((a) => a.textContent.trim())
    expect(links('Today')).toEqual(['Overview', 'Predictions', 'Accumulators', 'Expert insights'])
    expect(links('Your bets')).toEqual(['Accumulator builder', 'Bet tracker'])
    expect(links('Track record')).toEqual(['Results & history', 'Performance', 'Sports', 'Your own calls', 'How we grade', 'What the numbers mean', 'Data sources'])
    expect(within(nav()).queryByText('Administration')).toBeNull()
    expect(within(nav()).getByRole('link', { name: 'Responsible gambling' })).toBeInTheDocument()
    // H-1: the status page is linked from the footer, not the menu.
    expect(within(nav()).queryByRole('link', { name: /health|status/i })).toBeNull()
    await userEvent.click(within(screen.getByRole('contentinfo')).getByRole('link', { name: 'Service status' }))
    expect(window.location.pathname).toBe('/health')
  })

  it('filters predictions through the URL and shows clear empty states', async () => {
    mockServer()
    renderAt('/predictions')
    await waitCount('Showing 4 of 4 matches')
    await userEvent.click(screen.getByRole('tab', { name: /Basketball/ }))
    expect(window.location.search).toBe('?sport=basketball')
    await waitCount('Showing 1 of 1 matches')
    await userEvent.click(screen.getByRole('tab', { name: /All sports/ }))
    expect(window.location.search).toBe('')
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } })
    expect(await screen.findByText('No team matches “zzz”')).toBeInTheDocument()
    expect(window.location.search).toBe('?q=zzz')
    await userEvent.click(screen.getByRole('button', { name: /Reset filters/ }))
    await waitCount('Showing 4 of 4')
    fireEvent.change(screen.getByRole('combobox', { name: 'Match status' }), { target: { value: 'upcoming' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Match status' }), { target: { value: 'all' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Source agreement' }), { target: { value: 'disagree' } })
    await waitCount('Showing 2 of 4')
    expect(window.location.search).toBe('?agreement=disagree')
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'leeds' } })
    await waitCount('Showing 1 of 4')
    await userEvent.click(screen.getByRole('button', { name: /: show all 3 predictions/ }))
    expect(screen.getByRole('table', { name: /All predictions for Leeds vs Hull/ })).toBeInTheDocument()
  })

  it('restores a bookmarked filtered view', async () => {
    mockServer()
    renderAt('/predictions?sport=football&status=won')
    await waitCount('Showing 1 of 3 matches')
    expect(screen.getByRole('combobox', { name: 'Match status' })).toHaveValue('won')
  })

  it('moves through history days, caching slates already loaded', async () => {
    const fetchFn = mockServer()
    renderAt('/predictions')
    await waitCount('Showing 4')
    await userEvent.click(await screen.findByRole('button', { name: 'Previous day' }))
    await waitCount('Showing 1 of 1')
    expect(window.location.search).toBe('?date=2026-12-03')
    await userEvent.click(screen.getByRole('button', { name: 'Next day' }))
    await waitCount('Showing 4')
    expect(window.location.search).toBe('')
    const slateCalls = () => fetchFn.mock.calls.filter(([u]) => String(u).startsWith('/api/slate')).length
    const before = slateCalls()
    await userEvent.click(screen.getByRole('button', { name: 'Previous day' }))
    await waitCount('Showing 1 of 1')
    expect(slateCalls()).toBe(before) // served from cache
  })

  it('refresh refetches everything', async () => {
    const fetchFn = mockServer()
    renderAt('/')
    await screen.findByText(/^Hit rate, \d+ days?$/)
    const n = fetchFn.mock.calls.length
    await userEvent.click(screen.getByRole('button', { name: 'Refresh data' }))
    await waitFor(() => expect(fetchFn.mock.calls.length).toBeGreaterThan(n + 3))
  })

  it('Sports table links into filtered predictions', async () => {
    mockServer()
    renderAt('/sports')
    const row = (await screen.findByRole('row', { name: /Football/ }))
    expect(row).toHaveTextContent('50%')
    expect(row).toHaveTextContent('1–0')
    await userEvent.click(screen.getByRole('button', { name: 'View Basketball predictions' }))
    expect(window.location.pathname).toBe('/predictions')
    expect(window.location.search).toBe('?sport=basketball')
  })

  it('Expert insights compares providers and isolates disagreements', async () => {
    mockServer()
    renderAt('/insights')
    // Leeds–Hull: experts split. Bolton–Wigan: one expert, but the model backs the other side.
    const toggle = await screen.findByRole('button', { name: /Disagreements \(2\)/ })
    expect(screen.getByRole('button', { name: /All \(2\)/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getAllByRole('article')[0]).toHaveTextContent('Bolton') // both disagree → kick-off order
    await userEvent.click(toggle)
    expect(window.location.search).toBe('?only=disagree')
    expect(screen.getAllByRole('article')).toHaveLength(2)
    await userEvent.click(screen.getByRole('button', { name: /All \(2\)/ }))
    expect(screen.getAllByRole('article')).toHaveLength(2)
  })

  it('Expert insights empty states', async () => {
    mockServer()
    renderAt('/insights?date=2026-12-03')
    expect(await screen.findByText('No expert verdicts on this day')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Disagreements/ }))
    expect(screen.getByText('No disagreements on this day')).toBeInTheDocument()
  })

  it('Results shows the daily chart, day figures and settled table', async () => {
    mockServer()
    renderAt('/results')
    expect(await screen.findByRole('img', { name: 'Won and lost matches per day' })).toBeInTheDocument()
    const table = screen.getByRole('row', { name: /Bolton v Wigan/ })
    expect(table).toHaveTextContent('2-0')
    expect(table).toHaveTextContent('SportsMole')
    await userEvent.click(screen.getByRole('button', { name: 'Previous day' }))
    expect(await screen.findByRole('row', { name: /Derby v Stoke/ })).toBeInTheDocument()
  })

  it('R-1: Results opens on the latest day with results; today stays one click away, and other pages keep today', async () => {
    const today = slate('2026-12-04')
    const days = { '2026-12-04': today, '2026-12-03': older }
    const asked = /** @type {string[]} */ ([])
    vi.stubGlobal('fetch', vi.fn(async (u) => {
      const url = new URL(u, 'http://localhost')
      if (url.pathname === '/api/dates') return json(Object.values(days).map((s) => summariseSlate(s)))
      if (url.pathname !== '/api/slate') return html()
      const d = url.searchParams.get('date')
      asked.push(d ?? 'latest')
      return json(d == null ? today : days[d])
    }))
    renderAt('/results')
    expect(await screen.findByRole('row', { name: /Derby v Stoke/ })).toBeInTheDocument()
    expect(screen.queryByText(/slate is not published yet/)).toBeNull() // an earlier day on purpose
    expect(asked).toContain('2026-12-03')
    await userEvent.click(screen.getByRole('button', { name: 'Next day' }))
    expect(await screen.findByText('No settled matches for this day')).toBeInTheDocument()
    expect(window.location.search).toBe('?date=2026-12-04')
    // Today's date is not carried along, and the settled day never leaks into another page.
    await userEvent.click(screen.getByRole('link', { name: 'Predictions' }))
    expect(window.location.search).toBe('')
    expect((await screen.findAllByText(/Arsenal/)).length).toBeGreaterThan(0)
    expect(screen.queryByText('Derby')).toBeNull()
  })

  it('Results empty state for a day with nothing settled', async () => {
    const empty = slate('2026-12-04')
    vi.stubGlobal('fetch', vi.fn(async (u) => (String(u).startsWith('/api/slate') ? json(empty) : String(u).startsWith('/api/dates') ? json([summariseSlate(empty)]) : html())))
    renderAt('/results')
    expect(await screen.findByText('No settled matches for this day')).toBeInTheDocument()
    expect(screen.getByText(/1 tipped match is still pending\./)).toBeInTheDocument()
  })

  it('FRESH: Results separates matches with no tip from pending ones', async () => {
    const day = slate('2026-12-04', [{ key: 'football', matches: [match(), match({ id: 'x', tips: [] }), match({ id: 'y', tips: [] })] }])
    vi.stubGlobal('fetch', vi.fn(async (u) => (String(u).startsWith('/api/slate') ? json(day) : String(u).startsWith('/api/dates') ? json([summariseSlate(day)]) : html())))
    renderAt('/results')
    expect(await screen.findByText(/1 tipped match is still pending; 2 have no tip to grade\./)).toBeInTheDocument()
    expect(screen.getByText('No final score yet; 2 more have no tip to grade')).toBeInTheDocument()
  })

  it('Results for a day with nothing tipped says so, not "0 tipped matches are still pending" (live Thu 17 Dec)', async () => {
    const day = slate('2026-12-04', [{ key: 'football', matches: [match({ id: 'x', tips: [] }), match({ id: 'y', tips: [] })] }])
    vi.stubGlobal('fetch', vi.fn(async (u) => (String(u).startsWith('/api/slate') ? json(day) : String(u).startsWith('/api/dates') ? json([summariseSlate(day)]) : html())))
    renderAt('/results')
    expect(await screen.findByText(/No match on this day has a tip to grade \(2 have none\)\./)).toBeInTheDocument()
    expect(screen.getByText('Nothing tipped; 2 matches have no tip to grade')).toBeInTheDocument()
  })

  it('Performance switches between match and prediction level', async () => {
    mockServer()
    renderAt('/analytics')
    expect(await screen.findByRole('heading', { name: 'By source' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '7-day rolling hit rate' })).toBeInTheDocument()
    expect(screen.getByText(/One graded headline pick per match/)).toBeInTheDocument()
    // Pending counts tipped matches only; the untipped are named apart (live 2026-12-13).
    const st = computeStats(Object.values(SLATES), new Date('2026-12-04T23:00:00Z'))
    const pendingTile = screen.getByText('Pending', { selector: 'dt' }).closest('.figure')
    expect(pendingTile.querySelector('dd')).toHaveTextContent(String(st.pending))
    expect(pendingTile).toHaveTextContent(`Tipped, no final score yet · of ${st.totalMatches} matches${st.untipped ? `, ${st.untipped} with no tip` : ''}`)
    await userEvent.click(screen.getByRole('button', { name: 'Individual predictions' }))
    expect(window.location.search).toBe('?level=prediction')
    expect(screen.getByText(/Every tip graded/)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '7-day rolling hit rate' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Match level' }))
    expect(window.location.search).toBe('')
  })

  it('Performance switches period: 7 and 14 days come from the API; 31 uses the loaded stats', async () => {
    const fetchSpy = mockServer()
    renderAt('/analytics')
    expect(await screen.findByText(/Window: last 31 days/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '7 days' }))
    expect(window.location.search).toBe('?days=7')
    expect(await screen.findByText(/Window: last 7 days/)).toBeInTheDocument()
    expect(fetchSpy.mock.calls.some(([u]) => String(u) === '/api/stats?days=7')).toBe(true)
    expect(screen.getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: '31 days' }))
    expect(window.location.search).toBe('')
    expect(screen.getByText(/Window: last 31 days/)).toBeInTheDocument()
  })

  it('Performance explains a short period when the API is unreachable for it', async () => {
    const full = computeStats(Object.values(SLATES))
    vi.stubGlobal('fetch', vi.fn(async (u) => {
      const s = String(u)
      if (s === '/api/stats') return json(full)
      if (s.startsWith('/api/stats?')) throw new Error('offline')
      return s.startsWith('/api/slate') ? json(latest) : html()
    }))
    renderAt('/analytics?days=14')
    expect(await screen.findByText('The 14-day view needs live data')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '31 days' }))
    expect(await screen.findByRole('heading', { name: 'By source' })).toBeInTheDocument()
  })

  it('Performance handles stats without per-prediction grades, and no stats at all', async () => {
    const legacyStats = { ...computeStats(Object.values(SLATES)) }
    delete legacyStats.predictions
    vi.stubGlobal('fetch', vi.fn(async (u) => (String(u) === '/api/stats' ? json(legacyStats) : String(u).startsWith('/api/slate') ? json(latest) : html())))
    const { unmount } = renderAt('/analytics?level=prediction')
    expect(await screen.findByText('No per-prediction grades yet')).toBeInTheDocument()
    unmount()
    mockServer('static')
    renderAt('/analytics')
    expect(await screen.findByText('The statistics could not be loaded')).toBeInTheDocument()
  })

  it('Data sources shows the integration report and serving mode', async () => {
    mockServer()
    renderAt('/sources')
    const sm = await screen.findByRole('row', { name: /SportsMole/ })
    expect(sm).toHaveTextContent('Failed')
    expect(sm).toHaveTextContent('HTTP 503')
    const oa = screen.getByRole('row', { name: /The Odds API/ })
    expect(oa).toHaveTextContent('Not configured')
    expect(within(oa).getAllByRole('cell').at(-1)).toHaveTextContent('—')
    expect(screen.getByRole('row', { name: /FootballWhispers/ })).toHaveTextContent('2026-06-09 only')
    expect(screen.getByText(/BetPredict, live/)).toBeInTheDocument()
    // football-data.org's terms (7.1) ask for a credit in the app.
    expect(within(screen.getByText(/include data provided by/)).getByRole('link', { name: 'football-data.org' })).toHaveAttribute('href', 'https://www.football-data.org')
  })

  it('Service status shows visitors the plain checks only', async () => {
    mockServer()
    renderAt('/health?date=2026-12-03') // a slate built more than a day before now
    expect(await screen.findByText('Working')).toBeInTheDocument()
    expect(screen.getByText(/^Updated .* ago, later than usual$/)).toBeInTheDocument()
    expect(screen.queryByText(/PING|Redis/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /Check again/ }))
  })

  it('opens and closes the mobile menu', async () => {
    mockServer()
    renderAt('/')
    await screen.findByText(/^Hit rate, \d+ days?$/)
    await userEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    expect(nav()).toHaveClass('is-open')
    await userEvent.click(screen.getByRole('button', { name: 'Close menu' }))
    expect(nav()).not.toHaveClass('is-open')
    await userEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    fireEvent.click(document.querySelector('.scrim'))
    expect(nav()).not.toHaveClass('is-open')
  })

  it('keeps keyboard focus in the open mobile menu and returns it on Escape', async () => {
    mockServer()
    renderAt('/')
    await screen.findByText(/^Hit rate, \d+ days?$/)
    const menuBtn = screen.getByRole('button', { name: 'Open menu' })
    await userEvent.click(menuBtn)
    const close = screen.getByRole('button', { name: 'Close menu' })
    expect(close).toHaveFocus() // first control in the drawer
    await userEvent.tab({ shift: true }) // wraps to the last control: the support link
    expect(nav().contains(document.activeElement)).toBe(true)
    expect(document.activeElement).toHaveTextContent('Get support')
    await userEvent.tab()
    expect(close).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(nav()).not.toHaveClass('is-open')
    expect(menuBtn).toHaveFocus()
  })

  it('shows a not-found page for unknown routes', async () => {
    mockServer()
    renderAt('/nope')
    expect(await screen.findByText("This page doesn't exist")).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Go to overview' }))
    expect(window.location.pathname).toBe('/')
  })
})

describe('App — degraded modes', () => {
  it('falls back to static snapshots and says so', async () => {
    mockServer('static')
    renderAt('/health')
    expect(await screen.findByText('Snapshot')).toBeInTheDocument()
    expect(screen.getByText('Cannot be reached. You are seeing the last saved copy.')).toBeInTheDocument()
    await userEvent.click(within(nav()).getByRole('link', { name: 'Data sources' }))
    expect(screen.getByText(/A saved copy \(live data cannot be reached\)/)).toBeInTheDocument()
  })

  it('loads a history day from its static file', async () => {
    mockServer('static')
    renderAt('/predictions?date=2026-12-03')
    await waitCount('Showing 1 of 1')
  })

  it('labels legacy slates without an integration report', async () => {
    const legacy = { ...latest }
    delete legacy.ingest
    vi.stubGlobal('fetch', vi.fn(async (u) => (String(u).startsWith('/api/slate') ? json(legacy) : html())))
    renderAt('/sources')
    expect(await screen.findByText(/No update status was kept for/)).toBeInTheDocument()
  })

  it('reports a problem when the API says its store is down', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u) => (String(u) === '/api/health' ? json({ status: 'degraded', redis: false }, 503) : String(u).startsWith('/data/predictions') ? json(latest) : html())))
    renderAt('/health')
    expect(await screen.findByText(/^Not working properly\./)).toBeInTheDocument()
  })

  it('shows an actionable error when no data source responds, and retries', async () => {
    mockServer('down')
    renderAt('/')
    expect(await screen.findByRole('alert')).toHaveTextContent('Data could not be loaded')
    // Written for visitors (live 2026-12-15 told them to check the API server and public/data).
    expect(screen.getByRole('alert')).toHaveTextContent("BetPredict's data service did not respond")
    expect(screen.getByRole('alert')).not.toHaveTextContent(/public\/data|API server is running/)
    mockServer()
    await userEvent.click(screen.getByRole('button', { name: /Try again/ }))
    expect(await screen.findByText(/^Hit rate, \d+ days?$/)).toBeInTheDocument()
  })
})

describe('Service status with the data down', () => {
  // Live 2026-12-15: with the API down, /health showed only "Data could not be loaded", though it is
  // the page that says what is down.
  it('still renders its checks and says the API is not reachable', async () => {
    mockServer('down')
    renderAt('/health')
    expect(await screen.findByText('Cannot be reached.')).toBeInTheDocument() // no snapshot loaded either: no "last saved copy"
    expect(screen.getByRole('heading', { level: 1, name: 'Service status' })).toBeInTheDocument()
    expect(screen.queryByText('Data could not be loaded')).toBeNull()
  })
  it('keeps the Bet tracker, whose bets are in this browser', async () => {
    const leg = { date: '2026-12-04', sport: 'football', matchId: 'a', home: 'Arsenal', away: 'Chelsea', market: 'Match Result', pick: 'Arsenal to win', odds: 2 }
    window.localStorage.setItem('betpredict.saved.v1', JSON.stringify([{ id: 'b1', name: 'Saturday treble', legs: [leg], stake: 10, currency: 'R', savedAt: '2026-12-04T08:00:00Z', placedAt: '2026-12-04T09:00:00Z' }]))
    try {
      mockServer('down')
      renderAt('/tracker')
      expect(await screen.findByText(/Saturday treble/)).toBeInTheDocument()
      expect(screen.queryByText('Data could not be loaded')).toBeNull()
    } finally {
      window.localStorage.removeItem('betpredict.saved.v1')
    }
  })
})

describe('responsible gambling (B3)', () => {
  it('UI-RG-02 the RG notice is on the dashboard, Predictions, Accumulators and the Builder; the footer links to support', async () => {
    mockServer()
    for (const path of ['/', '/predictions', '/accumulators', '/builder']) {
      const { unmount } = renderAt(path)
      const main = await screen.findByRole('main')
      await waitFor(() => expect(main).toHaveTextContent(/18\+/))
      expect(within(main).getAllByRole('link', { name: /Responsible gambling|Free, confidential help/i }).length).toBeGreaterThan(0)
      const foot = screen.getByRole('contentinfo')
      expect(within(foot).getByRole('link', { name: 'Responsible gambling and free support' })).toHaveAttribute('href', '/responsible-gambling')
      expect(document.body.textContent).not.toMatch(/guaranteed|risk[- ]free|safe bet|\bbankers?\b|sure win/i) // ACC-07
      unmount()
    }
  })
  it('the support page opens from the footer, needs no slate, and lists help', async () => {
    mockServer('down')
    renderAt('/predictions')
    await screen.findByRole('heading', { level: 1, name: 'Predictions' })
    await userEvent.click(within(screen.getByRole('contentinfo')).getByRole('link', { name: 'Responsible gambling and free support' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Responsible gambling' })).toBeInTheDocument()
    await screen.findByRole('link', { name: 'Gambling Therapy' }) // the page loads on demand (I-09)
    expect(window.location.pathname).toBe('/responsible-gambling')
    expect(screen.getByRole('link', { name: 'Gambling Therapy' })).toHaveAttribute('href', 'https://www.gamblingtherapy.org')
    // RG-1: each number is one tap to call.
    const calls = screen.getAllByRole('link', { name: /^Call / }).map((a) => [a.textContent?.trim(), a.getAttribute('href')])
    expect(calls).toEqual([
      ['Call 0800 006 008', 'tel:0800006008'], ['Call 0808 8020 133', 'tel:08088020133'],
      ['Call 1-800-GAMBLER', 'tel:18004262537'], ['Call 1800 858 858', 'tel:1800858858'],
    ])
    expect(screen.queryByRole('status', { name: 'Loading predictions' })).toBeNull() // shown even with no data
  })
})


describe('FRESH-06 freshness and settled results', () => {
  it('says when the newest slate is not today\'s, and not when a past date was picked', async () => {
    mockServer() // the newest slate is 2026-12-04; the test clock is later
    const { unmount } = renderAt('/')
    const notice = await screen.findByText(/Today's matches are not published yet/)
    expect(notice.closest('[role="status"]')).toHaveTextContent(/You are looking at .*4 December 2026/)
    const fn = vi.mocked(globalThis.fetch)
    const before = fn.mock.calls.length
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }))
    await waitFor(() => expect(fn.mock.calls.length).toBeGreaterThan(before))
    unmount()
    renderAt('/?date=2026-12-03')
    expect(await screen.findByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument()
    await screen.findByText(/^Hit rate, \d+ days?$/)
    expect(screen.queryByText(/Today's matches are not published yet/)).toBeNull()
  })

  it('an open tab moves on at midnight: it reloads and says the new slate is not out yet', async () => {
    // 23:59 in Johannesburg on 4 Dec, the newest slate's day: no notice yet.
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-04T21:59:00Z'))
    try {
      mockServer()
      renderAt('/')
      await screen.findByText(/^Hit rate, \d+ days?$/)
      expect(screen.queryByText(/Today's matches are not published yet/)).toBeNull()
      const fn = vi.mocked(globalThis.fetch)
      const before = fn.mock.calls.length
      // Live 2026-12-14: past midnight nothing changed until something re-rendered the page.
      await act(async () => { vi.advanceTimersByTime(2 * 60 * 1000) })
      expect(await screen.findByText(/Today's matches are not published yet/)).toBeInTheDocument()
      expect(screen.getByText(/You are looking at .*4 December 2026 \(yesterday\)/)).toBeInTheDocument()
      await waitFor(() => expect(fn.mock.calls.length).toBeGreaterThan(before))
    } finally {
      vi.useRealTimers()
    }
  })

  it('an open tab reloads its data every 15 minutes, so new results show without a reload', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-04T10:00:00Z'))
    try {
      mockServer()
      renderAt('/')
      await screen.findByText(/^Hit rate, \d+ days?$/)
      const fn = vi.mocked(globalThis.fetch)
      const before = fn.mock.calls.filter(([u]) => String(u).startsWith('/api/dates')).length
      await act(async () => { vi.advanceTimersByTime(15 * 60 * 1000) })
      await waitFor(() => expect(fn.mock.calls.filter(([u]) => String(u).startsWith('/api/dates')).length).toBeGreaterThan(before))
      expect(screen.getByText(/^Hit rate, \d+ days?$/)).toBeInTheDocument() // the page stays shown
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows settled matches as won and lost with their scores on Results', async () => {
    mockServer()
    renderAt('/results')
    const won = await screen.findByRole('row', { name: /Bolton v Wigan/ })
    expect(won).toHaveTextContent(/won/i)
    expect(won).toHaveTextContent('2-0')
    await userEvent.click(screen.getByRole('button', { name: 'Previous day' }))
    const lost = await screen.findByRole('row', { name: /Derby v Stoke/ })
    expect(lost).toHaveTextContent(/lost/i)
    expect(lost).toHaveTextContent('0-1')
  })
})

describe('page titles (WCAG 2.4.2)', () => {
  it('names the page, and falls back to the site title', async () => {
    const { pageTitle, SITE_TITLE } = await import('../../src/App.jsx')
    expect(pageTitle('Results & history')).toBe('Results & history · BetPredict')
    expect(pageTitle(null)).toBe(SITE_TITLE)
    const { readFileSync } = await import('node:fs')
    expect(readFileSync('index.html', 'utf8')).toContain(`<title>${SITE_TITLE}</title>`) // the same as before the app loads
  })
})

describe('page paths', () => {
  it('the server\'s and Vercel\'s page list is exactly the app\'s routes', async () => {
    const { ROUTES } = await import('../../src/App.jsx')
    const { PAGE_PATHS, LEGAL_PATHS, LEGAL_PUBLISHED } = await import('../../shared/pages.mjs')
    expect([...PAGE_PATHS].sort()).toEqual([...ROUTES.map((r) => r.path), ...(LEGAL_PUBLISHED ? LEGAL_PATHS : [])].sort())
  })
})
