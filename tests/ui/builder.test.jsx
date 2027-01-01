import { describe, it, expect, vi, afterEach, beforeEach, onTestFinished } from 'vitest'
import { useLayoutEffect } from 'react'
import { render, screen, within, waitFor, fireEvent, act } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import Builder, { money } from '../../src/pages/Builder.jsx'
import { AccumulatorCard, accaToSlipLegs } from '../../src/pages/Accumulators.jsx'
import AssistantPanel, { SlipCard } from '../../src/components/AssistantPanel.jsx'
import { SlateContext, ResultBadge } from '../../src/components/predictions.jsx'
import { PredictionBreakdown } from '../../src/components/MatchDetails.jsx'
import { SlipContext, useSlipState, SLIP_KEY, SAVED_KEY } from '../../src/hooks/useSlip.js'
import { buildAccumulators } from '../../shared/accumulators.mjs'
import { slipSummary, DOUBLE_CHANCE } from '../../shared/slip.mjs'
import { findSelection } from '../../shared/selections.mjs'
import { accaCategories } from '../../shared/bet-history.mjs'
import { enrichSlate } from '../../src/lib/matches.js'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { slate, match, tip, partial } from '../fixtures.mjs'
import { slateCtx } from './contexts.js'
import { visible } from './queries.js'

const D = '2026-12-04'
const NAMES = ['Arsenal', 'Burnley', 'Chelsea', 'Derby', 'Everton', 'Fulham', 'Watford', 'Hull']
function testSlate() {
  const ms = NAMES.map((home, i) => match({
    id: `m${i}`, home, away: `${home} Rovers`, kickoff: `1${i}:00`, probs: { home: 0.6, draw: 0.2, away: 0.2 },
    tips: [
      tip('model', 'Match Result', `${home} to win`, { prob: 0.6, odds: 1.6, oddsKind: 'model-fair' }),
      tip('model', 'Total Goals', 'Over 2.5', { prob: 0.7, odds: 1.4, oddsKind: 'model-fair' }),
      ...(i === 0 ? [tip('sm', 'Match Result', 'Arsenal to win')] : []),
    ],
  }))
  ms.push(match({ id: 'done', home: 'Oldtown', away: 'Newtown', result: { status: 'won', score: '2-0', tipResults: ['won', 'won'] } }))
  const s = slate(D, [{ key: 'football', name: 'Football', matches: ms }, { key: 'basketball', name: 'Basketball', matches: [match({ id: 'nba', home: 'Celtics', away: 'Knicks', probs: { home: 0.65, draw: null, away: 0.35 }, tips: [tip('model', 'Moneyline', 'Celtics to win', { prob: 0.65, odds: 1.5, oddsKind: 'model-fair' })] })] }])
  s.accumulators = buildAccumulators(s, { sizes: [6] })
  return s
}
const sel = (s, m, market, pick) => findSelection(s, `${D}|football|${m}|${market}|${pick}`)

// The test reads the live slip API after each commit.
let api
function Providers({ s, children }) {
  const value = useSlipState()
  useLayoutEffect(() => { api = value })
  return (
    <SlateContext.Provider value={slateCtx({ sources: s.sources, generatedAt: s.generatedAt, slateDate: s.slateDate })}>
      <SlipContext.Provider value={value}>{children}</SlipContext.Provider>
    </SlateContext.Provider>
  )
}
const renderWith = (s, ui) => render(<Providers s={s}>{ui}</Providers>)
const json = (body, status = 200) => ({ ok: status < 400, status, headers: { get: (/** @type {string} */ h) => (/type/i.test(h) ? 'application/json' : null) }, json: async () => body })

beforeEach(() => {
  window.localStorage.clear()
  // Slates for other dates are fetched to grade saved slips: answer "not found".
  vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'not_found' }, 404)))
})
afterEach(() => vi.unstubAllGlobals())

describe('slip state', () => {
  it('follows changes made in another tab instead of writing an older list back', async () => {
    const s = testSlate()
    renderWith(s, null)
    const a = sel(s, 'm0', 'Match Result', 'Arsenal to win')
    await waitFor(() => api.add(a))
    await waitFor(() => expect(api.slip.legs).toHaveLength(1))
    expect(api.canUndo).toBe(true)

    // Another tab tracks a bet: it writes the saved list and fires a storage event here.
    const other = [{ id: 'x1', name: 'From the other tab', legs: [], stake: 10, currency: 'R', savedAt: '2026-12-04T10:00:00Z', placedAt: '2026-12-04T10:00:00Z' }]
    const text = JSON.stringify(other)
    window.localStorage.setItem(SAVED_KEY, text)
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: SAVED_KEY, newValue: text, storageArea: window.localStorage })) })
    await waitFor(() => expect(api.saved.map((x) => x.id)).toEqual(['x1']))

    // A change in this tab must keep the other tab's bet.
    api.setStake(5)
    await waitFor(() => expect(api.slip.stake).toBe(5))
    expect(JSON.parse(window.localStorage.getItem(SAVED_KEY)).map((x) => x.id)).toEqual(['x1'])

    // The other tab clears its slip: this tab follows, and its undo steps are dropped.
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: SLIP_KEY, newValue: JSON.stringify({ legs: [] }), storageArea: window.localStorage })) })
    await waitFor(() => expect(api.slip.legs).toHaveLength(0))
    expect(api.canUndo).toBe(false)

    // localStorage.clear() elsewhere (key null) resets both; unrelated keys and session storage are ignored.
    window.localStorage.clear()
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: null, storageArea: window.localStorage })) })
    await waitFor(() => expect(api.saved).toEqual([]))
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: SAVED_KEY, newValue: text, storageArea: window.sessionStorage })) })
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'other', newValue: '1', storageArea: window.localStorage })) })
    expect(api.saved).toEqual([])
  })

  it('does not rewrite a value that is already stored', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    renderWith(testSlate(), null)
    await waitFor(() => expect(api).toBeTruthy())
    const writes = setItem.mock.calls.length
    api.setName('') // same as before: no state change, no write
    api.setStake(null)
    await new Promise((r) => setTimeout(r, 20))
    expect(setItem.mock.calls.length).toBe(writes)
    setItem.mockRestore()
  })

  it('never holds one selection twice: replacing a leg with another leg\'s is not offered and not done (iteration 177)', async () => {
    const s = testSlate()
    renderWith(s, <Builder slate={s} />)
    const win = sel(s, 'm0', 'Match Result', 'Arsenal to win')
    const over = sel(s, 'm0', 'Total Goals', 'Over 2.5')
    await waitFor(() => { api.add(win); api.add(over) })
    await waitFor(() => expect(api.slip.legs).toHaveLength(2))
    api.replace(win.key, over)
    await new Promise((r) => setTimeout(r, 20))
    expect(api.slip.legs.map((l) => l.key)).toEqual([win.key, over.key])
    const offered = (/** @type {HTMLElement} */ box) => within(box).getAllByRole('option').map((o) => /** @type {HTMLOptionElement} */ (o).value)
    const slip = await visible().findByRole('region', { name: 'Your accumulator' })
    const [first, second] = visible(slip).getAllByRole('combobox', { name: /^Selection for Arsenal/ })
    expect(offered(first)).toContain(win.key)
    expect(offered(first)).not.toContain(over.key)
    expect(offered(second)).not.toContain(win.key)
  })
  it.each([['at once', false], ['after a page reload', true]])('a placed bet recorded with one selection twice keeps both when edited and saved %s (iteration 177)', async (_, reload) => {
    const s = testSlate()
    const over = sel(s, 'm0', 'Total Goals', 'Over 2.5')
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([{ id: 'old', name: 'Old bet', legs: [over, over], stake: 5, placedAt: '2026-12-03T10:00:00.000Z' }]))
    const first = renderWith(s, null)
    act(() => { api.open('old') })
    await waitFor(() => expect(api.slip.legs).toHaveLength(2))
    if (reload) { first.unmount(); renderWith(s, null) }
    act(() => { api.setStake(10) })
    act(() => { api.save() })
    await waitFor(() => expect(api.saved[0]).toMatchObject({ id: 'old', stake: 10, placedAt: '2026-12-03T10:00:00.000Z' }))
    expect(api.saved[0].legs).toHaveLength(2)
    act(() => { api.save({ asNew: true }) }) // a new accumulator is not that bet
    await waitFor(() => expect(api.saved).toHaveLength(2))
    expect(api.saved[0].legs).toHaveLength(1)
  })
  it('adds, toggles, replaces, prices, stakes and undoes', async () => {
    const s = testSlate()
    renderWith(s, null)
    const a = sel(s, 'm0', 'Match Result', 'Arsenal to win')
    const b = sel(s, 'm1', 'Total Goals', 'Over 2.5')
    await waitFor(() => api.add(a))
    await waitFor(() => expect(api.slip.legs).toHaveLength(1))
    api.add(a) // duplicate ignored
    api.toggle(b)
    await waitFor(() => expect(api.slip.legs.map((l) => l.matchId)).toEqual(['m0', 'm1']))
    expect(api.has(b.key)).toBe(true)
    api.toggle(b)
    await waitFor(() => expect(api.slip.legs).toHaveLength(1))
    api.replace(a.key, sel(s, 'm0', 'Total Goals', 'Over 2.5'))
    await waitFor(() => expect(api.slip.legs[0].market).toBe('Total Goals'))
    api.setUserOdds(api.slip.legs[0].key, 1.55)
    api.setStake(20)
    api.setCurrency('R')
    api.setName('  My acca  ')
    await waitFor(() => expect(api.slip).toMatchObject({ stake: 20, currency: 'R' }))
    expect(api.slip.legs[0].userOdds).toBe(1.55)
    api.setUserOdds(api.slip.legs[0].key, 0.2)
    api.setStake(-1)
    api.setCurrency('¥')
    await waitFor(() => expect(api.slip).toMatchObject({ stake: null, currency: '' }))
    expect(api.slip.legs[0].userOdds).toBeNull()
    expect(JSON.parse(window.localStorage.getItem(SLIP_KEY)).legs).toHaveLength(1)

    api.undo()
    await waitFor(() => expect(api.slip.legs[0].market).toBe('Match Result'))
    api.clear()
    await waitFor(() => expect(api.slip.legs).toEqual([]))
    api.undo()
    await waitFor(() => expect(api.slip.legs).toHaveLength(1))
    while (api.canUndo) { api.undo(); await waitFor(() => {}) }
    api.undo() // nothing left: no-op
    expect(api.canUndo).toBe(false)
  })

  it('saves, updates, opens, duplicates and deletes saved accumulators', async () => {
    const s = testSlate()
    renderWith(s, null)
    expect(api.save()).toBeNull() // empty slip
    api.loadLegs([sel(s, 'm0', 'Match Result', 'Arsenal to win')], 'Weekend')
    await waitFor(() => expect(api.slip.name).toBe('Weekend'))
    let id
    await waitFor(() => { id = api.save() })
    await waitFor(() => expect(api.saved).toHaveLength(1))
    expect(api.saved[0]).toMatchObject({ id, name: 'Weekend' })
    expect(api.slip.id).toBe(id)

    api.add(sel(s, 'm1', 'Total Goals', 'Over 2.5'))
    await waitFor(() => expect(api.slip.legs).toHaveLength(2))
    api.save()
    await waitFor(() => expect(api.saved[0].legs).toHaveLength(2))
    expect(api.saved).toHaveLength(1)
    api.setName('')
    await waitFor(() => expect(api.slip.name).toBe(''))
    api.save({ asNew: true })
    await waitFor(() => expect(api.saved).toHaveLength(2))
    expect(api.saved[0].name).toBe('2-selection accumulator')

    api.duplicate(id)
    await waitFor(() => expect(api.saved).toHaveLength(3))
    expect(api.saved[0].name).toBe('Weekend (copy)')
    api.clear()
    api.open(id)
    await waitFor(() => expect(api.slip.id).toBe(id))
    api.removeSaved(id)
    await waitFor(() => expect(api.slip.id).toBeNull())
    api.open('missing')
    api.duplicate('missing')
    expect(JSON.parse(window.localStorage.getItem(SAVED_KEY))).toHaveLength(2)
  })

  it('restores from storage, ignoring broken entries', () => {
    const s = testSlate()
    window.localStorage.setItem(SLIP_KEY, JSON.stringify({ legs: [sel(s, 'm0', 'Match Result', 'Arsenal to win')], stake: 5, id: 3, name: 7 }))
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([null, { id: 'a', legs: [], name: '', savedAt: 5 }, { legs: [] }]))
    renderWith(s, null)
    expect(api.slip).toMatchObject({ stake: 5, id: null, name: '' })
    expect(api.saved).toEqual([{ legs: [], stake: null, currency: '', id: 'a', name: 'Untitled', savedAt: null, placedAt: null, results: {}, cashOut: null }])
  })

  it('survives corrupt or blocked storage', async () => {
    window.localStorage.setItem(SLIP_KEY, '{not json')
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    const s = testSlate()
    renderWith(s, null)
    expect(api.slip.legs).toEqual([])
    api.add(sel(s, 'm0', 'Match Result', 'Arsenal to win'))
    await waitFor(() => expect(api.slip.legs).toHaveLength(1))
    setItem.mockRestore()
  })
})

describe('a tracked ticket\'s origin in this browser', () => {
  it('is read back from storage; anything but "betpredict" is the user\'s own', async () => {
    const s = testSlate()
    const legs = [sel(s, 'm0', 'Match Result', 'Arsenal to win')]
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([
      { id: 'a', name: 'BetPredict 2-selection', legs, source: 'betpredict', placedAt: '2026-12-04T10:00:00Z' },
      { id: 'b', name: 'Mine', legs, source: 'admin', placedAt: '2026-12-04T10:00:00Z' },
    ]))
    renderWith(s, null)
    await waitFor(() => expect(api.saved).toHaveLength(2))
    expect(api.saved.map((x) => x.source)).toEqual(['betpredict', undefined])
  })
})

describe('Builder page', () => {
  it('iteration 78: with no slate yet, draws the slip and saved list, holds the picker, and fetches no slate', async () => {
    const s = testSlate()
    const { rerender } = renderWith(s, <Builder slate={s} onAsk={null} />)
    await waitFor(() => api.add(sel(s, 'm0', 'Match Result', 'Arsenal to win')))
    const fetches = vi.mocked(fetch)
    fetches.mockClear()
    rerender(<Providers s={s}><Builder slate={null} onAsk={null} /></Providers>)
    expect(screen.getByText(/1 of \d+ selections/)).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Loading the matches to pick from' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Saved accumulators' })).toBeInTheDocument()
    await new Promise((r) => setTimeout(r, 20))
    expect(fetches).not.toHaveBeenCalled() // today's slate is loading already; the selections' days wait for it
  })

  it('does not offer a match that has kicked off, and says how many are hidden (live 2026-12-14)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-04T15:00:00Z'))
    onTestFinished(() => { vi.useRealTimers() })
    const s = testSlate()
    Object.assign(s.sports[0].matches[0], { kickoffUtc: '2026-12-04T14:00:00.000Z' }) // an hour ago
    Object.assign(s.sports[0].matches[1], { kickoffUtc: '2026-12-04T19:00:00.000Z' }) // later today
    renderWith(s, <Builder slate={s} />)
    const listed = [...document.querySelectorAll('.pick-teams')].map((el) => el.textContent)
    expect(listed.some((t) => t.includes(`${s.sports[0].matches[0].home} v ${s.sports[0].matches[0].away}`))).toBe(false)
    expect(listed.some((t) => t.includes(`${s.sports[0].matches[1].home} v ${s.sports[0].matches[1].away}`))).toBe(true)
    expect(screen.getAllByText('1 match has kicked off and is not listed.').length).toBeGreaterThan(0)
  })

  it('does not offer a match with no kick-off time once its day is over (live 2026-12-15: Anderlecht v Charleroi of 13 Dec)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-06T01:00:00Z'))
    onTestFinished(() => { vi.useRealTimers() })
    const s = testSlate()
    for (const sp of s.sports) for (const m of sp.matches) { delete m.kickoffUtc; m.kickoff = 'TBD' }
    renderWith(s, <Builder slate={s} />)
    expect(document.querySelectorAll('.pick-teams')).toHaveLength(0)
    expect(screen.getByText('No open matches on this day')).toBeInTheDocument()
  })

  it('says when every match on the slate has kicked off, and offers the next day instead of other filters (live 2026-12-14)', async () => {
    // Live at 23:50: "132 matches have kicked off and are not listed. No selections match: try another
    // sport, market or a lower minimum chance", which no filter could change.
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-04T22:00:00Z'))
    onTestFinished(() => { vi.useRealTimers() })
    const s = testSlate()
    for (const sp of s.sports) for (const m of sp.matches) m.kickoffUtc = '2026-12-04T14:00:00.000Z'
    const setDate = vi.fn()
    renderWith(s, <Builder slate={s} upcoming={[{ date: '2026-12-05', matches: 12, tickets: 6 }]} setDate={setDate} />)
    expect(screen.getByText('No open matches on this day')).toBeInTheDocument()
    expect(screen.queryByText('No selections match')).toBeNull()
    expect(screen.getByText(/Every match on Fri 4 Dec has kicked off or finished\./)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open Sat 5 Dec' }))
    expect(setDate).toHaveBeenCalledWith('2026-12-05')
  })

  it('on a past day whose matches are all over, offers today before the days ahead (live 2026-12-15)', async () => {
    // The 14th's builder, just after midnight, offered "Open Wed 16 Dec" and skipped the 15th.
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-04T22:00:00Z'))
    onTestFinished(() => { vi.useRealTimers() })
    const s = testSlate()
    for (const sp of s.sports) for (const m of sp.matches) m.kickoffUtc = '2026-12-04T14:00:00.000Z'
    const setDate = vi.fn()
    renderWith(s, <Builder slate={s} today="2026-12-05" retainedDates={[{ date: '2026-12-05', total: 40 }, { date: '2026-12-04', total: 30 }]}
      upcoming={[{ date: '2026-12-06', matches: 12, tickets: 6 }]} setDate={setDate} />)
    expect(screen.getByText(/Sat 5 Dec has 40 matches\./)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open Sat 5 Dec' }))
    expect(setDate).toHaveBeenCalledWith('2026-12-05')
  })

  it('shows kick-offs in the viewer\'s clock and day, not the sources\' UTC label (live 2026-12-14)', async () => {
    // The tests run in UTC; a stale "10:00" label with a later instant shows which one is read.
    // The clock is before that kick-off: a match that has started is not offered.
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-04T09:00:00Z'))
    onTestFinished(() => { vi.useRealTimers() })
    const s = testSlate()
    Object.assign(s.sports[0].matches[0], { kickoff: '10:00', kickoffUtc: '2026-12-05T01:30:00.000Z' })
    s.accumulators = buildAccumulators(s, { sizes: [6] })
    renderWith(s, <Builder slate={s} />)
    const teams = [...document.querySelectorAll('.pick-teams')].find((el) => /Arsenal v Arsenal Rovers/.test(el.textContent))
    expect(teams).toHaveTextContent(/Arsenal v Arsenal Rovers 5 Dec 01:30$/)
    api.add(sel(s, 'm0', 'Match Result', 'Arsenal to win'))
    const slip = await visible().findByRole('region', { name: 'Your accumulator' })
    await waitFor(() => expect(within(slip).getByText(/^Sat 5 Dec · 01:30 ·/)).toBeInTheDocument())
  })

  it('starts empty and adds selections from the picker', async () => {
    const s = testSlate()
    renderWith(s, <Builder slate={s} onAsk={vi.fn()} />)
    expect(screen.getByText('No selections yet')).toBeInTheDocument()
    expect(screen.getByText(/Saved accumulators appear here/)).toBeInTheDocument()
    expect(screen.queryByText('Oldtown v Newtown')).toBeNull() // settled: not offered

    await userEvent.click(visible().getByRole('button', { name: /^Add Arsenal v Arsenal Rovers: Match Result Arsenal to win, odds/ }))
    await userEvent.click(visible().getByRole('button', { name: /^Add Burnley v Burnley Rovers: Total Goals Over 2\.5, odds/ }))
    const slip = visible().getByRole('region', { name: 'Your accumulator' })
    expect(within(slip).getByText('2 of 30 selections')).toBeInTheDocument()
    expect(visible(visible(slip).getByRole('list', { name: 'Selections' })).getAllByRole('listitem')).toHaveLength(2)
    expect(within(slip).getByText('2.24')).toBeInTheDocument() // 1.6 × 1.4
    expect(within(slip).getByText(/2 of 2 prices are model or estimated fair prices/)).toBeInTheDocument()

    // Remove via the picker toggle.
    await userEvent.click(visible().getByRole('button', { name: /^Remove Burnley v Burnley Rovers: Total Goals Over 2\.5, odds/ }))
    expect(within(slip).getByText('1 of 30 selections')).toBeInTheDocument()
  })

  it('offers one option per result outcome however sources spell the team (live 2026-12-13)', async () => {
    const s = testSlate()
    // SportsMole says "Burnley to win"; another source says "Burnley FC to win".
    s.sports[0].matches[1].tips.push(tip('sm', 'Match Result', 'Burnley to win'), tip('sk', 'Match Result', 'Burnley FC to win'))
    renderWith(s, <Builder slate={s} />)
    api.add(sel(s, 'm1', 'Match Result', 'Burnley FC to win'))
    const slip = await visible().findByRole('region', { name: 'Your accumulator' })
    const box = /** @type {HTMLSelectElement} */ (await waitFor(() => visible(slip).getByRole('combobox', { name: 'Selection for Burnley v Burnley Rovers' })))
    const texts = [...box.options].map((o) => o.text)
    expect(texts.filter((t) => /^Match Result: Burnley/.test(t))).toEqual(['Match Result: Burnley FC to win'])
    expect(box.value).toBe(`${D}|football|m1|Match Result|Burnley FC to win`)
  })

  it('takes a stake and a price typed with a decimal comma, and never turns "10,50" into 1050', async () => {
    const s = testSlate()
    renderWith(s, <Builder slate={s} />)
    api.add(sel(s, 'm0', 'Match Result', 'Arsenal to win'))
    const slip = await visible().findByRole('region', { name: 'Your accumulator' })
    const stake = await waitFor(() => within(slip).getByLabelText('Stake'))
    const price = within(slip).getAllByLabelText('Your price')[0]
    await userEvent.type(stake, '10,50')
    await userEvent.type(price, '1,85')
    await waitFor(() => expect(api.slip.stake).toBe(10.5))
    expect(api.slip.legs[0].userOdds).toBe(1.85)
    expect(stake).toHaveValue('10,50')
    // A thousands comma is not guessed at: no stake, and the box says so.
    await userEvent.clear(stake)
    await userEvent.type(stake, '1,000')
    await waitFor(() => expect(api.slip.stake).toBeNull())
    expect(stake).toHaveAttribute('aria-invalid', 'true')
  })

  it('says when a stake or price is not used, and keeps what was typed (iteration 160)', async () => {
    const s = testSlate()
    renderWith(s, <Builder slate={s} />)
    api.add(sel(s, 'm0', 'Match Result', 'Arsenal to win'))
    const slip = await visible().findByRole('region', { name: 'Your accumulator' })
    const total = await waitFor(() => within(slip).getByLabelText('Total odds'))
    // Past the limit, the box was emptied without a word and the legs' prices were used.
    await userEvent.type(total, '2000000')
    expect(total).toHaveValue('2000000')
    expect(within(slip).getByRole('alert')).toHaveTextContent('Total odds not used: enter a number from 1.01 to 1,000,000, without thousands separators.')
    expect(total).toHaveAccessibleDescription(/not used/)
    expect(api.slip.totalOdds).toBeNull()
    await userEvent.clear(total)
    expect(within(slip).queryByRole('alert')).toBeNull()
    // "1" may be the start of "15": nothing is said until typing stops there.
    await userEvent.type(total, '1')
    expect(within(slip).queryByRole('alert')).toBeNull()
    expect(await within(slip).findByRole('alert', {}, { timeout: 3000 })).toHaveTextContent(/^Total odds not used/)
    await userEvent.type(total, '5')
    expect(within(slip).queryByRole('alert')).toBeNull()
    expect(api.slip.totalOdds).toBe(15)
    const price = within(slip).getAllByLabelText('Your price')[0]
    await userEvent.type(price, '5000')
    expect(price).toHaveValue('5000')
    expect(within(slip).getByRole('alert')).toHaveTextContent('Your price not used: enter a number from 1.01 to 1,000,')
    await userEvent.clear(price)
    await userEvent.type(within(slip).getByLabelText('Stake'), '10,')
    expect(await within(slip).findByRole('alert', {}, { timeout: 3000 })).toHaveTextContent('Stake not used: enter a number from 0.01 to 1,000,000,')
  })

  it('takes one price for the whole bet, until a selection or a leg price changes (iteration 159)', async () => {
    const s = testSlate()
    renderWith(s, <Builder slate={s} />)
    api.add(sel(s, 'm0', 'Match Result', 'Arsenal to win'))
    api.add(sel(s, 'm1', 'Match Result', 'Burnley to win'))
    const slip = await visible().findByRole('region', { name: 'Your accumulator' })
    const total = await waitFor(() => within(slip).getByLabelText('Total odds'))
    const fig = (dt) => within(slip).getByText(dt, { selector: 'dt' }).nextElementSibling
    const multiplied = fig('Combined odds')?.textContent
    await userEvent.type(within(slip).getByLabelText('Stake'), '10')
    await userEvent.type(total, '4,75')
    await waitFor(() => expect(fig('Combined odds')).toHaveTextContent('4.75'))
    expect(fig('Potential return')).toHaveTextContent('47.50')
    expect(total.closest('label')).toHaveClass('is-set')
    await userEvent.click(within(slip).getByRole('button', { name: 'Save & track as placed' }))
    await waitFor(() => expect(api.saved[0]).toMatchObject({ totalOdds: 4.75, placedAt: expect.any(String) }))
    // Pricing a leg goes back to the legs' prices, and clears the box.
    await userEvent.type(within(slip).getAllByLabelText('Your price')[0], '2')
    await waitFor(() => expect(total).toHaveValue(''))
    expect(fig('Combined odds')?.textContent).not.toBe('4.75')
    await userEvent.type(total, '3')
    await userEvent.clear(total)
    await waitFor(() => expect(api.slip.totalOdds).toBeNull())
    await userEvent.clear(within(slip).getAllByLabelText('Your price')[0])
    await waitFor(() => expect(fig('Combined odds')).toHaveTextContent(String(multiplied)))
    await userEvent.type(total, '5')
    api.remove(api.slip.legs[1].key)
    await waitFor(() => expect(total).toHaveValue(''))
  })

  it('a number that was not used does not follow into another bet (iteration 161)', async () => {
    const s = testSlate()
    renderWith(s, <Builder slate={s} />)
    api.add(sel(s, 'm0', 'Match Result', 'Arsenal to win'))
    const slip = await visible().findByRole('region', { name: 'Your accumulator' })
    const box = (/** @type {string} */ label) => within(slip).getByLabelText(label)
    const typeUnusable = async () => {
      for (const label of ['Your price', 'Stake', 'Total odds']) await userEvent.type(box(label), '2000000')
      expect(within(slip).getAllByRole('alert')).toHaveLength(3)
    }
    const expectEmpty = async () => {
      await waitFor(() => expect(within(slip).queryByRole('alert')).toBeNull())
      for (const label of ['Your price', 'Stake', 'Total odds']) expect(box(label)).toHaveValue('')
    }
    await waitFor(() => box('Stake'))
    /** @type {string | null} */
    let id = null
    act(() => { id = api.save() })
    await waitFor(() => expect(api.saved).toHaveLength(1))
    act(() => api.clear())
    act(() => api.add(sel(s, 'm0', 'Match Result', 'Arsenal to win')))
    await waitFor(() => box('Stake'))
    await typeUnusable()
    // Saving is not another bet: what was typed, and why it is not used, stay.
    act(() => { api.save() })
    expect(within(slip).getAllByRole('alert')).toHaveLength(3)
    // The same selection, so the leg's row is the same one too.
    act(() => api.open(String(id)))
    await expectEmpty()
    await typeUnusable()
    act(() => api.undo())
    await expectEmpty()
    await typeUnusable()
    act(() => api.loadLegs([sel(s, 'm0', 'Match Result', 'Arsenal to win')]))
    await expectEmpty()
    // The assistant put in other selections.
    await userEvent.type(box('Total odds'), '2000000')
    act(() => api.applySlip({ legs: [sel(s, 'm0', 'Match Result', 'Arsenal to win'), sel(s, 'm1', 'Match Result', 'Burnley to win')] }))
    await waitFor(() => expect(box('Total odds')).toHaveValue(''))
    // Another tab put in another unsaved bet: neither has an id (review of PR 388).
    act(() => api.clear())
    act(() => api.add(sel(s, 'm0', 'Match Result', 'Arsenal to win')))
    await waitFor(() => box('Stake'))
    await typeUnusable()
    expect(api.slip.id).toBeFalsy()
    const other = JSON.stringify({ ...api.slip, legs: [sel(s, 'm1', 'Match Result', 'Burnley to win')] })
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'betpredict.slip.v1', newValue: other, storageArea: window.localStorage })) })
    await waitFor(() => expect(api.slip.legs[0].home).toBe('Burnley'))
    await expectEmpty()
  })

  it('B-2: each pick says when its price is an estimate, and names its chance', async () => {
    const s = testSlate()
    s.sports[0].matches[1].tips.push(tip('bk', 'Total Goals', 'Under 2.5', { prob: 0.4, odds: 2.45, oddsKind: 'bookmaker' }))
    renderWith(s, <Builder slate={s} />)
    const fair = await screen.findByRole('button', { name: /Add Arsenal v Arsenal Rovers: Match Result Arsenal to win/ })
    expect(fair).toHaveAccessibleName(/, odds 1\.60 fair · estimated chance 60%/)
    const real = screen.getByRole('button', { name: /Add Burnley v Burnley Rovers: Total Goals Under 2\.5/ })
    expect(real).toHaveAccessibleName(/, odds 2\.45 · estimated chance/)
    expect(screen.getByText(/Prices marked “fair” or “est\.”/)).toBeInTheDocument()
  })
  it('changes a leg’s market, takes the user’s price and stake, and calculates returns', async () => {
    const s = testSlate()
    renderWith(s, <Builder slate={s} />)
    api.add(sel(s, 'm0', 'Match Result', 'Arsenal to win'))
    api.add(sel(s, 'm1', 'Match Result', 'Burnley to win'))
    const slip = await visible().findByRole('region', { name: 'Your accumulator' })
    await waitFor(() => expect(visible(visible(slip).getByRole('list', { name: 'Selections' })).getAllByRole('listitem')).toHaveLength(2))

    fireEvent.change(visible(slip).getByRole('combobox', { name: 'Selection for Burnley v Burnley Rovers' }), { target: { value: `${D}|football|m1|${DOUBLE_CHANCE}|Burnley or Draw` } })
    await waitFor(() => expect(api.slip.legs[1].market).toBe(DOUBLE_CHANCE))

    const prices = within(slip).getAllByLabelText('Your price')
    fireEvent.change(prices[0], { target: { value: '2' } })
    fireEvent.change(within(slip).getByLabelText('Stake'), { target: { value: '100' } })
    // B-5: the picker says what it is; it read only "No symbol".
    expect(within(slip).getByText('Currency', { selector: '.numfield-label' })).toBeInTheDocument()
    expect(visible(slip).getByRole('combobox', { name: 'Currency' })).toHaveDisplayValue('None')
    fireEvent.change(visible(slip).getByRole('combobox', { name: 'Currency' }), { target: { value: 'R' } })
    const dc = api.slip.legs[1].odds
    await waitFor(() => expect(within(slip).getByText(money(Math.round(100 * 2 * dc * 100) / 100, 'R'))).toBeInTheDocument())
    expect(prices[0].closest('label')).toHaveClass('is-set')
    // ALG-AC-06: the chance band, the prices' implied chance and the typical margin (one leg
    // at the user's price, 5 %; the other is a fair price, which has none).
    const sum = slipSummary(api.slip)
    const fig = (dt) => within(slip).getByText(dt, { selector: 'dt' }).nextElementSibling
    expect(fig('Chance band')).toHaveTextContent(sum.riskBand)
    expect(fig('Chance the prices imply')).toHaveTextContent(`${(sum.impliedChance * 100).toPrecision(2)}%`)
    expect(fig('Typical bookmaker margin')).toHaveTextContent('about 5%')
    expect(within(slip).getByText(/typical 5% on one selection, it is about 19% on four/)).toBeInTheDocument()
    expect(slip).not.toHaveTextContent(/expected value|\bEV\b/i)
    // Half-typed input stays in the box but does not count as a price.
    fireEvent.change(prices[0], { target: { value: '' } })
    await waitFor(() => expect(api.slip.legs[0].userOdds).toBeNull())

    await userEvent.click(visible(slip).getByRole('button', { name: 'Remove Arsenal v Arsenal Rovers' }))
    expect(visible(visible(slip).getByRole('list', { name: 'Selections' })).getAllByRole('listitem')).toHaveLength(1)
    await userEvent.click(visible(slip).getByRole('button', { name: 'Undo last change' }))
    expect(visible(visible(slip).getByRole('list', { name: 'Selections' })).getAllByRole('listitem')).toHaveLength(2)
  })

  it('filters the picker and pages long lists', async () => {
    const s = testSlate()
    renderWith(s, <Builder slate={s} />)
    const picker = visible().getByRole('region', { name: 'Add selections' })
    fireEvent.change(visible(picker).getByRole('combobox', { name: 'Sport' }), { target: { value: 'basketball' } })
    expect(await within(picker).findByText('Celtics v Knicks')).toBeInTheDocument()
    fireEvent.change(visible(picker).getByRole('combobox', { name: 'Minimum estimated chance' }), { target: { value: '0.7' } })
    expect(await within(picker).findByText('No selections match')).toBeInTheDocument()
    fireEvent.change(visible(picker).getByRole('combobox', { name: 'Sport' }), { target: { value: 'all' } })
    fireEvent.change(visible(picker).getByRole('combobox', { name: 'Market' }), { target: { value: 'double_chance' } })
    fireEvent.change(visible(picker).getByRole('combobox', { name: 'Minimum estimated chance' }), { target: { value: '0' } })
    await waitFor(() => expect(visible(picker).getAllByRole('button', { name: /Double Chance/ })).toHaveLength(24))
    await userEvent.type(visible(picker).getByRole('searchbox'), 'everton')
    await waitFor(() => expect(visible(picker).getAllByRole('button', { name: /^Add Everton/ })).toHaveLength(3))
  })

  it('shows more matches on request', async () => {
    const s = testSlate()
    const many = Array.from({ length: 25 }, (_, i) => match({ id: `x${i}`, home: `Club${String.fromCharCode(65 + i)}`, away: 'Visitors', tips: [tip('model', 'Match Result', `Club${String.fromCharCode(65 + i)} to win`, { prob: 0.6 })] }))
    s.sports[0].matches.push(...many)
    renderWith(s, <Builder slate={s} />)
    const more = visible().getByRole('button', { name: /Show more matches/ })
    await userEvent.click(more)
    expect(screen.queryByRole('button', { name: /Show more matches/ })).toBeNull()
  }, 45_000) // renders 30+ match pickers; ~15 s alone (before and after the ticket change), slower under the full suite

  // Iteration 70: the assistant button arrived after the page and pushed the builder down 56 px at
  // 375 px. While its status loads its place is held; once known to be off, nothing is kept.
  it("holds the assistant button's place while its status loads, and drops it when it is off", () => {
    const s = testSlate()
    const { container, rerender } = renderWith(s, <Builder slate={s} />)
    const held = container.querySelector('.toolbar .btn.is-placeholder')
    expect(held).not.toBeNull()
    expect(held?.getAttribute('aria-hidden')).toBe('true')
    expect(held?.textContent).toContain('Build with the assistant')
    expect(screen.queryByRole('button', { name: 'Build with the assistant' })).toBeNull()
    rerender(<Providers s={s}><Builder slate={s} onAsk={null} /></Providers>)
    expect(container.querySelector('.toolbar .is-placeholder')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Build with the assistant' })).toBeNull()
  })

  it('saves, copies, lists and reopens accumulators, and offers the assistant', async () => {
    const s = testSlate()
    const onAsk = vi.fn()
    renderWith(s, <Builder slate={s} onAsk={onAsk} />)
    await userEvent.click(visible().getByRole('button', { name: 'Build with the assistant' }))
    expect(onAsk).toHaveBeenCalled()
    api.add(sel(s, 'm0', 'Match Result', 'Arsenal to win'))
    const slip = await visible().findByRole('region', { name: 'Your accumulator' })
    await userEvent.type(visible(slip).getByRole('textbox', { name: 'Accumulator name' }), 'Saturday')
    await userEvent.click(visible(slip).getByRole('button', { name: 'Save' }))
    const saved = visible().getByRole('table', { name: 'Saved accumulators' })
    expect(within(saved).getByText('Saturday')).toBeInTheDocument()
    expect(within(slip).getByText(/editing “Saturday”/)).toBeInTheDocument()
    await userEvent.click(visible(slip).getByRole('button', { name: 'Save changes' }))
    expect(within(slip).getByText('Saved')).toBeInTheDocument()
    await userEvent.click(visible(slip).getByRole('button', { name: 'Save as new' }))
    expect(visible(saved).getAllByRole('row')).toHaveLength(3)

    const writeText = vi.fn(async (/** @type {string} */ _text) => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await userEvent.click(visible(slip).getByRole('button', { name: 'Copy selections' }))
    expect(writeText.mock.calls[0][0]).toContain('1. Arsenal v Arsenal Rovers: Match Result — Arsenal to win @ 1.60')
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    await userEvent.click(visible(slip).getByRole('button', { name: 'Copy selections' }))
    expect(within(slip).getByText('Copy is not available here', { selector: 'p' })).toBeInTheDocument()

    await userEvent.click(visible(slip).getByRole('button', { name: 'Clear accumulator' }))
    expect(within(slip).getByText('No selections yet')).toBeInTheDocument()
    await userEvent.click(visible(saved).getAllByRole('button', { name: 'Open Saturday' })[0])
    expect(visible(visible(slip).getByRole('list', { name: 'Selections' })).getAllByRole('listitem')).toHaveLength(1)
    await userEvent.click(visible(saved).getAllByRole('button', { name: 'Duplicate Saturday' })[0])
    expect(within(saved).getByText('Saturday (copy)')).toBeInTheDocument()
    await userEvent.click(visible(saved).getByRole('button', { name: 'Delete Saturday (copy)' }))
    expect(within(saved).queryByText('Saturday (copy)')).toBeNull()
  })

  it('grades saved legs from the slate they came from', async () => {
    const s = testSlate()
    const old = slate('2026-12-01', [{ key: 'football', name: 'Football', matches: [match({ id: 'p', result: { status: 'won', score: '3-0' } })] }])
    const fetchFn = vi.fn(async (url) => (String(url).includes('2026-12-01') ? json(old) : json({}, 404)))
    vi.stubGlobal('fetch', fetchFn)
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([{ id: 'o', name: 'Old one', savedAt: '2026-12-01T10:00:00Z', stake: 10, legs: [{ date: '2026-12-01', sport: 'football', matchId: 'p', home: 'Arsenal', away: 'Chelsea', market: 'Match Result', pick: 'Arsenal to win', odds: 1.5, oddsKind: 'model-fair' }] }]))
    renderWith(s, <Builder slate={s} />)
    const saved = visible().getByRole('table', { name: 'Saved accumulators' })
    expect(await within(saved).findByText('Won')).toBeInTheDocument()
    expect(within(saved).getByText('£10.00 → £15.00'.replace(/£/g, ''))).toBeInTheDocument()
    expect(fetchFn.mock.calls[0][0]).toBe('/api/slate?date=2026-12-01&legs=packed&mixed=apart')
  })
})

describe('add to accumulator from a match', () => {
  it('toggles a prediction into the slip from the breakdown', async () => {
    const s = testSlate()
    const m = enrichSlate(normalizeSlate(s), { todayISO: D, now: new Date(2026, 11, 4, 9) }).find((x) => x.id === 'm0')
    renderWith(s, <PredictionBreakdown match={m} />)
    // Both providers' rows for the same pick toggle the same selection.
    const [add] = screen.getAllByRole('button', { name: 'Add to accumulator: Arsenal v Arsenal Rovers, Match Result Arsenal to win' })
    expect(screen.getAllByRole('button', { name: /accumulator: Arsenal v Arsenal Rovers, Match Result/ })).toHaveLength(2)
    await userEvent.click(add)
    expect(api.slip.legs[0].backers).toEqual(['model', 'sm'])
    const remove = screen.getAllByRole('button', { name: 'Remove from accumulator: Arsenal v Arsenal Rovers, Match Result Arsenal to win' })
    expect(remove[0]).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(remove[0])
    expect(api.slip.legs).toEqual([])
  })
  it('offers nothing for a match that has kicked off but is not settled yet', () => {
    const s = testSlate()
    const m = enrichSlate(normalizeSlate(s), { todayISO: D, now: new Date(2026, 11, 4, 9) }).find((x) => x.id === 'm0')
    renderWith(s, <PredictionBreakdown match={{ ...m, kickoffUtc: new Date(Date.now() - 30 * 60_000).toISOString() }} />)
    expect(screen.queryByRole('button', { name: /accumulator/ })).toBeNull()
  })
  it('offers nothing for settled matches or without a slip', () => {
    const s = testSlate()
    const all = enrichSlate(normalizeSlate(s), { todayISO: D, now: new Date(2026, 11, 4, 9) })
    renderWith(s, <PredictionBreakdown match={all.find((x) => x.id === 'done')} />)
    expect(screen.queryByRole('button', { name: /accumulator/ })).toBeNull()
  })
  it('dates a ticket leg on the viewer\'s day when it starts after the slate\'s midnight', () => {
    const s = testSlate()
    Object.assign(s.sports[0].matches[0], { kickoffUtc: '2026-12-05T01:30:00.000Z' })
    const acca = buildAccumulators(s, { sizes: [6] })[0]
    const leg = acca.legs.findIndex((l) => l.matchId === 'm0')
    expect(leg).toBeGreaterThanOrEqual(0)
    renderWith(s, <AccumulatorCard acca={acca} slate={s} go={vi.fn()} />)
    const row = screen.getAllByRole('row').find((r) => /Arsenal v Arsenal Rovers/.test(r.textContent))
    expect(within(row).getAllByRole('cell')[2]).toHaveTextContent(/^Sat 5 Dec 01:30$/)
  })
  it('opens a BetPredict accumulator in the builder', async () => {
    const s = testSlate()
    const go = vi.fn()
    renderWith(s, <AccumulatorCard acca={partial(s.accumulators[0])} slate={s} go={go} />)
    expect(accaToSlipLegs(s.accumulators[0], s)).toHaveLength(6)
    expect(accaToSlipLegs({ legs: [{ ...s.accumulators[0].legs[0], matchId: 'gone' }] }, s)).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: 'Open in builder' }))
    expect(go).toHaveBeenCalledWith('/builder')
    await waitFor(() => expect(api.slip.legs).toHaveLength(6))
    expect(api.slip.name).toBe('BetPredict 6-selection · no. 1')
  })
  it('tracks a BetPredict accumulator as placed in one click, leaving the slip alone', async () => {
    const s = testSlate()
    const go = vi.fn()
    renderWith(s, <AccumulatorCard acca={partial(s.accumulators[0])} slate={s} go={go} />)
    await waitFor(() => expect(api).toBeTruthy())
    await userEvent.click(screen.getByRole('button', { name: 'Track as placed' }))
    await waitFor(() => expect(api.saved).toHaveLength(1))
    expect(api.saved[0]).toMatchObject({ name: 'BetPredict 6-selection · no. 1 · Fri 4 Dec', stake: null, placedAt: expect.any(String) })
    expect(api.saved[0].legs).toHaveLength(6)
    // Filed "From BetPredict", not "Your own" (live 2026-12-14), and kept so when stored.
    expect(api.saved[0].source).toBe('betpredict')
    expect(accaCategories(api.saved[0])).toContain('betpredict')
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem(SAVED_KEY))[0].source).toBe('betpredict'))
    expect(api.slip.legs).toEqual([]) // the slip being edited is untouched
    expect(screen.queryByRole('button', { name: 'Track as placed' })).toBeNull()
    expect(screen.getByText('Tracked')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'View in Bet tracker' }))
    expect(go).toHaveBeenCalledWith('/tracker')
    // Nothing to track: no legs, no entry.
    expect(api.track([], 'x')).toBeNull()
    // A slip tracked by other means stays the user's own; a stored origin is read back.
    act(() => { api.track(s.accumulators[0].legs.map((l) => sel(s, l.matchId, l.market, l.pick)).filter(Boolean), 'Mine') })
    await waitFor(() => expect(api.saved).toHaveLength(2))
    expect(api.saved[0].source).toBeUndefined()
    expect(accaCategories(api.saved[0])).toContain('custom')
  })
})

describe('assistant and the slip', () => {
  it('shows the accumulator card with returns, estimate note and actions', async () => {
    const s = testSlate()
    const legs = [sel(s, 'm0', 'Match Result', 'Arsenal to win'), sel(s, 'm1', 'Total Goals', 'Over 2.5')]
    const onUndo = vi.fn()
    const onOpen = vi.fn()
    render(<SlipCard slip={{ legs, stake: 50, currency: 'R' }} latest onUndo={onUndo} onOpenBuilder={onOpen} />)
    const card = screen.getByRole('region', { name: 'Accumulator from the assistant' })
    expect(card).toHaveTextContent('2-selection accumulator')
    expect(card).toHaveTextContent('Odds 2.24 · R50.00 returns R112.00')
    expect(card).toHaveTextContent('not bookmaker odds')
    await userEvent.click(screen.getByRole('button', { name: 'Open builder' }))
    await userEvent.click(screen.getByRole('button', { name: 'Undo this change' }))
    expect(onOpen).toHaveBeenCalled()
    expect(onUndo).toHaveBeenCalled()
  })
  it('shows an emptied accumulator without actions it cannot take', () => {
    render(<SlipCard slip={{ legs: [], stake: null }} latest={false} />)
    expect(screen.getByText('The accumulator is empty.')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('sends the slip, applies the returned one, and can undo it', async () => {
    const s = testSlate()
    const built = [sel(s, 'm2', 'Total Goals', 'Over 2.5'), sel(s, 'm3', 'Total Goals', 'Over 2.5')]
    const fetchFn = vi.fn(async (/** @type {string} */ _u, /** @type {RequestInit} */ _o) => json({ reply: 'Built a 2-leg totals accumulator.', slip: { legs: built, stake: 10, currency: 'R' }, actions: [{ tool: 'build_accumulator', ok: true }] }))
    vi.stubGlobal('fetch', fetchFn)
    const onOpenBuilder = vi.fn()
    renderWith(s, <AssistantPanel open onClose={vi.fn()} date={D} onOpenBuilder={onOpenBuilder} />)
    api.add(sel(s, 'm0', 'Match Result', 'Arsenal to win'))
    await waitFor(() => expect(api.slip.legs).toHaveLength(1))

    expect(screen.getByRole('button', { name: 'Remove the weakest selection from my accumulator' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Build a 2-selection football accumulator and show its chance' }))
    expect(await screen.findByText('Built a 2-leg totals accumulator.')).toBeInTheDocument()
    const body = JSON.parse(String(fetchFn.mock.calls[0][1].body))
    expect(body.slip.legs.map((l) => l.matchId)).toEqual(['m0'])
    expect(Object.keys(body.slip)).toEqual(['legs', 'stake', 'currency'])
    expect(api.slip.legs.map((l) => l.matchId)).toEqual(['m2', 'm3'])
    expect(api.slip.stake).toBe(10)

    await userEvent.click(screen.getByRole('button', { name: 'Open builder' }))
    expect(onOpenBuilder).toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Undo this change' }))
    await waitFor(() => expect(api.slip.legs.map((l) => l.matchId)).toEqual(['m0']))
    expect(screen.getByRole('button', { name: 'Undo this change' })).toHaveFocus()
    await userEvent.click(screen.getByRole('button', { name: 'Undo this change' }))
    expect(screen.queryByRole('button', { name: 'Undo this change' })).toBeNull()
    expect(screen.getByRole('region', { name: 'Accumulator from the assistant' })).toHaveFocus()
  })
  it('reloads the saved list after the assistant saved an accumulator, and only then', async () => {
    const s = testSlate()
    const reloadSaved = vi.fn()
    function WithSpy({ children }) {
      const value = useSlipState()
      return (
        <SlateContext.Provider value={slateCtx({ sources: s.sources, generatedAt: s.generatedAt, slateDate: s.slateDate })}>
          <SlipContext.Provider value={{ ...value, reloadSaved }}>{children}</SlipContext.Provider>
        </SlateContext.Provider>
      )
    }
    const answers = [
      { reply: 'Sign in first.', actions: [{ tool: 'save_accumulator', ok: false }] },
      { reply: 'Saved it.', actions: [{ tool: 'get_accumulator', ok: true }, { tool: 'save_accumulator', ok: true }] },
    ]
    vi.stubGlobal('fetch', vi.fn(async () => json(answers.shift())))
    render(<WithSpy><AssistantPanel open onClose={vi.fn()} date={D} /></WithSpy>)
    const box = screen.getByRole('textbox')
    await userEvent.type(box, 'Save it{Enter}')
    expect(await screen.findByText('Sign in first.')).toBeInTheDocument()
    expect(reloadSaved).not.toHaveBeenCalled()
    await userEvent.type(box, 'Save it now{Enter}')
    expect(await screen.findByText('Saved it.')).toBeInTheDocument()
    expect(reloadSaved).toHaveBeenCalledTimes(1)
  })
})

describe('B13 markets in the builder and the breakdown', () => {
  function marketSlate() {
    const m = match({
      id: 'cs', home: 'Arsenal', away: 'Chelsea', probsSource: 'market', probs: { home: 0.5, draw: 0.25, away: 0.25 },
      tips: [tip('sm', 'Correct Score', '2-1'), tip('sk', 'Asian Handicap', 'Arsenal -0.75', { odds: 2.05, oddsKind: 'quoted' })],
    })
    const done = match({ id: 'ah', home: 'Leeds', away: 'Hull', result: { status: 'won', score: '2-1', tipResults: [] } })
    return slate(D, [{ key: 'football', name: 'Football', matches: [m, done] }])
  }
  it('each leg says what its market means; correct score is flagged', async () => {
    const s = marketSlate()
    renderWith(s, <Builder slate={s} />)
    await waitFor(() => {
      api.add(findSelection(s, `${D}|football|cs|Correct Score|2-1`))
      api.add(findSelection(s, `${D}|football|cs|Draw No Bet|Arsenal`))
    })
    expect(await screen.findByText('High uncertainty: one exact score among many.')).toBeInTheDocument()
    expect(screen.getByText('A draw refunds this selection (it counts as 1.00).')).toBeInTheDocument()
    await waitFor(() => api.replace(`${D}|football|cs|Draw No Bet|Arsenal`, findSelection(s, `${D}|football|cs|Asian Handicap|Arsenal -0.75`)))
    expect(await screen.findByText('Quarter lines can half win or half lose.')).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Correct score (high uncertainty)' })).toBeInTheDocument()
  })
  it('the breakdown flags a published correct score, and half results have labels', () => {
    const s = marketSlate()
    const [m] = enrichSlate(normalizeSlate(s))
    renderWith(s, <PredictionBreakdown match={m} />)
    const row = screen.getByRole('cell', { name: /2-1/ })
    expect(within(row).getByText('High uncertainty')).toBeInTheDocument()
    render(<><ResultBadge status="half-won" /><ResultBadge status="half-lost" /></>)
    expect(screen.getByText('Half won')).toBeInTheDocument()
    expect(screen.getByText('Half lost')).toBeInTheDocument()
  })
})

describe('CALC-07 every surface shows the same figures for the same slip', () => {
  it('builder, assistant card and compare view: combined odds 5.40 and R500.00 → R2,700.00', async () => {
    const { default: CompareAccumulators } = await import('../../src/components/CompareAccumulators.jsx')
    const s = testSlate()
    // Legs 1.50, 2.00 and 1.80 (the user's own prices), stake 500 in rand: the CALC-01/02 vector.
    const legs = /** @type {Array<[string, string, number]>} */ ([['m0', 'Arsenal to win', 1.5], ['m1', 'Burnley to win', 2], ['m2', 'Chelsea to win', 1.8]]).map(([m, pick, userOdds]) => ({ ...sel(s, m, 'Match Result', pick), userOdds }))
    const slip = { legs, stake: 500, currency: 'R' }
    expect(slipSummary(slip)).toMatchObject({ combinedOdds: 5.4, returns: 2700 })
    window.localStorage.setItem(SLIP_KEY, JSON.stringify(slip))
    renderWith(s, <>
      <Builder slate={s} />
      <SlipCard slip={slip} />
      <CompareAccumulators slips={[{ ...slip, name: 'One' }, { ...slip, name: 'Two' }]} onClose={() => {}} />
    </>)
    // Builder
    const fig = (label) => screen.getAllByText(label, { selector: 'dt' })[0].nextElementSibling.textContent
    expect(fig('Combined odds')).toBe('5.40')
    expect(fig('Potential return')).toBe('R2,700.00')
    // Assistant card
    const card = screen.getByRole('region', { name: 'Accumulator from the assistant' })
    expect(card.querySelector('.chat-slip-sum').textContent).toMatch(/^Odds 5\.40 · R500\.00 returns R2,700\.00/)
    // Compare view: one row per figure, one cell per accumulator
    const cells = (label) => screen.getAllByRole('rowheader', { name: label }).map((h) => within(h.closest('tr')).getAllByRole('cell').map((c) => c.textContent)).find((c) => c.length === 2)
    expect(cells('Combined odds')).toEqual(['5.40', '5.40'])
    expect(cells('Stake → return')).toEqual(['R500.00 → R2,700.00', 'R500.00 → R2,700.00'])
  })
})

// 2026-12-14: a slip with a game no result source lists may never settle; say so.
describe('builder: legs no result source lists', () => {
  it('warns about those legs only', async () => {
    const s = testSlate()
    const fb = s.sports.find((x) => x.key === 'football').matches
    fb[0].resultSource = { provider: 'Statarea', competition: null, checkedAt: '2026-12-04T08:39:00Z' }
    fb[1].resultSource = { provider: null, competition: null, checkedAt: '2026-12-04T08:39:00Z' }
    renderWith(s, <Builder slate={s} onAsk={vi.fn()} />)
    await userEvent.click(visible().getByRole('button', { name: /^Add Arsenal v Arsenal Rovers: Match Result Arsenal to win, odds/ }))
    const slip = visible().getByRole('region', { name: 'Your accumulator' })
    expect(within(slip).queryByText(/No result source lists/)).toBeNull()
    await userEvent.click(visible().getByRole('button', { name: /^Add Burnley v Burnley Rovers: Total Goals Over 2\.5, odds/ }))
    expect(within(slip).getByText(/No result source lists Burnley v Burnley Rovers, so this selection may never be graded/)).toBeInTheDocument()
  })
})
