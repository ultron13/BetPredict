// Iteration 154: "What the numbers mean". Its figures come from the app's own functions; here they
// are checked against sums done by hand, and against the sentences around them.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import NumbersExplained, { EXAMPLES } from '../../src/pages/NumbersExplained.jsx'
import { setOddsFormat } from '../../src/hooks/useOddsFormat.js'

afterEach(() => act(() => setOddsFormat('decimal')))

describe('What the numbers mean', () => {
  it('its examples show what the sentences around them say', () => {
    const { prices, booksum, usual, better, legs, samples } = EXAMPLES
    expect(booksum).toBeCloseTo(1 / 2.1 + 1 / 3.4 + 1 / 3.6, 10)
    expect(prices.reduce((s, r) => s + r.fair, 0)).toBeCloseTo(1, 10)
    for (const r of prices) expect(r.fair).toBeLessThan(r.implied)
    // The usual price loses on average and the better one gains, yet Rovers still fails more often than not.
    expect(usual.ev).toBeLessThan(0)
    expect(better.ev).toBeGreaterThan(0)
    expect(better.p).toBeLessThan(0.5)
    expect(legs.map((l) => Number(l.chance.toFixed(3)))).toEqual([0.6, 0.36, 0.13, 0.017])
    expect(legs.map((l) => Number(l.kept.toFixed(2)))).toEqual([0.05, 0.1, 0.19, 0.34])
    expect(samples.map((s) => s.range.map((x) => Math.round(x * 100)))).toEqual([[39, 78], [57, 63]])
  })
  it('shows prices in the chosen format', () => {
    render(<NumbersExplained />)
    const row = () => within(screen.getByRole('row', { name: /^Rovers to win/ }))
    expect(row().getByText('2.10')).toBeInTheDocument()
    act(() => setOddsFormat('fractional'))
    expect(row().getByText('11/10')).toBeInTheDocument()
  })
  it('its links move within the app', async () => {
    const go = vi.fn()
    render(<NumbersExplained go={go} />)
    for (const [name, path] of [['Performance', '/analytics'], ['How we grade', '/how-we-grade'], ['free, confidential help', '/responsible-gambling']]) {
      await userEvent.click(screen.getByRole('link', { name }))
      expect(go).toHaveBeenLastCalledWith(path)
    }
  })
})
