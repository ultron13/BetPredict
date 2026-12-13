// Live 2026-12-13: Statarea's 12 Dec page marked five matches postponed ("post", score "-:-"),
// among them FC Gutersloh v FC Koln II and Stranraer v Forfar Athletic. Nothing read the mark,
// so their tips read as awaiting a result for good.
import { describe, it, expect, vi } from 'vitest'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseStatareaPostponed, markPostponed, statareaPages } from '../../scripts/lib/statarea-results.mjs'
import { run } from '../../scripts/settle.mjs'
import { describeMatch } from '../../server/assistant.mjs'
import { tip, match, slate, clone } from '../fixtures.mjs'

const row = (home, away, result) => `<div class='cmatch'><div class='time'>15:00</div><div class='expand'>&nbsp</div><div class='tip'><div class='value cancel'><div class='type1'>1</div></div></div><div class='result'>${result}</div><div class='teams'><a href='https://www.statarea.com/compare/teams/x/y'>${home}</a> - <a href='https://www.statarea.com/compare/teams/x/y'>${away}</a></div><div class='clearfix'></div></div>`
const POST = "<div class='cancel'>post</div><div class='goals'>-:-</div>"
const SCORE = "<a href='#' class='goals'>2:1</a>"
const PAGE = [
  "<div class='competition'><div class='header'><div class='name'>GERMANY - REGIONALLIGA WEST</div></div>",
  row('FC Gutersloh', 'FC Koln II', POST),
  row('SC Wiedenbruck 2000', 'Westfalia Rhynern', SCORE),
  "<div class='competition'><div class='header'><div class='name'>ENGLAND - FA TROPHY</div></div>",
  row('Hornchurch', 'Maidstone', POST),
].join('')
const saTip = (pick) => ({ ...tip('sa', 'Match Result', pick), sourceUrl: 'https://www.statarea.com/predictions/date/2026-12-12' })
const sa = (id, home, away, extra = {}) => match({ id, home, away, kickoffUtc: null, tips: [saTip(`${home} to win`)], ...extra })

describe('postponed matches from Statarea date pages', () => {
  it('reads the postponed rows of every competition, and only those', () => {
    expect(parseStatareaPostponed(PAGE)).toEqual([
      { home: 'FC Gutersloh', away: 'FC Koln II', competition: 'GERMANY - REGIONALLIGA WEST' },
      { home: 'Hornchurch', away: 'Maidstone', competition: 'ENGLAND - FA TROPHY' },
    ])
    expect(parseStatareaPostponed('junk')).toEqual([])
  })

  it('marks the unsettled matches of the same day and grades nothing', () => {
    const s = slate('2026-12-12', [{ key: 'football', matches: [
      sa('gut', 'FC Gütersloh', 'FC Köln II'),
      sa('done', 'Hornchurch', 'Maidstone', { result: { status: 'won', score: '1-0' } }),
      sa('rev', 'FC Koln II', 'FC Gutersloh'), // the reverse fixture is another match
    ] }])
    const posted = [
      { home: 'FC Gutersloh', away: 'FC Koln II', competition: 'GERMANY - REGIONALLIGA WEST', date: '2026-12-12' },
      { home: 'Hornchurch', away: 'Maidstone', competition: 'ENGLAND - FA TROPHY', date: '2026-12-12' },
    ]
    expect(markPostponed(s, posted, '2026-12-13T09:00:00.000Z')).toBe(1)
    const [gut, done, rev] = s.sports[0].matches
    expect(gut.postponed).toEqual({ source: 'Statarea', competition: 'GERMANY - REGIONALLIGA WEST', checkedAt: '2026-12-13T09:00:00.000Z' })
    expect(gut.result).toBeUndefined()
    expect(done.postponed).toBeUndefined()
    expect(rev.postponed).toBeUndefined()
    expect(markPostponed(s, posted)).toBe(0) // already marked
    expect(markPostponed(slate('2026-12-11', [{ key: 'football', matches: [sa('g', 'FC Gutersloh', 'FC Koln II')] }]), posted)).toBe(0) // another day
  })

  it('reads one page for both the scores and the postponements', async () => {
    const fetchHtml = vi.fn(async () => PAGE)
    const s = slate('2026-12-12', [{ key: 'football', matches: [sa('gut', 'FC Gutersloh', 'FC Koln II')] }])
    const out = await statareaPages([s], { fetchHtml, now: new Date('2026-12-13T09:00:00Z') })
    expect(fetchHtml).toHaveBeenCalledTimes(1)
    expect(out.finals).toEqual([{ home: 'SC Wiedenbruck 2000', away: 'Westfalia Rhynern', hg: 2, ag: 1, competition: 'GERMANY - REGIONALLIGA WEST', date: '2026-12-12' }])
    expect(out.postponed.map((p) => p.home)).toEqual(['FC Gutersloh', 'Hornchurch'])
  })

  it('the settle run marks and saves them, and still settles the played match', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'bp-post-'))
    const slates = { '2026-12-12': slate('2026-12-12', [{ key: 'football', matches: [
      sa('gut', 'FC Gutersloh', 'FC Koln II', { league: 'GERMANY - REGIONALLIGA WEST' }),
      sa('wie', 'SC Wiedenbruck 2000', 'Westfalia Rhynern', { league: 'GERMANY - REGIONALLIGA WEST' }),
    ] }]) }
    const store = {
      getClient: async () => {}, closeStore: async () => {},
      listDates: async () => ['2026-12-12'],
      getSlate: async (d) => clone(slates[d]),
      saveSlate: async (d, s) => { slates[d] = s },
    }
    const collect = async () => ({ results: new Map(), list: [], fixtures: [], report: { oddsapi: 0, overrides: 0, footballdata: 0, thesportsdb: 0, errors: [], fdChecked: true, fdTo: '2026-12-14' } })
    const fetchHtml = vi.fn(async (u) => (u.includes('statarea.com/predictions/date/2026-12-12') ? PAGE : ''))
    const log = { log: vi.fn(), warn: () => {} }
    const out = await run({ dataDir, store, collect, fetchHtml, env: { STATAREA_RESULTS: '1' }, now: () => new Date('2026-12-13T09:00:00Z'), log })
    expect(out.settled).toBe(1)
    const [gut, wie] = slates['2026-12-12'].sports[0].matches
    expect(gut.postponed).toMatchObject({ source: 'Statarea' })
    expect(gut.result).toBeFalsy()
    expect(wie.result).toMatchObject({ score: '2-1', status: 'won' })
    expect(wie.postponed).toBeUndefined()
    expect(log.log).toHaveBeenCalledWith(expect.stringContaining('1 match(es) postponed per Statarea'))
  })

  it('the assistant says the match was postponed', () => {
    const text = describeMatch(sa('gut', 'FC Gutersloh', 'FC Koln II', { postponed: { source: 'Statarea' } }), {})
    expect(text).toContain('Postponed (per Statarea); its tips are not graded')
  })
})
