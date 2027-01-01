// The source record page (iteration 131): one source's graded picks, losses included.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { cleanup, render, screen, within, fireEvent } from '@testing-library/react'
import SourceRecord, { RECORD_SOURCES } from '../../src/pages/SourceRecord.jsx'
import { trackRecordLedger, sourceReport, recentPicks } from '../../scripts/lib/track-record.mjs'
import { SOURCES } from '../../shared/sources.mjs'
import { slate, match, tip } from '../fixtures.mjs'

const settled = (/** @type {number} */ i, /** @type {string} */ grade, tipExtra = {}) => match({
  id: `m${i}`, home: `Home${i}`, away: `Away${i}`, league: `League ${i}`, kickoffUtc: `2026-12-01T${String(10 + (i % 12))}:00:00Z`,
  tips: [tip('sa', 'Match Result', `Home${i} to win`, { firstSeenAt: '2026-12-01T06:00:00Z', ...tipExtra })],
  result: { status: grade, score: '1-0', tip: { source: 'sa', market: 'Match Result' }, tipResults: [grade] },
})
const report = (/** @type {ReturnType<typeof settled>[]} */ matches) => {
  const s = [slate('2026-12-01', [{ key: 'football', name: 'Football', matches }])]
  return { source: 'sa', windowDays: 31, history: { archive: 'ok', archivedDays: 0, windowFrom: '2026-12-01' }, ...sourceReport(trackRecordLedger(s), 'sa'), recent: recentPicks(s).get('sa') ?? [] }
}
const serve = (/** @type {unknown} */ body, status = 200) => {
  const fn = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
  vi.stubGlobal('fetch', fn)
  return fn
}
const show = (query = 'source=sa', go = vi.fn()) => { render(<SourceRecord params={new URLSearchParams(query)} go={go} />); return go }
const figure = (/** @type {string} */ label) => screen.getByText(label, { selector: 'dt' }).parentElement

afterEach(() => { vi.unstubAllGlobals() })

describe('SourceRecord', () => {
  it('lists every source the API knows', () => {
    expect(RECORD_SOURCES.map((s) => s.id).sort()).toEqual([...SOURCES.flatMap((s) => s.tipSources), 'model'].sort())
  })

  it('shows the longest losing run and the one now (iteration 193)', async () => {
    const body = report([settled(0, 'lost'), settled(1, 'lost'), settled(2, 'won'), settled(3, 'lost')]) // one an hour
    serve(body)
    show()
    await screen.findByRole('table', { name: 'Latest graded picks' })
    expect(figure('Longest losing run')).toHaveTextContent('Longest losing run2Wrong in a row now: 1')
    expect(screen.getByText(/one never means a win is due/)).toBeInTheDocument()
  })

  it('leaves the losing run out of an answer cached before, and says when the latest pick was right', async () => {
    const { runs, ...old } = report([settled(1, 'lost'), settled(2, 'won')])
    serve(old)
    show()
    await screen.findByRole('table', { name: 'Latest graded picks' })
    expect(screen.queryByText('Longest losing run')).toBeNull()
    cleanup()
    serve({ ...old, runs })
    show()
    await screen.findByText('Its latest settled pick was right')
  })

  it('shows the hit rate, the wrong picks and when each was first seen, and opens the match', async () => {
    const fn = serve(report([settled(1, 'won'), settled(2, 'lost')]))
    const go = show()
    const table = await screen.findByRole('table', { name: 'Latest graded picks' })
    expect(fn).toHaveBeenCalledWith('/api/source-record?source=sa', expect.anything())
    expect(screen.getByRole('heading', { name: 'Statarea' })).toBeInTheDocument()
    expect(figure('Won · lost · void')).toHaveTextContent('1 · 1 · 0')
    expect(within(table).getByText('Lost')).toBeInTheDocument()
    expect(within(table).getAllByText(/^First seen/)).toHaveLength(2)
    expect(within(table).queryByText(/after kick-off/)).toBeNull()
    expect(screen.getByText('Too early to judge.')).toBeInTheDocument()
    expect(within(screen.getByRole('table', { name: 'By market' })).queryByText('Profit')).toBeNull()
    expect(screen.getByText(/None of its picks came with a price/)).toBeInTheDocument()
    const link = within(table).getByRole('link', { name: 'Home2 v Away2' })
    expect(link).toHaveAttribute('href', '/predictions?date=2026-12-01&sport=football&match=m2')
    fireEvent.click(link)
    expect(go).toHaveBeenCalledWith('/predictions', { date: '2026-12-01', sport: 'football', match: 'm2' })
  })

  it('shows yield and running profit with real prices, no small-sample note at 30 picks, and the ten largest leagues', async () => {
    serve(report(Array.from({ length: 30 }, (_, i) => settled(i, i % 2 ? 'won' : 'lost', { odds: 2.2, oddsKind: 'quoted' }))))
    show()
    await screen.findByRole('table', { name: 'Latest graded picks' })
    expect(figure('Yield')).toHaveTextContent('+10.0%')
    expect(screen.queryByText('Too early to judge.')).toBeNull()
    expect(screen.getAllByText('2.20')).toHaveLength(20)
    expect(within(screen.getByRole('table', { name: 'By market' })).getByText('Profit')).toBeInTheDocument()
    const leagues = screen.getByRole('table', { name: 'By league: the 10 with the most picks, of 30' })
    expect(within(leagues).getAllByRole('row')).toHaveLength(11)
  })

  it('says so when the source has no graded picks', async () => {
    serve({ ...report([]), source: 'sa' })
    show()
    expect(await screen.findByText('No graded picks from Statarea yet')).toBeInTheDocument()
  })

  it('does not speak of "the last 0" when only archived days have picks (iteration 140)', async () => {
    serve({ ...report([settled(1, 'won')]), recent: [] })
    show()
    expect(await screen.findByText(/None of the days we still keep in full/)).toBeInTheDocument()
    expect(screen.queryByText(/The last 0/)).toBeNull()
  })

  it('asks for a source without one, and names an unknown one, without calling the API', () => {
    const fn = serve({})
    const go = show('source=nope')
    expect(screen.getByRole('status')).toHaveTextContent('We don\'t know a source called “nope”.')
    expect(fn).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Source'), { target: { value: 'sk' } })
    expect(go).toHaveBeenCalledWith('/source-record', { source: 'sk' })
  })

  it('offers to try again when the API fails', async () => {
    serve({ error: 'internal' }, 500)
    show()
    const retry = await screen.findByRole('button', { name: /try again|retry/i })
    serve(report([settled(1, 'won')]))
    fireEvent.click(retry)
    expect(await screen.findByRole('table', { name: 'Latest graded picks' })).toBeInTheDocument()
  })

  describe('Do its percentages come true? (iteration 147)', () => {
    const many = (/** @type {number} */ won, /** @type {number} */ n, statedChance = 0.6) => report(Array.from({ length: n }, (_, i) => settled(i, i < won ? 'won' : 'lost', { statedChance })))
    const panel = async () => screen.findByRole('region', { name: 'Do its percentages come true?' })

    it('says when there is nothing to check, and why', async () => {
      serve(report([settled(1, 'won')]))
      show()
      expect(await panel()).toHaveTextContent('none of those picks has a result yet')
    })

    it('says when the source gives no percentages', async () => {
      const r = report([settled(1, 'won')])
      serve({ ...r, chances: { ...r.chances, statesChance: false } })
      show()
      expect(await panel()).toHaveTextContent('Statarea gives picks without saying how likely they are')
    })

    it('does not judge a few picks', async () => {
      serve(many(1, 4))
      show()
      const p = await panel()
      expect(p).toHaveTextContent('a 60% chance, and 1 of 4 won')
      expect(p).toHaveTextContent('Too early to judge')
      expect(within(p).getByRole('row', { name: /60–69%/ })).toHaveTextContent('small')
    })

    it.each([[10, 'less often than it says'], [36, 'luck could explain the difference'], [58, 'more often than it says']])('%i of 60 won at a stated 60%%: %s', async (won, words) => {
      serve(many(won, 60))
      show()
      expect(await panel()).toHaveTextContent(words)
    })

    it('leaves the panel out of an answer without the figures', async () => {
      const { chances: _, ...old } = report([settled(1, 'won')])
      serve(old)
      show()
      await screen.findByRole('table', { name: 'Latest graded picks' })
      expect(screen.queryByText('Do its percentages come true?')).toBeNull()
    })
  })
})
