// Share an accumulator by link (2026-12-18): selections in the #slip= fragment, offered on open.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { useLayoutEffect } from 'react'
import { render, screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { encodeSlip, decodeSlip, shareUrl, slipFromHash, MAX_SHARE_CHARS } from '../../src/lib/share.js'
import Builder from '../../src/pages/Builder.jsx'
import { SlateContext } from '../../src/components/predictions.jsx'
import { SlipContext, useSlipState } from '../../src/hooks/useSlip.js'
import { slate, match, tip } from '../fixtures.mjs'

const D = '2026-12-04'
const leg = (matchId, home, away, extra = {}) => ({ date: D, sport: 'football', matchId, home, away, market: 'Match Result', pick: `${home} to win`, odds: 2.1, oddsKind: 'model-fair', prob: 0.5, tier: 'model', ...extra })
const legs = [leg('a', 'Atlético', 'Getafe'), leg('b', 'Leeds', 'Hull'), leg('c', 'Derby', 'Stoke'), leg('d', 'Bolton', 'Wigan')]

afterEach(() => { window.localStorage.clear(); window.history.replaceState(null, '', '/'); vi.restoreAllMocks() })

describe('share links', () => {
  it('round-trips a slip, accents included, and rebuilds keys', () => {
    const back = decodeSlip(encodeSlip({ legs, name: 'Saturday' }))
    expect(back.name).toBe('Saturday')
    expect(back.legs.map((l) => l.home)).toEqual(['Atlético', 'Leeds', 'Derby', 'Bolton'])
    expect(back.legs[0].key).toBeTruthy()
    expect(back.legs[0].odds).toBe(2.1)
    expect(encodeSlip({ legs })).not.toMatch(/[+/=]/)
  })
  it('refuses broken, empty, foreign or oversized payloads', () => {
    expect(decodeSlip('')).toBeNull()
    expect(decodeSlip(null)).toBeNull()
    expect(decodeSlip('!!!')).toBeNull()
    expect(decodeSlip(btoa(JSON.stringify({ v: 2, l: legs })))).toBeNull()
    expect(decodeSlip(btoa(JSON.stringify({ v: 1, l: [{ junk: 1 }] })))).toBeNull()
    expect(decodeSlip('a'.repeat(MAX_SHARE_CHARS + 1))).toBeNull()
    expect(decodeSlip(encodeSlip({ legs: [legs[0]], name: 7 })).name).toBe('')
  })
  it('builds the link and reads it back from the fragment', () => {
    const url = shareUrl({ legs }, 'https://bp.example')
    expect(url.startsWith('https://bp.example/builder#slip=')).toBe(true)
    expect(slipFromHash(url.slice(url.indexOf('#'))).legs).toHaveLength(4)
    expect(slipFromHash('#other=1&slip=' + encodeSlip({ legs }))?.legs).toHaveLength(4)
    expect(slipFromHash('')).toBeNull()
    expect(slipFromHash('#nothing')).toBeNull()
  })
})

let api
function Providers({ children }) {
  const value = useSlipState()
  useLayoutEffect(() => { api = value })
  const s = slate(D, [{ key: 'football', name: 'Football', matches: [match({ id: 'a', home: 'Atlético', away: 'Getafe', tips: [tip('model', 'Match Result', 'Atlético to win', { prob: 0.6 })] })] }])
  return (
    <SlateContext.Provider value={{ sources: s.sources, trackRecord: {}, generatedAt: s.generatedAt, slateDate: s.slateDate }}>
      <SlipContext.Provider value={value}><Builder slate={s} go={() => {}} /></SlipContext.Provider>
    </SlateContext.Provider>
  )
}

describe('Builder: shared slips', () => {
  it('offers a shared slip, loads it on request and clears the fragment', async () => {
    window.history.replaceState(null, '', `/builder?x=1#slip=${encodeSlip({ legs, name: 'Saturday' })}`)
    render(<Providers />)
    expect(screen.getByRole('heading', { name: 'Someone shared an accumulator with you' })).toBeInTheDocument()
    expect(screen.getByText(/“Saturday”, 4 selections: Atlético v Getafe, Leeds v Hull, Derby v Stoke and 1 more/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Load into my builder' }))
    expect(api.slip.legs).toHaveLength(4)
    expect(api.slip.name).toBe('Saturday')
    expect(window.location.hash).toBe('')
    expect(window.location.search).toBe('?x=1')
    expect(screen.queryByRole('heading', { name: 'Someone shared an accumulator with you' })).toBeNull()
  })

  it('warns before replacing the viewer\'s own slip, and can be dismissed', async () => {
    window.history.replaceState(null, '', `/builder#slip=${encodeSlip({ legs: [legs[1]] })}`)
    render(<Providers />)
    act(() => api.loadLegs([legs[0]]))
    expect(screen.getByText(/1 selection: Leeds v Hull\. Loading it replaces the accumulator you are building/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(api.slip.legs.map((l) => l.matchId)).toEqual(['a'])
    expect(window.location.hash).toBe('')
  })

  it('copies a share link for the slip being built', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    window.history.replaceState(null, '', '/builder')
    render(<Providers />)
    const btn = screen.getByRole('button', { name: 'Copy a link to share this accumulator' })
    expect(btn).toBeDisabled()
    act(() => api.loadLegs(legs.slice(0, 2), 'Pair'))
    await userEvent.click(btn)
    const link = writeText.mock.calls[0][0]
    expect(link).toMatch(/\/builder#slip=/)
    expect(slipFromHash(link.slice(link.indexOf('#'))).name).toBe('Pair')
    expect(screen.getByText(/Link copied\. Anyone who opens it/)).toBeInTheDocument()
  })
})
