// App-level wiring of the viewer preferences (2026-12-18): the odds-format select in the top
// bar, and a running cool-off that hides tips (B-11) while the tracker and support stay open.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../../src/App.jsx'
import { summariseSlate } from '../../scripts/lib/stats.mjs'
import { slate, match, tip } from '../fixtures.mjs'
import { LIMITS_KEY, ODDS_KEY } from '../../src/hooks/usePrefs.js'
import { setCurrentOddsFormat } from '../../src/lib/odds.js'

const latest = slate('2026-12-04', [
  { key: 'basketball', name: 'Basketball', count: 1, matches: [match({ id: 'nba', home: 'Celtics', away: 'Knicks', probsSource: 'market', tips: [tip('oddsapi', 'Moneyline', 'Celtics to win', { odds: 2.5, oddsKind: 'bookmaker' })] })] },
])
const json = (body, status = 200) => ({ ok: status < 400, status, headers: { get: () => 'application/json' }, json: async () => body })
beforeEach(() => {
  window.scrollTo = vi.fn(); Element.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const u = new URL(url, 'http://localhost')
    if (u.pathname === '/api/health') return json({ status: 'ok', redis: true })
    if (u.pathname === '/api/dates') return json([summariseSlate(latest)])
    if (u.pathname === '/api/slate') return json(latest)
    if (u.pathname === '/api/accumulators/history') return json([])
    return json({ error: 'missing' }, 404)
  }))
})
afterEach(() => { vi.unstubAllGlobals(); window.localStorage.clear(); setCurrentOddsFormat('decimal') })

const renderAt = (path) => { window.history.replaceState(null, '', path); return render(<App />) }

describe('App: preferences', () => {
  it('switches every price on the page to American odds from the top bar', async () => {
    renderAt('/predictions')
    const row = await screen.findByRole('article', { name: 'Celtics vs Knicks' })
    expect(within(row).getByText('2.50')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Odds format' }), 'american')
    expect(within(row).getByText('+150')).toBeInTheDocument()
    expect(window.localStorage.getItem(ODDS_KEY)).toBe('american')
  })

  it('a cool-off hides tips but keeps the tracker open', async () => {
    window.localStorage.setItem(LIMITS_KEY, JSON.stringify({ coolOffUntil: new Date(Date.now() + 3600_000).toISOString() }))
    renderAt('/predictions')
    expect(await screen.findByRole('heading', { name: 'You are taking a break' })).toBeInTheDocument()
    expect(screen.queryByRole('article', { name: 'Celtics vs Knicks' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Open my bet tracker' }))
    expect(window.location.pathname).toBe('/tracker')
    expect(await screen.findByRole('heading', { name: 'Staying in control' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'You are taking a break' })).toBeNull()
  })
})
