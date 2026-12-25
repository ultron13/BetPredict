// The source record page (iteration 131): one source's graded picks, losses included.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import SourceRecord, { RECORD_SOURCES } from '../../src/pages/SourceRecord.jsx'
import { trackRecordLedger, backtestReport, recentPicks } from '../../scripts/lib/track-record.mjs'
import { SOURCES } from '../../shared/sources.mjs'
import { slate, match, tip } from '../fixtures.mjs'

const settled = (/** @type {number} */ i, /** @type {string} */ grade, tipExtra = {}) => match({
  id: `m${i}`, home: `Home${i}`, away: `Away${i}`, league: `League ${i}`, kickoffUtc: `2026-12-01T${String(10 + (i % 12))}:00:00Z`,
  tips: [tip('sa', 'Match Result', `Home${i} to win`, { firstSeenAt: '2026-12-01T06:00:00Z', ...tipExtra })],
  result: { status: grade, score: '1-0', tip: { source: 'sa', market: 'Match Result' }, tipResults: [grade] },
})
const report = (/** @type {ReturnType<typeof settled>[]} */ matches) => {
  const s = [slate('2026-12-01', [{ key: 'football', name: 'Football', matches }])]
  return { source: 'sa', windowDays: 31, history: { archive: 'ok', archivedDays: 0, windowFrom: '2026-12-01' }, ...backtestReport(trackRecordLedger(s)), recent: recentPicks(s).get('sa') ?? [] }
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
})
