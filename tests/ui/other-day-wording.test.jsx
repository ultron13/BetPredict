// Live 2026-12-15, Thu 17 Dec (four games, no predictions): Sports said "Today's slate per sport"
// and "Settled today", and Insights "Only the model has picks for this slate" with no model pick.
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import Sports from '../../src/pages/Sports.jsx'
import Insights from '../../src/pages/Insights.jsx'
import { enrichSlate } from '../../src/lib/matches.js'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { slate, match, tip } from '../fixtures.mjs'

const D = '2026-12-17'
const view = (matches) => enrichSlate(normalizeSlate(slate(D, [{ key: 'football', name: 'Football', matches }])), { todayISO: '2026-12-15', timeZone: 'UTC' })

describe("a slate other than today's", () => {
  it('Sports names the day it shows', () => {
    const s = normalizeSlate(slate(D, [{ key: 'football', name: 'Football', matches: [match({ id: 'a', tips: [] })] }]))
    render(<Sports matches={view([match({ id: 'a', tips: [] })])} stats={null} go={() => {}} slate={s} today="2026-12-15" />)
    expect(screen.getByText(/^The Thu 17 Dec slate per sport/)).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Settled on this slate' })).toBeInTheDocument()
    expect(screen.queryByText(/Today's slate/)).toBeNull()
  })
  it("Insights does not say only the model has picks when it has none", () => {
    const params = new URLSearchParams()
    const { unmount } = render(<Insights matches={view([match({ id: 'a', tips: [] })])} dates={[]} date={D} setDate={() => {}} params={params} setParams={() => {}} />)
    expect(screen.getByText('No expert source has given a match-result verdict on this slate yet. Try another day.')).toBeInTheDocument()
    unmount()
    render(<Insights matches={view([match({ id: 'a', tips: [tip('model', 'Match Result', 'Arsenal to win', { prob: 0.6 })] })])} dates={[]} date={D} setDate={() => {}} params={params} setParams={() => {}} />)
    expect(screen.getByText('Only the model has picks for this slate. Try another day.')).toBeInTheDocument()
  })
})
