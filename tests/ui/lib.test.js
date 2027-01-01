import { describe, it, expect, vi, afterEach } from 'vitest'
import { formatOdds as fmtOdds } from '../../shared/odds-format.mjs'
import {
  fmtDateLong, fmtDateShort, fmtDayMonth, fmtDateTime, fmtAgo, fmtProb, fmtPct, fmtInt, localISODate, slateToday,
} from '../../src/lib/format.js'
import {
  matchStatus, kickoffDay, enrichSlate, filterMatches, matchesQuery, filtersFromParams, activeFilterCount, filterFacets, slateKpis, disagrees, FILTER_DEFAULTS,
} from '../../src/lib/matches.js'
import { rollingAccuracy, toRows, recentlySettled, ciPct, ciText } from '../../src/lib/analytics.js'
import { fetchJson, loadWithFallback, loadHealth, slateUrls, mixedUrl, HttpError } from '../../src/lib/api.js'
import { linkLabel, sportMeta } from '../../src/lib/catalog.js'
import { normalizeSlate } from '../../shared/predictions.mjs'
import { slate, match, tip, partial } from '../fixtures.mjs'

/** @param {unknown} d @returns {d is { s: number }} */
const hasS = (d) => typeof d === 'object' && d !== null && 's' in d
/** @param {unknown} _d @returns {_d is never} */
const acceptNone = (_d) => false

afterEach(() => vi.unstubAllGlobals())

describe('format', () => {
  it('formats dates and times', () => {
    expect(fmtDateLong('2026-12-04')).toBe('Friday, 4 December 2026')
    expect(fmtDateShort('2026-12-04')).toBe('Fri 4 Dec')
    expect(fmtDayMonth('2026-12-04')).toBe('4 Dec')
    expect(fmtDateTime('2026-12-04T10:05:00')).toMatch(/4 Dec.*10:05/)
    for (const f of [fmtDateLong, fmtDateShort, fmtDayMonth, fmtDateTime]) expect(f(null)).toBe('—')
    expect(localISODate(new Date(2026, 0, 5))).toBe('2026-01-05')
    expect(localISODate()).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    // Today is the slates' day (Africa/Johannesburg, UTC+2), whatever the viewer's zone.
    expect(slateToday(new Date('2026-12-14T07:30:00Z'))).toBe('2026-12-14')
    expect(slateToday(new Date('2026-12-13T21:59:00Z'))).toBe('2026-12-13')
    expect(slateToday(new Date('2026-12-13T22:00:00Z'))).toBe('2026-12-14')
  })
  it('formats relative times', () => {
    const now = Date.parse('2026-12-04T12:00:00Z')
    expect(fmtAgo(null)).toBe('—')
    expect(fmtAgo('2026-12-04T11:59:30Z', now)).toBe('just now')
    expect(fmtAgo('2026-12-04T11:50:00Z', now)).toBe('10 min ago')
    expect(fmtAgo('2026-12-04T07:00:00Z', now)).toBe('5 h ago')
    expect(fmtAgo('2026-12-01T12:00:00Z', now)).toBe('3 d ago')
    expect(fmtAgo('2026-12-05T12:00:00Z', now)).toBe('just now')
    expect(fmtAgo(new Date().toISOString())).toBe('just now')
  })
  it('formats numbers', () => {
    expect(fmtProb(0.617)).toBe('62%')
    expect(fmtProb(undefined)).toBe('—')
    expect(fmtPct(61.5)).toBe('61.5%')
    expect(fmtPct(60)).toBe('60%')
    expect(fmtPct(null)).toBe('—')
    expect(fmtPct(-12.34)).toBe('−12.3%')
    expect(fmtPct(-100)).toBe('−100%')
    expect(fmtOdds(2)).toBe('2.00')
    expect(fmtOdds(3165090.567)).toBe('3,165,090.57')
    expect(fmtOdds(1.005)).toMatch(/^1\.0[01]$/)
    expect(fmtOdds(null)).toBe('—')
    expect(fmtInt(12345)).toBe('12,345')
    expect(fmtInt(undefined)).toBe('—')
  })
})

describe('catalog', () => {
  it('labels links and sports', () => {
    expect(linkLabel('https://www.bettingexpert.com/x')).toBe('bettingexpert')
    expect(linkLabel('https://www.sportsmole.co.uk/x')).toBe('SportsMole')
    expect(linkLabel('https://www.sportskeeda.com/x')).toBe('Sportskeeda')
    expect(linkLabel('https://the-odds-api.com')).toBe('The Odds API')
    expect(linkLabel('https://other')).toBe('Source')
    expect(linkLabel()).toBe('Source')
    expect(sportMeta('curling').name).toBe('curling')
    expect(sportMeta('football').draws).toBe(true)
  })
})

describe('matchStatus', () => {
  const now = new Date(2026, 11, 4, 15, 0)
  it('prefers the ledger result', () => {
    expect(matchStatus(partial({ result: { status: 'won' } }), '2026-12-04', now, '2026-12-04')).toBe('won')
  })
  it('derives upcoming / awaiting / scheduled from the listed kick-off', () => {
    expect(matchStatus(partial({ kickoff: '16:00' }), '2026-12-04', now, '2026-12-04')).toBe('upcoming')
    expect(matchStatus(partial({ kickoff: '14:00' }), '2026-12-04', now, '2026-12-04')).toBe('awaiting')
    expect(matchStatus(partial({ kickoff: 'TBD' }), '2026-12-04', now, '2026-12-04')).toBe('scheduled')
    expect(matchStatus(partial({}), '2026-12-04', now, '2026-12-04')).toBe('scheduled')
    expect(matchStatus(partial({ kickoff: '16:00' }), '2026-12-03', now, '2026-12-04')).toBe('awaiting')
    expect(matchStatus(partial({ kickoff: '16:00' }), '2026-12-05', now, '2026-12-04')).toBe('upcoming')
    expect(matchStatus(partial({ kickoff: '16:00' }), '2026-12-04', now)).toBe('awaiting')
  })
  it('IMP-02-6 a stated UTC kick-off decides: a match tomorrow on today\'s slate is upcoming, not awaiting', () => {
    const at = new Date('2026-12-07T21:00:00Z')
    const tomorrow = partial({ kickoff: '19:45', kickoffUtc: '2026-12-08T19:45:00.000Z' })
    expect(matchStatus(tomorrow, '2026-12-07', at, '2026-12-07')).toBe('upcoming')
    expect(matchStatus(tomorrow, '2026-12-07', at)).toBe('upcoming')
    expect(matchStatus(partial({ kickoff: '20:00', kickoffUtc: '2026-12-07T20:00:00.000Z' }), '2026-12-07', at, '2026-12-07')).toBe('awaiting')
    expect(matchStatus(partial({ ...tomorrow, result: { status: 'won' } }), '2026-12-07', at, '2026-12-07')).toBe('won')
  })
})

describe('no result source', () => {
  it('IMP-03-8 a tipped match no result source lists is "no_source" 48 h after kick-off, and not pending in the KPIs', () => {
    /** @type {Parameters<typeof matchStatus>[0]} */
    const m = partial({ kickoffUtc: '2026-12-04T20:00:00.000Z', resultSource: { provider: null }, tips: [] })
    expect(matchStatus(m, '2026-12-04', new Date('2026-12-05T20:00:00Z'), '2026-12-05')).toBe('awaiting')
    expect(matchStatus(m, '2026-12-04', new Date('2026-12-06T20:00:00Z'), '2026-12-06')).toBe('no_source')
    const k = slateKpis([{ status: 'no_source', tips: [{ source: 'sm' }] }, { status: 'awaiting', tips: [{ source: 'sm' }] }])
    expect(k).toMatchObject({ pending: 1, noSource: 1, awaiting: 1 })
  })
})

describe('kickoffDay', () => {
  it('IMP-02-7 names the day only when the stated kick-off is on another date than the slate', () => {
    expect(kickoffDay({ kickoffUtc: '2026-12-08T19:45:00.000Z' }, '2026-12-07')).toBe('8 Dec')
    expect(kickoffDay({ kickoffUtc: '2026-12-07T19:45:00.000Z' }, '2026-12-07')).toBeNull()
    expect(kickoffDay(partial({ kickoff: 'TBD' }), '2026-12-07')).toBeNull()
  })
})

function enriched() {
  const s = normalizeSlate(slate('2026-12-04', [
    {
      key: 'football', matches: [
        match({ id: 'a', kickoff: '18:00' }),
        match({ id: 'b', home: 'Leeds', away: 'Hull', kickoff: '12:00', tips: [tip('sm', 'Match Result', 'Hull to win'), tip('sk', 'Match Result', 'Leeds to win'), tip('model', 'Match Result', 'Leeds to win', { odds: 2, oddsKind: 'model-fair' })] }),
        match({ id: 'c', home: 'Bolton', away: 'Wigan', kickoff: 'TBD', result: { status: 'won', score: '1-0', tip: { source: 'sm', market: 'Match Result', pick: 'Bolton to win' } }, tips: [tip('sm', 'Match Result', 'Bolton to win')] }),
        match({ id: 'e', home: 'Stoke', away: 'Derby', kickoff: '11:00', result: { status: 'lost', score: '0-1', tip: { source: 'x', market: 'Gone', pick: 'Gone' } }, tips: [] }),
      ],
    },
    { key: 'basketball', matches: [match({ id: 'd', home: 'Celtics', away: 'Knicks', kickoff: '01:00', probsSource: 'market', tips: [tip('oddsapi', 'Moneyline', 'Celtics to win', { odds: 1.5, oddsKind: 'bookmaker' })] })] },
  ]))
  return enrichSlate(s, { now: new Date(2026, 11, 4, 15, 0), todayISO: '2026-12-04' })
}

describe('enrichSlate', () => {
  it('precomputes headline, consensus, sources and status, sorted by kick-off', () => {
    const ms = enriched()
    expect(ms.map((m) => m.id)).toEqual(['d', 'e', 'b', 'a', 'c'])
    const b = ms.find((m) => m.id === 'b')
    expect(b).toMatchObject({ status: 'awaiting', hasExpert: true, hasExternal: true, headlineOutcome: 'away', sportName: 'Football', draws: true })
    expect(b.consensus.status).toBe('split')
    expect(ms.find((m) => m.id === 'c').headline.pick).toBe('Bolton to win')
    expect(ms.find((m) => m.id === 'e').headline).toEqual({ source: 'x', market: 'Gone', pick: 'Gone' })
    expect(ms.find((m) => m.id === 'a').status).toBe('upcoming')
    expect(ms.find((m) => m.id === 'd')).toMatchObject({ hasMarket: true, hasOdds: true, hasExpert: false })
    expect(enrichSlate(null)).toEqual([])
    expect(enrichSlate({ slateDate: 'x' })).toEqual([])
    expect(enrichSlate({ slateDate: 'x', sports: [{ key: 'f' }] })).toEqual([])
  })
})

describe('match search', () => {
  const m = { home: 'Man City', away: 'Beşiktaş' }
  it('finds a match from both teams in any order, with "v", "vs" or "-" between them', () => {
    for (const q of ['man city', 'City Besiktas', 'Man City v Besiktas', 'besiktas vs man city', 'beşiktaş - man city']) expect(matchesQuery(m, q), q).toBe(true)
  })
  it('ignores accents and knows a team by its full name', () => {
    expect(matchesQuery(m, 'besiktas')).toBe(true)
    expect(matchesQuery(m, 'manchester city')).toBe(true)
  })
  it('needs every word, so another team or club does not match', () => {
    for (const q of ['arsenal', 'manchester united', 'city arsenal']) expect(matchesQuery(m, q), q).toBe(false)
    expect(matchesQuery(m, '  ')).toBe(true)
  })
})

describe('filters', () => {
  const ms = enriched()
  const f = (over) => filterMatches(ms, { ...FILTER_DEFAULTS, ...over }).map((m) => m.id).sort()

  it('filters by sport, team search and status', () => {
    expect(f({ sport: 'basketball' })).toEqual(['d'])
    expect(f({ q: '  hull ' })).toEqual(['b'])
    expect(f({ q: 'Hull v Leeds' })).toEqual(['b']) // either order, "v" between
    expect(f({ status: 'settled' })).toEqual(['c', 'e'])
    expect(f({ status: 'won' })).toEqual(['c'])
    expect(f({ status: 'upcoming' })).toEqual(['a'])
  })
  it('filters by source, type, outcome, market, agreement and odds', () => {
    expect(f({ source: 'oddsapi' })).toEqual(['d'])
    expect(f({ type: 'expert' })).toEqual(['b', 'c'])
    expect(f({ type: 'market' })).toEqual(['d'])
    expect(f({ type: 'model' })).toEqual(['a', 'e'])
    expect(f({ type: 'picked' })).toEqual(['a', 'b', 'c', 'd'])
    expect(f({ outcome: 'home' })).toEqual(['a', 'c', 'd'])
    expect(f({ market: 'Total Goals' })).toEqual(['a'])
    expect(f({ agreement: 'agree' })).toEqual(['c'])
    expect(f({ agreement: 'disagree' })).toEqual(['b'])
    expect(f({ agreement: 'none' })).toEqual(['a', 'd', 'e'])
    expect(f({ odds: 'with' })).toEqual(['d'])
    expect(f({ odds: 'without' })).toEqual(['a', 'b', 'c', 'e'])
  })
  it('filters to matches with a +EV price (Phase 3)', () => {
    const priced = enrichSlate(normalizeSlate(slate('2026-12-04', [{ key: 'football', name: 'Football', matches: [
      match({ id: 'v', probs: { home: 0.5, draw: 0.3, away: 0.2 }, probsSource: 'market', market: { best: { home: { price: 2.3, book: 'Book A' } }, intervals: { home: [0.47, 0.53] } } }),
      match({ id: 'n', probs: { home: 0.5, draw: 0.3, away: 0.2 }, probsSource: 'market', market: { best: { home: { price: 1.9, book: 'Book A' } }, intervals: { home: [0.47, 0.53] } } }),
      match({ id: 'm' }),
    ] }])), { todayISO: '2026-12-04', now: new Date('2026-12-04T09:00:00Z') })
    expect(priced.find((m) => m.id === 'v').value).toMatchObject({ outcome: 'home', verdict: 'positive' })
    expect(priced.find((m) => m.id === 'n').value).toBeNull()
    expect(filterMatches(priced, { ...FILTER_DEFAULTS, value: 'positive' }).map((m) => m.id)).toEqual(['v'])
    expect(filterMatches(priced, FILTER_DEFAULTS)).toHaveLength(3)
    expect(filtersFromParams(new URLSearchParams('value=positive')).value).toBe('positive')
    expect(filtersFromParams(new URLSearchParams('value=great')).value).toBe('all')
    expect(activeFilterCount({ ...FILTER_DEFAULTS, value: 'positive' })).toBe(1)
  })
  it('reads filters from the URL and counts active ones', () => {
    const fl = filtersFromParams(new URLSearchParams('sport=tennis&status=won&q=&odds=with'))
    expect(fl).toMatchObject({ sport: 'tennis', status: 'won', q: '', odds: 'with' })
    expect(activeFilterCount(fl)).toBe(2)
  })
  it('leaves a fixed filter at its default when the address names no such choice (live 2026-12-14)', () => {
    const fl = filtersFromParams(new URLSearchParams('sport=nonsense&status=xyz&type=%3Cb%3E&outcome=1&agreement=yes&odds=maybe&market=Total%20Goals&source=sm&q=Arsenal'))
    expect(fl).toEqual({ ...FILTER_DEFAULTS, market: 'Total Goals', source: 'sm', q: 'Arsenal' })
    expect(activeFilterCount(fl)).toBe(2)
    expect(filtersFromParams(new URLSearchParams('sport=football&status=no_source&type=model&outcome=draw&agreement=none&odds=without')))
      .toMatchObject({ sport: 'football', status: 'no_source', type: 'model', outcome: 'draw', agreement: 'none', odds: 'without' })
  })
  it('lists facets and detects disagreement', () => {
    expect(filterFacets(ms)).toEqual({ markets: ['Match Result', 'Moneyline', 'Total Goals'], sources: ['model', 'oddsapi', 'sk', 'sm'] })
    expect(disagrees({ status: 'unanimous', modelDisagrees: true })).toBe(true)
    expect(disagrees({ status: 'single' })).toBe(false)
  })
  it('computes slate KPIs from the matches', () => {
    const k = slateKpis(ms)
    expect(k).toMatchObject({ matches: 5, won: 1, lost: 1, void: 0, settled: 2, upcoming: 1, awaiting: 2, pending: 3, accuracy: 50, expertMatches: 2 })
    expect(k.external).toBe(4)
    expect(slateKpis([]).accuracy).toBeNull()
  })
})

describe('analytics', () => {
  it('computes rolling accuracy over a window', () => {
    const r = rollingAccuracy([{ date: '1', won: 1, lost: 1 }, { date: '2', won: 2, lost: 0 }, { date: '3' }], 2)
    expect(r.map((x) => x.accuracy)).toEqual([50, 75, 100])
    expect(rollingAccuracy([{ date: '1' }])[0].accuracy).toBeNull()
    expect(rollingAccuracy()).toEqual([])
    expect(r[1]).toMatchObject({ n: 4, ci: [expect.any(Number), expect.any(Number)] })
    expect(rollingAccuracy([{ date: '1' }])[0].ci).toBeNull()
  })
  it('gives a rate row its 95 % interval in whole percent, computing Wilson when the server sent none', () => {
    expect(ciPct({ won: 30, lost: 20 })).toEqual([46, 72])
    expect(ciPct({ won: 30, lost: 20, ci: [0.5, 0.7] })).toEqual([50, 70])
    expect(ciPct({ won: 0, lost: 0 })).toBeNull()
    expect(ciPct(null)).toBeNull()
    expect(ciText({ won: 30, lost: 20 })).toBe('95% CI 46–72%')
    expect(ciText({})).toBe('')
  })
  it('sorts rows by sample size then label', () => {
    expect(toRows({ b: { settled: 2 }, a: { settled: 2 }, c: { settled: 9 }, d: {} }).map((r) => r.key)).toEqual(['c', 'a', 'b', 'd'])
    expect(toRows(undefined)).toEqual([])
    expect(toRows({ x: { settled: 1 } }, (k) => k.toUpperCase())[0].label).toBe('X')
  })
  it('lists recently settled matches', () => {
    const ms = [
      { result: { settledAt: '2026-12-02' } }, { result: { settledAt: '2026-12-03' } }, { result: {} }, {},
    ]
    expect(recentlySettled(ms, 1)).toEqual([ms[1]])
  })
})

describe('api', () => {
  const res = (body, { status = 200, type = 'application/json' } = {}) => ({
    ok: status < 400, status, headers: { get: (/** @type {string} */ h) => (/type/i.test(h) ? type : null) }, json: async () => body,
  })

  it('fetchJson rejects errors and non-JSON (SPA HTML) responses', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u) => (u === '/a' ? res({ x: 1 }) : u === '/html' ? res('', { type: 'text/html' }) : res(null, { status: 503 }))))
    expect(await fetchJson('/a')).toEqual({ x: 1 })
    await expect(fetchJson('/html')).rejects.toThrow('Not JSON')
    await expect(fetchJson('/b')).rejects.toBeInstanceOf(HttpError)
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({}) })))
    await expect(fetchJson('/c')).rejects.toThrow('Not JSON')
  })

  it('loadWithFallback tries live then static and validates payloads', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u) => (u === '/api/x' ? res({ ok: 1 }) : res({ s: 1 }))))
    expect(await loadWithFallback('/api/x', ['/s'])).toEqual({ data: { ok: 1 }, origin: 'live' })
    expect(await loadWithFallback('/api/x', ['/s'], { accept: hasS })).toEqual({ data: { s: 1 }, origin: 'static' })
    vi.stubGlobal('fetch', vi.fn(async (u) => (u === '/api/x' ? res(null, { status: 500 }) : res({ s: 1 }))))
    expect((await loadWithFallback('/api/x', ['/s'])).origin).toBe('static')
    const err = await loadWithFallback('/api/x', ['/s'], { accept: acceptNone }).catch((e) => e)
    expect(err.message).toBe('No data source responded')
    expect(err.details).toHaveLength(2)
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    await expect(loadWithFallback('/api/x', ['/s'])).rejects.toThrow('No data source responded')
  })

  it('loadWithFallback stops at the API\'s own "no such slate" or "not a date" (live 2026-12-14)', async () => {
    const fn = vi.fn(async (u) => (u.startsWith('/api/') ? res({ error: u.includes('bad') ? 'invalid_date' : 'not_found' }, { status: u.includes('bad') ? 400 : 404 }) : res({ s: 1 })))
    vi.stubGlobal('fetch', fn)
    const nf = await loadWithFallback('/api/slate?date=2026-11-01', ['/s', '/t']).catch((e) => e)
    expect(nf).toMatchObject({ status: 404, code: 'not_found' })
    expect(fn).toHaveBeenCalledTimes(1) // no snapshot tried
    expect(await loadWithFallback('/api/bad', ['/s']).catch((e) => e)).toMatchObject({ status: 400, code: 'invalid_date' })
    // A 404 that is not the API's JSON (a static host) still falls back to the snapshot.
    vi.stubGlobal('fetch', vi.fn(async (u) => (u.startsWith('/api/') ? res('', { status: 404, type: 'text/html' }) : res({ s: 1 }))))
    expect((await loadWithFallback('/api/slate', ['/s'])).origin).toBe('static')
    // A JSON error body that cannot be read keeps no code.
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, headers: { get: () => 'application/json' }, json: async () => { throw new Error('bad json') } })))
    expect(await fetchJson('/api/x').catch((e) => e)).toMatchObject({ status: 404, code: null })
    // Iteration 73: a problem document with only the standard members still names its code.
    vi.stubGlobal('fetch', vi.fn(async (u) => (u.startsWith('/api/') ? res({ type: 'urn:betpredict:problem:not_found', title: 'Not Found', status: 404 }, { status: 404, type: 'application/problem+json' }) : res({ s: 1 }))))
    expect(await loadWithFallback('/api/slate?date=2026-11-01', ['/s']).catch((e) => e)).toMatchObject({ status: 404, code: 'not_found' })
  })

  it('says what is missing instead of an outage', async () => {
    const { missingSlateText } = await import('../../src/components/MissingSlate.jsx')
    const { isMissingSlate } = await import('../../src/lib/api.js')
    const dates = [{ date: '2026-12-14' }, { date: '2026-12-10' }]
    expect(missingSlateText('2026-11-01', partial({ status: 404, code: 'not_found' }), dates, '2026-12-14')).toEqual({
      title: 'No predictions for Sunday, 1 November 2026',
      body: "BetPredict keeps each day's predictions for 31 days. It has Thu 10 Dec to Mon 14 Dec.",
    })
    expect(missingSlateText('2026-11-01', { status: 404 }, [], '2026-12-14').body).toBe("BetPredict keeps each day's predictions for 31 days.")
    // The next days' slates are saved outside the dated list; the range reaches them too (live 2026-12-14
    // said "to Mon 14 Dec" while Tue 15 and Wed 16 Dec were open in the date bar).
    const upcoming = [{ date: '2026-12-15' }, { date: '2026-12-16' }]
    expect(missingSlateText('2026-11-01', { status: 404 }, dates, '2026-12-14', upcoming).body).toBe("BetPredict keeps each day's predictions for 31 days. It has Thu 10 Dec to Wed 16 Dec.")
    expect(missingSlateText('2026-12-20', { status: 404 }, dates, '2026-12-14').body).toMatch(/up to two days ahead/)
    // The dated list not loaded yet (null): no range from the next days alone (live 2026-12-15 said
    // "It has Wed 16 Dec to Thu 17 Dec" for 1 Jan 1999 until the list arrived).
    expect(missingSlateText('1999-01-01', { status: 404 }, null, '2026-12-15', [{ date: '2026-12-16' }, { date: '2026-12-17' }]).body)
      .toBe("BetPredict keeps each day's predictions for 31 days.")
    expect(missingSlateText('2026-13-45', { status: 400 }, dates, '2026-12-14')).toEqual({
      title: 'That address has no valid date', body: '“2026-13-45” is not a date. Dates are written as year-month-day, for example 2026-12-14.',
    })
    expect(isMissingSlate({ status: 404, code: 'not_found' })).toBe(true)
    expect(isMissingSlate({ status: 404 })).toBe(false)
    expect(isMissingSlate(new Error('No data source responded'))).toBe(false)
  })

  it('loadWithFallback propagates aborts', async () => {
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' })
    vi.stubGlobal('fetch', vi.fn(async () => { throw abort }))
    await expect(loadWithFallback('/api/x', ['/s'])).rejects.toBe(abort)
    vi.stubGlobal('fetch', vi.fn(async (u) => { if (u === '/api/x') throw new Error('x'); throw abort }))
    await expect(loadWithFallback('/api/x', ['/s'])).rejects.toBe(abort)
  })

  it('builds slate URLs', () => {
    expect(slateUrls()).toEqual({ api: '/api/slate?legs=packed&mixed=apart', statics: ['/data/predictions.json'] })
    expect(slateUrls('2026-12-01').statics[0]).toBe('/data/history/2026-12-01.json')
    expect(slateUrls('2026-12-01').api).toBe('/api/slate?date=2026-12-01&legs=packed&mixed=apart')
    expect([mixedUrl(), mixedUrl('2026-12-01')]).toEqual(['/api/slate?legs=packed&mixed=only', '/api/slate?date=2026-12-01&legs=packed&mixed=only'])
    expect(slateUrls('2026-12-01', { ticketCount: true }).api).toBe('/api/slate?date=2026-12-01&tickets=count')
  })

  it('loadHealth never throws', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ status: 503, headers: { get: () => 'application/json' }, json: async () => ({ redis: false }) })))
    expect(await loadHealth()).toMatchObject({ reachable: true, httpStatus: 503, redis: false })
    vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, headers: { get: () => 'text/html' } })))
    expect((await loadHealth()).reachable).toBe(false)
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down') }))
    expect((await loadHealth()).reachable).toBe(false)
    vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, headers: { get: () => null } })))
    expect((await loadHealth()).reachable).toBe(false)
  })
})

describe('IMP-19 today\'s view leaves out finished games', async () => {
  const { visibleMatches } = await import('../../src/lib/matches.js')
  const ms = [{ id: 'a', status: 'upcoming' }, { id: 'b', status: 'won' }, { id: 'c', status: 'lost' }, { id: 'd', status: 'void' }, { id: 'e', status: 'awaiting' }]
  it('IMP-19-3 on today\'s slate only unfinished games are listed; Results and other days keep them all', () => {
    expect(visibleMatches(ms, { slateDate: '2026-12-08', today: '2026-12-08', path: '/predictions' }).map((m) => m.id)).toEqual(['a', 'e'])
    expect(visibleMatches(ms, { slateDate: '2026-12-08', today: '2026-12-08', path: '/' }).map((m) => m.id)).toEqual(['a', 'e'])
    expect(visibleMatches(ms, { slateDate: '2026-12-08', today: '2026-12-08', path: '/results' })).toBe(ms)
    expect(visibleMatches(ms, { slateDate: '2026-12-05', today: '2026-12-08', path: '/predictions' })).toBe(ms)
  })
})

describe('the Market filter lists market groups, not tip wording (live 2026-12-14)', () => {
  it('groups odd wordings and filters by the group', () => {
    const tips = [
      { source: 'sk', market: 'Game feature fewer than 2.5 goals', pick: 'Yes' },
      { source: 'sk', market: 'Tottenham to score in the first half', pick: 'Yes' },
      { source: 'sk', market: 'Over 10.5 corners', pick: 'No' },
      { source: 'sm', market: 'Match Result', pick: 'Spurs to win' },
    ]
    const ms = enrichSlate(partial({ slateDate: '2026-12-14', sources: {}, sports: [{ key: 'football', name: 'Football', matches: [
      { id: 'h', home: 'Hull City', away: 'Spurs', kickoff: '20:00', probs: null, tips },
      { id: 'x', home: 'Leeds', away: 'Hull', kickoff: '20:00', probs: null, tips: [{ source: 'sm', market: 'Match Result', pick: 'Leeds to win' }] },
    ] }] }), { now: new Date('2026-12-14T08:00:00Z'), todayISO: '2026-12-14', timeZone: 'UTC' })
    expect(filterFacets(ms).markets).toEqual(['Corners', 'Match Result', 'Other', 'Total Goals'])
    expect(filterMatches(ms, { ...FILTER_DEFAULTS, market: 'Total Goals' }).map((m) => m.id)).toEqual(['h'])
    expect(filterMatches(ms, { ...FILTER_DEFAULTS, market: 'Match Result' }).map((m) => m.id).sort()).toEqual(['h', 'x'])
  })
})

describe('a market value from an old link still finds its tips (live 2026-12-14: 0 of 111 shown)', () => {
  it('matches the tip wording as well as the group', () => {
    const ms = enrichSlate(partial({ slateDate: '2026-12-14', sources: {}, sports: [{ key: 'football', name: 'Football', matches: [
      { id: 'h', home: 'Hull City', away: 'Spurs', kickoff: '20:00', probs: null, tips: [{ source: 'sk', market: 'Game feature fewer than 2.5 goals', pick: 'Yes' }] },
    ] }] }), { now: new Date('2026-12-14T08:00:00Z'), todayISO: '2026-12-14', timeZone: 'UTC' })
    expect(filterMatches(ms, { ...FILTER_DEFAULTS, market: 'Game feature fewer than 2.5 goals' }).map((m) => m.id)).toEqual(['h'])
  })
})
