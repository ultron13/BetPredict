// B9: cards in the assistant chat (TEST.md UI-AI-03, UI-AI-04).
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { useLayoutEffect } from 'react'
import { render, screen, within, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import AssistantPanel, { SlipCard, FixtureCards } from '../../src/components/AssistantPanel.jsx'
import { MatchList } from '../../src/components/MatchRow.jsx'
import { SlateContext } from '../../src/components/predictions.jsx'
import { SlipContext, useSlipState } from '../../src/hooks/useSlip.js'
import { mentionedFixtures } from '../../src/lib/assistant.js'
import { findSelection } from '../../shared/selections.mjs'
import { enrichSlate } from '../../src/lib/matches.js'
import { slate, match, tip } from '../fixtures.mjs'
import { slateCtx } from './contexts.js'
import { partial } from '../fixtures.mjs'

const D = '2026-12-04'
function testSlate() {
  return slate(D, [{ key: 'football', name: 'Football', matches: [
    match({ id: 'ars-che', home: 'Arsenal', away: 'Chelsea', tips: [tip('model', 'Match Result', 'Arsenal to win', { prob: 0.6, odds: 1.6, oddsKind: 'model-fair' }), tip('model', 'Total Goals', 'Over 2.5', { prob: 0.7, odds: 1.4, oddsKind: 'model-fair' })] }),
    match({ id: 'atl-rma', home: 'Atlético Madrid', away: 'Real Madrid', kickoff: '20:00', tips: [tip('model', 'Match Result', 'Real Madrid to win', { prob: 0.5, odds: 2, oddsKind: 'model-fair' })] }),
  ] }])
}
const sel = (s, m, market, pick) => findSelection(s, `${D}|football|${m}|${market}|${pick}`)
const json = (body, status = 200) => ({ ok: status < 400, status, headers: { get: (/** @type {string} */ h) => (/type/i.test(h) ? 'application/json' : null) }, json: async () => body })

let api
function Providers({ s, children }) {
  const value = useSlipState()
  useLayoutEffect(() => { api = value })
  return (
    <SlateContext.Provider value={slateCtx({ sources: s.sources, generatedAt: s.generatedAt, slateDate: s.slateDate })}>
      <SlipContext.Provider value={value}>{children}</SlipContext.Provider>
    </SlateContext.Provider>
  )
}

beforeEach(() => { window.localStorage.clear() })
afterEach(() => vi.unstubAllGlobals())

describe('mentionedFixtures', () => {
  const ms = [{ id: 'a', home: 'Leeds United', away: 'Chelsea' }, { id: 'b', home: 'Atlético Madrid', away: 'Real Madrid' }, { id: 'c', home: 'Inter', away: 'AC Milan' }, { id: 'd', home: 'PSG', away: 'Lyon' }]
  it('needs both teams as whole words, ignores accents and case, keeps reply order and caps', () => {
    expect(mentionedFixtures('Atletico madrid host REAL MADRID; earlier, Leeds United v Chelsea.', ms).map((m) => m.id)).toEqual(['b', 'a'])
    expect(mentionedFixtures('Chelsea are strong this season.', ms)).toEqual([]) // one team is not a fixture
    expect(mentionedFixtures('Internazionale v AC Milan', ms)).toEqual([]) // "Inter" inside a longer word
    expect(mentionedFixtures('PSG v Lyon', ms).map((m) => m.id)).toEqual(['d']) // three letters is enough
    expect(mentionedFixtures('AC v Lyon', [{ id: 'e', home: 'AC', away: 'Lyon' }])).toEqual([]) // shorter names never match
    expect(mentionedFixtures('Inter v AC Milan, Leeds United v Chelsea, Atlético Madrid v Real Madrid', ms, 2).map((m) => m.id)).toEqual(['c', 'a'])
    expect(mentionedFixtures('', ms)).toEqual([])
    expect(mentionedFixtures('x', null)).toEqual([])
  })
})

describe('UI-AI-03 accumulator card', () => {
  it('shows the independence note and 18+; copies this version; saves only while the builder holds it', async () => {
    const s = testSlate()
    const legs = [sel(s, 'ars-che', 'Match Result', 'Arsenal to win'), sel(s, 'ars-che', 'Total Goals', 'Over 2.5')]
    const slip = { legs, stake: 10, currency: 'R' }
    const writeText = vi.fn(async (/** @type {string} */ _text) => {})
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    const onSave = vi.fn(() => 'id1')
    const { rerender } = render(<SlipCard slip={slip} current={{ ...slip }} onSave={onSave} />)
    const card = screen.getByRole('region', { name: 'Accumulator from the assistant' })
    expect(card).toHaveTextContent('as if the selections were independent')
    expect(card).toHaveTextContent('18+')
    expect(card).toHaveTextContent('share a match') // both legs are Arsenal v Chelsea
    await userEvent.click(within(card).getByRole('button', { name: 'Copy' }))
    expect(writeText.mock.calls[0][0]).toMatch(/^BetPredict accumulator — 2 selections/)
    expect(writeText.mock.calls[0][0]).toContain('Arsenal v Chelsea: Match Result — Arsenal to win')
    expect(screen.getByRole('status')).toHaveTextContent('Copied the selections.')
    await userEvent.click(within(card).getByRole('button', { name: 'Save' }))
    expect(onSave).toHaveBeenCalled()
    expect(screen.getByRole('status')).toHaveTextContent('Saved to your accumulators.')

    // The builder changed since: Save would store something else, so it is not offered.
    rerender(<SlipCard slip={slip} current={{ ...slip, legs: [legs[0]] }} onSave={onSave} />)
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    rerender(<SlipCard slip={slip} current={null} onSave={onSave} />)
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()

    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined })
    await userEvent.click(screen.getByRole('button', { name: 'Copy' }))
    expect(screen.getByRole('status')).toHaveTextContent('Copying is not available in this browser.')
    onSave.mockReturnValueOnce(null)
    rerender(<SlipCard slip={slip} current={slip} onSave={onSave} />)
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByRole('status')).toHaveTextContent('Nothing to save.')
  })

  it('in the panel, Save stores the accumulator the assistant built', async () => {
    const s = testSlate()
    const built = [sel(s, 'ars-che', 'Match Result', 'Arsenal to win'), sel(s, 'atl-rma', 'Match Result', 'Real Madrid to win')]
    vi.stubGlobal('fetch', vi.fn(async () => json({ reply: 'Built a double.', slip: { legs: built, stake: 10, currency: 'R' }, actions: [{ tool: 'build_accumulator', ok: true }] })))
    render(<Providers s={s}><AssistantPanel open onClose={vi.fn()} date={D} /></Providers>)
    await userEvent.type(screen.getByLabelText('Ask the assistant'), 'Build a double{Enter}')
    await screen.findByText('Built a double.')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.saved).toHaveLength(1))
    expect(api.saved[0].legs.map((l) => l.matchId)).toEqual(['ars-che', 'atl-rma'])
  })
})

describe('UI-AI-04 fixture cards', () => {
  it('a reply naming a fixture gets a card that opens it in predictions; a slip reply does not', async () => {
    const s = testSlate()
    const matches = enrichSlate(s, { todayISO: D, now: new Date(`${D}T08:00:00Z`) })
    const fetchFn = vi.fn()
      .mockResolvedValueOnce(json({ reply: 'Arsenal v Chelsea: the model favours Arsenal [BetPredict Model].' }))
      .mockResolvedValueOnce(json({ reply: 'Built: Arsenal v Chelsea, Arsenal to win.', slip: { legs: [sel(s, 'ars-che', 'Match Result', 'Arsenal to win')], stake: null, currency: 'R' } }))
    vi.stubGlobal('fetch', fetchFn)
    const onOpenMatch = vi.fn()
    render(<Providers s={s}><AssistantPanel open onClose={vi.fn()} date={D} matches={matches} onOpenMatch={onOpenMatch} /></Providers>)
    await userEvent.type(screen.getByLabelText('Ask the assistant'), 'Arsenal?{Enter}')
    const cards = await screen.findByRole('list', { name: 'Fixtures in this answer' })
    expect(within(cards).getAllByRole('listitem')).toHaveLength(1)
    expect(cards).toHaveTextContent('Arsenal v Chelsea')
    expect(cards).toHaveTextContent('Top pick:')
    await userEvent.click(within(cards).getByRole('button', { name: 'Show Arsenal v Chelsea in predictions' }))
    expect(onOpenMatch).toHaveBeenCalledWith(expect.objectContaining({ id: 'ars-che', sportKey: 'football' }))

    await userEvent.type(screen.getByLabelText('Ask the assistant'), 'Build it{Enter}')
    await screen.findByText(/Built: Arsenal v Chelsea/)
    expect(screen.getAllByRole('list', { name: 'Fixtures in this answer' })).toHaveLength(1) // the slip card lists it instead
  })

  it('without a handler the card has no button; with no fixtures nothing renders', () => {
    const { container, rerender } = render(<FixtureCards matches={[partial({ id: 'x', sportKey: 'f', home: 'A', away: 'B', kickoff: '15:00' })]} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(container).toHaveTextContent('No prediction')
    rerender(<FixtureCards matches={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('the linked row opens and scrolls into view, also when it was already on screen', () => {
    const s = testSlate()
    const matches = enrichSlate(s, { todayISO: D, now: new Date(`${D}T08:00:00Z`) })
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    const wrap = (ui) => <SlateContext.Provider value={slateCtx({ sources: s.sources })}>{ui}</SlateContext.Provider>
    const { rerender } = render(wrap(<MatchList matches={matches} />))
    expect(screen.queryByRole('button', { name: /: hide details$/ })).toBeNull()
    rerender(wrap(<MatchList matches={matches} target="atl-rma" />))
    const row = screen.getByRole('article', { name: 'Atlético Madrid vs Real Madrid' })
    expect(row).toHaveAttribute('aria-current', 'true')
    expect(within(row).getByRole('button', { name: /: hide details$/ })).toBeInTheDocument()
    expect(scroll).toHaveBeenCalledTimes(1)
    expect(within(screen.getByRole('article', { name: 'Arsenal vs Chelsea' })).queryByRole('button', { name: /: hide details$/ })).toBeNull()
    delete Element.prototype.scrollIntoView
  })
})
