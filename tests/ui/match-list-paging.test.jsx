// Live 2026-12-13: the Predictions page drew all 467 matches (22,600 elements) at once; the
// list became visible about 0.86 s after the slate arrived on a desktop, longer on a phone.
// The list now draws MATCH_PAGE rows and a "Show more" button.
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { MatchList, MATCH_PAGE } from '../../src/components/MatchRow.jsx'
import { SlateContext } from '../../src/components/predictions.jsx'
import { enrichSlate } from '../../src/lib/matches.js'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { slate, match, tip } from '../fixtures.mjs'
import { slateCtx } from './contexts.js'

const N = MATCH_PAGE * 2 + 5
const matches = enrichSlate(normalizeSlate(slate('2026-12-04', [{
  key: 'football',
  matches: Array.from({ length: N }, (_, i) => match({ id: `m${i}`, home: `Home${i}`, away: `Away${i}`, tips: [tip('sm', 'Match Result', `Home${i} to win`)] })),
}])))
const wrap = (ui) => <SlateContext.Provider value={slateCtx()}>{ui}</SlateContext.Provider>
const rows = () => screen.getAllByRole('listitem').length

describe('MatchList draws a page at a time', () => {
  it('draws the first page, then more on request, then all', async () => {
    render(wrap(<MatchList matches={matches} />))
    expect(rows()).toBe(MATCH_PAGE)
    await userEvent.click(screen.getByRole('button', { name: `Show ${MATCH_PAGE} more (${N - MATCH_PAGE} not shown)` }))
    expect(rows()).toBe(MATCH_PAGE * 2)
    await userEvent.click(screen.getByRole('button', { name: 'Show 5 more (5 not shown)' }))
    expect(rows()).toBe(N)
    expect(screen.queryByRole('button', { name: /^Show \d+ more/ })).toBeNull()
  })

  it('always draws a linked match, however far down the list', () => {
    Element.prototype.scrollIntoView = () => {}
    const last = matches[N - 1]
    render(wrap(<MatchList matches={matches} target={last.id} />))
    expect(rows()).toBe(N)
    expect(screen.getByRole('article', { name: `${last.home} vs ${last.away}` })).toHaveAttribute('aria-current', 'true')
    delete Element.prototype.scrollIntoView
  })

  it('starts again from the first page when the list changes (a new filter)', async () => {
    const { rerender } = render(wrap(<MatchList matches={matches} />))
    await userEvent.click(screen.getByRole('button', { name: /^Show \d+ more/ }))
    rerender(wrap(<MatchList matches={matches.slice(1)} />))
    expect(rows()).toBe(MATCH_PAGE)
  })

  it('draws a short list whole, with no button', () => {
    render(wrap(<MatchList matches={matches.slice(0, 3)} />))
    expect(rows()).toBe(3)
    expect(screen.queryByRole('button', { name: /^Show \d+ more/ })).toBeNull()
  })
})
