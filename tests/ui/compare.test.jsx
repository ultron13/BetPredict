// B5 UI: compare saved accumulators in the builder (ACC-CMP-01, ACC-CMP-02).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import Builder from '../../src/pages/Builder.jsx'
import { fmtChance } from '../../src/components/CompareAccumulators.jsx'
import { SlateContext } from '../../src/components/predictions.jsx'
import { SlipContext, useSlipState, SAVED_KEY, SLIP_KEY } from '../../src/hooks/useSlip.js'
import { slate, match } from '../fixtures.mjs'
import { slateCtx } from './contexts.js'

const D = '2026-12-05'
const leg = (m, pick, prob) => ({ key: `${D}|football|${m}|Match Result|${pick}`, date: D, sport: 'football', matchId: m, home: `${m}H`, away: `${m}A`, market: 'Match Result', pick, odds: 2, oddsKind: 'bookmaker', prob })
const s = slate(D, [{ key: 'football', name: 'Football', matches: [match({ id: 'x', home: 'xH', away: 'xA' })] }])

function Providers({ children }) {
  const value = useSlipState()
  return (
    <SlateContext.Provider value={slateCtx({ sources: s.sources, generatedAt: s.generatedAt, slateDate: s.slateDate })}>
      <SlipContext.Provider value={value}>{children}</SlipContext.Provider>
    </SlateContext.Provider>
  )
}
const json = (body, status = 200) => ({ ok: status < 400, status, headers: { get: (/** @type {string} */ h) => (/type/i.test(h) ? 'application/json' : null) }, json: async () => body })

beforeEach(() => {
  window.localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'not_found' }, 404)))
  window.localStorage.setItem(SAVED_KEY, JSON.stringify([
    { id: 'a', name: 'Alpha', legs: [leg('x', 'xH to win', 0.5), leg('y', 'yH to win', 0.6)], savedAt: '2026-12-05T10:00:00Z' },
    { id: 'b', name: 'Beta', legs: [leg('x', 'xH to win', 0.5), leg('z', 'zH to win', 0.8)], savedAt: '2026-12-05T09:00:00Z' },
    { id: 'c', name: 'Gamma', legs: [leg('x', 'Draw', 0.3), leg('w', 'wH to win', 0.5)], savedAt: '2026-12-05T08:00:00Z' },
    { id: 'd', name: 'Delta', legs: [leg('q', 'qH to win', 0.5)], savedAt: '2026-12-05T07:00:00Z' },
  ]))
})
afterEach(() => vi.unstubAllGlobals())

describe('compare accumulators', () => {
  it('formats chances with two significant figures', () => {
    expect([0, 0.0012, 0.045, 0.24, 1, null].map(fmtChance)).toEqual(['0%', '0.12%', '4.5%', '24%', '100%', '—'])
  })

  it('ACC-CMP-01 / 02 compares 2–3, flags shared matches and contradictions, at most 3', async () => {
    const user = userEvent.setup()
    render(<Providers><Builder slate={s} go={() => {}} /></Providers>)
    const compare = screen.getByRole('button', { name: 'Compare (0)' })
    expect(compare).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: 'Compare Alpha' }))
    await user.click(screen.getByRole('checkbox', { name: 'Compare Beta' }))
    await user.click(screen.getByRole('button', { name: 'Compare (2)' }))

    const panel = screen.getByRole('region', { name: 'Compare accumulators' })
    const figures = within(panel).getByRole('table', { name: 'Figures for each accumulator' })
    expect(within(figures).getByRole('row', { name: /Estimated chance/ })).toHaveTextContent('Estimated chance30%40%')
    expect(within(figures).getByRole('row', { name: /Combined odds/ })).toHaveTextContent('Combined odds4.004.00')
    expect(within(panel).getAllByRole('note')[0]).toHaveTextContent('1 match appears in more than one accumulator')
    const shared = within(panel).getByRole('table', { name: 'Matches in more than one accumulator' })
    expect(within(shared).getByRole('row', { name: /xH v xA/ })).toHaveTextContent('Same selection')
    // Both win 24% (x counted once), 12% if independent, at least one 46%, φ +0.53.
    expect(within(panel).getByRole('row', { name: /Alpha \+ Beta/ })).toHaveTextContent('Alpha + Beta124%12%46%+0.53')

    // A third that contradicts both on match x; a fourth cannot be ticked.
    await user.click(screen.getByRole('checkbox', { name: 'Compare Gamma' }))
    expect(screen.getByRole('checkbox', { name: 'Compare Delta' })).toBeDisabled()
    expect(within(panel).getAllByRole('note').map((n) => n.textContent.trim())).toEqual([
      '1 match appears in more than one accumulator. These accumulators are not independent: one result can decide several of them, so do not treat them as separate chances.',
      'Alpha and Gamma back results that cannot both happen, so at most one of them can win.',
      'Beta and Gamma back results that cannot both happen, so at most one of them can win.',
    ])
    expect(within(shared.parentElement.parentElement).getByRole('row', { name: /xH v xA/ })).toHaveTextContent('Cannot all win')
    expect(within(panel).getByRole('row', { name: /All three/ })).toHaveTextContent('0%')

    // Unticking to one closes the comparison; Close closes it too.
    await user.click(screen.getByRole('checkbox', { name: 'Compare Gamma' }))
    await user.click(screen.getByRole('checkbox', { name: 'Compare Beta' }))
    expect(screen.queryByRole('region', { name: 'Compare accumulators' })).toBeNull()
    await user.click(screen.getByRole('checkbox', { name: 'Compare Delta' }))
    await user.click(screen.getByRole('button', { name: 'Compare (2)' }))
    expect(within(screen.getByRole('region', { name: 'Compare accumulators' })).getByText('No match appears in more than one of these accumulators.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Close comparison' }))
    expect(screen.queryByRole('region', { name: 'Compare accumulators' })).toBeNull()
  })

  it('can include the accumulator being built', async () => {
    window.localStorage.setItem(SLIP_KEY, JSON.stringify({ legs: [leg('x', 'xA to win', 0.2)], stake: 10, currency: 'R' }))
    const user = userEvent.setup()
    render(<Providers><Builder slate={s} go={() => {}} /></Providers>)
    await user.click(screen.getByRole('checkbox', { name: 'Compare the accumulator being built' }))
    await user.click(screen.getByRole('checkbox', { name: 'Compare Alpha' }))
    await user.click(screen.getByRole('button', { name: 'Compare (2)' }))
    const panel = screen.getByRole('region', { name: 'Compare accumulators' })
    expect(within(panel).getAllByRole('columnheader', { name: 'Being built' })).toHaveLength(2) // figures and shared matches
    expect(within(panel).getByRole('row', { name: /Stake → return/ })).toHaveTextContent('R10.00 → R20.00')
    expect(within(panel).getByRole('row', { name: /Being built \+ Alpha/ })).toHaveTextContent('0%')
  })
})
