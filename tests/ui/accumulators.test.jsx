import { describe, it, expect, vi, afterEach, onTestFinished } from 'vitest'
import { render, screen, within, cleanup } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import Accumulators, { chanceText, selectionsText, shortOdds } from '../../src/pages/Accumulators.jsx'
import { SlateContext } from '../../src/components/predictions.jsx'
import { SlipContext } from '../../src/hooks/useSlip.js'
import { buildAccumulators, oneIn } from '../../shared/accumulators.mjs'
import { riskBand } from '../../shared/acca-math.mjs'
import { accumulatorStats } from '../../scripts/lib/stats.mjs'
import { slate, match, tip, partial } from '../fixtures.mjs'
import { slateCtx } from './contexts.js'

// The default ticket: 6 selections, ticket 1 (2-, 4- and 5-leg tickets come before it in the list).
const six = (s) => s.accumulators.find((a) => a.size === 6 && (a.ticket ?? 1) === 1)

function testSlate() {
  const matches = Array.from({ length: 8 }, (_, i) => match({
    id: `m${i}`, home: `Home${i}`, away: `Away${i}`, probs: { home: 0.6, draw: 0.2, away: 0.2 },
    tips: [tip('model', 'Match Result', `Home${i} to win`, { prob: 0.6 }), tip('model', 'Total Goals', 'Over 2.5', { prob: 0.7 }), ...(i === 0 ? [tip('sm', 'Match Result', 'Home0 to win')] : [])],
  }))
  const s = slate('2026-12-04', [{ key: 'football', name: 'Football', matches }])
  s.accumulators = buildAccumulators(s)
  six(s).ai = { summary: 'Six legs with one expert agreement.', model: 'test-model' }
  s.accumulatorsMeta = { builtAt: '2026-12-04T06:00:00Z', ai: { status: 'partial', count: 1 } }
  return s
}

/**
 * @param {ReturnType<typeof slate>} s
 * @param {{ size?: number, ticket?: number, stats?: object, slip?: object | null, go?: (path: string) => void, extra?: object, query?: Record<string, string> }} [opts]
 */
function renderPage(s, { size, ticket, stats, slip = null, go, extra = {}, query = {} } = {}) {
  const params = new URLSearchParams({ ...(size ? { size: String(size) } : {}), ...(ticket ? { ticket: String(ticket) } : {}), ...query })
  const setParams = vi.fn()
  const ctx = slateCtx({ sources: s.sources, generatedAt: s.generatedAt })
  render(
    <SlipContext.Provider value={partial(slip)}>
      <SlateContext.Provider value={ctx}><Accumulators slate={s} stats={partial(stats)} params={params} setParams={setParams} go={go} {...extra} /></SlateContext.Provider>
    </SlipContext.Provider>,
  )
  return setParams
}

afterEach(() => vi.unstubAllGlobals())

describe('Accumulators page', () => {
  it('a leg no result source lists says so, and the ticket says why it stays open (live 2026-12-15)', () => {
    const s = testSlate()
    const leg0 = six(s).legs[0]
    const m = s.sports[0].matches.find((x) => x.id === leg0.matchId)
    Object.assign(m, { kickoffUtc: null, resultSource: { provider: null, competition: null, checkedAt: '2026-12-04T06:00:00Z' } })
    renderPage(s)
    const card = screen.getByRole('article', { name: '6-selection accumulator, number 1' })
    expect(within(card).getAllByText('No result source').length).toBeGreaterThan(0)
    expect(within(card).getByText(/6 pending \(1 with no result source: it cannot be graded\)/)).toBeInTheDocument()
  })
  it('offers the kick-offs for a calendar under the selections, so they stay high on a phone (iteration 197)', () => {
    const s = testSlate()
    for (const m of s.sports[0].matches) Object.assign(m, { kickoffUtc: new Date(Date.now() + 3_600_000).toISOString() })
    renderPage(s)
    const card = within(screen.getByRole('article', { name: '6-selection accumulator, number 1' }))
    const button = card.getByRole('button', { name: 'Add to calendar' })
    expect(card.getByRole('table').compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
  it('shows the 6-selection accumulator by default with its figures, AI summary and legs', async () => {
    const s = testSlate()
    const setParams = renderPage(s)
    const card = screen.getByRole('article', { name: '6-selection accumulator, number 1' })
    expect(within(card).getByText('Six legs with one expert agreement.')).toBeInTheDocument()
    expect(within(card).getByText(/test-model/)).toBeInTheDocument()
    expect(within(card).getByText(chanceText(six(s).combinedProb))).toBeInTheDocument()
    expect(within(card).getByText(`Strongest selections · Estimated chance ${riskBand(six(s).combinedProb).label} · every selection must win`)).toBeInTheDocument()
    // Expert-backed and expert + model agree: one leg each.
    expect(within(card).getAllByText('1 of 6', { selector: 'dd' })).toHaveLength(2)
    const rows = within(card).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(6)
    expect(within(rows[0]).getByText('Expert + model agree')).toBeInTheDocument()
    expect(within(card).getByRole('list', { name: 'Market mix' })).toHaveTextContent('Result ×3')

    // Size buttons: 6 is pressed; an unfilled size stays selectable so its reason can be read.
    expect(screen.getByRole('button', { name: /^6 selections/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /^10 selections/ })).not.toBeDisabled()
    // A-2: each size says its chance, and 10 legs or more are apart as long shots.
    const long = within(screen.getByRole('group', { name: 'Long shots' })).getAllByRole('button')
    expect(long.map((b) => parseInt(b.textContent, 10))).toEqual([10, 13, 16, 20, 25, 30])
    expect(screen.getByRole('button', { name: /^6 selections/ })).toHaveAccessibleName(`6 selections, ${shortOdds(six(s).combinedProb)}`)
    await userEvent.click(screen.getByRole('button', { name: /^8 selections/ }))
    expect(setParams).toHaveBeenCalledWith({ size: '8', ticket: null })
    await userEvent.click(screen.getByRole('button', { name: /^6 selections/ }))
    expect(setParams).toHaveBeenCalledWith({ size: null, ticket: null })
    expect(screen.getByRole('link', { name: 'Free, confidential help' })).toHaveAttribute('href', '/responsible-gambling') // A-6
  })

  it('withholds the seeded numbers of an accumulator built with the retired placeholder model', () => {
    const s = testSlate()
    s.accumulators = s.accumulators.map((a) => (a.status === 'built' ? { ...a, legacy: true } : a))
    renderPage(s)
    const card = screen.getByRole('article', { name: '6-selection accumulator, number 1' })
    expect(within(card).getByRole('note')).toHaveTextContent(/retired placeholder model/)
    // Estimated chance and fair odds both say so (live 2026-12-13: fair odds read a bare "—").
    expect(within(card).getAllByText('Not available', { selector: 'dd' }).map((dd) => dd.previousSibling.textContent)).toEqual(['Estimated chance', 'Fair odds'])
    expect(within(card).getByText('Strongest selections · Chance band not available · every selection must win')).toBeInTheDocument()
    expect(within(card).queryByText(chanceText(six(s).combinedProb))).toBeNull()
    expect(within(card).queryByText('Six legs with one expert agreement.')).toBeNull()
    expect(within(card).queryByText(/\d+%/, { selector: 'td' })).toBeNull() // no per-leg chances
    const rows = within(card).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(6) // the selections stay as a record
    expect(within(rows[0]).getByText('Expert only')).toBeInTheDocument() // the retired model is not a backer
    expect(within(rows[1]).getByText('Retired model only')).toBeInTheDocument()
    expect(selectionsText(six(s))).not.toMatch(/estimated chance/)
  })

  it('explains a size the slate could not fill', () => {
    renderPage(testSlate(), { size: 13 })
    expect(screen.getByText('Not enough matches for 13 selections')).toBeInTheDocument()
    expect(screen.getByText(/Only 8 matches had a selection/)).toBeInTheDocument()
  })

  it('on a day still to come with nothing that qualifies, says so in the present (live Thu 17 Dec: "Only 0 matches had …")', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-02T10:00:00Z'))
    onTestFinished(() => { vi.useRealTimers() })
    const s = testSlate()
    for (const a of s.accumulators) if (a.size === 13) a.qualifying = 0
    renderPage(s, { size: 13 })
    expect(screen.getByText(/^No match has a selection that qualifies .* on this date yet\.$/)).toBeInTheDocument()
  })

  it("says a provisional ticket's AI summary comes with the final tickets at midnight, not that it failed", () => {
    const s = testSlate()
    s.accumulatorsMeta = { builtAt: '2026-12-14T17:06:00Z', provisional: true, ai: { status: 'skipped', count: 0 } }
    renderPage(s, { size: 8 })
    expect(screen.getByText(/AI summary not written yet: it comes with the final accumulators, posted at midnight/)).toBeInTheDocument()
    expect(screen.queryByText('No AI summary was generated for this accumulator.')).toBeNull()
  })

  it('says there is no model yet instead of "0 of N" agreeing when no match on the slate has a model', () => {
    const s = testSlate()
    for (const sp of s.sports) for (const m of sp.matches) delete m.modelVersion
    renderPage(s, { size: 6 })
    const fig = screen.getByText('Expert and model agree', { selector: 'dt' }).nextElementSibling
    expect(fig).toHaveTextContent('No model yet')
  })

  it('counts the legs where expert and model agree when the slate has a model', () => {
    const s = testSlate()
    renderPage(s, { size: 6 })
    const fig = screen.getByText('Expert and model agree', { selector: 'dt' }).nextElementSibling
    expect(fig).toHaveTextContent(/^\d+ of 6$/)
  })

  it('shows the AI fallback and the track record', () => {
    const s = testSlate()
    const stats = { accumulators: accumulatorStats([s]) }
    renderPage(s, { size: 8, stats })
    // A-4: one line, not the box a summary gets.
    expect(screen.getByText('No AI summary was generated for this accumulator.')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'AI summary' })).toBeNull()
    const record = screen.getByRole('region', { name: 'Track record' })
    expect(within(record).getByText('6 selections')).toBeInTheDocument()
    expect(within(record).getByText('2 selections')).toBeInTheDocument()
    // Built from 8 matches: sizes 2, 4, 5, 6 and 8.
    expect(within(record).getAllByText('Not settled yet')).toHaveLength(5)
  })

  it('the track record shows losing runs of sizes with a result (iteration 193)', () => {
    const settled = { built: 9, tickets: 9, days: 9, won: 1, lost: 8, void: 0, pending: 0, settled: 9, accuracy: 11.1, legs: { won: 9, lost: 9, void: 0, settled: 18, accuracy: 50 } }
    const show = (/** @type {object} */ row) => {
      renderPage(testSlate(), { stats: { accumulators: partial({ 6: row }) } })
      const cells = within(screen.getByRole('region', { name: 'Track record' })).getByText('6 selections').closest('tr').cells
      const text = cells[6].textContent
      const note = screen.queryByText(/one never means a win is due/)
      cleanup()
      return [text, Boolean(note)]
    }
    expect(show({ ...settled, runs: { longest: 7, current: 3 } })).toEqual(['7now 3', true])
    expect(show(settled)).toEqual(['—', false]) // a record made before
  })

  it('says when no accumulator has been graded yet', () => {
    renderPage(testSlate(), { stats: {} })
    expect(screen.getByText(/No accumulators have been graded/)).toBeInTheDocument()
  })

  it('renders an empty state for slates without accumulators', () => {
    renderPage(slate())
    expect(screen.getByText('No accumulators for this date')).toBeInTheDocument()
  })

  it('copies a plain-text list of selections', async () => {
    const s = testSlate()
    const writeText = vi.fn(async () => {})
    renderPage(s)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await userEvent.click(screen.getByRole('button', { name: 'Copy selections' }))
    expect(writeText).toHaveBeenCalledWith(selectionsText(six(s), '2026-12-04'))
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
    expect(selectionsText(six(s)).split('\n')[0]).toContain(oneIn(six(s).combinedProb))
  })

  it('shares a posted ticket by its own link, or shows the link when it cannot be copied (iteration 156)', async () => {
    const s = testSlate()
    renderPage(s, { size: 6, ticket: 2 })
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await userEvent.click(screen.getByRole('button', { name: 'Share link' }))
    const url = `${window.location.origin}/share?date=2026-12-04&size=6&ticket=2`
    expect(writeText).toHaveBeenCalledWith(url)
    expect(screen.getByRole('button', { name: 'Link copied' })).toBeInTheDocument()
    writeText.mockRejectedValueOnce(new Error('denied'))
    await userEvent.click(screen.getByRole('button', { name: 'Link copied' }))
    expect(screen.getByRole('link', { name: url })).toBeInTheDocument()
  })

  it("uses a phone's share sheet, and closing it does nothing", async () => {
    const s = testSlate()
    const share = vi.fn(async (/** @type {ShareData} */ _d) => {})
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    onTestFinished(() => { Reflect.deleteProperty(navigator, 'share') })
    renderPage(s)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await userEvent.click(screen.getByRole('button', { name: 'Share link' }))
    expect(share.mock.calls[0]?.[0].url).toMatch(/\/share\?date=2026-12-04&size=6&ticket=1$/)
    share.mockRejectedValueOnce(Object.assign(new Error('closed'), { name: 'AbortError' }))
    await userEvent.click(screen.getByRole('button', { name: 'Share link' }))
    expect(writeText).not.toHaveBeenCalled()
  })

  it('does not share provisional tickets, which still change', () => {
    const s = testSlate()
    Object.assign(s.accumulatorsMeta, { provisional: true })
    renderPage(s)
    expect(screen.getByRole('button', { name: 'Copy selections' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Share link' })).toBeNull()
  })

  it('a link to a ticket that is not here says which one is shown', () => {
    renderPage(testSlate(), { size: 6, ticket: 19 })
    expect(screen.getByText('Accumulator No. 19 is not here. This is No. 1.')).toBeInTheDocument()
    cleanup()
    renderPage(testSlate(), { size: 6, ticket: 1 })
    expect(screen.queryByText(/is not here/)).toBeNull()
  })

  it('says when copying is not available', async () => {
    renderPage(testSlate())
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    await userEvent.click(screen.getByRole('button', { name: 'Copy selections' }))
    expect(screen.getAllByText('Copy is not available here').length).toBeGreaterThan(0)
  })

  it('V-5 a ticket whose summary is still being written says so', () => {
    const s = testSlate()
    for (const a of s.accumulators.filter((x) => x.status === 'built')) Object.assign(a, { ai: null, aiPending: true })
    renderPage(s)
    expect(screen.getAllByText(/The AI summary is still being written/).length).toBeGreaterThan(0)
  })

  it('A-2: shortens a chance to fit under its size', () => {
    expect([0.55, 0.5, 0.112, 1 / 1234, 1 / 1_240_000].map(shortOdds)).toEqual(['1 in 1.8', '1 in 2', '1 in 8.9', '1 in 1.2k', '1 in 1.2m'])
  })
  it('formats tiny chances with significant figures', () => {
    expect(chanceText(0.25)).toBe('25.0% (about 1 in 4)')
    expect(chanceText(0.0012)).toBe('0.12% (about 1 in 830)')
  })

  it('ACCA-T-08 switches tickets from the URL, and every action acts on the selected ticket', async () => {
    const s = testSlate()
    const sixes = s.accumulators.filter((a) => a.size === 6 && a.status === 'built')
    expect(sixes.length).toBeGreaterThan(2)
    const second = partial(sixes[1])
    second.aiSkipped = true
    const slip = { saved: [], loadLegs: vi.fn(), track: vi.fn() }
    const go = vi.fn()
    const setParams = renderPage(s, { ticket: 2, slip, go })

    const bar = screen.getByRole('group', { name: 'Accumulators for 6 selections' })
    expect(within(bar).getAllByRole('button')).toHaveLength(sixes.length)
    expect(within(bar).getByRole('button', { name: 'Accumulator 2' })).toHaveAttribute('aria-pressed', 'true')
    const card = screen.getByRole('article', { name: '6-selection accumulator, number 2' })
    const firstCells = within(card).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[1].textContent.trim())
    expect(firstCells).toEqual(second.legs.map((l) => `Football ${l.home} v ${l.away}`))
    expect(within(card).getByText(/No AI summary for this accumulator/)).toBeInTheDocument()
    expect(within(card).getByRole('list', { name: 'Sport mix' })).toHaveTextContent('×6')

    await userEvent.click(within(bar).getByRole('button', { name: 'Accumulator 3' }))
    expect(setParams).toHaveBeenCalledWith({ ticket: '3' })
    await userEvent.click(within(bar).getByRole('button', { name: 'Accumulator 1' }))
    expect(setParams).toHaveBeenCalledWith({ ticket: null })

    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await userEvent.click(within(card).getByRole('button', { name: 'Copy selections' }))
    expect(writeText).toHaveBeenCalledWith(selectionsText(second, '2026-12-04'))
    expect(selectionsText(second, '2026-12-04').split('\n')[0]).toContain('accumulator, number 2 · Fri 4 Dec')
    expect(selectionsText(second).split('\n')[0]).toContain('accumulator, number 2')
    expect(selectionsText(second).split('\n').at(-1)).toBe('An estimate, not a guarantee. 18+.') // iteration 179

    await userEvent.click(within(card).getByRole('button', { name: /Open in builder/ }))
    const [legs, label] = slip.loadLegs.mock.calls[0]
    expect(label).toBe('BetPredict 6-selection · no. 2')
    expect(legs.map((l) => l.matchId)).toEqual(second.legs.map((l) => l.matchId))
    expect(go).toHaveBeenCalledWith('/builder')
    await userEvent.click(within(card).getByRole('button', { name: /Track as placed/ }))
    expect(slip.track.mock.calls[0][1]).toMatch(/^BetPredict 6-selection · no. 2 · /)
    expect(slip.track.mock.calls[0][0].map((l) => l.matchId)).toEqual(second.legs.map((l) => l.matchId))
  })

  it('falls back to ticket 1 for an unknown ticket, and shows a shortfall and unknown chances honestly', () => {
    const ms = Array.from({ length: 6 }, (_, i) => match({
      id: `e${i}`, home: `H${i}`, away: `A${i}`, probs: null,
      tips: [i % 2 ? tip('sm', 'Total Goals', 'Over 2.5') : tip('sm', 'Match Result', `H${i} to win`)],
    }))
    const s = slate('2026-12-04', [{ key: 'football', name: 'Football', matches: ms }])
    s.accumulators = buildAccumulators(s)
    renderPage(s, { ticket: 9 })
    const card = screen.getByRole('article', { name: '6-selection accumulator, number 1' })
    expect(screen.queryByRole('group', { name: 'Accumulators for 6 selections' })).toBeNull()
    expect(screen.getByText(/1 of 6 accumulators: only 6 qualifying matches/)).toBeInTheDocument()
    // Estimated chance and fair odds both say so (live 2026-12-13: fair odds read a bare "—").
    expect(within(card).getAllByText('Not available', { selector: 'dd' }).map((dd) => dd.previousSibling.textContent)).toEqual(['Estimated chance', 'Fair odds'])
    expect(within(card).getByText(/6 of 6 selections are expert picks with no probability estimate/)).toBeInTheDocument()
    expect(within(card).queryByText(/\d+%/, { selector: 'td' })).toBeNull()
    expect(selectionsText(six(s))).not.toMatch(/estimated chance/)
  })
})

describe('IMP-11 the Accumulators page says when the day\'s tickets were posted', () => {
  it('IMP-11-7 shows the posting time and the daily midnight schedule', () => {
    const s = testSlate()
    renderPage(s)
    const n = s.accumulators.filter((a) => a.status === 'built').length
    const note = screen.getByText(/accumulators posted/)
    expect(note).toHaveTextContent(`${n} accumulators posted ${new Date('2026-12-04T06:00:00Z').toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`)
    expect(note).toHaveTextContent('New accumulators are posted every day at midnight')
  })
})

describe('IMP-21 the Mixed view shows tickets over three days', () => {
  it('IMP-21-5 Mixed lists the latest batch, its days and posting time; legs on later days show their date; batches can be picked', async () => {
    const { addMixedBatch } = await import('../../shared/mixed.mjs')
    const s = testSlate()
    const tomorrow = slate('2026-12-05', [{ key: 'football', name: 'Football', matches: Array.from({ length: 6 }, (_, i) => match({
      id: `n${i}`, home: `Next${i}`, away: `Other${i}`, probs: { home: 0.6, draw: 0.2, away: 0.2 },
      tips: [tip('model', 'Match Result', `Next${i} to win`, { prob: 0.6 })],
    })) }])
    const one = addMixedBatch([], [s, tomorrow], { now: new Date('2026-12-04T05:00:00Z') }).batches
    tomorrow.sports[0].matches.push(...['x', 'y', 'z'].map((id) => match({ id, home: `${id}H`, away: `${id}A`, probs: { home: 0.6, draw: 0.2, away: 0.2 }, tips: [tip('model', 'Match Result', `${id}H to win`, { prob: 0.6 })] })))
    s.mixed = { batches: addMixedBatch(one, [s, tomorrow], { now: new Date('2026-12-04T09:00:00Z') }).batches }
    const setDate = vi.fn()
    const setParams = renderPage(s, { query: { view: 'mixed' }, extra: { today: '2026-12-04', days: ['2026-12-05', '2026-12-06'], upcoming: [], setDate, aheadSlates: new Map([['2026-12-05', tomorrow]]) } })
    expect(screen.getByRole('button', { name: /^Mixed/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(/Mixed accumulators over/)).toHaveTextContent('batch 2 of 2')
    expect(screen.getByText(/Mixed accumulators over/)).toHaveTextContent('3 new since the last batch')
    expect(screen.getAllByRole('cell', { name: /^Sat 5 Dec/ }).length).toBeGreaterThan(0)
    expect(screen.queryByText(/of 6 accumulators/)).toBeNull() // mixed batches hold 3 a size
    // A batch posted before mixed summaries (no AI record): said as such, not as a failure.
    expect(screen.getByText('This mixed accumulator was posted before mixed accumulators were summarised by the AI.')).toBeInTheDocument()
    expect(screen.queryByText('No AI summary was generated for this accumulator.')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Batch 1' }))
    expect(setParams).toHaveBeenLastCalledWith({ batch: '1', size: null, ticket: null })
    await userEvent.click(screen.getByRole('button', { name: /^Today/ }))
    expect(setDate).toHaveBeenLastCalledWith('2026-12-04')
    expect(setParams).toHaveBeenLastCalledWith({ size: null, ticket: null, view: null, batch: null })
  })

  it('asks for the mixed batches only when the view opens, and can try again (iteration 194)', async () => {
    const { addMixedBatch } = await import('../../shared/mixed.mjs')
    const s = testSlate()
    const tomorrow = slate('2026-12-05', [{ key: 'football', name: 'Football', matches: Array.from({ length: 6 }, (_, i) => match({ id: `n${i}`, home: `Next${i}`, away: `Other${i}`, tips: [tip('model', 'Match Result', `Next${i} to win`, { prob: 0.6 })] })) }])
    const mixed = { batches: addMixedBatch([], [s, tomorrow], { now: new Date('2026-12-04T05:00:00Z') }).batches }
    const day = { ...s, mixedBatches: 1 }
    const answer = (/** @type {object} */ body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    const fetchFn = vi.fn(async () => answer({ slateDate: '2026-12-03', mixed })) // another day's saved copy
    vi.stubGlobal('fetch', fetchFn)
    renderPage(day)
    expect(fetchFn).not.toHaveBeenCalled()
    cleanup()

    renderPage(day, { query: { view: 'mixed' } })
    expect(screen.queryByText('No mixed accumulators yet')).toBeNull() // loading is not none
    expect(await screen.findByText('The mixed accumulators could not be loaded')).toBeInTheDocument()
    expect(fetchFn).toHaveBeenCalledWith('/api/slate?legs=packed&mixed=only', expect.anything())
    fetchFn.mockImplementation(async () => answer({ slateDate: '2026-12-04', mixed }))
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText(/Mixed accumulators over/)).toHaveTextContent('batch 1 of 1')
    cleanup()

    renderPage(day, { query: { view: 'mixed', date: '2026-12-04' } })
    await screen.findByText(/Mixed accumulators over/)
    expect(fetchFn).toHaveBeenLastCalledWith('/api/slate?date=2026-12-04&legs=packed&mixed=only', expect.anything())
  })

  it('A-5: Mixed opens and says why there are no tickets, instead of a dead button', async () => {
    const s = testSlate()
    const extra = { today: '2026-12-04', days: [], upcoming: [], setDate: vi.fn() }
    const setParams = renderPage(s, { extra })
    const mixed = screen.getByRole('button', { name: /^Mixed/ })
    expect(mixed).toBeEnabled()
    await userEvent.click(mixed)
    expect(setParams).toHaveBeenLastCalledWith({ size: null, ticket: null, view: 'mixed', batch: null })
    cleanup()
    renderPage(s, { query: { view: 'mixed' }, extra })
    expect(screen.getByText('No mixed accumulators yet')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Mixed/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /^Today/ })).toBeEnabled()
  })

  it('iteration 76: a mixed ticket shows its AI summary, and its batch says why one is missing', async () => {
    const { addMixedBatch } = await import('../../shared/mixed.mjs')
    const s = testSlate()
    const tomorrow = slate('2026-12-05', [{ key: 'football', name: 'Football', matches: Array.from({ length: 6 }, (_, i) => match({
      id: `n${i}`, home: `Next${i}`, away: `Other${i}`, probs: { home: 0.6, draw: 0.2, away: 0.2 },
      tips: [tip('model', 'Match Result', `Next${i} to win`, { prob: 0.6 })],
    })) }])
    const [b] = addMixedBatch([], [s, tomorrow], { now: new Date('2026-12-04T05:00:00Z') }).batches
    const tickets = /** @type {Array<Record<string, unknown> & { size: number, ticket?: number }>} */ (b.tickets)
    const two = tickets.find((t) => t.size === 2 && (t.ticket ?? 1) === 1)
    if (!two) throw new Error('no 2-leg mixed ticket')
    Object.assign(two, { ai: { summary: 'Two legs over two days.', model: 'free-model' } })
    for (const t of tickets) if (t !== two) Object.assign(t, t.size === 4 ? { ai: null, aiPending: true } : { ai: null, aiSkipped: true })
    s.mixed = { batches: [{ ...b, ai: { status: 'pending', note: 'free daily allowance used up', retriedAt: '2026-12-04T09:00:00Z' } }] }
    const extra = { today: '2026-12-04', days: ['2026-12-05', '2026-12-06'], upcoming: [], setDate: vi.fn(), aheadSlates: new Map([['2026-12-05', tomorrow]]) }
    renderPage(s, { query: { view: 'mixed', size: '2' }, extra })
    expect(screen.getByText('Two legs over two days.')).toBeInTheDocument()
    cleanup()
    // The batch's own record, not the day's, says the allowance ran out.
    renderPage(s, { query: { view: 'mixed', size: '4' }, extra })
    expect(screen.getAllByText(/free AI allowance/).length).toBeGreaterThan(0)
    cleanup()
    renderPage(s, { query: { view: 'mixed', size: '6' }, extra })
    expect(screen.getAllByText(/mixed summaries are written for No\. 1 of the smallest sizes/).length).toBeGreaterThan(0)
  })

  it('tracks every leg of a mixed ticket, including those on later days, and then shows it as tracked', async () => {
    const { addMixedBatch } = await import('../../shared/mixed.mjs')
    const s = testSlate()
    const tomorrow = slate('2026-12-05', [{ key: 'football', name: 'Football', matches: Array.from({ length: 6 }, (_, i) => match({
      id: `n${i}`, home: `Next${i}`, away: `Other${i}`, probs: { home: 0.6, draw: 0.2, away: 0.2 },
      tips: [tip('model', 'Match Result', `Next${i} to win`, { prob: 0.6 })],
    })) }])
    s.mixed = { batches: addMixedBatch([], [s, tomorrow], { now: new Date('2026-12-04T05:00:00Z') }).batches }
    const acca = s.mixed.batches[0].tickets.find((t) => t.status === 'built' && t.legs.some((l) => l.date === '2026-12-05') && t.legs.some((l) => l.date === '2026-12-04'))
    expect(acca).toBeTruthy()
    const track = vi.fn()
    const slip = { saved: [], loadLegs: vi.fn(), track }
    const { rerender } = render(<></>)
    const ctx = slateCtx({ sources: s.sources, generatedAt: s.generatedAt })
    const view = (sl, ahead = new Map([['2026-12-05', tomorrow]])) => (
      <SlipContext.Provider value={partial(sl)}>
        <SlateContext.Provider value={ctx}>
          <Accumulators slate={s} params={new URLSearchParams({ view: 'mixed', size: String(acca.size), ticket: String(acca.ticket) })} setParams={vi.fn()} today="2026-12-04" days={['2026-12-05']} upcoming={[]} setDate={vi.fn()} aheadSlates={ahead} />
        </SlateContext.Provider>
      </SlipContext.Provider>
    )
    // Before the next day has loaded (live 2026-12-14: an early click tracked 4 of 6 legs): no shorter bet.
    rerender(view(slip, new Map()))
    const later = acca.legs.filter((l) => l.date === '2026-12-05').length
    const early = screen.getByRole('article', { name: new RegExp(`^${acca.size}-selection accumulator`) })
    expect(within(early).getByRole('button', { name: /Track as placed/ })).toBeDisabled()
    expect(within(early).getByRole('button', { name: /Open in builder/ })).toBeDisabled()
    expect(within(early).getByText(`${later} of ${acca.size} selections are not found yet on their day's predictions, so the accumulator cannot be opened or tracked whole.`)).toBeInTheDocument()
    rerender(view(slip))
    const card = screen.getByRole('article', { name: new RegExp(`^${acca.size}-selection accumulator`) })
    expect(within(card).queryByText(/not found yet/)).toBeNull()
    await userEvent.click(within(card).getByRole('button', { name: /Track as placed/ }))
    // Live 2026-12-14: the legs on the next day were dropped, so a shorter bet was tracked under the ticket's name.
    // Copied, a mixed ticket names each leg's day (the text had no date at all).
    const text = selectionsText(partial(acca), '2026-12-04').split('\n')
    expect(text[0]).toContain('· Fri 4 Dec')
    acca.legs.forEach((l, i) => expect(text[i + 1]).toBe(`${i + 1}. ${l.date === '2026-12-05' ? 'Sat 5 Dec' : 'Fri 4 Dec'}: ${l.home} v ${l.away}: ${l.market} — ${l.pick}`))
    await userEvent.click(within(card).getByRole('button', { name: /Open in builder/ }))
    expect(slip.loadLegs.mock.calls[0][0].map((l) => l.matchId)).toEqual(acca.legs.map((l) => l.matchId))
    const legs = track.mock.calls[0][0]
    expect(legs.map((l) => l.matchId)).toEqual(acca.legs.map((l) => l.matchId))
    rerender(view({ ...slip, saved: [{ placedAt: '2026-12-04T10:00:00Z', legs }] }))
    expect(within(screen.getByRole('article', { name: new RegExp(`^${acca.size}-selection accumulator`) })).getByText('Tracked')).toBeInTheDocument()
  })
})

describe('a posted ticket whose two legs became one match', () => {
  // Live 2026-12-15: a mixed ticket posted before two listings of Inter Milan Women v Arsenal Women
  // were joined showed one leg as "Inter Milan v Arsenal" (the men's names) beside the other, unmarked.
  it('shows each leg under its match\'s current names and says the legs are linked', () => {
    const s = testSlate()
    const acca = six(s)
    const first = acca.legs[0]
    const target = s.sports[0].matches.find((m) => m.id === first.matchId)
    target.formerIds = ['old-listing']
    const other = acca.legs.findIndex((l) => l.matchId !== first.matchId)
    acca.legs[other] = { ...acca.legs[other], matchId: 'old-listing', home: 'Old Home', away: 'Old Away' }
    renderPage(s)
    const card = screen.getByRole('article', { name: '6-selection accumulator, number 1' })
    expect(within(card).queryByText(/Old Home/)).toBeNull()
    expect(within(card).getAllByText(new RegExp(`${target.home} v ${target.away}`))).toHaveLength(2)
    expect(within(card).getByRole('note')).toHaveTextContent('1 match has more than one selection')
    const text = selectionsText(acca, '2026-12-04', [s])
    expect(text).not.toMatch(/Old Home/)
    expect(text.split('\n')[other + 1]).toContain(`${target.home} v ${target.away}`)
  })
  it('says nothing when every leg is its own match', () => {
    renderPage(testSlate())
    const card = screen.getByRole('article', { name: '6-selection accumulator, number 1' })
    expect(within(card).queryByText(/more than one selection/)).toBeNull()
  })
})
