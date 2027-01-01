import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { mkdtemp, readFile, writeFile, readdir, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  buildSlate, buildSportMatches, mergeFootballExtras, addOddsEntry, orientTips, carryForward, asWomen, CURATED_DATE, SOURCES, SCHEMA_VERSION,
  mergeTipHistory, withProvenance,
} from '../../scripts/lib/slate.mjs'
import { parseFixtures, parseEventSchemas } from '../../scripts/lib/providers.mjs'
import { tipsFromProvider, SPORTS } from '../../scripts/lib/providers.mjs'
import * as odds from '../../scripts/lib/odds-api.mjs'
import { collectResults, materialise, createResultsMap } from '../../scripts/lib/results.mjs'
import { stubNetwork, bettingexpertHtml, sportsMoleIndex, sportsMoleArticle } from './net.mjs'
import { match, slate, tip, partial } from '../fixtures.mjs'
import { createDb, memoryKv } from '../../scripts/lib/db.mjs'

const memDb = () => { const d = createDb(memoryKv(), { log: { warn: () => {} } }); return async () => d }

const football = SPORTS.find((s) => s.key === 'football')
// The JSON lines the shared logger wrote through console.log while quiet() held it.
const logLines = () => /** @type {import('vitest').MockInstance} */ (/** @type {unknown} */ (console.log)).mock.calls
  .map(([line]) => { try { return JSON.parse(String(line)) } catch { return null } })
  .filter(Boolean)
const quiet = () => { vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {}) }

beforeEach(() => { delete process.env.THE_ODDS_API_KEY; delete process.env.THESPORTSDB_KEY })
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('slate assembly', () => {
  const fix = (slug, home, away) => ({ slug, home, away, kickoff: '15:00', link: `https://www.bettingexpert.com/football/${slug}` })

  it('flips correct scores for reversed matches and keeps market probabilities', () => {
    const extras = new Map([['chelsea|arsenal', {
      home: 'Chelsea', away: 'Arsenal', link: 'x',
      tips: [tip('sm', 'Match Result', 'Chelsea to win'), tip('sm', 'Correct Score', '2-0'), tip('sm', 'Correct Score', 'n/a')],
      probs: { home: 0.7, draw: 0.1, away: 0.2 },
      market: { method: 'power', param: 1.05, booksum: 1.05, bookmakers: 4, snapshotAt: '2026-12-04T09:00:00.000Z' },
    }]])
    const [m] = buildSportMatches(football, [fix('arsenal-vs-chelsea', 'Arsenal', 'Chelsea')], extras, '2026-12-04')
    expect(m.market).toMatchObject({ method: 'power', bookmakers: 4, snapshotAt: '2026-12-04T09:00:00.000Z' })
    expect(m.tips.find((t) => t.market === 'Correct Score').pick).toBe('0-2')
    expect(m.probs).toEqual({ home: 0.2, draw: 0.1, away: 0.7 })
    expect(m).toMatchObject({ probsSource: 'market', hasExpert: true, league: null })
  })

  it('orients the market intervals and best prices to the fixture (Phase 3 EV)', () => {
    const market = { method: 'power', intervals: { home: [0.6, 0.7], draw: [0.08, 0.12], away: [0.18, 0.22] }, best: { home: { price: 1.5, book: 'H' }, draw: { price: 9, book: 'D' }, away: { price: 5.5, book: 'A' } } }
    const extras = new Map([['chelsea|arsenal', { home: 'Chelsea', away: 'Arsenal', link: 'x', tips: [], probs: { home: 0.65, draw: 0.1, away: 0.25 }, market }]])
    const [m] = buildSportMatches(football, [fix('arsenal-vs-chelsea', 'Arsenal', 'Chelsea')], extras, '2026-12-04')
    expect(m.market.intervals).toEqual({ home: [0.18, 0.22], draw: [0.08, 0.12], away: [0.6, 0.7] })
    expect(m.market.best).toEqual({ home: { price: 5.5, book: 'A' }, draw: { price: 9, book: 'D' }, away: { price: 1.5, book: 'H' } })
    expect(market.intervals.home).toEqual([0.6, 0.7]) // the source entry is not mutated
    // Frozen forecasts keep only the scoring fields.
    expect(/** @type {Record<string, unknown>} */ (m.forecasts.market).intervals).toBeUndefined()
    const [same] = buildSportMatches(football, [fix('chelsea-vs-arsenal', 'Chelsea', 'Arsenal')], extras, '2026-12-04')
    expect(same.market.intervals.home).toEqual([0.6, 0.7])
  })

  it('carries totals and implied goals, swapping λ and μ when the fixture is reversed (A4)', () => {
    const goals = { model: 'dc', lambda: 1.7, mu: 1.0, rho: -0.09, sse: 1e-11, totalsAssumed: false, fitted: { home: 0.53, draw: 0.26, away: 0.21, over25: 0.5 } }
    const totals = { line: 2.5, over: 1.9, under: 1.95, probs: { over: 0.506, under: 0.494 }, method: 'power', bookmakers: 3 }
    const entry = (home, away) => ({ home, away, link: 'x', tips: [tip('oddsapi', 'Match Result', `${home} to win`)], probs: { home: 0.53, draw: 0.26, away: 0.21 }, market: { method: 'power' }, totals, goals })
    const [same] = buildSportMatches(football, [fix('arsenal-vs-chelsea', 'Arsenal', 'Chelsea')], new Map([['arsenal|chelsea', entry('Arsenal', 'Chelsea')]]), 'd')
    expect(same).toMatchObject({ totals, goals: { lambda: 1.7, mu: 1.0, fitted: { home: 0.53, away: 0.21 } } })
    const [rev] = buildSportMatches(football, [fix('arsenal-vs-chelsea', 'Arsenal', 'Chelsea')], new Map([['chelsea|arsenal', entry('Chelsea', 'Arsenal')]]), 'd')
    expect(rev.goals).toMatchObject({ lambda: 1.0, mu: 1.7, rho: -0.09, fitted: { home: 0.21, draw: 0.26, away: 0.53, over25: 0.5 } })
    expect(rev.totals).toEqual(totals) // a total does not depend on which side is home
    // Without market probabilities there is no market goal model.
    const [none] = buildSportMatches(football, [fix('a-vs-b', 'A', 'B')], new Map([['a|b', { ...entry('A', 'B'), probs: null }]]), 'd')
    expect(none.goals).toBeUndefined()
    expect(none.totals).toBeUndefined()
    // An odds-only fixture (not listed by bettingexpert) keeps them too.
    const [extra] = buildSportMatches(football, [], new Map([['a|b', entry('A', 'B')]]), 'd')
    expect(extra).toMatchObject({ totals, goals: { lambda: 1.7 } })
  })

  it('uses model probabilities when no market prices exist, and adds unlisted extras as fixtures', () => {
    const extras = new Map([
      ['arsenal|chelsea', { home: 'Arsenal', away: 'Chelsea', link: 'x', tips: [tip('sm', 'Match Result', 'Arsenal to win')] }],
      ['leeds|hull', { home: 'Leeds', away: 'Hull', link: 'https://www.sportsmole.co.uk/a', tips: [tip('oddsapi', 'Moneyline', 'Leeds to win')], probs: { home: 0.6, draw: 0, away: 0.4 }, market: { method: 'power' } }],
      ['empty|none', { home: 'E', away: 'N', tips: [] }],
      ['bolton|wigan', { home: 'Bolton', away: 'Wigan', kickoff: '19:45', link: 'y', tips: [tip('sm', 'Draw', 'Draw')] }],
    ])
    const ms = buildSportMatches(football, [fix('arsenal-vs-chelsea', 'Arsenal', 'Chelsea')], extras, '2026-12-04')
    expect(ms).toHaveLength(3)
    expect(ms[0]).toMatchObject({ probsSource: 'unavailable', hasExpert: true })
    expect(ms[0].market).toBeUndefined() // no market record without market probabilities
    expect(ms[1]).toMatchObject({ id: 'leeds-vs-hull', probsSource: 'market', hasExpert: false, kickoff: 'TBD', market: { method: 'power' } })
    expect(ms[2]).toMatchObject({ id: 'bolton-vs-wigan', kickoff: '19:45', probsSource: 'unavailable' })
    expect(buildSportMatches(football, [fix('a-vs-b', 'A', 'B')], undefined, 'd')[0].hasExpert).toBe(false)
  })

  it('ALG-INT-01: a match with no market and no fitted model has no probabilities and no model tips', () => {
    const [m] = buildSportMatches(football, [fix('a-vs-b', 'A', 'B')], new Map([['a|b', { home: 'A', away: 'B', link: 'x', tips: [tip('sm', 'Match Result', 'A to win')] }]]), '2026-12-04', 'T')
    expect(m).toMatchObject({ probs: null, probsSource: 'unavailable', forecasts: {} })
    expect(m.tips.map((t) => t.source)).toEqual(['sm'])
  })

  it('orients only parseable correct scores', () => {
    expect(orientTips([tip('sm', 'Correct Score', '3-1'), tip('sm', 'Total', 'Over')]).map((t) => t.pick)).toEqual(['1-3', 'Over'])
  })

  it('applies curated tips only on their own date', () => {
    const sm = new Map([['armenia|moldova', { source: 'sm', hg: 1, ag: 1, home: 'Armenia', away: 'Moldova', link: 'l' }]])
    const sk = new Map([['armenia|moldova', { source: 'sk', hg: null, ag: null, extra: [{ market: 'Tip', pick: 'x' }], home: 'Armenia', away: 'Moldova', link: 'l2' }]])
    const on = mergeFootballExtras(partial([sm, sk]), tipsFromProvider, CURATED_DATE)
    const off = mergeFootballExtras(partial([sm, sk]), tipsFromProvider, '2026-12-04')
    const srcs = (m) => [...new Set(m.get('armenia|moldova').tips.map((t) => t.source))]
    expect(srcs(on)).toEqual(['sm', 'sk', 'fw', 'ds'])
    expect(srcs(off)).toEqual(['sm', 'sk'])
    expect(on.get('armenia|moldova').tips.find((t) => t.source === 'fw')).toMatchObject({ oddsKind: 'quoted', confidence: null })
  })

  it('folds bookmaker odds into existing or new extras', () => {
    const target = new Map([['a|b', { home: 'A', away: 'B', tips: [tip('sk', 'Moneyline', 'A to win')], kickoff: 'TBD' }]])
    addOddsEntry(target, { home: 'A', away: 'B', kickoff: '20:00', tips: [tip('oddsapi', 'Moneyline', 'B to win')], probs: { home: 0.4, draw: 0, away: 0.6 }, market: { method: 'power' } })
    expect(target.get('a|b')).toMatchObject({ kickoff: '20:00', probsSource: 'market', market: { method: 'power' } })
    expect(target.get('a|b').tips[0].source).toBe('oddsapi')
    addOddsEntry(target, { home: 'A', away: 'B', kickoff: '21:00', tips: [], totals: { line: 2.5 }, goals: partial({ lambda: 1 }) })
    expect(target.get('a|b')).toMatchObject({ totals: { line: 2.5 }, goals: { lambda: 1 }, market: { method: 'power' } })
    expect(target.get('a|b').kickoff).toBe('20:00')
    addOddsEntry(target, { home: 'C', away: 'D', tips: [] })
    expect(target.has('c|d')).toBe(true)
  })

  it('builds the payload with totals, schema version and an integration report', () => {
    const now = new Date('2026-12-04T06:00:00Z')
    const p = buildSlate({
      dateISO: '2026-12-04',
      now,
      fixturesBySport: { football: [fix('a-vs-b', 'A', 'B')], tennis: [], basketball: { error: 'x' } },
      extras: {},
      providers: { bettingexpert: { status: 'ok', count: 1 } },
    })
    expect(p.schemaVersion).toBe(SCHEMA_VERSION)
    expect(p.sports.map((s) => s.key)).toEqual(['football'])
    expect(p.totals).toEqual({ sports: 1, matches: 1, tips: 0 })
    expect(p.sources).toBe(SOURCES)
    expect(p.ingest.providers.model).toMatchObject({ status: 'unavailable', count: 0, note: expect.stringMatching(/still being tested/i) })
    expect(p.ingest.startedAt).toBe(now.toISOString())
  })
})

describe('a slate without fixture lists (live 2026-12-25: 0 matches from 64 source entries)', () => {
  const ex = { home: 'Arsenal', away: 'Chelsea', tips: [tip('sa', 'Match Result', 'Arsenal to win')], kickoffUtc: '2026-12-04T15:00:00.000Z' }
  const build = (fixturesBySport, extras = { football: new Map([['arsenal|chelsea', ex]]) }) => buildSlate({
    dateISO: '2026-12-04', now: new Date('2026-12-04T06:00:00Z'), fixturesBySport, extras, providers: {},
  })
  it('is built from the sources\' own matches: no list, an empty one or a failed one', () => {
    for (const football of [undefined, [], { error: 'down' }]) {
      const p = build({ football })
      expect(p.sports.map((s) => [s.key, s.count])).toEqual([['football', 1]])
      expect(p.sports[0].matches[0]).toMatchObject({ home: 'Arsenal', away: 'Chelsea', kickoffUtc: ex.kickoffUtc })
      expect(p.totals).toEqual({ sports: 1, matches: 1, tips: 1 })
    }
  })
  it('lists no sport whose sources have no tips', () => {
    expect(build({}, { football: new Map([['a|b', { ...ex, tips: [] }]]) }).sports).toEqual([])
  })
})

describe('carryForward: a refetch never rewrites the day', () => {
  const m = (id, extra = {}) => ({ id, home: id, away: 'x', tips: [tip('model', 'Match Result', 'x to win')], ...extra })
  /** @type {() => import('../../scripts/lib/slate.mjs').SlSlate} */
  const prevSlate = () => partial({
    sports: [
      { key: 'football', name: 'Football', icon: 'f', matches: [
        m('a', { forecasts: { market: { probs: [0.5, 0.3, 0.2], createdAt: '06:00' } }, result: { status: 'won', score: '2-0' } }),
        m('gone', { result: { status: 'lost', score: '0-1' } }),
      ] },
      { key: 'tennis', name: 'Tennis', icon: 't', matches: [m('t1')] },
    ],
    accumulators: [{ size: 6, status: 'built', legs: [] }],
    accumulatorsMeta: { builtAt: '06:01' },
  })
  /** @type {() => import('../../scripts/lib/slate.mjs').SlSlate} */
  const nextSlate = () => partial({
    sports: [{ key: 'football', name: 'Football', icon: 'f', matches: [
      m('a', { forecasts: { market: { probs: [0.9, 0.05, 0.05], createdAt: '16:00' }, model: { probs: [0.4, 0.3, 0.3], createdAt: '16:00' } } }),
      m('new'),
    ] }],
    totals: {},
  })

  it('keeps the earliest forecast, the result, dropped matches and dropped sports', () => {
    const out = carryForward(prevSlate(), nextSlate())
    const fb = out.sports.find((s) => s.key === 'football')
    const a = fb.matches.find((x) => x.id === 'a')
    expect(a.forecasts.market).toEqual({ probs: [0.5, 0.3, 0.2], createdAt: '06:00' }) // not the 16:00 in-play price
    expect(a.forecasts.model.createdAt).toBe('16:00') // newly available forecaster is added
    expect(a.result).toEqual({ status: 'won', score: '2-0' })
    expect(fb.matches.map((x) => x.id)).toEqual(['a', 'new', 'gone'])
    expect(out.sports.find((s) => s.key === 'tennis').matches.map((x) => x.id)).toEqual(['t1'])
    expect(out.totals).toEqual({ sports: 2, matches: 4, tips: 4 })
    expect(fb.count).toBe(3)
  })
  it("folds a women's match an earlier run stored under the men's names into the one named now", () => {
    // Live 2026-12-16 slate after the 01:06 UTC run: "Inter Milan v Arsenal" (SportsMole before
    // its women's games were named) sat beside "Inter Milan Women v Arsenal Women", and 13
    // provisional tickets held both.
    const at = '2026-12-16T17:45:00Z'
    const old = (id, home, away) => ({ id, home, away, kickoffUtc: at, league: 'Women&#039;s Champions League', tips: [tip('sm', 'Match Result', `${away} to win`)] })
    const prev = { sports: [{ key: 'football', name: 'Football', icon: 'f', matches: [
      old('intermilan-vs-arsenal', 'Inter Milan', 'Arsenal'),
      old('mancity-vs-austriawienw', 'Man City', 'Austria Wien W'),
      { id: 'intermilan-vs-arsenal-men', home: 'Inter Milan', away: 'Arsenal', kickoffUtc: at, league: 'Champions League', tips: [] },
    ] }] }
    const next = { sports: [{ key: 'football', name: 'Football', icon: 'f', matches: [
      { id: 'intermilanwomen-vs-arsenalwomen', home: 'Inter Milan Women', away: 'Arsenal Women', kickoffUtc: at, league: "Women's Champions League", tips: [tip('sm', 'Match Result', 'Arsenal Women to win')] },
      { id: 'mancitywomen-vs-austriawienwomen', home: 'Man City Women', away: 'Austria Wien Women', kickoffUtc: at, league: "Women's Champions League", tips: [] },
    ] }], totals: {} }
    const fb = carryForward(partial(prev), partial(next)).sports[0]
    expect(fb.matches.map((x) => x.id)).toEqual(['intermilanwomen-vs-arsenalwomen', 'mancitywomen-vs-austriawienwomen', 'intermilan-vs-arsenal-men'])
    expect(fb.matches[0].formerIds).toEqual(['intermilan-vs-arsenal']) // old ticket legs still resolve
    expect(fb.matches[1].formerIds).toEqual(['mancity-vs-austriawienw'])
  })
  it("leaves a men's match and an already women-named one as they are", () => {
    expect(asWomen({ home: 'Inter Milan', away: 'Arsenal', league: 'Champions League' })).toBeNull()
    expect(asWomen({ home: 'Lyon Women', away: 'Hacken Women', league: "Women's Champions League" })).toBeNull()
    expect(asWomen({ home: 'Oh Leuven W', away: 'Chelsea' })).toMatchObject({ home: 'Oh Leuven Women', away: 'Chelsea Women' })
    expect(asWomen(null)).toBeNull()
  })
  it('keeps the accumulators already published for the date', () => {
    const out = carryForward(prevSlate(), nextSlate())
    expect(out.accumulators).toEqual([{ size: 6, status: 'built', legs: [] }])
    expect(out.accumulatorsMeta).toEqual({ builtAt: '06:01' })
    const none = prevSlate(); none.accumulators = [partial({ size: 6, status: 'insufficient' })]
    expect(carryForward(none, nextSlate()).accumulators).toBeUndefined() // nothing published: rebuild
  })
  it('is a no-op on the first run of the day', () => {
    const n = nextSlate()
    expect(carryForward(null, n)).toBe(n)
    expect(carryForward(partial({ sports: [] }), n).totals).toEqual({})
  })
})

describe('odds-api client', () => {
  const event = (bk) => ({ home_team: 'Celtics', away_team: 'Knicks', commence_time: '2026-12-04T19:30:00Z', bookmakers: bk })
  const book = (prices) => ({ markets: [{ key: 'h2h', outcomes: Object.entries(prices).map(([name, price]) => ({ name, price })) }] })

  it('averages prices across bookmakers into a market favourite', () => {
    const e = odds.eventToEntry(event([book({ Celtics: 1.5, Knicks: 2.8 }), book({ Celtics: 1.7, Knicks: 2.4 }), { markets: [] }]))
    expect(e.tips[0]).toMatchObject({ source: 'oddsapi', market: 'Moneyline', pick: 'Celtics to win', odds: 1.6, oddsKind: 'bookmaker', confidence: null, bookmakers: 2 }) // the third book priced no h2h market
    expect(e.probsSource).toBe('market')
    expect(e.probs.home + e.probs.away).toBeCloseTo(1, 1)
    expect(e.market.commenceAt).toBe('2026-12-04T19:30:00.000Z') // lets scoring reject in-play snapshots
    expect(e.kickoff).toMatch(/^\d{2}:\d{2}$/)
    expect(e.kickoffUtc).toBe('2026-12-04T19:30:00.000Z') // ING-10: the instant, for matching across sources
  })
  it('publishes 95 % intervals across books and the best price per outcome (Phase 3 EV)', () => {
    const named = (title, prices) => ({ title, ...book(prices) })
    const e = odds.eventToEntry(event([named('Book A', { Celtics: 1.5, Knicks: 2.8 }), named('Book B', { Celtics: 1.7, Knicks: 2.4 }), named('Book C', { Celtics: 1.6, Knicks: 2.6 }), named('Half', { Celtics: 1.9 })]))
    const { intervals, best, intervalBooks } = e.market
    expect(intervalBooks).toBe(3) // 'Half' priced one side only: no margin-free estimate from it
    expect(best).toEqual({ home: { price: 1.9, book: 'Half' }, away: { price: 2.8, book: 'Book A' } }) // the best price may still come from it
    for (const k of ['home', 'away']) {
      expect(intervals[k][0]).toBeLessThan(intervals[k][1])
      expect(intervals[k][0]).toBeGreaterThanOrEqual(0)
      expect(intervals[k][1]).toBeLessThanOrEqual(1)
    }
    expect(intervals.home[0]).toBeLessThan(e.probs.home)
    expect(intervals.home[1]).toBeGreaterThan(e.probs.home)
    // One book: a best price, but no interval to measure.
    const one = odds.eventToEntry(event([named('Solo', { Celtics: 1.5, Knicks: 2.8 })]))
    expect(one.market.intervals).toBeUndefined()
    expect(one.market.best.home).toEqual({ price: 1.5, book: 'Solo' })
    // Three-way markets get a draw interval too.
    const three = odds.eventToEntry({ home_team: 'A', away_team: 'B', bookmakers: [book({ A: 2.1, B: 3.6, Draw: 3.4 }), book({ A: 2.2, B: 3.4, Draw: 3.3 })] })
    expect(Object.keys(three.market.intervals).sort()).toEqual(['away', 'draw', 'home'])
    expect(three.market.best.draw.book).toBe('bookmaker') // no title or key: a generic name
  })
  it('handles three-way markets and favourite draws', () => {
    const e = odds.eventToEntry({ home_team: 'A', away_team: 'B', bookmakers: [book({ A: 4, B: 4, Draw: 2 })] })
    expect(e.tips[0]).toMatchObject({ market: 'Match Result', pick: 'Draw', odds: 2 })
    expect(e.kickoff).toBe('TBD')
    expect(e.market.commenceAt).toBeUndefined()
    expect(e.kickoffUtc).toBeUndefined()
    expect(odds.eventToEntry({ home_team: 'A', away_team: 'B', bookmakers: [book({ A: 2 })] })).toBeNull()
    expect(odds.eventToEntry({ home_team: 'A', away_team: 'B' })).toBeNull()
  })
  it('football: averages Over/Under 2.5, de-margins it and solves the implied goal rates (A4)', () => {
    const fb = (h2h, totals) => ({ markets: [
      { key: 'h2h', outcomes: Object.entries(h2h).map(([name, price]) => ({ name, price })) },
      ...(totals ? [{ key: 'totals', outcomes: totals.map(([name, point, price]) => ({ name, point, price })) }] : []),
    ] })
    const ev = (bks) => ({ home_team: 'Arsenal', away_team: 'Chelsea', commence_time: '2026-12-05T15:00:00Z', bookmakers: bks })
    const h2h = { Arsenal: 1.8, Chelsea: 4.5, Draw: 3.7 }
    const e = odds.eventToEntry(ev([
      fb(h2h, [['Over', 2.5, 1.9], ['Under', 2.5, 1.95], ['Over', 3.5, 3.1], ['Under', 3.5, 1.35]]),
      fb(h2h, [['Over', 2.5, 1.9], ['Under', 2.5, 1.95]]),
      fb(h2h), // priced 1X2 only: does not count towards the totals consensus
    ]))
    expect(e.totals).toMatchObject({ line: 2.5, method: 'power', bookmakers: 2, over: 1.9, under: 1.95 })
    expect(e.totals.probs.over + e.totals.probs.under).toBeCloseTo(1, 12)
    expect(e.totals.probs.over).toBeGreaterThan(0.5) // the shorter price
    expect(e.goals).toMatchObject({ model: 'dc', totalsAssumed: false })
    expect(e.goals.lambda).toBeGreaterThan(e.goals.mu) // home is the favourite
    expect(e.goals.sse).toBeLessThan(1e-8) // reproduces the market it came from
    expect(e.goals.fitted.over25).toBeCloseTo(e.totals.probs.over, 4)
    // 1X2 only: the goal level is assumed, and said so.
    const g = odds.eventToEntry(ev([fb(h2h)])).goals
    expect(g).toMatchObject({ totalsAssumed: true, rho: 0 })
    expect(odds.eventToEntry(ev([fb(h2h)])).totals).toBeUndefined()
    // Two-way sports have no goal model.
    expect(odds.eventToEntry(event([book({ Celtics: 1.5, Knicks: 2.8 })])).goals).toBeUndefined()
    // A one-sided totals book is not a market.
    expect(odds.eventToEntry(ev([fb(h2h, [['Over', 2.5, 1.9]])])).totals).toBeUndefined()
  })
  it('football leagues come from ODDS_API_FOOTBALL_LEAGUES, with a small default to protect the quota', () => {
    delete process.env.ODDS_API_FOOTBALL_LEAGUES
    expect(odds.footballLeagues()).toEqual(odds.DEFAULT_FOOTBALL_LEAGUES)
    process.env.ODDS_API_FOOTBALL_LEAGUES = ' soccer_epl , soccer_uefa_champs_league,'
    expect(odds.footballLeagues()).toEqual(['soccer_epl', 'soccer_uefa_champs_league'])
    process.env.ODDS_API_FOOTBALL_LEAGUES = 'none'
    expect(odds.footballLeagues()).toEqual([])
    delete process.env.ODDS_API_FOOTBALL_LEAGUES
  })
  it('no-ops without a key', async () => {
    const f = stubNetwork([])
    expect(odds.apiKey()).toBeNull()
    expect(await odds.listActiveSports()).toEqual([])
    expect(f).not.toHaveBeenCalled()
  })
  it('calls the API with the key, tracks quota and records failures without leaking the key', async () => {
    quiet()
    process.env.THE_ODDS_API_KEY = 'secret-key'
    stubNetwork([
      ['https://api.the-odds-api.com/v4/sports?', { status: 200, body: [{ key: 'basketball_nba', group: 'Basketball', active: true }, { key: 'soccer_epl', group: 'Soccer', active: true }, { key: 'cricket_x', group: 'Cricket', active: false }], headers: { 'x-requests-remaining': '42' } }],
      ['https://api.the-odds-api.com/v4/sports/basketball_nba/odds', [event([])]],
      ['https://api.the-odds-api.com/v4/sports/basketball_nba/scores', { status: 401, body: 'bad key' }],
    ])
    expect(await odds.listActiveSports()).toEqual(['basketball_nba'])
    expect(odds.requestsRemaining()).toBe(42)
    expect(await odds.getOdds('basketball_nba')).toHaveLength(1)
    expect(await odds.getScores('basketball_nba')).toBeNull()
    const errs = odds.takeErrors()
    expect(errs).toHaveLength(1)
    expect(errs[0]).toMatch(/HTTP 401/)
    expect(errs[0]).not.toMatch(/secret-key/)
    expect(odds.takeErrors()).toEqual([])
  })
})

describe('results collection', () => {
  it('ignores missing and non-numeric scores', () => {
    const { map, put } = createResultsMap()
    put('A', 'B', null, 1); put('A', 'B', '', 1); put('A', 'B', 'x', 1); put('A', 'B', '2', '1')
    expect([...map.values()]).toEqual([{ hg: 2, ag: 1, date: null }])
  })

  it('merges odds-api scores, overrides and TheSportsDB (test key by default)', async () => {
    quiet()
    process.env.THE_ODDS_API_KEY = 'k'
    const dir = await mkdtemp(join(tmpdir(), 'bp-'))
    await writeFile(join(dir, 'results-override.json'), JSON.stringify({ 'Leeds|Hull': '3-0', bad: 'x' }))
    const f = stubNetwork([
      ['https://api.the-odds-api.com/v4/sports?', [{ key: 'basketball_nba', group: 'Basketball', active: true }]],
      ['https://api.the-odds-api.com/v4/sports/basketball_nba/scores', [
        { completed: true, home_team: 'Celtics', away_team: 'Knicks', scores: [{ name: 'Celtics', score: '110' }, { name: 'Knicks', score: '101' }] },
        { completed: false, home_team: 'X', away_team: 'Y' },
      ]],
      [/eventsday\.php\?d=2026-12-01/, { events: [{ strHomeTeam: 'Arsenal', strAwayTeam: 'Chelsea', intHomeScore: '2', intAwayScore: '1', strStatus: 'FT' }, { strHomeTeam: 'Q', strAwayTeam: 'R', intHomeScore: null, intAwayScore: null }] }],
      [/eventsday\.php\?d=2026-12-02/, { events: null }],
      [/eventsday\.php\?d=2026-12-03/, { status: 403, body: 'disabled' }],
    ])
    const { results, report } = await collectResults(['2026-12-01', '2026-12-02', '2026-12-03'], { dataDir: dir })
    expect(results.get('basketball#celtics|knicks')).toEqual({ hg: 110, ag: 101, source: 'The Odds API', date: null, sport: 'basketball' })
    expect(results.get('leeds|hull')).toEqual({ hg: 3, ag: 0, source: 'Manual override', date: null })
    expect(results.get('arsenal|chelsea')).toEqual({ hg: 2, ag: 1, source: 'TheSportsDB', date: '2026-12-01', sport: 'football' })
    expect(report).toMatchObject({ oddsapi: 1, overrides: 1, thesportsdb: 1 })
    expect(report.errors[0]).toMatch(/thesportsdb 2026-12-03: HTTP 403/)
    expect(f.mock.calls.some(([u]) => String(u).includes('/json/123/'))).toBe(true)
  }, 15000)

  it('uses a configured TheSportsDB key and reports a broken overrides file', async () => {
    quiet()
    process.env.THESPORTSDB_KEY = 'premium'
    const dir = await mkdtemp(join(tmpdir(), 'bp-'))
    await writeFile(join(dir, 'results-override.json'), '{not json')
    const f = stubNetwork([[/eventsday/, { events: [
      { strHomeTeam: 'Arsenal', strAwayTeam: 'Chelsea', intHomeScore: '-2', intAwayScore: '1', strStatus: 'FT' },
      { strHomeTeam: 'Leeds', strAwayTeam: 'Hull', intHomeScore: '1', intAwayScore: '0', strStatus: 'FT' },
    ] }]])
    const { report, results } = await collectResults(['2026-12-01'], { dataDir: dir })
    expect(report.errors[0]).toMatch(/^overrides:/)
    // A corrupt score from the feed is refused, counted and never settles anything.
    expect(results.has('arsenal|chelsea')).toBe(false)
    expect(results.get('leeds|hull')).toMatchObject({ hg: 1, ag: 0 })
    expect(report.validation).toMatchObject({ rejected: 1, conflicts: 0 })
    expect(String(f.mock.calls[0][0])).toContain('/json/premium/')
    expect((await collectResults([], {})).results.size).toBe(0)
  })

  it('materialises snapshots and prunes files outside the window', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bp-'))
    await mkdir(join(dir, 'history'), { recursive: true })
    await writeFile(join(dir, 'history', '2026-10-01.json'), '{}')
    const s1 = slate('2026-12-02', [{ key: 'football', matches: [match({ result: { status: 'won', score: '1-0', tip: { source: 'model', market: 'Match Result' } } })] }])
    const s2 = slate('2026-12-01')
    const index = await materialise([s2, s1], ['2026-12-02', '2026-12-01'], dir)
    expect(index.map((d) => d.date)).toEqual(['2026-12-02', '2026-12-01'])
    expect((await readdir(join(dir, 'history'))).sort()).toEqual(['2026-12-01.json', '2026-12-02.json'])
    expect(JSON.parse(await readFile(join(dir, 'predictions.json'), 'utf8')).slateDate).toBe('2026-12-02')
    expect(JSON.parse(await readFile(join(dir, 'stats.json'), 'utf8')).overall.won).toBe(1)
    expect(JSON.parse(await readFile(join(dir, 'dates.json'), 'utf8'))[0]).toMatchObject({ date: '2026-12-02', won: 1 })
  })
})

describe('fetch-predictions run (mocked providers)', () => {
  it('quarantines a malformed fixture before it reaches the slate, and says so in the report', async () => {
    quiet()
    const { fetchAllFixtures } = await import('../../scripts/fetch-predictions.mjs')
    stubNetwork([
      ['https://www.bettingexpert.com/football', bettingexpertHtml('football', [['arsenal-vs-chelsea', '15:00', 'Arsenal', 'Chelsea'], ['arsenal-vs-arsenal', '17:00', 'Arsenal', 'Arsenal']])],
      ['https://www.bettingexpert.com/', bettingexpertHtml('x', [])],
    ])
    const { fixturesBySport, report } = await fetchAllFixtures({ now: new Date('2026-12-04T12:00:00Z') })
    expect(/** @type {Array<{ home: string, away: string }>} */ (fixturesBySport.football).map((f) => `${f.home} v ${f.away}`)).toEqual(['Arsenal v Chelsea'])
    expect(report).toMatchObject({ status: 'ok', count: 1, rejected: 1 })
    expect(report.rejectReasons[0]).toMatch(/home and away are the same team/)
  })

  it('builds, writes and saves a slate with an honest integration report', async () => {
    quiet()
    const { run, fetchAllFixtures, addOddsApi } = await import('../../scripts/fetch-predictions.mjs')
    stubNetwork([
      [/sportsmole\.co\.uk\/football\/premier-league/, sportsMoleArticle('Arsenal', 2, 0, 'Chelsea')],
      ['https://www.sportsmole.co.uk/football/preview/', sportsMoleIndex([['arsenal', 'chelsea']])],
      ['https://www.sportskeeda.com/football', ''],
      ['https://www.sportskeeda.com/basketball', ''],
      ['https://www.bettingexpert.com/football', bettingexpertHtml('football', [['arsenal-vs-chelsea', '15:00', 'Arsenal', 'Chelsea']])],
      ['https://www.bettingexpert.com/basketball', bettingexpertHtml('basketball', [['celtics-vs-knicks', '01:00', 'Celtics', 'Knicks']])],
      ['https://www.bettingexpert.com/', bettingexpertHtml('x', [])],
    ])
    const dir = await mkdtemp(join(tmpdir(), 'bp-'))
    const save = vi.fn()
    const noPrev = vi.fn(async () => null) // never the real Redis
    const p = await run({ dateISO: '2026-12-04', out: join(dir, 'p.json'), save, load: noPrev, aiKey: '', db: memDb(), env: {} })
    expect(noPrev).toHaveBeenCalledWith('2026-12-04')
    // Two fixtures cannot fill even a 2-selection accumulator; without a key no AI runs.
    expect(p.accumulators.map((a) => [a.size, a.status])[0]).toEqual([2, 'insufficient'])
    expect(p.accumulatorsMeta.ai).toEqual({ status: 'skipped', count: 0, note: 'OPENROUTER_API_KEY not set' })
    expect(save).toHaveBeenCalledWith('2026-12-04', p)
    expect(JSON.parse(await readFile(join(dir, 'p.json'), 'utf8')).totals).toEqual(p.totals)
    expect(p.sports.map((s) => s.key)).toEqual(['football', 'basketball'])
    const ars = p.sports[0].matches[0]
    expect(ars.tips[0]).toMatchObject({ source: 'sm', pick: 'Arsenal to win', odds: null })
    // No bookmaker odds and no fitted model: nothing to freeze, and nothing invented.
    expect(ars.forecasts).toEqual({})
    expect(ars).toMatchObject({ probs: null, probsSource: 'unavailable' })
    expect(p.ingest.providers).toMatchObject({
      bettingexpert: { status: 'ok', count: 2 },
      sm: { status: 'ok', count: 1 },
      sk: { status: 'error' },
      oddsapi: { status: 'not_configured' },
      curated: { status: 'inactive' },
    })

    // Redis down: the slate is still written; the failure is logged, not fatal.
    const summarise = vi.fn(async () => ({ status: 'ok', count: 0, model: 'm' }))
    await expect(run({ dateISO: '2026-12-04', out: join(dir, 'p2.json'), save: () => Promise.reject(new Error('down')), load: () => Promise.reject(new Error('down')), aiKey: 'k', aiModel: 'm', summarise, db: async () => { throw new Error('redis down') }, env: {} })).resolves.toBeTruthy()
    expect(summarise).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ apiKey: 'k', model: 'm' }))

    // V-3, in the API process: an unsaved slate fails the run, and the shared client stays open.
    const close = vi.fn(async () => {})
    await expect(run({ dateISO: '2026-12-04', out: join(dir, 'p2b.json'), save: () => Promise.reject(new Error('down')), load: noPrev, aiKey: '', db: memDb(), env: {}, close, requireSave: true })).rejects.toThrow('slate 2026-12-04 not saved: down')
    expect(close).toHaveBeenCalledTimes(1)
    // V-7: `out: null` writes no snapshot file (Vercel's read-only filesystem) and still saves.
    const savedNoFile = vi.fn()
    const before = await readdir(dir)
    await expect(run({ dateISO: '2026-12-04', out: null, save: savedNoFile, load: noPrev, aiKey: '', db: memDb(), env: {}, close: async () => {}, requireSave: true })).resolves.toBeTruthy()
    expect(savedNoFile).toHaveBeenCalledWith('2026-12-04', expect.objectContaining({ slateDate: '2026-12-04' }))
    expect(await readdir(dir)).toEqual(before)
    const closeOk = vi.fn(async () => {})
    await expect(run({ dateISO: '2026-12-04', out: join(dir, 'p2c.json'), save: vi.fn(), load: noPrev, aiKey: '', db: memDb(), env: {}, close: closeOk, requireSave: true })).resolves.toBeTruthy()
    expect(closeOk).toHaveBeenCalledTimes(1)

    // A later run the same day keeps the published accumulators and does not ask the AI again.
    summarise.mockClear()
    const published = { ...structuredClone(p), accumulators: [{ size: 6, status: 'built', legs: [] }], accumulatorsMeta: { builtAt: 'morning' } }
    published.sports[0].matches[0].forecasts = { market: { probs: [0.5, 0.3, 0.2], createdAt: 'morning' } }
    const later = await run({ dateISO: '2026-12-04', out: join(dir, 'p3.json'), save, load: async () => published, aiKey: 'k', aiModel: 'm', summarise, db: memDb(), env: {} })
    expect(summarise).not.toHaveBeenCalled()
    expect(later.accumulatorsMeta).toEqual({ builtAt: 'morning' })
    expect(later.sports[0].matches[0].forecasts.market.createdAt).toBe('morning') // the first run's forecast

    // IMP-12-2: tickets posted while the AI was rate-limited get their missing summaries on a
    // later run; the tickets, their legs and the posting time stay as published.
    const missing = { ...structuredClone(published), accumulators: [{ id: 'a6', size: 6, status: 'built', legs: [{ sport: published.sports[0].key, matchId: published.sports[0].matches[0].id }], ai: null }], accumulatorsMeta: { builtAt: 'midnight', ai: { status: 'error', count: 0, model: 'm', error: '6: rate_limited' } } }
    const refill = vi.fn(async (list) => { list[0].ai = { summary: 'Six legs.', model: 'm' }; return { status: 'ok', count: 1, model: 'm' } })
    const filled = await run({ dateISO: '2026-12-04', out: join(dir, 'p3b.json'), save, load: async () => missing, aiKey: 'k', aiModel: 'm', summarise: refill, db: memDb(), env: {} })
    expect(refill).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ onlyMissing: true }))
    expect(filled.accumulators[0]).toMatchObject({ id: 'a6', legs: [{ matchId: published.sports[0].matches[0].id }], ai: { summary: 'Six legs.' } })
    expect(filled.accumulatorsMeta).toMatchObject({ builtAt: 'midnight', ai: { status: 'ok', count: 1, retriedAt: expect.any(String) } })
    // no key on this run: nothing is attempted and the earlier report stands
    refill.mockClear()
    const noKey = await run({ dateISO: '2026-12-04', out: join(dir, 'p3c.json'), save, load: async () => structuredClone(missing), aiKey: '', summarise: refill, db: memDb(), env: {} })
    expect(refill).not.toHaveBeenCalled()
    expect(noKey.accumulatorsMeta.ai.status).toBe('error')
    // V-5, on Vercel: published tickets missing summaries are left to the summaries step.
    const deferred = await run({ dateISO: '2026-12-04', out: join(dir, 'p3d.json'), save, load: async () => structuredClone(missing), aiKey: 'k', summarise: refill, db: memDb(), env: {}, deferSummaries: true })
    expect(refill).not.toHaveBeenCalled()
    expect(deferred.accumulatorsMeta.ai.status).toBe('error')

    // EXCL-05: an excluded match leaves the slate on every run, and published tickets that
    // held it are rebuilt (and summarised again) rather than kept.
    const holding = { ...structuredClone(published), accumulators: [{ size: 6, status: 'built', legs: [{ sport: 'basketball', matchId: 'celtics-vs-knicks' }] }] }
    const cleaned = await run({ dateISO: '2026-12-04', out: join(dir, 'p4.json'), save, load: async () => holding, aiKey: 'k', aiModel: 'm', summarise, db: memDb(), env: {}, excluded: [{ id: 'celtics-vs-knicks', sport: 'basketball' }] })
    expect(cleaned.sports.map((x) => x.key)).toEqual(['football'])
    expect(cleaned.totals.matches).toBe(1)
    expect(cleaned.accumulators.some((acc) => acc.legs?.some((l) => l.matchId === 'celtics-vs-knicks'))).toBe(false)
    expect(cleaned.accumulatorsMeta.excludedMatches).toEqual(['basketball|celtics-vs-knicks'])
    // Why they were rebuilt, and when the replaced ones were posted (shown with the tickets).
    expect(cleaned.accumulatorsMeta.rebuilt).toEqual({ reason: 'excluded', previousBuiltAt: holding.accumulatorsMeta.builtAt })
    expect(holding.accumulatorsMeta.builtAt).toEqual(expect.any(String))
    const gone = { ...structuredClone(published), accumulators: [{ size: 6, status: 'built', legs: [{ sport: 'football', matchId: 'no-such-match' }] }] }
    const fixed = await run({ dateISO: '2026-12-04', out: join(dir, 'p4c.json'), save, load: async () => gone, aiKey: 'k', aiModel: 'm', summarise, db: memDb(), env: {} })
    expect(fixed.accumulatorsMeta.rebuilt).toEqual({ reason: 'invalid', previousBuiltAt: gone.accumulatorsMeta.builtAt })
    expect(summarise).toHaveBeenCalled()
    // V-5: newly built tickets with summaries deferred: the model is asked for nothing now.
    summarise.mockClear()
    await run({ dateISO: '2026-12-04', out: join(dir, 'p4b.json'), save, load: async () => structuredClone(holding), aiKey: 'k', aiModel: 'm', summarise, db: memDb(), env: {}, excluded: [{ id: 'celtics-vs-knicks', sport: 'basketball' }], deferSummaries: true })
    expect(summarise).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ deadline: 0 }))
    summarise.mockClear()

    // All bettingexpert sports failing → error; some failing → partial.
    stubNetwork([['https://www.bettingexpert.com/football', bettingexpertHtml('football', [['a-vs-b', '1:00', 'A', 'B']])]])
    expect((await fetchAllFixtures()).report.status).toBe('partial')
    stubNetwork([])
    expect((await fetchAllFixtures()).report.status).toBe('error')

    // Odds API configured: counts events, reports failures.
    process.env.THE_ODDS_API_KEY = 'k'
    stubNetwork([
      ['https://api.the-odds-api.com/v4/sports?', [
        { key: 'basketball_nba', group: 'Basketball', active: true }, { key: 'cricket_ipl', group: 'Cricket', active: true },
        { key: 'soccer_epl', group: 'Soccer', active: true }, { key: 'soccer_korea_kleague1', group: 'Soccer', active: true }, // not configured: never requested
      ]],
      [/\/sports\/soccer_epl\/odds\?(?=.*markets=h2h%2Ctotals)(?=.*regions=uk&)/, [{ home_team: 'Arsenal', away_team: 'Chelsea', commence_time: '2026-12-05T15:00:00Z', bookmakers: [{ markets: [
        { key: 'h2h', outcomes: [{ name: 'Arsenal', price: 1.8 }, { name: 'Chelsea', price: 4.5 }, { name: 'Draw', price: 3.7 }] },
        { key: 'totals', outcomes: [{ name: 'Over', point: 2.5, price: 1.9 }, { name: 'Under', point: 2.5, price: 1.95 }] },
      ] }] }]],
      ['https://api.the-odds-api.com/v4/sports/basketball_nba/odds', [{ home_team: 'A', away_team: 'B', commence_time: '2026-12-05T19:00:00Z', bookmakers: [{ markets: [{ key: 'h2h', outcomes: [{ name: 'A', price: 1.5 }, { name: 'B', price: 2.5 }] }] }] }, { home_team: 'C', away_team: 'D', commence_time: '2026-12-05T20:00:00Z' }]],
    ])
    const extras = { football: new Map(), basketball: new Map(), cricket: new Map() }
    const fetchFn = vi.mocked(globalThis.fetch)
    expect(await addOddsApi(extras, { now: new Date('2026-12-05T12:00:00Z') })).toMatchObject({ status: 'ok', count: 2 })
    expect(extras.football.get('arsenal|chelsea')).toMatchObject({ totals: { line: 2.5 }, goals: { model: 'dc' } })
    expect(fetchFn.mock.calls.some(([u]) => String(u).includes('kleague'))).toBe(false)
    stubNetwork([['https://api.the-odds-api.com/v4/sports?', { status: 500, body: 'x' }]])
    expect(await addOddsApi(extras, { now: new Date('2026-12-05T12:00:00Z') })).toMatchObject({ status: 'error' })
  }, 60000)
})

describe('settle run', () => {
  it('settles, saves changed slates, materialises and always closes the store', async () => {
    quiet()
    const { run } = await import('../../scripts/settle.mjs')
    stubNetwork([[/eventsday\.php\?d=2026-12-02/, { events: [{ strHomeTeam: 'Arsenal', strAwayTeam: 'Chelsea', intHomeScore: '1', intAwayScore: '0', strStatus: 'FT' }] }]])
    const slates = { '2026-12-02': slate('2026-12-02'), '2026-12-01': slate('2026-12-01', [{ key: 'football', matches: [match({ home: 'X', away: 'Y' })] }]) }
    const store = {
      getClient: vi.fn(),
      listDates: vi.fn(async () => ['2026-12-02', '2026-12-01', '2026-11-30']),
      getSlate: vi.fn(async (d) => slates[d] ?? null),
      saveSlate: vi.fn(),
      saveLedgerDay: vi.fn(),
      closeStore: vi.fn(),
    }
    const dir = await mkdtemp(join(tmpdir(), 'bp-'))
    expect(await run({ dataDir: dir, store })).toMatchObject({ settled: 1, backfilled: 0, days: 2 })
    expect(store.saveSlate).toHaveBeenCalledTimes(1)
    expect(store.saveSlate.mock.calls[0][1].sports[0].matches[0].result.status).toBe('won')
    expect(store.closeStore).toHaveBeenCalled()

    const empty = { ...store, listDates: async () => [], closeStore: vi.fn() }
    expect(await run({ dataDir: dir, store: empty })).toEqual({ settled: 0, backfilled: 0, days: 0 })
    expect(empty.closeStore).toHaveBeenCalled()

    const broken = { ...store, listDates: async () => { throw new Error('redis down') }, closeStore: vi.fn() }
    await expect(run({ dataDir: dir, store: broken })).rejects.toThrow('redis down')
    expect(broken.closeStore).toHaveBeenCalled()
  }, 15000)

  it('V-7: with dataDir null it settles and saves to Redis but writes no files', async () => {
    quiet()
    const { run } = await import('../../scripts/settle.mjs')
    stubNetwork([[/eventsday\.php\?d=2026-12-02/, { events: [{ strHomeTeam: 'Arsenal', strAwayTeam: 'Chelsea', intHomeScore: '1', intAwayScore: '0', strStatus: 'FT' }] }]])
    const store = {
      getClient: vi.fn(),
      listDates: vi.fn(async () => ['2026-12-02']),
      getSlate: vi.fn(async () => slate('2026-12-02')),
      saveSlate: vi.fn(),
      saveLedgerDay: vi.fn(),
      closeStore: vi.fn(),
    }
    // A path built from null would throw (join(null, …)), so resolving proves nothing was written.
    expect(await run({ dataDir: null, store })).toMatchObject({ settled: 1, backfilled: 0, days: 1 })
    expect(store.saveSlate).toHaveBeenCalledTimes(1)
  }, 15000)

  it('logs result-source errors', async () => {
    quiet()
    const { run } = await import('../../scripts/settle.mjs')
    stubNetwork([[/eventsday/, { status: 403, body: 'no' }]])
    const store = { getClient: vi.fn(), listDates: async () => ['2026-12-01'], getSlate: async () => slate('2026-12-01'), saveSlate: vi.fn(), saveLedgerDay: vi.fn(), closeStore: vi.fn() }
    await run({ dataDir: await mkdtemp(join(tmpdir(), 'bp-')), store })
    // Iteration 74: a structured line (scripts/lib/step-log.mjs), with the count as a field.
    expect(logLines()).toContainEqual(expect.objectContaining({ level: 'warn', step: 'settle', msg: expect.stringMatching(/result-source error/), sourceErrors: expect.any(Number) }))
  }, 15000)
})

describe('ingestion jobs and source switches (B10)', () => {
  const net = (smArticle = sportsMoleArticle('Arsenal', 2, 0, 'Chelsea'), saPage = '<html><body>no predictions</body></html>') => stubNetwork([
    [/sportsmole\.co\.uk\/football\/premier-league/, smArticle],
    ['https://www.sportsmole.co.uk/football/preview/', sportsMoleIndex([['arsenal', 'chelsea']])],
    ['https://www.sportskeeda.com/', { status: 503, body: 'down' }],
    ['https://www.bettingexpert.com/football', bettingexpertHtml('football', [['arsenal-vs-chelsea', '15:00', 'Arsenal', 'Chelsea']])],
    ['https://www.bettingexpert.com/', bettingexpertHtml('x', [])],
    ['https://www.statarea.com/', saPage],
    ['https://www.soccervital.com/', '<html><body>no games</body></html>'],
  ])
  const go = async (db, extra = {}) => {
    const { run } = await import('../../scripts/fetch-predictions.mjs')
    const dir = await mkdtemp(join(tmpdir(), 'bp-'))
    return run({ dateISO: '2026-12-04', out: join(dir, 'p.json'), save: vi.fn(), load: async () => null, aiKey: '', env: {}, ...extra, db: async () => db })
  }
  beforeEach(() => { quiet(); process.env.HTTP_BACKOFF_MS = '0' })
  afterEach(() => { delete process.env.HTTP_BACKOFF_MS })

  it('ING-02/09 a disabled source is never contacted; one missing its key is not configured', async () => {
    const db = createDb(memoryKv(), { log: { warn: () => {} } })
    await db.setSetting('sources.disabled', ['sk'])
    const fetchFn = net()
    const p = await go(db)
    const hosts = fetchFn.mock.calls.map(([u]) => new URL(u).hostname)
    expect(hosts.some((h) => h.includes('sportskeeda'))).toBe(false)
    expect(hosts.some((h) => h.includes('the-odds-api'))).toBe(false)
    expect(p.ingest.providers.sk).toMatchObject({ status: 'disabled', count: 0 })
    expect(p.ingest.providers.oddsapi).toMatchObject({ status: 'not_configured', count: 0 })
    expect(p.ingest.providers.sm).toMatchObject({ status: 'ok', count: 1 })
  })

  it('records what it posted after saving it, and a failure to do so never fails the run (iteration 195)', async () => {
    quiet()
    const { run } = await import('../../scripts/fetch-predictions.mjs')
    stubNetwork([['https://www.bettingexpert.com/', bettingexpertHtml('x', [])]])
    /** @type {string[]} */
    const order = []
    const opts = { dateISO: '2026-12-04', out: null, load: async () => null, aiKey: '', env: {}, close: async () => { order.push('close') }, requireSave: true, save: async () => { order.push('save') } }
    const posted = { listPosted: async () => { order.push('list'); return [] }, appendPosted: async () => { order.push('append'); return true } }
    await run({ ...opts, db: memDb(), posted })
    expect(order.slice(0, 2)).toEqual(['save', 'list'])
    expect(order.at(-1)).toBe('close')
    await expect(run({ ...opts, db: memDb(), posted: { ...posted, listPosted: () => Promise.reject(new Error('down')) } })).resolves.toBeTruthy()
    order.length = 0
    await expect(run({ ...opts, db: memDb(), posted, save: () => Promise.reject(new Error('down')) })).rejects.toThrow('not saved')
    expect(order).toEqual(['close']) // nothing unsaved is recorded
  })

  it('go-live review (2026-12-22): under SOURCE_TERMS=enforce the sources whose terms forbid this use are never contacted, unless permitted', async () => {
    const db = createDb(memoryKv(), { log: { warn: () => {} } })
    const side = (cls, name) => `<div class='${cls}'><div class='goals'>-</div><div class='name'><a href='#'>${name}</a></div></div>`
    const HOSTS = { '04': 'Fulham', '05': 'Everton', '06': 'Burnley' }
    const saTips = (/** @type {'04' | '05' | '06'} */ day) => `<div class='competition'><div class='name'>ENGLAND - PREMIER LEAGUE</div><div class='match' id='1'><div class='date'><div class='marker'>&nbsp;</div>2026-12-${day} 19:30</div><div class='tip'><div class='ownheader'>TIP</div><div class='value'><div class='typeb'>1</div></div></div>${side('hostteam', HOSTS[day])}${side('guestteam', `${HOSTS[day]} Rivals`)}</div></div>`
    const saPages = /** @type {const} */ (['05', '06', '04']).map((d) => [`https://www.statarea.com/predictions/date/2026-12-${d}`, saTips(d)])
    const fetchFn = stubNetwork(saPages)
    const save = vi.fn()
    const p = await go(db, { env: { SOURCE_TERMS: 'enforce' }, save })
    // Iteration 127: Statarea's pages for the next two days fill those days' slates.
    expect(save.mock.calls.map(([d, s]) => [d, s.sports.flatMap((x) => x.matches.map((m) => m.home))])).toEqual([
      ['2026-12-05', ['Everton']], ['2026-12-06', ['Burnley']], ['2026-12-04', ['Fulham']],
    ])
    const hosts = fetchFn.mock.calls.map(([u]) => new URL(u).hostname)
    for (const h of ['bettingexpert', 'sportsmole', 'soccervital']) expect(hosts.some((x) => x.includes(h))).toBe(false)
    // Sources whose terms allow this use still run.
    expect(hosts.some((x) => x.includes('statarea'))).toBe(true)
    for (const id of ['bettingexpert', 'bet', 'sm', 'sv']) expect(p.ingest.providers[id]).toMatchObject({ status: 'restricted', count: 0 })
    expect(p.ingest.providers.sa.status).not.toBe('restricted')
    // Live 2026-12-25: with the fixture lists off, the permitted sources' matches were dropped
    // and the site was empty.
    expect(p.ingest.providers.sa.count).toBeGreaterThan(0)
    expect(p.totals.matches).toBeGreaterThan(0)
    expect(p.sports.flatMap((s) => s.matches.flatMap((m) => m.tips.map((t) => t.source)))).toContain('sa')

    // Written permission recorded in SOURCES_PERMITTED turns a source back on.
    const again = net()
    const q = await go(db, { env: { SOURCE_TERMS: 'enforce', SOURCES_PERMITTED: 'sm' } })
    expect(again.mock.calls.some(([u]) => new URL(u).hostname.includes('sportsmole'))).toBe(true)
    expect(q.ingest.providers.sm).toMatchObject({ status: 'ok', count: 1 })
    expect(q.ingest.providers.sv.status).toBe('restricted')
  })

  it('ING-03 each run writes a job with per-source status, counts, duration, retries and errors', async () => {
    const db = createDb(memoryKv(), { log: { warn: () => {} } })
    net()
    const p = await go(db)
    const [job] = await db.listJobs(5)
    expect(job).toMatchObject({ id: p.ingest.jobId, type: 'fetch', status: 'partial', meta: { date: '2026-12-04', totals: p.totals } })
    expect(job.durationMs).toBeGreaterThanOrEqual(0)
    const sources = /** @type {Record<string, { retries: number }>} */ (job.meta.sources)
    expect(sources.sm).toMatchObject({ status: 'ok', count: 1, retries: 0, ms: expect.any(Number) })
    // Sportskeeda answered 503: retried (2 retries per request), then recorded as an error.
    expect(sources.sk).toMatchObject({ status: 'error', count: 0 })
    expect(sources.sk.retries).toBeGreaterThan(0)
    expect(job.error).toMatch(/^sk: /)
    // Every source has an entry, including switched-off ones.
    expect(Object.keys(job.meta.sources).sort()).toEqual(['bet', 'bettingexpert', 'curated', 'footballdata', 'oddsapi', 'sa', 'sk', 'sm', 'sv'])
    // A run where every source that ran failed is an error and is kept among failures.
    await db.setSetting('sources.disabled', ['sm', 'bettingexpert', 'bet', 'sa', 'sv'])
    await go(db)
    expect((await db.listJobs(5, { failures: true })).map((j) => j.status)).toEqual(['error'])
  })

  it('a match Statarea\'s page for the day marks postponed is marked on the slate and kept off the tickets (live 2026-12-13)', async () => {
    const db = createDb(memoryKv(), { log: { warn: () => {} } })
    net(undefined, "<div class='competition'><div class='header'><div class='name'>ENGLAND - PREMIER LEAGUE</div></div><div class='cmatch'><div class='time'>15:00</div><div class='result'><div class='cancel'>post</div><div class='goals'>-:-</div></div><div class='teams'><a href='#'>Arsenal</a> - <a href='#'>Chelsea</a></div></div>")
    const p = await go(db)
    const ars = p.sports.find((x) => x.key === 'football').matches.find((m) => m.home === 'Arsenal')
    expect(ars.postponed).toMatchObject({ source: 'Statarea', competition: 'ENGLAND - PREMIER LEAGUE' })
    expect(ars.result).toBeFalsy()
    expect(p.accumulators.flatMap((a) => a.legs ?? []).some((l) => l.matchId === ars.id)).toBe(false)
    expect(logLines()).toContainEqual(expect.objectContaining({ level: 'info', step: 'fetch', msg: '1 match(es) postponed per Statarea' }))
  })

  it('ING-05 a page that stops parsing is degraded, not empty, and the other sources still ingest', async () => {
    const db = createDb(memoryKv(), { log: { warn: () => {} } })
    net()
    await go(db)
    net('<html><body>The layout changed: no verdict here</body></html>')
    const p = await go(db)
    expect(p.ingest.providers.sm).toMatchObject({ status: 'degraded', count: 0, error: expect.stringMatching(/returned 1\. The page layout may have changed/) })
    expect(p.ingest.providers.bettingexpert).toMatchObject({ status: 'ok', count: 1 })
    const [job] = await db.listJobs(1)
    expect(job.status).toBe('partial')
    expect(job.error).toMatch(/sm: Returned no items/)
  })

  it('without the database the slate is still built, with every source enabled', async () => {
    net()
    const { run } = await import('../../scripts/fetch-predictions.mjs')
    const dir = await mkdtemp(join(tmpdir(), 'bp-'))
    const p = await run({ dateISO: '2026-12-04', out: join(dir, 'p.json'), save: vi.fn(), load: async () => null, aiKey: '', env: {}, db: async () => { throw new Error('down') } })
    expect(p.ingest.jobId).toBeUndefined()
    expect(p.ingest.providers.sm.status).toBe('ok')
  })

  it('jobStatus and markDrift', async () => {
    const { jobStatus, markDrift } = await import('../../scripts/fetch-predictions.mjs')
    expect(jobStatus({ a: { status: 'disabled' }, b: { status: 'not_configured' } })).toBe('skipped')
    expect(jobStatus({ a: { status: 'ok' }, b: { status: 'empty' } })).toBe('ok')
    expect(jobStatus({ a: { status: 'ok' }, b: { status: 'degraded' } })).toBe('partial')
    expect(jobStatus({ a: { status: 'error' }, b: { status: 'disabled' } })).toBe('error')
    const prev = { startedAt: 'T0', meta: { sources: { a: { count: 3 }, b: { count: 0 } } } }
    expect(markDrift({ a: { status: 'empty', count: 0 }, b: { status: 'empty', count: 0 }, c: { status: 'empty', count: 0 } }, prev)).toMatchObject({ a: { status: 'degraded' }, b: { status: 'empty' }, c: { status: 'empty' } })
    expect(markDrift({ a: { status: 'empty', count: 0 } }, null).a.status).toBe('empty')
    // Live 2026-12-13 23:06: SoccerVital listed the day's games, all kicked off: not drift.
    expect(markDrift({ a: { status: 'empty', count: 0, listed: 12 } }, prev).a.status).toBe('empty')
  })
})

describe('fixture identity, provenance and history (B10 slice 2)', () => {
  const AT = '2026-12-04T06:00:00.000Z'
  const fix = (slug, home, away, extra = {}) => ({ slug, home, away, kickoff: '15:00', link: `https://www.bettingexpert.com/football/${slug}`, ...extra })
  const entry = (home, away, tips, extra = {}) => ({ home, away, link: `https://src.test/${home}-${away}`, tips, ...extra })

  // Live 2026-12-13: Western Sydney v Wellington, listed by no fixture source, took Sportskeeda's
  // missing time and lost SoccerVital's stated 08:00 UTC.
  it('an unlisted match covered by two sources keeps the kick-off and competition the later one states', () => {
    const extras = new Map([
      ['westernsydneywanderersfc|wellingtonphoenix', entry('Western Sydney Wanderers FC', 'Wellington Phoenix', [tip('sk', 'Match Result', 'Draw')], { matchDate: '2026-12-13' })],
      ['westernsydneywanderers|wellingtonphoenix', entry('Western Sydney Wanderers', 'Wellington Phoenix', [tip('sv', 'Total Goals', 'Over 2.5')], { kickoffUtc: '2026-12-13T08:00:00.000Z', kickoff: '08:00', league: 'A-League' })],
    ])
    const ms = buildSportMatches(football, [], extras, '2026-12-13', AT)
    expect(ms).toHaveLength(1)
    expect(ms[0]).toMatchObject({ kickoff: '08:00', kickoffUtc: '2026-12-13T08:00:00.000Z', league: 'A-League' })
    expect(ms[0].matchDate).toBeUndefined()
    expect(ms[0].tips.map((t) => t.source)).toEqual(expect.arrayContaining(['sk', 'sv']))
  })

  it('ING-06 two sources spelling the teams differently become one match with both providers\' tips', () => {
    const extras = new Map([
      ['manutd|wolves', entry('Man Utd', 'Wolves', [tip('sm', 'Match Result', 'Man Utd to win')])],
      ['wolverhamptonwanderers|manchesterunited', entry('Wolverhampton Wanderers', 'Manchester United', [tip('sk', 'Correct Score', '0-2')])],
      ['manchestercity|wolves', entry('Manchester City', 'Wolves', [tip('sk', 'Match Result', 'Manchester City to win')])],
    ])
    const ms = buildSportMatches(football, [fix('manchester-united-vs-wolverhampton-wanderers', 'Manchester United', 'Wolverhampton Wanderers')], extras, '2026-12-04', AT)
    expect(ms).toHaveLength(2) // the City match stays its own (unlisted) match
    const [mu, city] = ms
    expect(mu.tips.map((t) => [t.source, t.market, t.pick])).toEqual([['sm', 'Match Result', 'Manchester United to win'], ['sk', 'Correct Score', '2-0']]) // reversed listing oriented; IMP-04-5: "Man Utd to win" named no fixture team and would have been graded void
    expect(mu.hasExpert).toBe(true)
    expect(city).toMatchObject({ home: 'Manchester City', away: 'Wolves' })
  })

  it('ING-06 kick-offs known in UTC must agree within 15 minutes (football: on the same date, IMP-05-6)', () => {
    const extras = new Map([['a|b', entry('Arsenal', 'Chelsea', [tip('oddsapi', 'Match Result', 'Arsenal to win')], { kickoffUtc: '2026-12-04T17:30:00.000Z' })]])
    const far = buildSportMatches(football, [fix('arsenal-vs-chelsea', 'Arsenal', 'Chelsea', { kickoffUtc: '2026-12-06T15:00:00.000Z' })], extras, '2026-12-04', AT)
    expect(far).toHaveLength(2) // a different meeting: another date
    expect(new Set(far.map((m) => m.id)).size).toBe(2) // and never the same id
    // Football has no double-headers: a time the sources disagree on (a time-zone slip, a
    // rescheduled kick-off) on the same date is still the one match.
    const sameDay = buildSportMatches(football, [fix('arsenal-vs-chelsea', 'Arsenal', 'Chelsea', { kickoffUtc: '2026-12-04T15:00:00.000Z' })], extras, '2026-12-04', AT)
    expect(sameDay).toHaveLength(1)
    const near = buildSportMatches(football, [fix('arsenal-vs-chelsea', 'Arsenal', 'Chelsea', { kickoffUtc: '2026-12-04T17:20:00.000Z' })], extras, '2026-12-04', AT)
    expect(near).toHaveLength(1)
    expect(near[0].kickoffUtc).toBe('2026-12-04T17:20:00.000Z')
  })

  it('ING-06 the same unlisted match from two sources is added once', () => {
    const extras = new Map([
      ['psg|lyon', entry('PSG', 'Lyon', [tip('sm', 'Match Result', 'PSG to win')])],
      ['parissaintgermain|lyon', entry('Paris Saint-Germain', 'Lyon', [tip('sk', 'Match Result', 'Paris Saint-Germain to win'), tip('sk', 'Correct Score', '3-1')])],
      ['lyon|psg', entry('Lyon', 'PSG', [tip('sk', 'Correct Score', '1-3')])],
    ])
    const ms = buildSportMatches(football, [], extras, '2026-12-04', AT)
    expect(ms).toHaveLength(1)
    // The reversed entry's 1-3 becomes 3-1, the same tip, and is stored once (ING-07).
    expect(ms[0].tips.map((t) => [t.source, t.pick])).toEqual([['sm', 'PSG to win'], ['sk', 'Paris Saint-Germain to win'], ['sk', '3-1']])
  })

  it('ING-07/08/10 tips are stored once, with canonical markets, their page and retrieval time', () => {
    const extras = new Map([['arsenal|chelsea', entry('Arsenal', 'Chelsea', [
      { source: 'sk', market: 'BTTS', pick: 'Yes', odds: null, oddsKind: null },
      { source: 'sk', market: 'Both teams to score', pick: 'yes', odds: null, oddsKind: null },
      { source: 'sk', market: 'Over/Under', pick: 'Over 2.5', odds: null, oddsKind: null, sourceUrl: 'https://src.test/own', retrievedAt: 'earlier' },
    ])]])
    const [m] = buildSportMatches(football, [fix('arsenal-vs-chelsea', 'Arsenal', 'Chelsea')], extras, '2026-12-04', AT)
    expect(m.tips.map((t) => [t.market, t.pick, t.sourceUrl, t.retrievedAt])).toEqual([
      ['Both Teams To Score', 'Yes', 'https://src.test/Arsenal-Chelsea', AT],
      ['Total Goals', 'Over 2.5', 'https://src.test/own', 'earlier'],
    ])
    expect(withProvenance({ source: 'fw', market: 'x', pick: 'y' }, null, AT)).toMatchObject({ sourceUrl: SOURCES.fw.url, retrievedAt: AT })
    expect(withProvenance({ source: 'nobody', market: 'x', pick: 'y' }, null, AT).sourceUrl).toBeNull()
  })

  it('ING-08 every stored prediction from a run carries its source, page and retrieval time', async () => {
    quiet()
    stubNetwork([
      [/sportsmole\.co\.uk\/football\/premier-league/, sportsMoleArticle('Arsenal', 2, 0, 'Chelsea')],
      ['https://www.sportsmole.co.uk/football/preview/', sportsMoleIndex([['arsenal', 'chelsea']])],
      ['https://www.bettingexpert.com/football', bettingexpertHtml('football', [['arsenal-vs-chelsea', '15:00', 'Arsenal', 'Chelsea']])],
    ])
    const { run } = await import('../../scripts/fetch-predictions.mjs')
    const dir = await mkdtemp(join(tmpdir(), 'bp-'))
    const p = await run({ dateISO: '2026-12-04', out: join(dir, 'p.json'), save: vi.fn(), load: async () => null, aiKey: '', env: {}, db: memDb() })
    const tips = p.sports.flatMap((sp) => sp.matches.flatMap((m) => m.tips))
    expect(tips.length).toBeGreaterThan(0)
    for (const t of tips) {
      expect(t.source).toBeTruthy()
      expect(t.sourceUrl).toMatch(/^https:\/\/www\.sportsmole\.co\.uk\/football\/premier-league\/preview\/arsenal-vs-chelsea/)
      expect(Date.parse(t.retrievedAt)).toBeGreaterThan(0)
    }
  })

  it('ING-08 history across refreshes: first seen kept, replaced and withdrawn tips recorded, unreached sources kept', () => {
    const prev = [
      { ...tip('sm', 'Match Result', 'Arsenal to win'), retrievedAt: 'T1' },
      { ...tip('sm', 'Correct Score', '2-0'), retrievedAt: 'T1' },
      { ...tip('sm', 'Total Goals', 'Over 2.5'), retrievedAt: 'T1' },
      { ...tip('sk', 'Match Result', 'Draw'), retrievedAt: 'T1' },
      { ...tip('model', 'Match Result', 'Arsenal to win', { modelVersion: undefined }) }, // retired placeholder
    ]
    const next = [
      { ...tip('sm', 'Match Result', 'Arsenal to win'), retrievedAt: 'T2' },
      { ...tip('sm', 'Correct Score', '1-0'), retrievedAt: 'T2' },
    ]
    const { tips, history } = mergeTipHistory(prev, next, 'T2')
    expect(tips.map((t) => [t.source, t.pick, t.firstSeenAt, t.retrievedAt])).toEqual([
      ['sm', 'Arsenal to win', 'T1', 'T2'], ['sm', '1-0', undefined, 'T2'], ['sk', 'Draw', undefined, 'T1'],
    ])
    expect(history.map((t) => [t.pick, t.replacedAt, t.withdrawnAt])).toEqual([['2-0', 'T2', undefined], ['Over 2.5', undefined, 'T2']])
    expect(mergeTipHistory(undefined, undefined, 'T')).toEqual({ tips: [], history: [] })
  })

  it('carryForward keeps tip history across runs and freezes a settled match\'s graded tips', () => {
    const m0 = (tips, extra = {}) => match({ id: 'ars-che', tips, ...extra })
    const prev = slate('2026-12-04', [{ key: 'football', name: 'Football', matches: [
      m0([tip('sm', 'Correct Score', '2-0', { retrievedAt: 'T1' })], { tipHistory: [{ ...tip('sm', 'Correct Score', '3-0'), replacedAt: 'T0' }] }),
      match({ id: 'done', tips: [tip('sm', 'Match Result', 'Arsenal to win')], result: { status: 'won', score: '1-0', tipResults: ['won'] } }),
    ] }])
    const next = slate('2026-12-04', [{ key: 'football', name: 'Football', matches: [
      m0([tip('sm', 'Correct Score', '1-0', { retrievedAt: 'T2' })]),
      match({ id: 'done', tips: [tip('sm', 'Match Result', 'Chelsea to win'), tip('sk', 'Match Result', 'Draw')] }),
    ] }])
    next.generatedAt = 'T2'
    carryForward(prev, next)
    const [live, done] = next.sports[0].matches
    expect(live.tips.map((t) => t.pick)).toEqual(['1-0'])
    expect(live.tipHistory.map((t) => [t.pick, t.replacedAt])).toEqual([['3-0', 'T0'], ['2-0', 'T2']])
    expect(done.tips.map((t) => t.pick)).toEqual(['Arsenal to win']) // aligned with tipResults
    expect(done.result.tipResults).toEqual(['won'])
  })

  it('ING-10 bettingexpert fixtures take the UTC kick-off and competition from schema.org data when present', () => {
    const ld = (url, start, org) => `<script id="sportEventSchema-1" type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'SportsEvent', startDate: start, url, organizer: { '@type': 'Organization', name: org } })}</script>`
    const html = bettingexpertHtml('football', [['mainz-05-vs-rb-leipzig', '16:30', 'Mainz 05', 'RB Leipzig'], ['a-vs-b', '17:00', 'A', 'B']])
      + ld('https://www.bettingexpert.com/football/mainz-05-vs-rb-leipzig', '2026-12-05T15:30:00.000Z', 'Bundesliga &amp; Co')
      + '<script type="application/ld+json">{not json</script>'
      + '<script type="application/ld+json">{"@type":"Organization","url":"https://x"}</script>'
      + ld('not a url', '2026-12-05T15:30:00.000Z', 'X')
    const [mainz, other] = parseFixtures(html, 'football')
    // The schema's "Z" clock is Danish time (2026-12-13): 15:30 in Copenhagen = 14:30 UTC.
    expect(mainz).toMatchObject({ kickoff: '16:30', kickoffUtc: '2026-12-05T14:30:00.000Z', league: 'Bundesliga & Co' })
    expect(other.kickoffUtc).toBeUndefined()
    expect(other.league).toBeUndefined()
    expect(parseEventSchemas('').size).toBe(0)
    const noDate = parseEventSchemas(ld('https://www.bettingexpert.com/football/x-vs-y', 'soon', 'L'))
    expect(noDate.get('/football/x-vs-y')).toEqual({ kickoffUtc: null, league: 'L', home: null, away: null })
    const [m] = buildSportMatches(football, [mainz], null, '2026-12-05', AT)
    expect(m).toMatchObject({ league: 'Bundesliga & Co', kickoffUtc: '2026-12-05T14:30:00.000Z' })
  })

  it('featured matches, in other card markup, come from their schema.org block and lead the list', () => {
    const ev = (slug, home, away, start = '2026-12-05T18:30:00.000Z') => `<script type="application/ld+json">${JSON.stringify({ '@type': 'SportsEvent', url: `https://www.bettingexpert.com/football/${slug}`, startDate: start, organizer: { name: 'Bundesliga' }, homeTeam: { name: home }, awayTeam: { name: away } })}</script>`
    const html = ev('mainz-05-vs-rb-leipzig', 'RB Leipzig', 'Mainz 05') // the slug's order is not the home side
      + ev('eintracht-frankfurt-vs-werder-bremen', 'Eintracht Frankfurt', 'Werder Bremen', 'not a date')
      + ev('a-vs-b', 'A', 'B') // also a normal card below: listed once
      + ev('news-article', 'X', 'Y') // not a match path
      + ev('c-vs-d', 'C', undefined) // no away team: skipped
      + bettingexpertHtml('football', [['a-vs-b', '17:00', 'A', 'B']])
    const fx = parseFixtures(html, 'football')
    expect(fx.map((f) => [f.slug, f.home, f.away, f.kickoff, f.kickoffUtc ?? null])).toEqual([
      ['mainz-05-vs-rb-leipzig', 'RB Leipzig', 'Mainz 05', '17:30', '2026-12-05T17:30:00.000Z'], // Danish 18:30
      ['eintracht-frankfurt-vs-werder-bremen', 'Eintracht Frankfurt', 'Werder Bremen', 'TBD', null],
      ['a-vs-b', 'A', 'B', '17:00', '2026-12-05T17:30:00.000Z'],
    ])
    expect(parseFixtures(html, 'football', 2)).toHaveLength(2)
    // A SportsMole verdict naming the teams more briefly now lands on the featured fixture.
    const extras = new Map([['frankfurt|werderbremen', { home: 'Frankfurt', away: 'Werder Bremen', link: 'https://sm.test/a', tips: [tip('sm', 'Match Result', 'Frankfurt to win')] }]])
    const ms = buildSportMatches(football, fx, extras, '2026-12-05', AT)
    expect(ms).toHaveLength(3)
    expect(ms[1]).toMatchObject({ id: 'eintracht-frankfurt-vs-werder-bremen', hasExpert: true })
    expect(ms[1].tips[0]).toMatchObject({ source: 'sm', sourceUrl: 'https://sm.test/a' })
  })
})
