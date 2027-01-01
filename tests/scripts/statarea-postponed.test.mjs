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
import { tip, match, slate, clone, partial } from '../fixtures.mjs'
import { scrapeStatarea, STATAREA_URL } from '../../scripts/lib/providers.mjs'
import { buildAccumulators } from '../../shared/accumulators.mjs'
import { stubNetwork } from './net.mjs'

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
      saveLedgerDay: async () => {},
    }
    const collect = async () => ({ results: new Map(), list: [], fixtures: [], olFixtures: [], report: { oddsapi: 0, overrides: 0, footballdata: 0, thesportsdb: 0, errors: [], fdChecked: true, fdTo: '2026-12-14' } })
    const fetchHtml = vi.fn(async (u) => (u.includes('statarea.com/predictions/date/2026-12-12') ? PAGE : ''))
    const log = { log: vi.fn(), warn: () => {} }
    const out = await run({ dataDir, store: partial(store), collect: partial(collect), fetchHtml, env: { STATAREA_RESULTS: '1' }, now: () => new Date('2026-12-13T09:00:00Z'), log: partial(log) })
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

describe('abandoned matches from Statarea date pages (live 2026-12-15: Chaves v FC Porto B, 14 Dec)', () => {
  const ABD = "<div class='cancel'>abd</div><div class='goals'>-:-</div>"
  const page = "<div class='competition'><div class='header'><div class='name'>PORTUGAL - LIGA 2</div></div>" + row('Chaves', 'FC Porto B', ABD)

  it('reads the abd mark as abandoned, apart from postponed', () => {
    expect(parseStatareaPostponed(page)).toEqual([{ home: 'Chaves', away: 'FC Porto B', competition: 'PORTUGAL - LIGA 2', abandoned: true }])
    expect(parseStatareaPostponed(page, { withTime: true })[0]).toMatchObject({ abandoned: true, time: '15:00' })
    expect(parseStatareaPostponed(PAGE).some((r) => r.abandoned)).toBe(false)
  })

  it('marks the match abandoned and grades nothing; the assistant says so', () => {
    const s = slate('2026-12-14', [{ key: 'football', matches: [sa('cha', 'Chaves', 'FC Porto B')] }])
    const found = parseStatareaPostponed(page).map((r) => ({ ...r, date: '2026-12-14' }))
    expect(markPostponed(s, found, '2026-12-15T06:39:00.000Z')).toBe(1)
    const m = s.sports[0].matches[0]
    expect(m.postponed).toEqual({ source: 'Statarea', competition: 'PORTUGAL - LIGA 2', abandoned: true, checkedAt: '2026-12-15T06:39:00.000Z' })
    expect(m.result).toBeUndefined()
    expect(describeMatch(m, {})).toContain('Abandoned (per Statarea); its tips are not graded')
  })
})

describe('a postponed or abandoned match played on another day is not graded (iteration 200, release audit F2)', async () => {
  const { settleSlate, settleFixtureTwins, spreadPostponed } = await import('../../scripts/lib/settlement.mjs')
  const { createResultsMap, MANUAL } = await import('../../scripts/lib/results.mjs')
  const NOW = '2026-12-14T09:00:00Z'
  /** @returns {[Map<string, import('../../scripts/lib/results.mjs').ResultScore>, import('../../scripts/lib/results.mjs').ResultRow[]]} */
  const scored = (date, source = 'football-data.org') => {
    const { map, list, put } = createResultsMap()
    put('Hornchurch', 'Maidstone', 2, 0, date, source, source === MANUAL ? undefined : 'football')
    return [map, list]
  }
  const game = (over = {}) => match({ id: 'h', home: 'Hornchurch', away: 'Maidstone', kickoffUtc: '2026-12-12T15:00:00.000Z', tips: [tip('sa', 'Match Result', 'Hornchurch to win')], ...over })
  const day = (date, ...matches) => slate(date, [{ key: 'football', matches }])

  it.each([[{ source: 'Statarea' }], [{ source: 'Statarea', abandoned: true }], [{ source: 'SoccerVital', rescheduledTo: '2026-12-13' }]])('marked %o', (postponed) => {
    const s = day('2026-12-12', game({ postponed }))
    const [map, list] = scored('2026-12-13')
    expect([settleSlate(s, map, NOW, list).settled, s.sports[0].matches[0].result]).toEqual([0, undefined])
    const open = day('2026-12-12', game()) // the same score does settle a match without the mark
    expect(settleSlate(open, map, NOW, list).settled).toBe(1)
  })

  it('a score the owner sets by hand still counts', () => {
    const s = day('2026-12-12', game({ postponed: { source: 'Statarea' } }))
    const [map, list] = scored(null, MANUAL)
    expect(settleSlate(s, map, NOW, list).settled).toBe(1)
  })

  it('its listing on the new day is graded there and lends the old one nothing; a copy of the old day is marked too', () => {
    const s11 = day('2026-12-11', game()), s12 = day('2026-12-12', game({ postponed: { source: 'Statarea' } })), s13 = day('2026-12-13', game({ kickoffUtc: '2026-12-13T15:00:00.000Z' }))
    expect([...spreadPostponed([s11, s12, s13])]).toEqual([s11])
    const [map, list] = scored('2026-12-13')
    for (const s of [s11, s12, s13]) settleSlate(s, map, NOW, list)
    settleFixtureTwins([s11, s12, s13], NOW)
    expect([s11, s12, s13].map((s) => s.sports[0].matches[0].result?.score)).toEqual([undefined, undefined, '2-0'])
  })

  it('the run that first reads the mark does not grade it from the next day\'s score', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'bp-post2-'))
    const slates = { '2026-12-12': day('2026-12-12', game()) }
    const store = { getClient: async () => {}, closeStore: async () => {}, listDates: async () => ['2026-12-12'], getSlate: async (d) => clone(slates[d]), saveSlate: async (d, s) => { slates[d] = s }, saveLedgerDay: async () => {} }
    const [results, list] = scored('2026-12-13')
    const collect = async () => ({ results, list, fixtures: [], olFixtures: [], report: { oddsapi: 0, overrides: 0, footballdata: 1, thesportsdb: 0, errors: [], fdChecked: true, fdTo: '2026-12-14' } })
    await run({ dataDir, store: partial(store), collect: partial(collect), fetchHtml: async (u) => (u.includes('statarea.com/predictions/date/2026-12-12') ? PAGE : ''), env: { STATAREA_RESULTS: '1' }, now: () => new Date(NOW), log: partial({ log: () => {}, warn: () => {} }) })
    expect(slates['2026-12-12'].sports[0].matches[0]).toMatchObject({ postponed: { source: 'Statarea' } })
    expect(slates['2026-12-12'].sports[0].matches[0].result).toBeUndefined()
  })
})

describe('postponed matches on the day itself (live 2026-12-13: two Regionalliga games)', () => {
  it('the hourly Statarea read returns the page\'s postponed matches, dated', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubNetwork([[STATAREA_URL, PAGE]])
    const out = await scrapeStatarea('2026-12-13')
    expect(out.postponed).toEqual([
      { home: 'FC Gutersloh', away: 'FC Koln II', competition: 'GERMANY - REGIONALLIGA WEST', date: '2026-12-13' },
      { home: 'Hornchurch', away: 'Maidstone', competition: 'ENGLAND - FA TROPHY', date: '2026-12-13' },
    ])
    stubNetwork([[STATAREA_URL, { status: 503, body: '' }]])
    expect((await scrapeStatarea('2026-12-13')).postponed).toEqual([])
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  }, 15000)

  it('a postponed match never becomes a ticket leg', () => {
    const ms = Array.from({ length: 7 }, (_, i) => match({
      id: `m${i}`, home: `Home${i}`, away: `Away${i}`, probs: { home: 0.6, draw: 0.2, away: 0.2 },
      tips: [tip('model', 'Match Result', `Home${i} to win`, { prob: 0.6 }), tip('model', 'Total Goals', 'Over 2.5', { prob: 0.6 })],
    }))
    const s = () => slate('2026-12-13', [{ key: 'football', name: 'Football', matches: ms }])
    expect(buildAccumulators(s(), { sizes: [6], tickets: 1 })[0].legs.some((l) => l.matchId === 'm0')).toBe(true)
    ms[0].postponed = { source: 'Statarea' }
    const [six] = buildAccumulators(s(), { sizes: [6], tickets: 1 })
    expect(six.status).toBe('built')
    expect(six.legs.some((l) => l.matchId === 'm0')).toBe(false)
    expect(buildAccumulators(s(), { sizes: [8], tickets: 1 })[0]).toMatchObject({ status: 'insufficient', qualifying: 6 })
  })
})

describe('a match SoccerVital has moved to a later date (live 2026-12-13: Piast Gliwice v Zaglebie Lubin)', async () => {
  const { parseSoccerVitalDate, soccerVitalFinals } = await import('../../scripts/lib/soccervital-results.mjs')
  const page = (date, result = '<div class="resultitle"></div> <div class="timeresult">18:00</div>') =>
    `<html><head><title>Piast Gliwice vs Zaglebie Lubin Prediction, Tip and Match Preview - ${date} - Poland Ekstraklasa</title></head><body><td id="loadresult" class="score"> ${result} </td></body></html>`
  const svTip = (url) => ({ ...tip('sv', 'Match Result', 'Piast Gliwice to win'), sourceUrl: url })
  const sv = (id, kickoffUtc) => match({ id, home: `Home ${id}`, away: `Away ${id}`, kickoffUtc, tips: [svTip(`https://www.soccervital.com/${id}-soccer-prediction-x.html`)] })

  it('reads the date the page title states', () => {
    expect(parseSoccerVitalDate(page('Monday 14th December 2026'))).toBe('2026-12-14')
    expect(parseSoccerVitalDate(page('Saturday 1st August 2026'))).toBe('2026-08-01')
    expect(parseSoccerVitalDate(page('Monday 31st February 2026'))).toBeNull()
    expect(parseSoccerVitalDate('<title>no date</title>')).toBeNull()
  })

  it('marks a match whose page now names a later date, keeps reading it, and settles a played one', async () => {
    const s = slate('2026-12-12', [{ key: 'football', matches: [
      sv('moved', '2026-12-12T17:00:00.000Z'),
      sv('same', '2026-12-12T15:00:00.000Z'),
      sv('late', '2026-12-12T23:30:00.000Z'), // a next-day title near midnight is not a move
      sv('played', '2026-12-12T13:00:00.000Z'),
    ] }])
    const pages = {
      moved: page('Monday 14th December 2026'),
      same: page('Saturday 12th December 2026'),
      late: page('Sunday 13th December 2026'),
      played: page('Saturday 12th December 2026', '<div class="resultitle">2 - 1</div> <div class="timeresult">FT</div>'),
    }
    const fetchHtml = vi.fn(async (u) => pages[/com\/(\w+)-soccer/.exec(u)[1]])
    const moved = []
    const out = await soccerVitalFinals(s, { fetchHtml, now: new Date('2026-12-13T09:00:00Z'), moved })
    expect(out).toEqual([{ home: 'Home played', away: 'Away played', hg: 2, ag: 1, date: '2026-12-12' }])
    const by = Object.fromEntries(s.sports[0].matches.map((m) => [m.id, m]))
    expect(by.moved.postponed).toEqual({ source: 'SoccerVital', rescheduledTo: '2026-12-14', checkedAt: '2026-12-13T09:00:00.000Z' })
    expect(moved).toEqual([by.moved])
    for (const id of ['same', 'late', 'played']) expect(by[id].postponed).toBeUndefined()
    // a later run reports it again only if the date changes
    const again = []
    await soccerVitalFinals(s, { fetchHtml, now: new Date('2026-12-13T10:00:00Z'), moved: again })
    expect(again).toEqual([])
    expect(fetchHtml.mock.calls.filter(([u]) => u.includes('/moved-')).length).toBe(2)
  })

  it('a final score on a page that now names a later date marks the match and is not used (iteration 200)', async () => {
    const s = slate('2026-12-12', [{ key: 'football', matches: [sv('moved', '2026-12-12T17:00:00.000Z')] }])
    const fetchHtml = async () => page('Monday 14th December 2026', '<div class="resultitle">2 - 1</div> <div class="timeresult">FT</div>')
    for (let i = 0; i < 2; i++) expect(await soccerVitalFinals(s, { fetchHtml, now: new Date('2026-12-14T21:00:00Z') })).toEqual([])
    expect(s.sports[0].matches[0].postponed).toMatchObject({ rescheduledTo: '2026-12-14' })
  })

  it('the settle run saves the slate and the details name the new date', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'bp-sv-'))
    const slates = { '2026-12-12': slate('2026-12-12', [{ key: 'football', matches: [sv('moved', '2026-12-12T17:00:00.000Z')] }]) }
    const store = {
      getClient: async () => {}, closeStore: async () => {},
      listDates: async () => ['2026-12-12'],
      getSlate: async (d) => clone(slates[d]),
      saveSlate: vi.fn(async (d, s) => { slates[d] = s }),
      saveLedgerDay: async () => {},
    }
    const collect = async () => ({ results: new Map(), list: [], fixtures: [], olFixtures: [], report: { oddsapi: 0, overrides: 0, footballdata: 0, thesportsdb: 0, errors: [], fdChecked: true, fdTo: '2026-12-14' } })
    const log = { log: vi.fn(), warn: () => {} }
    await run({ dataDir, store: partial(store), collect: partial(collect), fetchHtml: async (u) => (u.includes('soccervital') ? page('Monday 14th December 2026') : ''), env: {}, now: () => new Date('2026-12-13T09:00:00Z'), log: partial(log) })
    expect(store.saveSlate).toHaveBeenCalled()
    expect(slates['2026-12-12'].sports[0].matches[0].postponed).toMatchObject({ source: 'SoccerVital', rescheduledTo: '2026-12-14' })
    expect(log.log).toHaveBeenCalledWith('[settle] 2026-12-12: 1 match(es) moved to a later date per SoccerVital')
    expect(describeMatch({ ...slates['2026-12-12'].sports[0].matches[0] }, {})).toContain('Postponed (per SoccerVital, now dated 2026-12-14)')
  })
})

describe('postponed matches in the statistics (live 2026-12-13: 12 Dec read "pending 35")', async () => {
  const { summariseSlate, computeStats } = await import('../../scripts/lib/stats.mjs')
  it('are counted apart from pending, per day and over the window', () => {
    const s = slate('2026-12-12', [{ key: 'football', matches: [
      sa('gut', 'FC Gutersloh', 'FC Koln II', { postponed: { source: 'Statarea' } }),
      sa('wie', 'SC Wiedenbruck 2000', 'Westfalia Rhynern'),
      match({ id: 'none', home: 'A', away: 'B', tips: [] }),
    ] }])
    const now = new Date('2026-12-13T09:00:00Z')
    expect(summariseSlate(s, now)).toMatchObject({ pending: 1, postponed: 1, untipped: 1, noSource: 0 })
    const st = computeStats([s], now)
    expect(st).toMatchObject({ pending: 1, postponed: 1, untipped: 1 })
    expect(st.daily[0]).toMatchObject({ pending: 1, postponed: 1 })
  })
})

describe('the Results day panel says when its matches are counted on another day', async () => {
  const { dayMeta } = await import('../../src/pages/Results.jsx')
  it('names how many', () => {
    expect(dayMeta(0)).toBe("Match-level grading of each match's headline pick.")
    expect(dayMeta(undefined)).toBe("Match-level grading of each match's headline pick.")
    expect(dayMeta(4)).toBe("Match-level grading of each match's headline pick. 4 of this day's matches are also listed on another day and counted there in the record above.")
    expect(dayMeta(1)).toMatch(/1 of this day's matches is also listed/)
  })
})

describe('ticket legs on a postponed match (live 2026-12-13: 12 of the 12 Dec tickets)', async () => {
  const { gradeAccumulator, gradeLeg } = await import('../../shared/accumulators.mjs')
  const { stampMixedResults } = await import('../../shared/mixed.mjs')
  const leg = (matchId, pick) => ({ sport: 'football', matchId, market: 'Match Result', pick })
  const s = () => slate('2026-12-12', [{ key: 'football', matches: [
    sa('gut', 'FC Gutersloh', 'FC Koln II', { postponed: { source: 'Statarea' } }),
    sa('won', 'Won FC', 'B', { result: { status: 'won', score: '1-0', tipResults: ['won'] } }),
  ] }])
  it('read as postponed, and the ticket stays pending with the count', () => {
    const a = { legs: [leg('gut', 'FC Gutersloh to win'), leg('won', 'Won FC to win')] }
    expect(gradeAccumulator(a, s())).toEqual({ status: 'pending', legResults: ['postponed', 'won'], won: 1, lost: 0, void: 0, pending: 1, postponed: 1, noSource: 0 })
    expect(gradeLeg(leg('none', 'x'), new Map())).toBe('pending')
  })
  it('a mixed ticket never stores "postponed" as a leg\'s final result', () => {
    const day = s()
    const later = slate('2026-12-11', [{ key: 'football', matches: [] }], { mixed: { batches: [{ id: '2026-12-11-mix1', tickets: [{ legs: [{ ...leg('gut', 'FC Gutersloh to win'), date: '2026-12-12', home: 'FC Gutersloh', away: 'FC Koln II' }] }] }] } })
    expect(stampMixedResults(later, new Map([['2026-12-12', day], ['2026-12-11', later]]))).toBe(0)
    expect(later.mixed.batches[0].tickets[0].legs[0].result).toBeUndefined()
  })
})

describe('a saved slip with a leg on a postponed match', async () => {
  const { gradeSlipLeg, slipStatus, gradeWithStored, settleSlip } = await import('../../shared/slip.mjs')
  const m = { id: 'gut', home: 'FC Gutersloh', away: 'FC Koln II', postponed: { source: 'Statarea' } }
  const l = { key: 'k1', sport: 'football', matchId: 'gut', date: '2026-12-12', market: 'Match Result', pick: 'FC Gutersloh to win', odds: 2 }
  const l2 = { key: 'k2', sport: 'football', matchId: 'won', date: '2026-12-12', market: 'Match Result', pick: 'Won FC to win', odds: 1.5 }
  it('reads the leg as postponed, the slip as pending, with no money figures', () => {
    expect(gradeSlipLeg(l, m)).toBe('postponed')
    expect(gradeSlipLeg(l, { ...m, postponed: undefined })).toBe('pending')
    expect(slipStatus(['won', 'postponed'])).toBe('pending')
    expect(slipStatus(['lost', 'postponed'])).toBe('lost')
    expect(settleSlip({ stake: 10, legs: [l2, l] }, ['won', 'postponed'])).toEqual({ status: 'pending', returns: null, profit: null })
  })
  it('a stored final grade wins; "postponed" is never stored', () => {
    const slates = new Map([['2026-12-12', slate('2026-12-12', [{ key: 'football', matches: [
      match({ ...m, tips: [] }),
      match({ id: 'won', home: 'Won FC', away: 'B', result: { status: 'won', score: '1-0' } }),
    ] }])]])
    const out = gradeWithStored({ legs: [l, l2], results: {} }, slates)
    expect(out.grades).toEqual(['postponed', 'won'])
    expect(out.results).toEqual({ k2: 'won' })
    expect(gradeWithStored({ legs: [l, l2], results: { k1: 'void' } }, slates).grades).toEqual(['void', 'won'])
  })
})

describe('a kick-off stated on an earlier run is kept (live 2026-12-13: St. Pauli II lost its 13:00 UTC)', async () => {
  const { carryForward } = await import('../../scripts/lib/slate.mjs')
  it('when this run lists the match without one; a time stated now wins', () => {
    const prev = slate('2026-12-13', [{ key: 'football', matches: [
      match({ id: 'fcstpauliii-vs-svatlasdelmenhorst', home: 'FC St. Pauli II', away: 'SV Atlas Delmenhorst', kickoff: '13:00', kickoffUtc: '2026-12-13T13:00:00.000Z' }),
      match({ id: 'ars', home: 'Arsenal', away: 'Chelsea', kickoff: '14:00', kickoffUtc: '2026-12-13T14:00:00.000Z' }),
    ] }])
    const next = slate('2026-12-13', [{ key: 'football', matches: [
      match({ id: 'sv-atlas-delmenhorst-vs-st-pauli-ii', home: 'FC St. Pauli II', away: 'SV Atlas Delmenhorst', kickoff: 'TBD', kickoffUtc: null, matchDate: '2026-12-13' }),
      match({ id: 'ars', home: 'Arsenal', away: 'Chelsea', kickoff: '14:30', kickoffUtc: '2026-12-13T14:30:00.000Z' }),
    ] }])
    carryForward(prev, next)
    const [pauli, ars] = next.sports[0].matches
    expect(pauli).toMatchObject({ kickoff: '13:00', kickoffUtc: '2026-12-13T13:00:00.000Z', formerIds: ['fcstpauliii-vs-svatlasdelmenhorst'] })
    expect(pauli.matchDate).toBeUndefined()
    expect(ars).toMatchObject({ kickoff: '14:30', kickoffUtc: '2026-12-13T14:30:00.000Z' }) // corrected time kept
  })
})

describe('starts Statarea lists for games already played (live 2026-12-13: 82 games read "TBD")', async () => {
  const { readFileSync } = await import('node:fs')
  const { parseStatarea, parseStatareaStarts } = await import('../../scripts/lib/providers.mjs')
  const { fillKickoffs } = await import('../../scripts/lib/slate.mjs')
  const SA = readFileSync(new URL('./fixtures/statarea-predictions.html', import.meta.url), 'utf8')
  const zoned = SA.replace("<div class='competition", "<div class='zoneastext'>Africa/Johannesburg</div><div class='competition")
  it('reads every listed match\'s start, played ones included, in the zone the page names', () => {
    const starts = parseStatareaStarts(zoned)
    expect(starts.length).toBeGreaterThan(parseStatarea(zoned).length) // played rows too
    const fio = starts.find((r) => r.home === 'Fiorentina')
    expect(fio).toMatchObject({ away: 'Cagliari', date: '2026-12-07' })
    expect(fio.kickoffUtc).toMatch(/^2026-12-07T\d{2}:\d{2}:00\.000Z$/)
    expect(parseStatareaStarts(SA)).toEqual([]) // no zone named: no instant
  })
  it('fills a match with no start from the same fixture of the day, and never changes a stated one', () => {
    const s = slate('2026-12-13', [{ key: 'football', matches: [
      match({ id: 'fen', home: 'Fenerbahce', away: 'Trabzonspor', kickoff: 'TBD', kickoffUtc: null, matchDate: '2026-12-13' }),
      match({ id: 'rev', home: 'Trabzonspor', away: 'Fenerbahce', kickoff: 'TBD', kickoffUtc: null }),
      match({ id: 'ars', home: 'Arsenal', away: 'Chelsea', kickoff: '14:00', kickoffUtc: '2026-12-13T14:00:00.000Z' }),
    ] }])
    const starts = [
      { home: 'Fenerbahce', away: 'Trabzonspor', date: '2026-12-13', kickoffUtc: '2026-12-13T16:00:00.000Z' },
      { home: 'Arsenal', away: 'Chelsea', date: '2026-12-13', kickoffUtc: '2026-12-13T15:00:00.000Z' },
      { home: 'Fenerbahce', away: 'Trabzonspor', date: '2026-12-14', kickoffUtc: '2026-12-14T16:00:00.000Z' },
    ]
    expect(fillKickoffs(s, starts)).toBe(1)
    const [fen, rev, ars] = s.sports[0].matches
    expect(fen).toMatchObject({ kickoff: '16:00', kickoffUtc: '2026-12-13T16:00:00.000Z' })
    expect(fen.matchDate).toBeUndefined()
    expect(rev.kickoffUtc).toBeNull()
    expect(ars.kickoffUtc).toBe('2026-12-13T14:00:00.000Z')
    expect(fillKickoffs(s, [])).toBe(0)
  })
})

describe('a page in a far-off zone (production is served New York time)', () => {
  it('reads the pages that cover the slate\'s day and keeps the rows that fall on it', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { statareaPageDates } = await import('../../scripts/lib/providers.mjs')
    expect(statareaPageDates('2026-12-13', 'America/New_York', 'Africa/Johannesburg')).toEqual(['2026-12-13', '2026-12-12'])
    expect(statareaPageDates('2026-12-13', 'Africa/Johannesburg', 'Africa/Johannesburg')).toEqual(['2026-12-13'])
    expect(statareaPageDates('2026-12-13', 'Asia/Tokyo', 'Africa/Johannesburg')).toEqual(['2026-12-13', '2026-12-14'])
    expect(statareaPageDates('2026-12-13', null)).toEqual(['2026-12-13'])
    const row = (id, home, away, date, time, played = false) => `<div class='match' id='${id}'><div class='date'><div class='marker'>&nbsp;</div>${date} ${time}</div><div class='tip'><div class='ownheader'>TIP</div><div class='value'><div class='type1'>1</div></div></div><div class='hostteam'>${played ? "<div class='goals'><a href='#' class='goals'>1</a></div>" : "<div class='goals'>-</div>"}<div class='name'><a href='#'>${home}</a></div></div><div class='guestteam'><div class='goals'>-</div><div class='name'><a href='#'>${away}</a></div></div></div>`
    const page = (rows) => `<div class='zoneastext'>America/New_York</div><div class='competition'><div class='name'>X</div>${rows}</div>`
    // New York 12 Dec 18:30 = 23:30 UTC = 13 Dec 01:30 in Johannesburg: on the 13 Dec slate.
    // New York 12 Dec 15:00 = 20:00 UTC = 12 Dec 22:00 there: not. New York 13 Dec 20:00 =
    // 14 Dec 01:00 UTC = 14 Dec 03:00 there: not.
    stubNetwork([
      [`${STATAREA_URL}/date/2026-12-12`, page(row(1, 'Late FC', 'B', '2026-12-12', '18:30') + row(2, 'Prev FC', 'D', '2026-12-12', '15:00') + row(3, 'Played FC', 'E', '2026-12-12', '20:00', true))],
      [`${STATAREA_URL}/date/2026-12-13`, page(row(4, 'Noon FC', 'C', '2026-12-13', '07:00') + row(5, 'Next FC', 'F', '2026-12-13', '20:00'))],
    ])
    const out = await scrapeStatarea('2026-12-13')
    expect([...out.map.values()].map((e) => [e.home, e.kickoffUtc, e.link.slice(-10)])).toEqual([
      ['Noon FC', '2026-12-13T12:00:00.000Z', '2026-12-13'],
      ['Late FC', '2026-12-12T23:30:00.000Z', '2026-12-12'],
    ])
    expect(out.starts.map((r) => r.home).sort()).toEqual(['Late FC', 'Noon FC', 'Played FC'])
    expect(out.starts.every((r) => r.date === '2026-12-13')).toBe(true)
    expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({ msg: 'source_fetched', source: 'statarea', tips: 2, starts: 3, pages: 2, pageZone: 'America/New_York' })
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  }, 15000)

  it('reads the days ahead too, each page once; a failed page is reported and costs only its own day', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const side = (cls, name) => `<div class='${cls}'><div class='goals'>-</div><div class='name'><a href='#'>${name}</a></div></div>`
    const row = (id, home, date) => `<div class='match' id='${id}'><div class='date'><div class='marker'>&nbsp;</div>${date} 12:00</div><div class='tip'><div class='ownheader'>TIP</div><div class='value'><div class='type1'>1</div></div></div>${side('hostteam', home)}${side('guestteam', `${home} Rivals`)}</div>`
    const page = (zone, rows) => `${zone ? `<div class='zoneastext'>${zone}</div>` : ''}<div class='competition'><div class='name'>X</div>${rows}</div>`
    const url = (d) => `${STATAREA_URL}/date/2026-12-${d}`
    const pages = (zone) => [
      [url(12), page(zone, '')], [url(13), page(zone, row(1, 'Today FC', '2026-12-13'))],
      [url(14), page(zone, row(2, 'Tomorrow FC', '2026-12-14'))], [url(15), page(zone, row(3, 'Later FC', '2026-12-15'))],
    ]
    const ahead = ['2026-12-14', '2026-12-15']
    const f = stubNetwork(pages('America/New_York'))
    const out = await scrapeStatarea('2026-12-13', { ahead })
    expect([...out.map.values()].map((e) => [e.home, e.kickoffUtc, e.link.slice(-2)])).toEqual([
      ['Today FC', '2026-12-13T17:00:00.000Z', '13'], ['Tomorrow FC', '2026-12-14T17:00:00.000Z', '14'], ['Later FC', '2026-12-15T17:00:00.000Z', '15'],
    ])
    expect(out.report).toMatchObject({ status: 'ok', count: 1, ahead: { '2026-12-14': 1, '2026-12-15': 1 } }) // the count stays the day's
    expect([...out.later]).toEqual([[[...out.map.keys()][1], '2026-12-14'], [[...out.map.keys()][2], '2026-12-15']]) // for counting by day after validation
    expect(out.starts.map((r) => r.home)).toEqual(['Today FC'])
    expect(f.mock.calls.map(([u]) => String(u).slice(-2)).sort()).toEqual(['12', '13', '14', '15'])

    // A page naming no zone gives dates only: the date routes the match.
    stubNetwork(pages(null))
    const dated = [...(await scrapeStatarea('2026-12-13', { ahead })).map.values()]
    expect(dated.map((e) => [e.home, e.matchDate])).toEqual([['Today FC', undefined], ['Tomorrow FC', '2026-12-14'], ['Later FC', '2026-12-15']])

    stubNetwork([...pages('America/New_York').slice(0, 3), [url(15), { status: 404, body: '' }]])
    const part = await scrapeStatarea('2026-12-13', { ahead })
    expect(part.report).toMatchObject({ status: 'ok', count: 1, ahead: { '2026-12-14': 1, '2026-12-15': 0 }, daysMissed: ['2026-12-15'] })
    // A page serves two days here (the site's zone is behind the slate's): each day that lost one is named.
    const without = (/** @type {number} */ d) => { stubNetwork(pages('America/New_York').map(([u, b]) => [u, u === url(d) ? { status: 404, body: '' } : b])); return scrapeStatarea('2026-12-13', { ahead }) }
    expect((await without(12)).report).toMatchObject({ status: 'ok', count: 1, daysMissed: ['2026-12-13'] }) // today's early games
    expect((await without(14)).report.daysMissed).toEqual(['2026-12-14', '2026-12-15'])
    expect((await (stubNetwork(pages('America/New_York')), scrapeStatarea('2026-12-13', { ahead }))).report).not.toHaveProperty('daysMissed')
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  }, 15000)
})

describe('settlement reads the results pages that cover the slate\'s day (New York pages)', () => {
  it('keeps the scores and postponements whose start falls on the slate\'s day', async () => {
    const row = (home, away, time, result) => `<div class='cmatch'><div class='time'>${time}</div><div class='result'>${result}</div><div class='teams'><a href='#'>${home}</a> - <a href='#'>${away}</a></div></div>`
    const page = (rows) => `<div class='zoneastext'>America/New_York</div><div class='competition'><div class='header'><div class='name'>JAPAN - J1 LEAGUE</div></div>${rows}</div>`
    const score = (a, b) => `<a href='#' class='goals'>${a}:${b}</a>`
    const pages = {
      // New York 11 Dec 20:00 = 12 Dec 01:00 UTC = 12 Dec 03:00 in Johannesburg: the 12 Dec slate's.
      '2026-12-11': page(row('Kashima', 'Urawa', '20:00', score(2, 0)) + row('Old FC', 'X', '12:00', score(1, 1))),
      // New York 12 Dec 20:00 = 13 Dec 03:00 in Johannesburg: not the 12 Dec slate's.
      '2026-12-12': page(row('Late FC', 'Y', '20:00', score(0, 1)) + row('Noon FC', 'Z', '10:00', score(3, 2)) + row('Off FC', 'W', '11:00', POST)),
    }
    const fetchHtml = vi.fn(async (u) => pages[u.slice(-10)])
    const s = slate('2026-12-12', [{ key: 'football', matches: [sa('k', 'Kashima', 'Urawa')] }])
    const out = await statareaPages([s], { fetchHtml, now: new Date('2026-12-13T09:00:00Z') })
    expect(fetchHtml.mock.calls.map(([u]) => u.slice(-10))).toEqual(['2026-12-12', '2026-12-11'])
    expect(out.finals.map((r) => [r.home, r.hg, r.ag, r.date]).sort()).toEqual([['Kashima', 2, 0, '2026-12-12'], ['Noon FC', 3, 2, '2026-12-12']])
    expect(out.postponed.map((r) => r.home)).toEqual(['Off FC'])
  })
})

describe('a competition stated on an earlier run is kept (live 2026-12-14: Hibernian v Rangers)', async () => {
  const { carryForward } = await import('../../scripts/lib/slate.mjs')
  const { mayHaveResultSource } = await import('../../shared/coverage.mjs')
  it('when this run lists the match without one, so a knockout is not taken for a Statarea-settled league game', () => {
    const cup = 'SCOTLAND - LEAGUE CUP KNOCKOUT STAGE'
    const prev = slate('2026-12-13', [{ key: 'football', matches: [
      match({ id: 'hibernian-vs-rangers', home: 'Hibernian', away: 'Rangers', league: cup, tips: [tip('sa', 'Match Result', 'Rangers to win')] }),
      match({ id: 'ars', home: 'Arsenal', away: 'Chelsea', league: 'Premier League' }),
    ] }])
    const next = slate('2026-12-13', [{ key: 'football', matches: [
      match({ id: 'hibernian-vs-rangers', home: 'Hibernian', away: 'Rangers', league: null, tips: [tip('sk', 'Match Result', 'Rangers to win')] }),
      match({ id: 'ars', home: 'Arsenal', away: 'Chelsea', league: 'EPL' }),
    ] }])
    carryForward(prev, next)
    const [hib, ars] = next.sports[0].matches
    expect(hib.league).toBe(cup)
    expect(ars.league).toBe('EPL') // a competition stated on this run wins
    expect(mayHaveResultSource(hib, 'football', { statarea: true })).toBe(false)
  })
})
