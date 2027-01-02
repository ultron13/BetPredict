// Iteration 207: giving a call on an opened match, and the "Your own calls" page.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, screen, act, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { YourCall } from '../../src/components/YourCall.jsx'
import Calls from '../../src/pages/Calls.jsx'
import { CALLS_KEY } from '../../src/hooks/useCalls.js'
import { SlateContext } from '../../src/components/predictions.jsx'
import { enrichSlate } from '../../src/lib/matches.js'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { slateToday } from '../../src/lib/format.js'
import { addDays } from '../../shared/dates.mjs'
import { slate, match, tip, partial } from '../fixtures.mjs'
import { AuthContext } from '../../src/hooks/useAuth.js'
import { slateCtx, authState } from './contexts.js'

const soon = () => new Date(Date.now() + 3_600_000).toISOString()
const view = (over = {}, sport = 'football') => enrichSlate(normalizeSlate(slate(slateToday(), [{ key: sport, matches: [match({ kickoffUtc: soon(), probsSource: 'market', tips: [tip('sm', 'Match Result', 'Draw')], ...over })] }])))[0]
const box = (m = view(), started = false, model = null) => (
  <SlateContext.Provider value={slateCtx({ slateDate: slateToday() })}><YourCall match={m} started={started} model={model} /></SlateContext.Provider>
)
const stored = () => JSON.parse(window.localStorage.getItem(CALLS_KEY) ?? '[]')
/** What another tab storing `list` does here. @param {unknown[] | null} list */
const otherTab = (list) => act(() => {
  if (list) window.localStorage.setItem(CALLS_KEY, JSON.stringify(list)); else window.localStorage.removeItem(CALLS_KEY)
  window.dispatchEvent(new StorageEvent('storage', { key: CALLS_KEY }))
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); otherTab(null) })

describe('a call on an opened match', () => {
  it('is given, changed and removed, by keyboard, with the market’s chances of that moment', async () => {
    render(box())
    await userEvent.click(screen.getByRole('button', { name: 'Give your own chances' }))
    expect(screen.getByLabelText('Arsenal')).toHaveFocus()
    await userEvent.keyboard('60{Tab}25{Enter}')
    expect(screen.getByText('Arsenal 60% · Draw 25% · Chelsea 15%')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Call saved.')
    expect(screen.getByRole('button', { name: 'Change' })).toHaveFocus()
    expect(stored()).toEqual([expect.objectContaining({ matchId: 'arsenal-vs-chelsea', p: { home: 60, draw: 25, away: 15 }, market: { home: 50, draw: 25, away: 25 } })])
    await userEvent.click(screen.getByRole('button', { name: 'Change' }))
    await userEvent.clear(screen.getByLabelText('Arsenal'))
    await userEvent.type(screen.getByLabelText('Arsenal'), '70{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('These add up to 110%')
    await userEvent.clear(screen.getByLabelText('Chelsea'))
    await userEvent.keyboard('5{Enter}')
    expect(stored()).toEqual([expect.objectContaining({ p: { home: 70, draw: 25, away: 5 } })])
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(stored()).toEqual([])
    expect(screen.getByRole('button', { name: 'Give your own chances' })).toHaveFocus()
  })
  it('is refused when the match starts while the form is open', async () => {
    render(box(view({ kickoffUtc: new Date(Date.now() + 60_000).toISOString() })))
    await userEvent.click(screen.getByRole('button', { name: 'Give your own chances' }))
    await userEvent.keyboard('60{Tab}25')
    vi.useFakeTimers({ now: Date.now() + 120_000, toFake: ['Date'] })
    await userEvent.keyboard('{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('This match has started')
    expect(stored()).toEqual([])
  })
  it('is found again when a source lists the match turned round, with the chances on the right teams (iteration 208)', async () => {
    otherTab([{ date: addDays(slateToday(), -1), sport: 'football', matchId: 'old', home: 'Chelsea', away: 'Arsenal', kickoffUtc: soon(), at: new Date().toISOString(), p: { home: 10, draw: 20, away: 70 } }])
    render(box())
    expect(screen.getByText('Chelsea 10% · Draw 20% · Arsenal 70%')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Change' }))
    expect(screen.getByLabelText('Arsenal')).toHaveValue('70')
    await userEvent.keyboard('{Enter}')
    expect(stored()).toEqual([expect.objectContaining({ home: 'Arsenal', p: { home: 70, draw: 20, away: 10 } })])
  })
  it('says so when the browser does not store it (iteration 208)', async () => {
    render(box())
    await userEvent.click(screen.getByRole('button', { name: 'Give your own chances' }))
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError') })
    await userEvent.keyboard('60{Tab}25{Enter}')
    full.mockRestore()
    expect(screen.getByRole('status')).toHaveTextContent('did not let us store this call')
  })
  it('is not offered after the start, without an exact start or a pick (its score is never recorded), or where overtime would hide a draw', () => {
    for (const [m, started] of /** @type {Array<[ReturnType<typeof view>, boolean]>} */ ([[view(), true], [view({ kickoffUtc: null }), false], [view({ tips: [] }), false], [view({}, 'ice-hockey'), false]])) {
      const { container, unmount } = render(box(m, started))
      expect(container).toBeEmptyDOMElement()
      unmount()
    }
  })
  it('stays on show, closed, once the match has started', async () => {
    const m = view()
    const { rerender } = render(box(m))
    await userEvent.click(screen.getByRole('button', { name: 'Give your own chances' }))
    await userEvent.keyboard('60{Tab}25{Enter}')
    rerender(box(m, true))
    expect(screen.getByText('Arsenal 60% · Draw 25% · Chelsea 15%')).toBeInTheDocument()
    expect(screen.getByText('Calls close at kick-off.')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('the page', () => {
  const day = addDays(slateToday(), -1)
  const given = (over = {}) => ({
    date: day, sport: 'football', matchId: 'arsenal-vs-chelsea', home: 'Arsenal', away: 'Chelsea', kickoffUtc: `${day}T15:00:00.000Z`, at: `${day}T09:00:00.000Z`,
    p: { home: 60, draw: 20, away: 20 }, market: { home: 50, draw: 30, away: 20 }, ...over,
  })
  it('says how to start, and leads to the matches, not to a bet', async () => {
    const go = vi.fn()
    render(<Calls go={go} />)
    expect(screen.getByRole('status')).toHaveTextContent('No calls yet')
    await userEvent.click(screen.getByRole('link', { name: 'Predictions' }))
    expect(go).toHaveBeenCalledWith('/predictions')
  })
  it('fetches the result of a played match, keeps it, and compares with the market', async () => {
    const played = slate(day, [{ key: 'football', matches: [match({ kickoffUtc: `${day}T15:00:00.000Z`, result: partial({ status: 'won', score: '2-1' }) })] }])
    const fetched = vi.fn(async () => new Response(JSON.stringify(played), { headers: { 'content-type': 'application/json' } }))
    vi.stubGlobal('fetch', fetched)
    otherTab([given()])
    render(<Calls />)
    expect(await screen.findByText(/you said 60%/)).toBeInTheDocument()
    expect(stored()[0]).toMatchObject({ outcome: 'home', score: '2-1' })
    expect(fetched).toHaveBeenCalledTimes(1)
    const row = within(screen.getByRole('table', { name: /Your average miss beside others/ })).getByRole('row', { name: /Bookmaker market/ })
    expect(row).toHaveTextContent('1 match · small sample') // 0.4² + 0.2² + 0.2² and 0.5² + 0.3² + 0.2²
    expect(row).toHaveTextContent('0.240.38')
    expect(screen.getByText(/Small sample: too few to tell skill from luck/)).toBeInTheDocument()
  })
  it('says what each call is waiting for, and when it was not counted', () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    const ahead = addDays(slateToday(), 2)
    otherTab([given(), given({ matchId: 'b', date: ahead, kickoffUtc: `${ahead}T15:00:00.000Z` }), given({ matchId: 'c', outcome: 'none', score: '1-1' }), given({ matchId: 'd', date: '2026-01-02', kickoffUtc: '2026-01-02T15:00:00.000Z' })])
    render(<Calls />)
    const rows = within(screen.getByRole('table', { name: 'Your calls' })).getAllByRole('row').slice(1).map((r) => r.lastElementChild?.textContent)
    expect(rows).toEqual(['Not played yet', expect.stringMatching(/^(Waiting for the result|No result yet: )/), 'Not counted1-1', 'No result found in time'])
    expect(screen.getByText('None of your calls has a result yet.')).toBeInTheDocument()
  })
  it('two days after the start, says why a result may not come (iteration 208)', () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    const before = addDays(slateToday(), -4)
    otherTab([given({ date: before, kickoffUtc: `${before}T15:00:00.000Z` })])
    render(<Calls />)
    expect(screen.getByText(/No result yet: it may have been postponed/)).toBeInTheDocument()
  })
  it('deletes them all only after asking', async () => {
    otherTab([given({ outcome: 'home', score: '1-0' })])
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    render(<Calls />)
    await userEvent.click(screen.getByRole('button', { name: 'Delete all calls' }))
    await userEvent.click(screen.getByRole('button', { name: 'Keep them' }))
    expect(stored()).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: 'Delete all calls' }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete all' }))
    expect(stored()).toEqual([])
    expect(screen.getByText('No calls yet')).toBeInTheDocument()
  })
})

describe('signed in (iteration 210)', () => {
  const day = slateToday()
  const given = (over = {}) => ({ date: day, sport: 'football', matchId: 'arsenal-vs-chelsea', home: 'Arsenal', away: 'Chelsea', kickoffUtc: soon(), at: new Date().toISOString(), p: { home: 60, draw: 20, away: 20 }, ...over })
  let n = 0
  /** A server that keeps one list; `fail` makes the next answers fail. @param {ReturnType<typeof given>[]} calls */
  const server = (calls) => {
    const api = { calls, fail: false, asked: /** @type {string[]} */ ([]), id: `u${++n}` }
    vi.stubGlobal('fetch', vi.fn(async (path, { method = 'GET', body = '' } = {}) => {
      api.asked.push(`${method} ${path}`)
      if (api.fail) return new Response('{}', { status: 503 })
      const sent = body ? JSON.parse(body) : {}
      if (path === '/api/calls/import') api.calls = [...api.calls, ...sent.calls]
      else if (method === 'POST') api.calls = [sent.call]
      else if (method === 'DELETE') api.calls = []
      return new Response(JSON.stringify({ calls: api.calls }))
    }))
    return api
  }
  /** @param {string | null} id @param {import('react').ReactNode} what @param {object} [over] */
  const as = (id, what, over = {}) => <AuthContext.Provider value={authState({ status: 'ready', user: id ? { id } : null, ...over })}>{what}</AuthContext.Provider>

  it('a call goes to the account and not to the browser; one that is not taken keeps the form, and says so', async () => {
    const api = server([])
    render(as(api.id, box()))
    await userEvent.click(await screen.findByRole('button', { name: 'Give your own chances' }))
    api.fail = true
    await userEvent.keyboard('60{Tab}25{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('Your account was not changed')
    expect(screen.getByLabelText('Arsenal')).toHaveValue('60')
    api.fail = false
    await userEvent.click(screen.getByRole('button', { name: 'Save call' }))
    expect(await screen.findByText('Arsenal 60% · Draw 25% · Chelsea 15%')).toBeInTheDocument()
    expect(stored()).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(await screen.findByRole('button', { name: 'Give your own chances' })).toBeInTheDocument()
    expect(api.asked.at(-1)).toBe(`DELETE /api/calls/${day}/football/arsenal-vs-chelsea`)
  })
  it('does not offer a new call while it is not known whether there is one', async () => {
    const api = server([given()])
    api.fail = true
    render(as(api.id, box()))
    expect(await screen.findByRole('alert')).toHaveTextContent('Your calls could not be loaded')
    expect(screen.queryByRole('button', { name: 'Give your own chances' })).toBeNull()
    api.fail = false
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Arsenal 60% · Draw 20% · Chelsea 20%')).toBeInTheDocument()
  })
  it('never shows one account’s calls to the next, or after signing out', async () => {
    const api = server([given()])
    const { rerender } = render(as(api.id, <Calls />))
    expect(await screen.findByRole('table', { name: 'Your calls' })).toBeInTheDocument()
    rerender(as(null, <Calls />))
    expect(screen.getByText('No calls yet')).toBeInTheDocument()
    api.calls = []
    rerender(as('somebody-else', <Calls />))
    expect(screen.queryByRole('table', { name: 'Your calls' })).toBeNull()
    expect(await screen.findByText(/Your calls are kept in your account/)).toBeInTheDocument()
  })
  it('moves this browser’s calls only when asked, and keeps them here if that fails', async () => {
    const api = server([])
    otherTab([given()])
    render(as(api.id, <Calls />))
    const move = await screen.findByRole('button', { name: 'Move to my account' })
    expect(screen.queryByRole('table', { name: 'Your calls' })).toBeNull()
    api.fail = true
    await userEvent.click(move)
    expect(await screen.findByText(/They were not moved/)).toBeInTheDocument()
    expect(stored()).toHaveLength(1)
    api.fail = false
    await userEvent.click(screen.getByRole('button', { name: 'Move to my account' }))
    expect(await screen.findByText('Moved to your account.')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Your calls' })).toBeInTheDocument()
    expect(stored()).toEqual([])
  })
  it('keeps them here when the sign-in ends before they are sent (iteration 212)', async () => {
    const api = server([])
    otherTab([given()])
    const { rerender } = render(as(api.id, <><Calls />{box()}</>))
    const move = await screen.findByRole('button', { name: 'Move to my account' })
    let answer = () => {}
    vi.stubGlobal('fetch', vi.fn((path) => new Promise((res) => { if (path === '/api/calls') answer = () => res(new Response(JSON.stringify({ calls: [] }))) })))
    await userEvent.click(screen.getByRole('button', { name: 'Give your own chances' }))
    await userEvent.keyboard('60{Tab}25{Enter}') // still on its way, so the move waits
    await userEvent.click(move)
    rerender(as(null, <Calls />))
    await act(async () => { answer(); await new Promise((r) => { setTimeout(r, 20) }) })
    expect(vi.mocked(fetch).mock.calls.filter(([path]) => String(path).startsWith('/api/calls'))).toHaveLength(1)
    expect(stored()).toHaveLength(1)
  })
  it('does not say there are no calls while the account cannot be reached (iteration 216)', () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    const { rerender } = render(as(null, <Calls />, { available: false, unreachable: true }))
    expect(screen.getByText('No calls to show')).toBeInTheDocument()
    expect(screen.queryByText('No calls yet')).toBeNull()
    rerender(as(null, <Calls />))
    expect(screen.getByText('No calls yet')).toBeInTheDocument()
  })
  it('says so when accounts cannot be reached, and keeps calls in the browser meanwhile', () => {
    otherTab([given()])
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    render(as(null, <Calls />, { available: false, unreachable: true }))
    expect(screen.getByText(/Accounts could not be reached/)).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Your calls' })).toBeInTheDocument()
  })
})
