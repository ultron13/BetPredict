import { describe, it, expect, afterEach, vi } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { render, screen, act } from '@testing-library/react'
import { OddsDisplay } from '../../src/components/predictions.jsx'
import { setOddsFormat, ODDS_KEY } from '../../src/hooks/useOddsFormat.js'
import { slipText } from '../../shared/selections.mjs'
import { formatOdds } from '../../shared/odds-format.mjs'

afterEach(() => { vi.restoreAllMocks(); act(() => setOddsFormat('decimal')); window.localStorage.clear() })

describe('the odds format', () => {
  it('is decimal until chosen, then redraws prices already on the page, and is remembered', () => {
    render(<OddsDisplay odds={2.5} kind="quoted" />)
    expect(screen.getByText('2.50')).toBeTruthy()
    act(() => setOddsFormat('fractional'))
    expect(screen.getByText('6/4')).toBeTruthy()
    expect(window.localStorage.getItem(ODDS_KEY)).toBe('fractional')
    act(() => setOddsFormat('nonsense'))
    expect(screen.getByText('6/4')).toBeTruthy()
  })
  it('follows a choice made in another tab', () => {
    render(<OddsDisplay odds={2.5} kind="quoted" />)
    window.localStorage.setItem(ODDS_KEY, 'american')
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: ODDS_KEY, newValue: 'american' })) })
    expect(screen.getByText('+150')).toBeTruthy()
  })
  it('still applies when the browser keeps nothing', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    render(<OddsDisplay odds={2.5} kind="quoted" />)
    act(() => setOddsFormat('american'))
    expect(screen.getByText('+150')).toBeTruthy()
  })
  it('is used in copied slips', () => {
    const legs = [{ home: 'Arsenal', away: 'Chelsea', market: 'Match Result', pick: 'Draw', odds: 3.4 }]
    const text = slipText(/** @type {Parameters<typeof slipText>[0]} */ (/** @type {unknown} */ ({ legs })), { fmtOdds: (o) => formatOdds(o, 'fractional') })
    expect(text).toContain('combined odds 12/5')
    expect(text).toContain('Draw @ 12/5')
  })
  it('no component formats a price itself', () => {
    const files = ['src/components', 'src/pages'].flatMap((d) => readdirSync(d).map((f) => `${d}/${f}`)).filter((f) => f.endsWith('.jsx'))
    expect(files.length).toBeGreaterThan(20)
    const bad = files.filter((f) => /(odds|price)\w*\.to(Fixed|LocaleString|Precision)\(/i.test(readFileSync(f, 'utf8')))
    expect(bad).toEqual([])
  })
})
