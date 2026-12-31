// B12 UI: the statistics block in an opened match (TEST.md STAT-02, UI half).
import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { MatchStats, unavailableReason } from '../../src/components/MatchStats.jsx'
import { enrichSlate, slateKpis, filterFacets } from '../../src/lib/matches.js'
import { SlateContext } from '../../src/components/predictions.jsx'
import { PredictionBreakdown } from '../../src/components/MatchDetails.jsx'
import { MatchRow } from '../../src/components/MatchRow.jsx'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { slate, match, tip, partial } from '../fixtures.mjs'
import { slateCtx } from './contexts.js'

/** @type {import('../../src/components/MatchStats.jsx').MatchStatsData} */
const STATS = partial({
  provider: 'football-data.org', retrievedAt: '2026-12-05T06:00:00.000Z', competition: { code: 'PL', name: 'Premier League' },
  home: { team: 'Arsenal FC', table: { position: 1, tableSize: 20, played: 14, points: 33, goalsFor: 30, goalsAgainst: 9, goalDifference: 21, group: null }, form: { games: [{ date: '2026-11-29', venue: 'H', opponent: 'Liverpool', goalsFor: 2, goalsAgainst: 1, result: 'W' }, { date: '2026-11-22', venue: 'A', opponent: 'Man City', goalsFor: 1, goalsAgainst: 1, result: 'D' }], won: 1, drawn: 1, lost: 0, goalsFor: 3, goalsAgainst: 2 } },
  away: { team: 'Chelsea FC', table: null, form: null },
  h2h: { matches: [{ date: '2026-10-25', home: 'Arsenal', away: 'Chelsea', score: '1-0' }], homeWins: 1, draws: 0, awayWins: 0 },
})

describe('STAT-02 match statistics in the UI', () => {
  it('without a provider every field says "Not available" and shows no numbers', () => {
    const [m] = enrichSlate(slate('2026-12-05', [{ key: 'football', name: 'Football', matches: [match({ id: 'a' })] }]))
    expect(m.statsStatus).toBe('not_configured')
    render(<MatchStats match={m} />)
    const block = screen.getByRole('region', { name: 'Match statistics: Arsenal v Chelsea' })
    expect(within(block).getAllByText('Not available')).toHaveLength(5)
    expect(within(block).getByText('This site has no source of match statistics yet.')).toBeInTheDocument()
    // No numbers: every value is the words "Not available", and the note has no digits.
    expect([...block.querySelectorAll('dd')].map((d) => d.textContent)).toEqual(Array(5).fill('Not available'))
    expect(block.querySelector('.stats-note').textContent).not.toMatch(/\d/)
  })

  it('explains each reason', () => {
    const [nba] = enrichSlate(slate('2026-12-05', [{ key: 'basketball', name: 'Basketball', matches: [match({ id: 'b' })] }]))
    expect(nba.statsStatus).toBe('not_supported')
    expect(unavailableReason('not_supported')).toBe('Statistics are collected for football only.')
    expect(unavailableReason('disabled')).toMatch(/switched off/)
    expect(unavailableReason('error')).toMatch(/could not be reached/)
    expect(unavailableReason('ok')).toMatch(/does not cover this match/)
  })

  it('shows the table, form and head-to-head, with source and scope; a missing side says so', () => {
    render(<MatchStats match={{ home: 'Arsenal', away: 'Chelsea', stats: STATS, statsStatus: 'ok' }} />)
    const block = screen.getByRole('region', { name: 'Match statistics: Arsenal v Chelsea' })
    const rows = within(block).getAllByRole('row')
    expect(within(rows[1]).getByRole('rowheader')).toHaveTextContent('Arsenal FC')
    expect(rows[1]).toHaveTextContent('1 of 20')
    expect(rows[1]).toHaveTextContent('33 pts / 14')
    expect(rows[1]).toHaveTextContent('30–9 (+21)')
    expect(within(rows[1]).getByLabelText('Last 2, newest first: won, drew')).toBeInTheDocument()
    expect(within(rows[2]).getAllByText('Not available')).toHaveLength(4)
    expect(block).toHaveTextContent('Head-to-head this season: Arsenal 1 · draws 0 · Chelsea 0')
    expect(block).toHaveTextContent(/Premier League matches only\. Source: football-data\.org, retrieved .*Past results do not predict this match\./)
  })

  it('goal trends are counts per team, all games and at this venue (iteration 191)', () => {
    const arsenal = { all: { games: 11, over25: 7, btts: 6, cleanSheets: 4 }, venue: { games: 6, over25: 4, btts: 3, cleanSheets: 2 }, rest: 6 }
    const show = (/** @type {object | null | undefined} */ home, /** @type {object | null | undefined} */ away) => (
      <MatchStats match={{ home: 'Arsenal', away: 'Chelsea', stats: partial({ ...STATS, home: { ...STATS.home, trends: home }, away: { ...STATS.away, trends: away } }) }} />)
    const { rerender } = render(show(arsenal, { ...arsenal, all: { games: 5, over25: 1, btts: 0, cleanSheets: 2 }, venue: { games: 0, over25: 0, btts: 0, cleanSheets: 0 }, rest: 0 }))
    const table = screen.getByRole('table', { name: 'Goals in Premier League games this season' })
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Games with', 'Arsenal FC', 'Chelsea FC'])
    expect(within(table).getAllByRole('row').slice(1).map((r) => [...r.children].map((c) => c.textContent))).toEqual([
      ['Over 2.5 goals', '7 of 11home 4 of 6', '1 of 5'],
      ['Both teams scored', '6 of 11home 3 of 6', '0 of 5'],
      ['Conceded no goal', '4 of 11home 2 of 6', '2 of 5'],
      ['Days since last game', '6', '0'],
    ])
    expect(table.textContent).not.toContain('%')
    expect(screen.getByText(/Fewer than 6 games is a small sample/)).toBeInTheDocument()
    rerender(show(arsenal, null)) // no game yet
    expect(within(screen.getByRole('table', { name: /^Goals in/ })).getAllByText('Not available')).toHaveLength(4)
    expect(screen.queryByText(/small sample/)).toBeNull()
    rerender(show(undefined, undefined)) // a day saved before
    expect(screen.queryByRole('table', { name: /^Goals in/ })).toBeNull()
  })

  it('no meeting yet, and no results at all', () => {
    const { rerender } = render(<MatchStats match={{ home: 'A', away: 'B', stats: { ...STATS, h2h: { matches: [], homeWins: 0, draws: 0, awayWins: 0 } } }} />)
    expect(screen.getByText('No meeting yet this season in this competition.')).toBeInTheDocument()
    rerender(<MatchStats match={{ home: 'A', away: 'B', stats: { ...STATS, h2h: null, home: { ...STATS.home, table: { ...STATS.home.table, group: 'GROUP_A', goalDifference: -3 } } } }} />)
    expect(screen.getByText(/Group A/)).toBeInTheDocument()
    expect(screen.getByText('30–9 (−3)')).toBeInTheDocument()
  })
})

// The fixture gives model tips a modelVersion; the retired placeholder's had none.
const placeholder = (...a) => ({ ...tip('model', ...a), modelVersion: undefined })

describe('retired placeholder picks are never shown or counted as predictions', () => {
  it('the breakdown hides them and says so; counts, badges and filters leave them out', () => {
    // Stored before the placeholder was retired: model tips without a modelVersion.
    const raw = slate('2026-12-05', [{ key: 'football', name: 'Football', matches: [match({ id: 'a', tips: [
      tip('sm', 'Match Result', 'Arsenal to win'),
      placeholder('Total Goals', 'Over 2.5', { prob: 0.6, note: 'Model pick from home advantage and seeded form rating' }),
      placeholder('Both Teams To Score', 'Yes', { prob: 0.55 }),
    ] })] }])
    const [m] = enrichSlate(normalizeSlate(raw))
    expect(m).toMatchObject({ predictionCount: 1, retiredTips: 2, sources: ['sm'] })
    expect(slateKpis([m])).toMatchObject({ predictions: 1, external: 1 })
    expect(filterFacets([m])).toEqual({ markets: ['Match Result'], sources: ['sm'] })
    const ctx = slateCtx({ sources: raw.sources, generatedAt: raw.generatedAt, slateDate: raw.slateDate })
    render(<SlateContext.Provider value={ctx}><PredictionBreakdown match={m} /></SlateContext.Provider>)
    const table = screen.getByRole('table', { name: /All predictions/ })
    expect(within(table).getAllByRole('row')).toHaveLength(2) // header + SportsMole
    expect(within(table).queryByText('Over 2.5')).toBeNull()
    expect(screen.getByText(/2 picks from the retired placeholder model are hidden: they were not real predictions\./)).toBeInTheDocument()
  })

  it('the row offers the real count', () => {
    const raw = slate('2026-12-05', [{ key: 'football', name: 'Football', matches: [match({ id: 'a', tips: [tip('sm', 'Match Result', 'Arsenal to win'), placeholder('Total Goals', 'Over 2.5')] })] }])
    const [m] = enrichSlate(normalizeSlate(raw))
    render(<SlateContext.Provider value={slateCtx({ sources: raw.sources, slateDate: raw.slateDate })}><MatchRow match={m} /></SlateContext.Provider>)
    expect(screen.getByRole('button', { name: /: show 1 prediction$/ })).toBeInTheDocument()
  })

  it('a match with only placeholder picks offers its details, and says it has no prediction', async () => {
    const raw = slate('2026-12-05', [{ key: 'football', name: 'Football', matches: [match({ id: 'a', tips: [placeholder('Total Goals', 'Over 2.5')] })] }])
    const [m] = enrichSlate(normalizeSlate(raw))
    render(<SlateContext.Provider value={slateCtx({ sources: raw.sources, slateDate: raw.slateDate })}><MatchRow match={m} /></SlateContext.Provider>)
    await userEvent.click(screen.getByRole('button', { name: /: show match details$/ }))
    expect(screen.getByText('No source has a prediction for this match.')).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: /All predictions/ })).toBeNull()
    expect(screen.getByRole('button', { name: /: hide details$/ })).toBeInTheDocument()
    expect(screen.getByText(/One pick from the retired placeholder model is hidden: it was not a real prediction\./)).toBeInTheDocument()
  })
})

// Live axe scan 2026-12-14: 45 rows had aria-label on a role-less <span> (ignored by
// screen readers), including "0 sources" on matches still waiting for predictions.
describe('the source list on a match row', () => {
  const row = (sources) => {
    const [m] = enrichSlate(slate('2026-12-05', [{ key: 'football', name: 'Football', matches: [match({ id: 's', tips: sources.map((source) => tip(source, 'Result', 'home')) })] }]))
    return render(<SlateContext.Provider value={slateCtx({ slateDate: '2026-12-05' })}><MatchRow match={m} /></SlateContext.Provider>)
  }
  it('is a labelled group, so its count is announced', () => {
    row(['forebet', 'statarea'])
    expect(screen.getByRole('group', { name: '2 sources' })).toBeInTheDocument()
  })
  it('says "1 source" for one', () => {
    row(['forebet'])
    expect(screen.getByRole('group', { name: '1 source' })).toBeInTheDocument()
  })
  it('P-4: experts first, then the model and the market under their own word', () => {
    row(['model', 'sm', 'oddsapi', 'sk'])
    const group = screen.getByRole('group', { name: '4 sources' })
    expect([...group.children].map((e) => e.className)).toEqual(['src-badge src-badge--expert', 'src-badge src-badge--expert', 'src-own', 'src-own'])
    expect([...group.querySelectorAll('.src-own')].map((e) => e.firstChild?.textContent)).toEqual(['Model', 'Market'])
  })
  it('P-5: a kick-off without a time zone is marked in the list; one with a zone is not', () => {
    const render1 = (over) => {
      const [m] = enrichSlate(slate('2026-12-05', [{ key: 'football', name: 'Football', matches: [match({ id: 's', ...over })] }]))
      return render(<SlateContext.Provider value={slateCtx({ slateDate: '2026-12-05' })}><MatchRow match={m} /></SlateContext.Provider>)
    }
    const { unmount } = render1({ kickoff: '18:00', kickoffUtc: null })
    expect(screen.getByText('source time')).toHaveAttribute('title', 'As the source lists it. It does not state a time zone.')
    unmount()
    const second = render1({ kickoff: '18:00', kickoffUtc: '2026-12-05T18:00:00.000Z' })
    expect(screen.queryByText('source time')).toBeNull()
    second.unmount()
    render1({ kickoff: 'TBD', kickoffUtc: null })
    expect(screen.queryByText('source time')).toBeNull()
  })
  it('is left out when there are no sources yet', () => {
    const { container } = row([])
    expect(container.querySelector('.src-list')).toBeNull()
    expect(container.querySelector('[aria-label="0 sources"]')).toBeNull()
  })
})

// Live axe scan 2026-12-14 (landmark-unique): with several matches open, every
// statistics region was called "Match statistics".
describe('statistics regions in open matches', () => {
  it('are named after their match, so each landmark is distinct', () => {
    const [a, b] = enrichSlate(slate('2026-12-05', [{ key: 'football', name: 'Football', matches: [match({ id: 'a' }), match({ id: 'b', home: 'Leeds', away: 'Everton' })] }]))
    render(<><MatchStats match={a} /><MatchStats match={b} /></>)
    expect(screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(['Match statistics: Arsenal v Chelsea', 'Match statistics: Leeds v Everton'])
  })
})
