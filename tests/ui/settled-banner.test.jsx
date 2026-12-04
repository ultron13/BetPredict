import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SettledBanner, diffSettled, SEEN_KEY } from '../../src/components/SettledBanner.jsx'
import { SlateContext } from '../../src/components/predictions.jsx'
import { SlipContext, useSlipState, SAVED_KEY } from '../../src/hooks/useSlip.js'
import { slate, match } from '../fixtures.mjs'

const D = '2026-12-04'
function testSlate() {
  return slate(D, [{ key: 'football', name: 'Football', matches: [
    match({ id: 'w', home: 'Arsenal', away: 'Chelsea', result: { status: 'won', score: '2-0' } }),
    match({ id: 'l', home: 'Leeds', away: 'Hull', result: { status: 'lost', score: '0-1' } }),
    match({ id: 'p', home: 'Derby', away: 'Stoke' }),
  ] }])
}
const leg = (id, h, a) => ({ date: D, sport: 'football', matchId: id, home: h, away: a, market: 'Match Result', pick: `${h} to win`, odds: 2.5 })
const saved = (id, name, legs) => ({ id, name, legs, stake: 10, currency: 'R', savedAt: 'x', placedAt: `2026-12-04T0${id.length}:00:00Z` })
function Providers({ s, children }) {
  const value = useSlipState()
  return (
    <SlateContext.Provider value={{ sources: s.sources, trackRecord: {}, generatedAt: s.generatedAt, slateDate: s.slateDate }}>
      <SlipContext.Provider value={value}>{children}</SlipContext.Provider>
    </SlateContext.Provider>
  )
}

beforeEach(() => window.localStorage.clear())

describe('diffSettled', () => {
  it('reports only bets seen as pending that are now settled, and never downgrades a settled status', () => {
    const bets = [
      { id: 'a', status: 'won' }, { id: 'b', status: 'lost' }, { id: 'c', status: 'void' },
      { id: 'new', status: 'won' }, { id: 'old', status: 'pending' }, { id: 'still', status: 'pending' },
    ]
    const seen = { a: 'pending', b: 'pending', c: 'pending', old: 'won', still: 'pending', gone: 'won' }
    const { settled, next } = diffSettled(bets, seen)
    expect(settled.map((b) => b.id)).toEqual(['a', 'b', 'c'])
    expect(next).toEqual({ a: 'won', b: 'lost', c: 'void', new: 'won', old: 'won', still: 'pending' })
  })
})

describe('SettledBanner', () => {
  it('stays quiet on a first visit and records what it saw', () => {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([saved('a', 'Winner', [leg('w', 'Arsenal', 'Chelsea')])]))
    const s = testSlate()
    const { container } = render(<Providers s={s}><SettledBanner slate={s} go={vi.fn()} /></Providers>)
    expect(container).toBeEmptyDOMElement()
    expect(JSON.parse(window.localStorage.getItem(SEEN_KEY))).toEqual({ a: 'won' })
  })

  it('announces bets that settled since the last visit, links to the tracker, and can be dismissed', async () => {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([
      saved('a', 'Winner', [leg('w', 'Arsenal', 'Chelsea')]),
      saved('bb', 'Loser', [leg('l', 'Leeds', 'Hull')]),
      saved('ccc', 'Open', [leg('p', 'Derby', 'Stoke')]),
    ]))
    window.localStorage.setItem(SEEN_KEY, JSON.stringify({ a: 'pending', bb: 'pending', ccc: 'pending' }))
    const go = vi.fn(); const s = testSlate()
    const { unmount } = render(<Providers s={s}><SettledBanner slate={s} go={go} /></Providers>)
    const banner = await screen.findByRole('status')
    expect(banner).toHaveTextContent('2 tracked bets settled since your last visit:')
    expect(banner).toHaveTextContent('Loser lost; Winner won (+R15.00).')
    expect(banner).toHaveClass('has-win')
    await userEvent.click(screen.getByRole('button', { name: 'View tracker' }))
    expect(go).toHaveBeenCalledWith('/tracker')
    expect(screen.queryByRole('status')).toBeNull()
    unmount()
    // Already seen: no repeat on the next visit.
    const again = render(<Providers s={s}><SettledBanner slate={s} go={go} /></Providers>)
    expect(again.container).toBeEmptyDOMElement()
  })

  it('summarises more than three, words a single void bet, and dismisses', async () => {
    const ids = ['a', 'bb', 'ccc', 'dddd', 'eeeee']
    window.localStorage.setItem(SAVED_KEY, JSON.stringify(ids.map((id) => saved(id, `L${id}`, [leg('l', 'Leeds', 'Hull')]))))
    window.localStorage.setItem(SEEN_KEY, JSON.stringify(Object.fromEntries(ids.map((id) => [id, 'pending']))))
    const s = testSlate()
    const { unmount } = render(<Providers s={s}><SettledBanner slate={s} go={vi.fn()} /></Providers>)
    expect(await screen.findByRole('status')).toHaveTextContent('5 tracked bets settled since your last visit:')
    expect(screen.getByRole('status')).toHaveTextContent('and 2 more.')
    expect(screen.getByRole('status')).not.toHaveClass('has-win')
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('status')).toBeNull()
    unmount()

    window.localStorage.clear()
    const voidSlate = slate(D, [{ key: 'football', name: 'Football', matches: [match({ id: 'v', home: 'Bolton', away: 'Wigan', result: { status: 'void', score: 'P-P' } })] }])
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([saved('v', 'Postponed', [leg('v', 'Bolton', 'Wigan')])]))
    window.localStorage.setItem(SEEN_KEY, JSON.stringify({ v: 'pending' }))
    render(<Providers s={voidSlate}><SettledBanner slate={voidSlate} go={vi.fn()} /></Providers>)
    expect(await screen.findByRole('status')).toHaveTextContent('A tracked bet settled since your last visit: Postponed was void.')
  })

  it('treats unreadable stored state as a first visit', () => {
    window.localStorage.setItem(SEEN_KEY, '[1,2]')
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([saved('a', 'Winner', [leg('w', 'Arsenal', 'Chelsea')])]))
    const s = testSlate()
    const { container } = render(<Providers s={s}><SettledBanner slate={s} go={vi.fn()} /></Providers>)
    expect(container).toBeEmptyDOMElement()
    window.localStorage.setItem(SEEN_KEY, '{bad')
    render(<Providers s={s}><SettledBanner slate={s} go={vi.fn()} /></Providers>)
    expect(JSON.parse(window.localStorage.getItem(SEEN_KEY))).toEqual({ a: 'won' })
  })
})
