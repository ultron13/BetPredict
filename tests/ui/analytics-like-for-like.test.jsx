// 2026-12-13: asked which provider was most accurate, the assistant ranked overall hit rates,
// though the providers tip different markets (Statarea only results; the others also correct
// scores, which rarely hit). Individual predictions now also compare providers on
// match-result picks only.
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import Analytics from '../../src/pages/Analytics.jsx'
import { computeStats } from '../../scripts/lib/stats.mjs'
import { slate, match, tip } from '../fixtures.mjs'

const settled = (id, tips, tipResults) => match({ id, home: `H${id}`, away: `A${id}`, hasExpert: true, tips, result: { status: tipResults[0], score: '1-0', tip: tips[0], tipResults } })
const stats = computeStats([slate('2026-12-12', [{ key: 'football', name: 'Football', matches: [
  settled('a', [tip('sa', 'Match Result', 'Ha to win'), tip('sm', 'Match Result', 'Ha to win'), tip('sm', 'Correct Score', '2-0')], ['won', 'won', 'lost']),
  settled('b', [tip('sa', 'Match Result', 'Ab to win'), tip('sm', 'Correct Score', '1-1')], ['lost', 'lost']),
] }])], new Date('2026-12-13T00:00:00Z'))

describe('Analytics like-for-like provider panel', () => {
  it('compares providers on match-result picks at the prediction level only', () => {
    expect(stats.predictions.bySourceMarket.sm['Correct Score']).toMatchObject({ won: 0, lost: 2 })
    const { rerender } = render(<Analytics stats={stats} sourcesMap={{ sa: { name: 'Statarea' }, sm: { name: 'SportsMole' } }} params={new URLSearchParams('level=prediction')} setParams={() => {}} />)
    const panel = screen.getByRole('heading', { name: 'By provider, match-result picks' }).closest('section, .panel, div')
    expect(panel).toBeTruthy()
    expect(screen.getByText(/do not rank them/)).toBeInTheDocument()
    rerender(<Analytics stats={stats} sourcesMap={{}} params={new URLSearchParams()} setParams={() => {}} />)
    expect(screen.queryByRole('heading', { name: 'By provider, match-result picks' })).toBeNull()
  })
})

describe('Analytics while the statistics load', () => {
  // Live 2026-12-15: a slow /api/stats read as "No performance statistics available … Neither is available right now".
  it('shows a loading state until the statistics have an origin', () => {
    const { rerender } = render(<Analytics stats={null} sourcesMap={{}} params={new URLSearchParams()} setParams={() => {}} origins={{}} />)
    expect(screen.getByLabelText('Loading statistics')).toBeInTheDocument()
    expect(screen.queryByText('No performance statistics available')).toBeNull()
    rerender(<Analytics stats={null} sourcesMap={{}} params={new URLSearchParams()} setParams={() => {}} origins={{ stats: 'unavailable' }} />)
    expect(screen.getByText('No performance statistics available')).toBeInTheDocument()
  })
})
