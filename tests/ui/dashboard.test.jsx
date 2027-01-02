import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useLayoutEffect } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { TopPicksPanel, QuickActions, YourBetsPanel, FeaturedAccaPanel, ConsensusPanel, strongestConsensus } from '../../src/components/dashboard.jsx'
import { SlateContext } from '../../src/components/predictions.jsx'
import { SlipContext, useSlipState, SAVED_KEY } from '../../src/hooks/useSlip.js'
import { AuthContext } from '../../src/hooks/useAuth.js'
import { buildAccumulators } from '../../shared/accumulators.mjs'
import TicketsPosted from '../../src/components/TicketsPosted.jsx'
import { slate, match, tip, partial } from '../fixtures.mjs'
import { slateCtx, authState } from './contexts.js'

const D = '2026-12-04'
let api
function Providers({ s, slip = true, ctx = {}, children }) {
  const value = useSlipState()
  useLayoutEffect(() => { api = value })
  return (
    <SlateContext.Provider value={slateCtx({ sources: s.sources, generatedAt: s.generatedAt, slateDate: s.slateDate, ...ctx })}>
      <SlipContext.Provider value={slip ? value : null}>{children}</SlipContext.Provider>
    </SlateContext.Provider>
  )
}
const json = (body, status = 200) => ({ ok: status < 400, status, headers: { get: (/** @type {string} */ h) => (/type/i.test(h) ? 'application/json' : null) }, json: async () => body })

function accaSlate() {
  const ms = Array.from({ length: 6 }, (_, i) => match({
    id: `m${i}`, home: `Home${'abcdef'[i]}`, away: `Away${'abcdef'[i]}`, probs: { home: 0.6, draw: 0.2, away: 0.2 },
    tips: [tip('model', 'Match Result', `Home${'abcdef'[i]} to win`, { prob: 0.6 }), tip('model', 'Total Goals', 'Over 2.5', { prob: 0.7 })],
  }))
  const s = slate(D, [{ key: 'football', name: 'Football', matches: ms }])
  s.accumulators = buildAccumulators(s, { sizes: [6] })
  return s
}

beforeEach(() => {
  window.localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => json([])))
})
afterEach(() => vi.unstubAllGlobals())

describe('QuickActions', () => {
  it('opens each section, and the assistant only when it is available', async () => {
    const go = vi.fn(); const onAsk = vi.fn()
    const { rerender } = render(<QuickActions go={go} onAsk={onAsk} />)
    for (const [name, path] of [[/Build an accumulator/, '/builder'], [/Track your bets/, '/tracker'], [/Browse predictions/, '/predictions']]) {
      await userEvent.click(screen.getByRole('button', { name }))
      expect(go).toHaveBeenLastCalledWith(path)
    }
    await userEvent.click(screen.getByRole('button', { name: /Ask the assistant/ }))
    expect(onAsk).toHaveBeenCalled()
    rerender(<QuickActions go={go} onAsk={null} />)
    expect(screen.queryByRole('button', { name: /Ask the assistant/ })).toBeNull()
  })

  it('holds the assistant tile\'s place, hidden, until the server says whether it is on', () => {
    const { container } = render(<QuickActions go={vi.fn()} onAsk={undefined} />)
    expect(screen.queryByRole('button', { name: /Ask the assistant/ })).toBeNull()
    expect(container.querySelector('.quick-action.is-placeholder')).toHaveAttribute('aria-hidden', 'true')
  })
})

describe('YourBetsPanel', () => {
  it('is empty with a way to start, and hidden without a slip provider', async () => {
    const go = vi.fn(); const s = slate(D)
    const { unmount } = render(<Providers s={s}><YourBetsPanel slate={s} go={go} /></Providers>)
    expect(screen.getByText('No tracked bets')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Open the builder' }))
    expect(go).toHaveBeenCalledWith('/builder')
    await userEvent.click(screen.getByRole('button', { name: /Open tracker/ }))
    expect(go).toHaveBeenCalledWith('/tracker')
    unmount()
    const { container } = render(<Providers s={s} slip={false}><YourBetsPanel slate={s} go={go} /></Providers>)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows profit, ROI, hit rate and the latest win', async () => {
    const s = slate(D, [{ key: 'football', name: 'Football', matches: [
      match({ id: 'w', home: 'Arsenal', away: 'Chelsea', result: { status: 'won', score: '2-0' } }),
      match({ id: 'p', home: 'Derby', away: 'Stoke' }),
    ] }])
    const leg = (id, h, a, odds) => ({ date: D, sport: 'football', matchId: id, home: h, away: a, market: 'Match Result', pick: `${h} to win`, odds, oddsKind: 'model-fair' })
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([
      { id: 'a', name: 'Sunday double', legs: [leg('w', 'Arsenal', 'Chelsea', 3)], stake: 50, currency: 'R', savedAt: 'x', placedAt: '2026-12-04T09:00:00Z' },
      { id: 'b', name: 'Open', legs: [leg('p', 'Derby', 'Stoke', 2)], stake: 10, currency: 'R', savedAt: 'x', placedAt: '2026-12-04T10:00:00Z' },
    ]))
    render(<Providers s={s}><YourBetsPanel slate={s} go={vi.fn()} /></Providers>)
    const panel = screen.getByRole('region', { name: 'Your bets' })
    await within(panel).findByText('Sunday double')
    const dd = within(panel).getAllByRole('definition').map((d) => d.textContent)
    expect(dd).toEqual(['+R100.00', '200% n = 1 · small sample', '100% n = 1 · small sample', '1'])
    expect(panel).toHaveTextContent('Latest settled bet: Sunday double, won · +R100.00')
  })

  it('does not add up profit across different currencies', async () => {
    const s = slate(D, [{ key: 'football', name: 'Football', matches: [match({ id: 'w', home: 'Arsenal', away: 'Chelsea', result: { status: 'won', score: '2-0' } })] }])
    const leg = { date: D, sport: 'football', matchId: 'w', home: 'Arsenal', away: 'Chelsea', market: 'Match Result', pick: 'Arsenal to win', odds: 2 }
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([
      { id: 'a', name: 'Rand', legs: [leg], stake: 50, currency: 'R', savedAt: 'x', placedAt: '2026-12-04T09:00:00Z' },
      { id: 'b', name: 'Pound', legs: [leg], stake: 5, currency: '£', savedAt: 'x', placedAt: '2026-12-04T10:00:00Z' },
    ]))
    render(<Providers s={s}><YourBetsPanel slate={s} go={vi.fn()} /></Providers>)
    await screen.findByText('mixed currencies')
    expect(screen.getAllByRole('definition')[0]).toHaveTextContent('— mixed currencies')
  })
})

describe('FeaturedAccaPanel', () => {
  it('shows today’s smallest accumulator, opens it in the builder, and gives the record with its losses (iteration 89: it showed only the latest winner)', async () => {
    const stats = { accumulators: { 2: { won: 2, lost: 50 }, 6: { won: 1, lost: 67 } } }
    const go = vi.fn(); const s = accaSlate()
    render(<Providers s={s}><FeaturedAccaPanel slate={s} stats={stats} go={go} /></Providers>)
    const panel = screen.getByRole('region', { name: 'BetPredict accumulator' })
    expect(panel).toHaveTextContent('6 selections')
    expect(panel).toHaveTextContent('0 of 6 0 lost · 6 pending')
    expect(panel).toHaveTextContent('Last 31 days: 3 of 120 settled daily accumulators won (2.5%, n = 120)')
    expect(panel).not.toHaveTextContent(/latest winner/i)
    await userEvent.click(within(panel).getByRole('button', { name: /Open in builder/ }))
    await waitFor(() => expect(go).toHaveBeenCalledWith('/builder'))
    expect(api.slip.legs).toHaveLength(6)
    expect(api.slip.name).toBe('BetPredict 6-selection')
    await userEvent.click(within(panel).getByRole('button', { name: 'See history' }))
    expect(go).toHaveBeenCalledWith('/tracker')
    await userEvent.click(within(panel).getByRole('button', { name: /All sizes/ }))
    expect(go).toHaveBeenCalledWith('/accumulators')
  })

  it('says there is no model yet, not "0 of 6" agree, when the slate has no model', () => {
    vi.stubGlobal('fetch', vi.fn(async () => json([])))
    const s = accaSlate()
    for (const sp of s.sports) for (const m of sp.matches) delete m.modelVersion
    render(<Providers s={s}><FeaturedAccaPanel slate={s} go={vi.fn()} /></Providers>)
    const fig = screen.getByText('Expert + model agree', { selector: 'dt' }).nextElementSibling
    expect(fig).toHaveTextContent('No model yet')
  })

  it('the record line says when nothing has settled, is loading or could not be loaded', () => {
    const s = accaSlate()
    const show = (props, ctx = {}) => {
      const { unmount } = render(<Providers s={s} ctx={ctx}><FeaturedAccaPanel slate={s} go={vi.fn()} {...props} /></Providers>)
      const text = screen.getByRole('region', { name: 'BetPredict accumulator' }).textContent
      unmount()
      return text
    }
    expect(show({ stats: { accumulators: { 2: { won: 0, lost: 0 } } } })).toContain('No BetPredict accumulator has settled in the last 31 days.')
    expect(show({ stats: null }, { statsLoading: true })).toContain('Loading the accumulator record…')
    expect(show({ stats: null })).toContain('The accumulator record could not be loaded.')
  })

  it('says why a ticket of expert picks has no chance or fair odds (live 2026-12-13: a bare "—")', () => {
    const ms = Array.from({ length: 6 }, (_, i) => match({
      id: `x${i}`, home: `Home${i}`, away: `Away${i}`, probs: null,
      tips: [i % 2 ? tip('sm', 'Total Goals', 'Over 2.5') : tip('sm', 'Match Result', `Home${i} to win`)],
    }))
    const s = slate(D, [{ key: 'football', name: 'Football', matches: ms }])
    s.accumulators = buildAccumulators(s, { sizes: [2] })
    const acca = s.accumulators.find((a) => a.status === 'built')
    expect(acca.combinedProb).toBeNull()
    render(<Providers s={s}><FeaturedAccaPanel slate={s} go={vi.fn()} /></Providers>)
    const panel = screen.getByRole('region', { name: 'BetPredict accumulator' })
    expect(panel).toHaveTextContent('Estimated chanceNot available')
    expect(panel).toHaveTextContent('Fair oddsNot available')
    expect(panel).toHaveTextContent(`${acca.unestimatedLegs} of 2 selections are expert picks with no probability estimate, so the chance is not shown rather than guessed.`)
  })

  it('shows no such note when every leg has an estimate', () => {
    const s = accaSlate()
    render(<Providers s={s}><FeaturedAccaPanel slate={s} go={vi.fn()} /></Providers>)
    const panel = screen.getByRole('region', { name: 'BetPredict accumulator' })
    expect(panel).not.toHaveTextContent('Not available')
    expect(panel).not.toHaveTextContent('no probability estimate')
  })

  it('has an empty state for no accumulator', () => {
    const s = slate(D)
    render(<Providers s={s}><FeaturedAccaPanel slate={s} go={vi.fn()} /></Providers>)
    expect(screen.getByText('No accumulator for this date')).toBeInTheDocument()
  })
})

describe('ConsensusPanel', () => {
  const m = (id, home, away, counts, outcome) => {
    const n = counts.home + counts.draw + counts.away
    return { id, sportKey: 'football', home, away, consensus: { n, counts, outcome, agreement: outcome ? counts[outcome] / n : null } }
  }
  const matches = [
    m('a', 'Leeds', 'Hull', { home: 2, draw: 1, away: 0 }, 'home'),
    m('b', 'Derby', 'Stoke', { home: 0, draw: 0, away: 3 }, 'away'),
    m('c', 'Bolton', 'Wigan', { home: 0, draw: 2, away: 0 }, 'draw'),
    m('d', 'Split', 'Town', { home: 1, draw: 0, away: 1 }, null),
    m('e', 'Solo', 'City', { home: 1, draw: 0, away: 0 }, 'home'),
  ]
  it('ranks by agreement then number of sources, and ignores single-source and split matches', () => {
    expect(strongestConsensus(partial(matches)).map((x) => x.id)).toEqual(['b', 'c', 'a'])
    expect(strongestConsensus(partial(matches), 1).map((x) => x.id)).toEqual(['b'])
  })
  it('lists agreement as counts, says it is not a probability, and has an empty state', async () => {
    const go = vi.fn()
    const { unmount } = render(<ConsensusPanel matches={partial(matches)} go={go} />)
    const items = screen.getAllByRole('listitem').map((li) => li.textContent)
    // Counts only: a percentage beside agreement reads like a probability (A10).
    expect(items[0]).toBe('Derby v StokeStoke 3 of 3 sources')
    expect(items[1]).toContain('Draw 2 of 2 sources')
    expect(items[2]).toBe('Leeds v HullLeeds 2 of 3 sources')
    expect(items.join(' ')).not.toMatch(/%/)
    expect(screen.getByText(/not measured yet/)).toBeInTheDocument() // no ρ in this context
    expect(screen.getByText(/Agreement between sources is not a probability/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Compare/ }))
    expect(go).toHaveBeenCalledWith('/insights')
    unmount()
    render(<ConsensusPanel matches={[]} go={go} />)
    expect(screen.getByText('No multi-source agreement today')).toBeInTheDocument()
  })
  it('leaves out matches that have kicked off (live 2026-12-13: two games in play led the panel)', () => {
    const live = matches.map((x) => (x.id === 'b' ? { ...x, status: 'awaiting' } : { ...x, status: 'upcoming' }))
    expect(strongestConsensus(partial(live)).map((x) => x.id)).toEqual(['c', 'a'])
    render(<ConsensusPanel matches={partial(live.map((x) => ({ ...x, status: 'awaiting' })))} go={vi.fn()} />)
    expect(screen.getByText('No agreement left to act on')).toBeInTheDocument()
  })
})

describe('AI-E2E-09 a saved accumulator appears on the dashboard', () => {
  // The account list comes through the real path: stored by the database layer, shaped by
  // the server's view, fetched by the accumulators client, then shown by the panel.
  it('lists the latest saved (not placed) accumulators and opens one in the builder', async () => {
    const { createDb, memoryKv } = await import('../../scripts/lib/db.mjs')
    const { view } = await import('../../server/accumulators.mjs')
    const { slipSummary } = await import('../../shared/slip.mjs')
    const { findSelection } = await import('../../shared/selections.mjs')
    const s = accaSlate()
    const legs = ['m0', 'm1', 'm2'].map((m) => findSelection(s, `${D}|football|${m}|Total Goals|Over 2.5`))
    const db = createDb(memoryKv(), { log: { warn: () => {} } })
    const { id: uid } = await db.createUser({ email: 'a@example.com', passwordHash: 'x' })
    const saved = await db.saveAccumulator(uid, { legs, stake: 500, currency: 'R', name: 'Weekend punt' })
    await db.saveAccumulator(uid, { legs: legs.slice(0, 1), stake: null, currency: 'R', name: 'Placed single', placedAt: '2026-12-04T09:00:00.000Z' })
    const body = (await db.listAccumulators(uid, 200)).map((a) => view(a, new Map([[D, s]])))
    vi.stubGlobal('fetch', vi.fn(async (url) => json(url === '/api/accumulators' ? body : [])))

    /** @type {ReturnType<typeof useSlipState>} */
    let live = partial(null)
    function Signed({ children }) {
      const value = useSlipState({ user: partial({ id: uid, email: 'a@example.com' }) })
      useLayoutEffect(() => { live = value })
      return <SlipContext.Provider value={value}>{children}</SlipContext.Provider>
    }
    const go = vi.fn()
    render(<SlateContext.Provider value={slateCtx({ sources: s.sources })}><Signed><YourBetsPanel slate={s} go={go} /></Signed></SlateContext.Provider>)
    await screen.findByRole('button', { name: 'Open Weekend punt in the builder' })
    const list = screen.getByRole('list', { name: 'Latest saved accumulators' })
    const items = within(list).getAllByRole('listitem')
    expect(items).toHaveLength(1) // the placed one is a tracked bet, not listed here
    expect(items[0]).toHaveTextContent('Weekend punt')
    expect(items[0]).toHaveTextContent(`3 selections · odds ${slipSummary({ legs }).combinedOdds.toFixed(2)}`)
    await userEvent.click(within(list).getByRole('button', { name: 'Open Weekend punt in the builder' }))
    expect(go).toHaveBeenCalledWith('/builder')
    expect(live.slip).toMatchObject({ id: saved.id, name: 'Weekend punt', stake: 500 })
    expect(live.slip.legs.map((l) => l.key)).toEqual(legs.map((l) => l.key))
  })

  it('shows at most three, and nothing when only placed bets are saved', async () => {
    const { DASH_SAVED } = await import('../../src/components/dashboard.jsx')
    const s = accaSlate()
    const priced = (await import('../../shared/selections.mjs')).findSelection(s, `${D}|football|m0|Total Goals|Over 2.5`)
    const leg = { ...priced, odds: null, oddsKind: null } // no price: the line says so
    const entry = (i, placedAt = null) => ({ id: `s${i}`, name: `Acca ${i}`, legs: [leg], stake: null, currency: '', savedAt: '2026-12-04T10:00:00.000Z', placedAt })
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([1, 2, 3, 4, 5].map((i) => entry(i))))
    const { unmount } = render(<Providers s={s}><YourBetsPanel slate={s} go={vi.fn()} /></Providers>)
    expect(within(screen.getByRole('list', { name: 'Latest saved accumulators' })).getAllByRole('listitem')).toHaveLength(DASH_SAVED)
    expect(screen.getByText('(5)')).toBeInTheDocument()
    expect(await screen.findAllByText(/not every selection has a price/)).toHaveLength(DASH_SAVED)
    unmount()
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([entry(1, '2026-12-04T09:00:00.000Z')]))
    render(<Providers s={s}><YourBetsPanel slate={s} go={vi.fn()} /></Providers>)
    expect(screen.queryByRole('list', { name: 'Latest saved accumulators' })).toBeNull()
  })
})

describe('UI-DASH-03 saved accumulators with grades, and a sign-in prompt when signed out', () => {
  async function setup({ user, available = true, settle = false }) {
    const { findSelection } = await import('../../shared/selections.mjs')
    const s = accaSlate()
    const legs = ['m0', 'm1'].map((m) => findSelection(s, `${D}|football|${m}|Match Result|Home${'abcdef'[+m[1]]} to win`))
    if (settle) {
      // m0 won 2-0, m1 lost 0-1: the saved slip is lost.
      s.sports[0].matches[0].result = { status: 'won', score: '2-0', tipResults: [] }
      s.sports[0].matches[1].result = { status: 'lost', score: '0-1', tipResults: [] }
    }
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([{ id: 'x', name: 'Two-leg', legs, stake: null, currency: '', savedAt: '2026-12-04T10:00:00.000Z', placedAt: null }]))
    render(
      <AuthContext.Provider value={authState({ status: 'ready', available, user })}>
        <Providers s={s}><YourBetsPanel slate={s} go={vi.fn()} /></Providers>
      </AuthContext.Provider>,
    )
    return s
  }

  it('each saved accumulator shows its grade from final scores', async () => {
    await setup({ user: null, settle: true })
    expect(await within(screen.getByRole('list', { name: 'Latest saved accumulators' })).findByText('Lost')).toBeInTheDocument()
  })

  it('an open one is pending', async () => {
    await setup({ user: null })
    const item = within(screen.getByRole('list', { name: 'Latest saved accumulators' })).getByRole('listitem')
    expect(within(item).getByText('Pending')).toBeInTheDocument()
  })

  it('signed out: a prompt whose button opens the sign-in dialog', async () => {
    await setup({ user: null })
    expect(screen.getByText(/Saved in this browser only\. Sign in to keep accumulators in your account, on any device\./)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('dialog', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('signed in: no prompt', async () => {
    await setup({ user: { id: 'u', email: 'a@example.com' } })
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull()
  })

  it('accounts unavailable (static host): no prompt', async () => {
    await setup({ user: null, available: false })
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull()
  })

  it('signed out with nothing saved: the prompt alone', async () => {
    const s = accaSlate()
    render(<AuthContext.Provider value={authState({ status: 'ready', user: null })}><Providers s={s}><YourBetsPanel slate={s} go={vi.fn()} /></Providers></AuthContext.Provider>)
    expect(screen.getByText(/Nothing saved yet\. Sign in/)).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Latest saved accumulators' })).toBeNull()
  })
})

describe('O-3 the top picks', () => {
  const probs = { home: 0.6, draw: 0.2, away: 0.2 }
  const at = (h) => `${D}T${h}:00:00Z`
  const game = (id, tips, extra = {}) => match({ id, home: `Home${id}`, away: `Away${id}`, probs, probsSource: 'model', kickoffUtc: at('19'), tips, ...extra })
  const win = (source, id, extra = {}) => tip(source, 'Match Result', `Home${id} to win`, extra)
  const games = [
    game('a', [win('model', 'a', { prob: 0.9 })], { probs: { home: 0.9, draw: 0.05, away: 0.05 } }),
    game('b', [win('sm', 'b')]),
    game('c', [win('sm', 'c'), win('model', 'c', { prob: 0.6 }), tip('model', 'Total Goals', 'Over 2.5', { prob: 0.7 })]),
    game('d', [win('sm', 'd'), win('model', 'd', { prob: 0.6 })], { kickoffUtc: at('06') }), // kicked off
    game('e', [win('sm', 'e')], { probs: null }),
    game('f', [{ ...win('model', 'f'), retired: true }]),
  ]
  async function show(ms, { date = D, today = D, go = vi.fn() } = {}) {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${today}T08:00:00Z`) })
    const { enrichSlate } = await import('../../src/lib/matches.js')
    const s = slate(date, [{ key: 'football', name: 'Football', matches: ms }])
    const view = render(<Providers s={s}><TopPicksPanel matches={enrichSlate(s, { todayISO: today, now: new Date(`${today}T08:00:00Z`) })} date={date} go={go} /></Providers>)
    return { ...view, go }
  }
  afterEach(() => vi.useRealTimers())

  it('ranks agreement, then experts, then the model, one pick a game, and leaves out started games', async () => {
    const { go } = await show(games)
    const panel = screen.getByRole('region', { name: "Today's top picks" })
    const rows = within(panel).getAllByRole('listitem')
    expect(rows.map((r) => within(r).getByRole('link').textContent)).toEqual(['Homec v Awayc', 'Homeb v Awayb', 'Homee v Awaye', 'Homea v Awaya'])
    expect(rows[0]).toHaveTextContent(/Homec to win Match Result.*60% chance.*Expert \+ model agree/)
    expect(rows[0]).toHaveTextContent(/\d\d:00/)
    expect(rows[2]).toHaveTextContent(/No estimate.*Expert only/)
    expect(rows[3]).toHaveTextContent(/90% chance.*Model only/)
    expect(within(panel).getByText(/Any of these picks can lose/)).toBeInTheDocument()
    await userEvent.click(within(rows[0]).getByRole('link'))
    expect(go).toHaveBeenCalledWith('/predictions', { q: 'Homec v Awayc' })
    await userEvent.click(within(panel).getByRole('button', { name: 'Performance' }))
    expect(go).toHaveBeenLastCalledWith('/analytics')
  })
  it('never lists a pick only the bookmaker market backs, and shows five at most', async () => {
    const { strongestPicks } = await import('../../shared/accumulators.mjs')
    const many = Array.from({ length: 9 }, (_, i) => ({ ...game(`x${i}`, [win('sm', `x${i}`)]), sportKey: 'football' }))
    expect(strongestPicks(many)).toHaveLength(5)
    expect(strongestPicks([{ ...game('m', [win('oddsapi', 'm')]), sportKey: 'football' }])).toEqual([])
  })
  it('says when none is left, names another day, and is absent on a past day', async () => {
    const { unmount } = await show([games[3]])
    expect(screen.getByText('No picks left to start')).toBeInTheDocument()
    unmount()
    const next = await show([games[1]], { today: '2026-12-03' })
    expect(screen.getByRole('heading', { name: /^Top picks for .*4 Dec/ })).toBeInTheDocument()
    next.unmount()
    const { container } = await show(games, { today: '2026-12-05' })
    expect(container).toBeEmptyDOMElement()
  })
})

describe('UI-DASH-01 / 02 the whole Overview', () => {
  async function renderOverview(s, stats) {
    const { default: Overview } = await import('../../src/pages/Overview.jsx')
    const { enrichSlate } = await import('../../src/lib/matches.js')
    const matches = enrichSlate(s, { todayISO: D, now: new Date(`${D}T08:00:00Z`) })
    render(<Providers s={s}><Overview matches={matches} slate={s} stats={stats} sourcesMap={s.sources} go={vi.fn()} onAsk={vi.fn()} /></Providers>)
  }
  const section = (name) => screen.getByRole('heading', { name }).closest('section')

  it('an empty slate and no stats: every widget shows its empty state, with no placeholder numbers', async () => {
    await renderOverview(slate(D, []), null)
    expect(await within(section('BetPredict accumulator')).findByText('No accumulator for this date')).toBeInTheDocument()
    expect(within(section('Strongest source agreement')).getByText('No multi-source agreement today')).toBeInTheDocument()
    expect(within(section('Your bets')).getByText('No tracked bets')).toBeInTheDocument()
    expect(within(section('Where experts weigh in')).getByText('No expert verdicts on this day')).toBeInTheDocument()
    expect(within(section('Recently settled')).getByText('No results on this day yet')).toBeInTheDocument()
    expect(within(section('Accuracy by source')).getByText(/No settled/)).toBeInTheDocument()
    expect(within(section('Accuracy by sport')).getByText(/No settled/)).toBeInTheDocument()
    // O-5: nothing has kicked off, so the tile does not say that 0 matches have.
    expect(screen.getByText('Upcoming', { selector: 'dt' }).parentElement).toHaveTextContent('Not started yet')
    // Sources with no run on this slate say so instead of showing a time or a count.
    for (const li of await within(section('Recently updated sources')).findAllByRole('listitem')) expect(li).toHaveTextContent('not run')
    const hit = screen.getByText(/Hit rate, 31 days/).closest('.figure')
    expect(hit).toHaveTextContent('—')
    expect(hit).toHaveTextContent('No settled sample yet')
    expect(document.body.textContent).not.toMatch(/NaN|undefined|null %/)
    expect(screen.getByRole('navigation', { name: 'Quick actions' })).toBeInTheDocument()
  })

  it('the hit-rate tile says it is loading while the statistics load (keeping its size), and says so when they fail', async () => {
    const { default: Overview } = await import('../../src/pages/Overview.jsx')
    const { enrichSlate } = await import('../../src/lib/matches.js')
    const s = slate(D, [])
    const matches = enrichSlate(s, { todayISO: D, now: new Date(`${D}T08:00:00Z`) })
    const ui = (ctx, origins) => <Providers s={s} ctx={ctx}><Overview matches={matches} slate={s} stats={null} sourcesMap={s.sources} go={vi.fn()} onAsk={vi.fn()} origins={origins} /></Providers>
    const { rerender } = render(ui({ statsLoading: true }, {}))
    let hit = /** @type {HTMLElement} */ (screen.getByText(/Hit rate, 31 days/).closest('.figure'))
    expect(hit).not.toHaveTextContent('No settled sample yet')
    expect(within(hit).getByText('Loading the record')).toHaveClass('sr-only')
    expect(hit.querySelector('.is-placeholder')).toHaveAttribute('aria-hidden', 'true')
    rerender(ui({ statsLoading: false }, { stats: 'unavailable' }))
    hit = screen.getByText(/Hit rate, 31 days/).closest('.figure')
    expect(hit).toHaveTextContent('Statistics could not be loaded')
    expect(hit.querySelector('.is-placeholder')).toBeNull()
  })

  it('the accuracy panels say they are loading, not "No settled predictions" (live 2026-12-15)', async () => {
    const { default: Overview } = await import('../../src/pages/Overview.jsx')
    const { enrichSlate } = await import('../../src/lib/matches.js')
    const s = slate(D, [])
    const matches = enrichSlate(s, { todayISO: D, now: new Date(`${D}T08:00:00Z`) })
    const ui = (ctx, origins) => <Providers s={s} ctx={ctx}><Overview matches={matches} slate={s} stats={null} sourcesMap={s.sources} go={vi.fn()} onAsk={vi.fn()} origins={origins} /></Providers>
    const { rerender } = render(ui({ statsLoading: true }, {}))
    for (const name of ['Accuracy by source', 'Accuracy by sport']) {
      expect(within(section(name)).getByText('Loading the record…')).toBeInTheDocument()
      expect(within(section(name)).queryByText(/No settled predictions/)).toBeNull()
    }
    rerender(ui({ statsLoading: false }, { stats: 'unavailable' }))
    expect(within(section('Accuracy by source')).getByText('Statistics could not be loaded.')).toBeInTheDocument()
    rerender(ui({ statsLoading: false }, { stats: 'live' }))
    expect(within(section('Accuracy by sport')).getByText('No settled predictions in this window yet.')).toBeInTheDocument()
  })

  it('renders every widget from a real slate and stats', async () => {
    const s = accaSlate()
    s.sports[0].matches[0].tips.push(tip('sm', 'Match Result', 'Homea to win'), tip('sk', 'Match Result', 'Homea to win'))
    s.sports[0].matches[1].result = { status: 'won', score: '2-0', tip: { source: 'model', market: 'Match Result', pick: 'Homeb to win' }, settledAt: `${D}T22:00:00Z`, tipResults: ['won', 'won'] }
    s.ingest = { finishedAt: `${D}T06:01:00Z`, providers: { sm: { status: 'ok', count: 1, at: `${D}T06:00:10Z` } } }
    const stats = { windowDays: 31, overall: { settled: 10, won: 6, lost: 4, accuracy: 60 }, bySource: { sm: { settled: 10, won: 6, lost: 4, accuracy: 60 } }, bySport: { football: { settled: 10, won: 6, lost: 4, accuracy: 60 } } }
    await renderOverview(s, stats)
    expect(within(section('Strongest source agreement')).getAllByText(/Homea/).length).toBeGreaterThan(0)
    expect(within(section('Strongest source agreement')).getByText(/agreement is not a probability|not a probability/i)).toBeInTheDocument()
    expect(within(section('BetPredict accumulator')).getByText(/selections/)).toBeInTheDocument()
    expect(within(section('Recently settled')).getByText(/Homeb/)).toBeInTheDocument()
    expect((await within(section('Recently updated sources')).findAllByRole('listitem'))[0]).toHaveTextContent('SportsMole')
    expect(screen.getByText(/Hit rate, 31 days/).closest('.figure')).toHaveTextContent('60%')
  })
  it('names the days that hold graded picks while history is shorter than the window (live 2026-12-15)', async () => {
    const { windowText } = await import('../../src/lib/analytics.js')
    expect(windowText({ windowDays: 31, settledDays: 5 })).toBe('5 days')
    expect(windowText({ windowDays: 31, settledDays: 1 })).toBe('1 day')
    expect(windowText({ windowDays: 31, settledDays: 31 })).toBe('31 days')
    expect(windowText({ windowDays: 7 })).toBe('7 days') // an older payload without the count
    expect(windowText(null)).toBe('31 days')
    const stats = { windowDays: 31, settledDays: 5, overall: { settled: 10, won: 6, lost: 4, accuracy: 60 }, bySource: {}, bySport: {} }
    await renderOverview(accaSlate(), stats)
    expect(screen.getByText('Hit rate, 5 days')).toBeInTheDocument()
  })
})

describe('the Pending tile counts tipped matches, as Results does (live 2026-12-13)', () => {
  // The tile read 462 "Upcoming + awaiting result" (every unfinished match, the Upcoming tile
  // again) while Results said 220 pending and 242 with no tip to grade.
  it('counts unfinished matches with a tip and names the untipped ones', async () => {
    const { default: Overview } = await import('../../src/pages/Overview.jsx')
    const { enrichSlate } = await import('../../src/lib/matches.js')
    const s = accaSlate()
    s.sports[0].matches.push(match({ id: 'n1', home: 'Nopick', away: 'One', tips: [] }), match({ id: 'n2', home: 'Nopick', away: 'Two', tips: [] }))
    const matches = enrichSlate(s, { todayISO: D, now: new Date(`${D}T08:00:00Z`) })
    render(<Providers s={s}><Overview matches={matches} slate={s} stats={null} sourcesMap={s.sources} go={vi.fn()} onAsk={vi.fn()} /></Providers>)
    const tile = screen.getByText('Pending', { selector: 'dt' }).closest('.figure')
    expect(tile.querySelector('dd')).toHaveTextContent(/^6/)
    expect(tile).toHaveTextContent('Tipped, no final score yet · 2 more have no tip')
  })

  it('says "Nothing tipped" on a slate with no tip at all (live Thu 17 Dec: "Pending 0 · Tipped, … 4 more have no tip")', async () => {
    const { default: Overview } = await import('../../src/pages/Overview.jsx')
    const { enrichSlate } = await import('../../src/lib/matches.js')
    const s = slate(D, [{ key: 'football', name: 'Football', matches: [match({ id: 'n1', home: 'A', away: 'B', tips: [] }), match({ id: 'n2', home: 'C', away: 'D', tips: [] })] }])
    const matches = enrichSlate(s, { todayISO: D, now: new Date(`${D}T08:00:00Z`) })
    render(<Providers s={s}><Overview matches={matches} slate={s} stats={null} sourcesMap={s.sources} go={vi.fn()} onAsk={vi.fn()} /></Providers>)
    const tile = screen.getByText('Pending', { selector: 'dt' }).closest('.figure')
    expect(tile).toHaveTextContent('Nothing tipped · 2 matches have no tip')
  })
})

describe('the Overview leaves out games counted on another day, as Results does (live 2026-12-14)', () => {
  it('counts the day as the record does and says how many are counted elsewhere', async () => {
    const { default: Overview } = await import('../../src/pages/Overview.jsx')
    const { enrichSlate } = await import('../../src/lib/matches.js')
    const s = accaSlate()
    s.sports[0].matches.push(match({ id: 'n1', home: 'Nopick', away: 'One', tips: [] }), match({ id: 'n2', home: 'Nopick', away: 'Two', tips: [] }))
    const matches = enrichSlate(s, { todayISO: D, now: new Date(`${D}T08:00:00Z`) })
    const dates = [{ date: D, duplicates: 2, duplicateIds: ['football|n2', 'football|m5'] }]
    render(<Providers s={s}><Overview matches={matches} slate={s} stats={null} dates={partial(dates)} sourcesMap={s.sources} go={vi.fn()} onAsk={vi.fn()} /></Providers>)
    const tile = (label) => screen.getByText(label, { selector: 'dt' }).closest('.figure')
    expect(tile('Matches').querySelector('dd')).toHaveTextContent(/^6$/)
    expect(tile('Matches')).toHaveTextContent('1 sport · 2 more counted on another day')
    expect(tile('Pending').querySelector('dd')).toHaveTextContent(/^5$/)
    expect(tile('Pending')).toHaveTextContent('Tipped, no final score yet · 1 more has no tip')
  })
})

describe("Overview on today's slate, where finished games are not listed (2026-12-12)", () => {
  // The owner's rule (2026-12-08): finished games leave today's pages except Results. The
  // Settled tile and the Recently settled panel were computed from that filtered list, so on
  // today's Overview they always read "0 · 0 won · 0 lost" while 4 games had settled.
  it('counts the day\'s settled games and points to Results instead of listing them', async () => {
    const { default: Overview } = await import('../../src/pages/Overview.jsx')
    const { enrichSlate, visibleMatches } = await import('../../src/lib/matches.js')
    const s = accaSlate()
    s.sports[0].matches[1].result = { status: 'lost', score: '0-1', tip: { source: 'model', market: 'Match Result', pick: 'Homeb to win' }, settledAt: `${D}T09:00:00Z`, tipResults: ['lost', 'lost'] }
    const all = enrichSlate(s, { todayISO: D, now: new Date(`${D}T10:00:00Z`) })
    const shown = visibleMatches(all, { slateDate: D, today: D, path: '/' })
    expect(shown.length).toBe(all.length - 1)
    const go = vi.fn()
    render(<Providers s={s}><Overview matches={shown} allMatches={all} slate={s} stats={null} sourcesMap={s.sources} go={go} onAsk={vi.fn()} /></Providers>)
    const tile = screen.getByText('Settled').closest('.figure')
    expect(tile).toHaveTextContent('1')
    expect(tile).toHaveTextContent('0 won · 1 lost · 0 void')
    const panel = screen.getByRole('heading', { name: 'Recently settled' }).closest('section')
    expect(within(panel).queryByText(/Homeb/)).toBeNull() // still not listed here
    expect(within(panel).getByText(/1 game on this day has finished/)).toBeInTheDocument()
    await userEvent.click(within(panel).getByRole('button', { name: /Results & history/ }))
    expect(go).toHaveBeenCalledWith('/results')
  })
})

describe('provider rows show what feed validation left out', () => {
  it('adds the rejected and pruned counts to the note, after any note of its own', async () => {
    const { providerRows } = await import('../../src/pages/Sources.jsx')
    const { validationNote } = await import('../../src/components/ProviderStatus.jsx')
    const { enrichSlate } = await import('../../src/lib/matches.js')
    const { normalizeSlate } = await import('../../shared/predictions.mjs')
    const raw = slate(D, [{ key: 'football', name: 'Football', matches: [match({ id: 'a', tips: [tip('sm', 'Match Result', 'Arsenal to win')] })] }])
    raw.ingest = { providers: { sm: { status: 'ok', count: 1, rejected: 2, pruned: 1, at: `${D}T06:00:10Z` }, sv: { status: 'ok', count: 0, note: 'Listed 4', rejected: 1, at: `${D}T06:00:10Z` } } }
    const s = normalizeSlate(raw)
    const rows = Object.fromEntries(providerRows(s, enrichSlate(s)).map((r) => [r.id, r]))
    expect(rows.sm.note).toBe('2 malformed entries left out; 1 malformed tip or price removed by validation')
    expect(rows.sv.note).toBe('Listed 4. 1 malformed entry left out by validation')
    expect(validationNote({ status: 'ok' })).toBeNull()
    expect(validationNote(undefined)).toBeNull()
  })
})

describe('S-1: the model row says what the slate shows', () => {
  it('names the fit and its leagues when there are estimates, and claims nothing about fitting when there are none', async () => {
    const { providerRows } = await import('../../src/pages/Sources.jsx')
    const row = (/** @type {Parameters<typeof providerRows>[1]} */ ms) => providerRows(null, ms).find((r) => r.id === 'model')
    expect(row([
      { league: 'Serie A', modelInfo: { fitDate: '2026-12-07' }, tips: [] },
      { league: 'Premier League', modelInfo: { fitDate: '2026-12-01' }, tips: [] },
      { league: 'Eredivisie', tips: [] },
    ])).toMatchObject({ method: expect.stringMatching(/^Dixon–Coles model, fitted .*7 Dec/), sports: 'Football', supplies: 'Match probabilities and fair prices in Premier League, Serie A' })
    const none = row([{ league: 'Eredivisie', tips: [] }])
    expect(none).toMatchObject({ supplies: "BetPredict's own chances, worked out from past results" })
    expect(JSON.stringify(none)).not.toMatch(/not yet fitted/i)
  })
})

describe('provider rows never count retired placeholder picks', () => {
  it('a provider with only retired picks is inactive with a note, not "Retrieved"', async () => {
    const { providerRows } = await import('../../src/pages/Sources.jsx')
    const { enrichSlate } = await import('../../src/lib/matches.js')
    const { normalizeSlate } = await import('../../shared/predictions.mjs')
    const raw = slate(D, [{ key: 'football', name: 'Football', matches: [match({ id: 'a', tips: [tip('sm', 'Match Result', 'Arsenal to win'), { ...tip('model', 'Total Goals', 'Over 2.5'), modelVersion: undefined }] })] }])
    raw.ingest = { providers: { model: { status: 'ok', count: 1, at: `${D}T06:00:00Z` }, sm: { status: 'ok', count: 1, at: `${D}T06:00:10Z` } } }
    const s = normalizeSlate(raw)
    const rows = Object.fromEntries(providerRows(s, enrichSlate(s)).map((r) => [r.id, r]))
    expect(rows.model).toMatchObject({ status: 'inactive', items: 0, at: null, note: '1 placeholder pick retired: not predictions' })
    expect(rows.sm).toMatchObject({ status: 'ok', items: 1 })
  })

  it('a run that found nothing new does not say "No items" beside the picks earlier runs left on the slate', async () => {
    // Live 2026-12-14, 23:06: SoccerVital "No items · All 21 of the day's listed matches have
    // kicked off" next to 73 items on the slate.
    const { providerRows, ProviderStatus } = await import('../../src/pages/Sources.jsx')
    const { enrichSlate } = await import('../../src/lib/matches.js')
    const { normalizeSlate } = await import('../../shared/predictions.mjs')
    const raw = slate(D, [{ key: 'football', name: 'Football', matches: [match({ id: 'a', tips: [tip('sm', 'Match Result', 'Arsenal to win')] })] }])
    raw.ingest = { providers: { sm: { status: 'empty', count: 0, at: `${D}T21:06:00Z`, note: "All 21 of the day's listed matches have kicked off" } } }
    const s = normalizeSlate(raw)
    const rows = Object.fromEntries(providerRows(s, enrichSlate(s)).map((r) => [r.id, r]))
    expect(rows.sm).toMatchObject({ status: 'kept', items: 1 })
    render(<ProviderStatus status={rows.sm.status} />)
    expect(document.body.textContent).toBe(' Nothing new; earlier items kept')
    // With nothing on the slate either, it stays "No items".
    raw.sports[0].matches[0].tips = []
    const empty = normalizeSlate(raw)
    expect(Object.fromEntries(providerRows(empty, enrichSlate(empty)).map((r) => [r.id, r])).sm).toMatchObject({ status: 'empty', items: 0 })
  })

  it('O-6: items without a record of their run say that, not "Not reported"', async () => {
    const { providerRows } = await import('../../src/pages/Sources.jsx')
    const { enrichSlate } = await import('../../src/lib/matches.js')
    const s = slate(D, [{ key: 'football', name: 'Football', matches: [match({ id: 'a', tips: [tip('sk', 'Match Result', 'Arsenal to win')] })] }])
    const rows = Object.fromEntries(providerRows(s, enrichSlate(s)).map((r) => [r.id, r]))
    expect(rows.sk).toMatchObject({ status: 'unrecorded', items: 1, at: null })
    expect(rows.sa).toMatchObject({ status: 'unreported', items: 0 })
  })
})

describe('ALG-AGG-04 "≈ n independent" once the sources\' dependence is measured', () => {
  const dependence = partial({ rho: 0.6, matchesUsed: 140, minPair: 20 })
  const consensus = partial({ status: 'unanimous', counts: { home: 3, draw: 0, away: 0 }, n: 3, outcome: 'home', conflicted: [] })
  const matches = partial([{ id: 'b', sportKey: 'football', home: 'Derby', away: 'Stoke', consensus: { n: 3, counts: { home: 0, draw: 0, away: 3 }, outcome: 'away', agreement: 1 } }])
  it('the dashboard, the consensus indicator and the note show it (3 sources at ρ 0.6 → 3 / 2.2 ≈ 1.4)', async () => {
    const { SlateContext, ConsensusIndicator } = await import('../../src/components/predictions.jsx')
    const { IndependenceNote } = await import('../../src/components/MatchDetails.jsx')
    const wrap = (ui, dep = dependence) => render(<SlateContext.Provider value={slateCtx({ dependence: dep })}>{ui}</SlateContext.Provider>)
    let r = wrap(<ConsensusPanel matches={matches} go={vi.fn()} />)
    expect(screen.getAllByRole('listitem')[0].textContent).toBe('Derby v StokeStoke 3 of 3 sources (≈ 1.4 independent)')
    expect(screen.getByText(/count as fewer independent opinions/)).toBeInTheDocument()
    r.unmount()
    r = wrap(<ConsensusIndicator consensus={consensus} home="Derby" away="Stoke" />)
    expect(document.body.textContent).toContain('3 of 3 experts: Derby (≈ 1.4 independent)')
    r.unmount()
    r = wrap(<IndependenceNote consensus={consensus} />)
    expect(document.body.textContent).toBe('Agreement is not a probability: 3 of 3 sources agreeing does not mean a 100% chance. These sources pick alike (measured over 140 matches), so 3 of them count as about 1.4 independent opinions.')
    r.unmount()
    // Not measured: no number is invented.
    wrap(<><ConsensusIndicator consensus={consensus} home="Derby" away="Stoke" /><IndependenceNote consensus={consensus} /></>, null)
    expect(document.body.textContent).not.toMatch(/≈/)
    expect(document.body.textContent).toContain('not measured yet (it needs 20 matches that two sources both picked)')
  })
})

describe('the consensus probability in the expert panel (A10 slice 2)', () => {
  it('shows the market updated by the experts with its basis, and nothing when an input is missing', async () => {
    const { SlateContext } = await import('../../src/components/predictions.jsx')
    const { SignalComparison } = await import('../../src/components/MatchDetails.jsx')
    const { buildConsensus } = await import('../../shared/predictions.mjs')
    const { match, tip, slate } = await import('../fixtures.mjs')
    const m0 = match({ probs: { home: 0.45, draw: 0.28, away: 0.27 }, probsSource: 'market', draws: true, tips: [tip('sm', 'Match Result', 'Arsenal to win'), tip('sk', 'Match Result', 'Arsenal to win')] })
    const m = partial({ ...m0, consensus: buildConsensus(m0) })
    const consensusModel = partial({ confusion: { sm: { home: { home: 10 } } }, favourite: { n: 40, hits: 20, rate: 0.5 } })
    const sources = slate().sources
    const wrap = (ctx) => render(<SlateContext.Provider value={slateCtx({ sources, consensusModel, ...ctx })}><SignalComparison match={m} /></SlateContext.Provider>)
    let r = wrap({})
    const text = document.body.textContent
    expect(text).toMatch(/Market updated by the experts: Arsenal \d+% · Draw \d+% · Chelsea \d+%/)
    expect(text).toContain('Market alone: Arsenal 45% · Draw 28% · Chelsea 27%')
    expect(text).toContain('SportsMole: 10 settled picks, Sportskeeda: 0 settled picks')
    expect(text).toContain('50% of 40')
    expect(text).toContain('the 2 picks count as one')
    r.unmount()
    r = wrap({ dependence: { rho: 0.5, matchesUsed: 60, minPair: 20 } })
    expect(document.body.textContent).toContain('The 2 picks count as about 1.3 independent ones')
    r.unmount()
    wrap({ consensusModel: { confusion: {}, favourite: { n: 5, hits: 3, rate: 0.6 } } }) // too few settled favourites
    expect(document.body.textContent).not.toContain('Market updated by the experts')
  })
})

describe('ReliabilityChart (A9)', () => {
  it('draws bins with the diagonal and a table, or says how many forecasts it still needs', async () => {
    const { ReliabilityChart } = await import('../../src/components/charts.jsx')
    /** @type {NonNullable<Parameters<typeof import('../../src/components/charts.jsx').ReliabilityChart>[0]['report']>} */
    const report = partial({
      forecasts: 40, points: 120, ece: 0.034, recalibration: 'none',
      murphy: { reliability: 0.0012, resolution: 0.03, uncertainty: 0.2 },
      bins: [{ n: 60, meanP: 0.2, rate: 0.25, lo: 0.16, hi: 0.37 }, { n: 60, meanP: 0.6, rate: 0.55, lo: 0.42, hi: 0.67 }],
    })
    const r = render(<ReliabilityChart report={report} name="Market" />)
    expect(screen.getByRole('img', { name: 'Market reliability diagram: 2 bins, expected calibration error 3%' })).toBeInTheDocument()
    expect(document.body.textContent).toContain('Expected calibration error 3.4% over 40 forecasts (120 outcome probabilities)')
    expect(document.body.textContent).toContain('Too few settled forecasts to fit a recalibration (needs 100).')
    expect(screen.getAllByRole('row')).toHaveLength(3)
    expect(screen.getByRole('cell', { name: '16–37%' })).toBeInTheDocument()
    r.unmount()
    const r2 = render(<ReliabilityChart report={{ ...report, recalibration: 'platt' }} name="Market" />)
    expect(document.body.textContent).toContain('Enough to fit Platt scaling walk-forward.')
    r2.unmount()
    render(<ReliabilityChart report={partial({ forecasts: 1, points: 3, bins: null })} name="BetPredict Model" />)
    expect(document.body.textContent).toBe('BetPredict Model: 1 scored forecast so far; the reliability diagram needs at least 10 (30 outcome probabilities).')
  })
})

// I-11: the day's tickets are posted in the app; the Overview says when, and how many.
describe('IMP-11 today\'s tickets are posted on the Overview', () => {
  it('IMP-11-5 says how many tickets were posted and when, and that new ones come every day at midnight', () => {
    const s = accaSlate()
    s.accumulatorsMeta = { builtAt: '2026-12-03T22:01:00Z' }
    render(<Providers s={s}><FeaturedAccaPanel slate={s} go={vi.fn()} /></Providers>)
    const line = screen.getByText(/accumulators? posted/)
    const n = s.accumulators.filter((a) => a.status === 'built').length
    expect(line).toHaveTextContent(`${n} accumulator${n === 1 ? '' : 's'} posted ${new Date('2026-12-03T22:01:00Z').toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`)
    expect(line).toHaveTextContent('New accumulators are posted every day at midnight Johannesburg time (22:00 your time).')
    expect(line.querySelector('time')).toHaveAttribute('dateTime', '2026-12-03T22:01:00Z')
  })

  it('IMP-11-6 with no tickets for the date it says when the next ones are posted, not a time that never happened', () => {
    const s = slate(D)
    render(<Providers s={s}><FeaturedAccaPanel slate={s} go={vi.fn()} /></Providers>)
    expect(screen.getByText(/No accumulators posted for this date/)).toHaveTextContent('No accumulators posted for this date. New accumulators are posted every day at midnight Johannesburg time (22:00 your time).')
    expect(screen.queryByText(/accumulators? posted \d/)).toBeNull()
  })
})

describe('TicketsPosted in a flex line', () => {
  // .dash-line is display:flex, which makes every bare text node its own item: the closing
  // "." wrapped onto its own line on the Overview (2026-12-12). The sentence is one element.
  const s = { accumulators: [{ status: 'built' }, { status: 'built' }], accumulatorsMeta: { builtAt: '2026-12-12T11:06:41Z' } }
  it.each([
    ['final', s],
    ['provisional', { ...s, accumulatorsMeta: { ...s.accumulatorsMeta, provisional: true } }],
    ['none', { accumulators: [] }],
    ['no time', { accumulators: [{ status: 'built' }] }],
    ['rebuilt', { ...s, accumulatorsMeta: { ...s.accumulatorsMeta, rebuilt: { reason: 'invalid', previousBuiltAt: '2026-12-11T22:00:00Z' } } }],
  ])('keeps the %s sentence in a single child of the line', (_, sl) => {
    const { container } = render(<TicketsPosted slate={sl} className="dash-line" />)
    const p = container.querySelector('p.dash-line')
    expect(p.childNodes).toHaveLength(1)
    expect(p.firstChild.nodeType).toBe(1)
    expect(p.textContent).toMatch(/\.$/)
  })
})

describe('TicketsPosted names whose midnight it means (live 2026-12-14: Tokyo read "posted 07:06 … at midnight")', async () => {
  const { midnightText } = await import('../../src/components/TicketsPosted.jsx')
  it('adds the viewer\'s clock outside the slates\' zone', () => {
    expect(midnightText('Asia/Tokyo', 'Africa/Johannesburg', '2026-12-14')).toBe('midnight Johannesburg time (07:00 your time)')
    expect(midnightText('America/New_York', 'Africa/Johannesburg', '2026-12-14')).toBe('midnight Johannesburg time (17:00 your time)')
    expect(midnightText('Africa/Johannesburg', 'Africa/Johannesburg', '2026-12-14')).toBe('midnight')
    expect(midnightText('Africa/Harare', 'Africa/Johannesburg', '2026-12-14')).toBe('midnight') // same clock
    expect(midnightText('Europe/London', 'America/Argentina/Buenos_Aires', '2026-12-14')).toBe('midnight Buenos Aires time (03:00 your time)')
    expect(midnightText(undefined, 'Africa/Johannesburg', 'bad')).toBe('midnight')
  })
  it('says it in the posted and provisional lines (tests run in UTC)', () => {
    const s = { accumulators: [{ status: 'built' }], accumulatorsMeta: { builtAt: '2026-12-13T22:06:00Z' } }
    expect(render(<TicketsPosted slate={s} />).container.textContent).toMatch(/every day at midnight Johannesburg time \(22:00 your time\)\.$/)
    expect(render(<TicketsPosted slate={{ ...s, accumulatorsMeta: { ...s.accumulatorsMeta, provisional: true } }} />).container.textContent).toMatch(/final accumulators are posted at midnight Johannesburg time \(22:00 your time\)\.$/)
  })
})

describe('TicketsPosted says why the day\'s tickets were rebuilt (2026-12-13)', () => {
  it('names the reason and when the replaced tickets were posted', () => {
    const base = { accumulators: [{ status: 'built' }], accumulatorsMeta: { builtAt: '2026-12-13T15:29:00Z' } }
    const text = (meta) => render(<TicketsPosted slate={{ ...base, accumulatorsMeta: { ...base.accumulatorsMeta, ...meta } }} />).container.textContent
    expect(text({ rebuilt: { reason: 'invalid', previousBuiltAt: '2026-12-12T22:06:00Z' } })).toMatch(/Rebuilt then: an accumulator held a match no longer listed, or one match twice \(first posted .+\)\. New accumulators are posted every day at midnight Johannesburg time \(22:00 your time\)\.$/)
    expect(text({ rebuilt: { reason: 'excluded', previousBuiltAt: '2026-12-12T22:06:00Z' } })).toMatch(/we took off the site/)
    expect(text({ rebuilt: { reason: 'other', previousBuiltAt: '2026-12-12T22:06:00Z' } })).toMatch(/a published accumulator was found to be wrong/)
    expect(text({})).not.toMatch(/Rebuilt/)
  })
})
