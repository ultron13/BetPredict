// Iteration 122: the "How we grade" page, and when each pick was first seen.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import HowWeGrade, { EXAMPLES } from '../../src/pages/HowWeGrade.jsx'
import { SlateContext } from '../../src/components/predictions.jsx'
import { PredictionBreakdown } from '../../src/components/MatchDetails.jsx'
import { enrichSlate } from '../../src/lib/matches.js'
import { slate, match, tip } from '../fixtures.mjs'
import { slateCtx } from './contexts.js'

describe('How we grade', () => {
  it('its examples get the marks their explanations describe', () => {
    expect(EXAMPLES.map((e) => [e.pick, e.grade])).toEqual([
      ['Rovers to win', 'won'], ['United or Draw', 'lost'], ['Yes', 'won'], ['Over 2.5', 'won'], ['Under 3', 'void'],
      ['Over 3.25', 'half-lost'], ['Rovers -0.75', 'half-won'], ['Rovers to win', 'void'], ['Over 9.5', 'void'],
    ])
  })
  it('shows each mark, and its links move within the app', async () => {
    const go = vi.fn()
    render(<HowWeGrade go={go} />)
    expect(within(screen.getByRole('row', { name: /Rovers -0\.75/ })).getByText(/half won/i)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: 'Performance' }))
    expect(go).toHaveBeenCalledWith('/analytics')
  })
})

describe('when a pick was first seen', () => {
  const show = (tips, over = {}) => {
    const [m] = enrichSlate(slate('2026-12-05', [{ key: 'football', name: 'Football', matches: [match({ id: 's', kickoffUtc: '2026-12-05T15:00:00.000Z', tips, ...over })] }]))
    return render(<SlateContext.Provider value={slateCtx({ slateDate: '2026-12-05', sources: slate().sources })}><PredictionBreakdown match={m} /></SlateContext.Provider>)
  }
  const at = (source, times) => ({ ...tip(source, 'Match Result', 'Arsenal to win'), retrievedAt: null, ...times })

  it('uses the first time over the latest, marks one after kick-off, and gives only the day when that is all there is', () => {
    show([
      at('sm', { firstSeenAt: '2026-12-05T06:01:00.000Z', retrievedAt: '2026-12-05T12:01:00.000Z' }),
      at('sk', { retrievedAt: '2026-12-05T15:01:00.000Z' }),
      at('jb', { retrievedAt: '2026-12-04' }),
      at('fw', {}),
    ])
    const seen = screen.getAllByText(/^First seen/).map((e) => e.textContent)
    expect(seen).toHaveLength(3)
    expect(seen[0]).toMatch(/^First seen 5 Dec, 06:01$/)
    expect(seen[1]).toMatch(/^First seen 5 Dec, 15:01, after kick-off$/)
    expect(seen[2]).toMatch(/4 Dec/)
    expect(seen[2]).not.toMatch(/:/)
    expect(screen.queryByText('Picks that are not graded')).toBeNull()
  })
  it('lists the picks a source changed or removed, or first gave after kick-off, as not graded', () => {
    show([at('sm', { retrievedAt: '2026-12-05T12:01:00.000Z' })], { tipHistory: [
      { ...tip('sm', 'Match Result', 'Chelsea to win'), replacedAt: '2026-12-05T12:01:00.000Z' },
      { ...tip('sk', 'Total Goals', 'Over 2.5'), withdrawnAt: '2026-12-05T13:01:00.000Z' },
      { ...tip('sk', 'Match Result', 'Draw'), lateAt: '2026-12-05T15:01:00.000Z' },
    ] })
    const items = screen.getAllByRole('listitem').map((e) => e.textContent)
    expect(items).toEqual([
      'SportsMole: Match Result, Chelsea to win. Changed by the source 5 Dec, 12:01.',
      'Sportskeeda: Total Goals, Over 2.5. Removed by the source 5 Dec, 13:01.',
      'Sportskeeda: Match Result, Draw. First seen 5 Dec, 15:01, after kick-off.',
    ])
  })
})
