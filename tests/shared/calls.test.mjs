// Iteration 207: the reader's own chances for a match, and how they turned out.
import { describe, it, expect } from 'vitest'
import { MAX_CALLS, RESULT_DAYS, callOutcomes, callReport, cleanCalls, datesToCheck, favourite, mergeCalls, miss, parseChances, sameGame, settleCalls, wholeChances, withCall } from '../../shared/calls.mjs'
import { RETAIN_DAYS } from '../../scripts/lib/store.mjs'

/** @typedef {import('../../shared/calls.mjs').Call} Call */
/** @param {Partial<Call>} [over] @returns {Call} */
const call = (over = {}) => ({
  date: '2026-12-04', sport: 'football', matchId: 'm1', home: 'Leeds', away: 'Hull', kickoffUtc: '2026-12-04T15:00:00.000Z',
  at: '2026-12-04T09:00:00.000Z', p: { home: 50, draw: 30, away: 20 }, ...over,
})
/** @param {Record<string, unknown>} m */
const day = (m, sport = 'football') => new Map([['2026-12-04', { sports: [{ key: sport, matches: [{ id: 'm1', home: 'Leeds', away: 'Hull', kickoffUtc: '2026-12-04T15:00:00.000Z', ...m }] }] }]])
const BEFORE = Date.parse('2026-12-04T10:00:00Z')

describe('chances as typed', () => {
  it('fills in the one left empty, and takes a percent sign', () => {
    expect(parseChances(['50', ' 30 %', ''])).toEqual({ values: [50, 30, 20] })
    expect(parseChances(['', '100'])).toEqual({ values: [0, 100] })
    expect(parseChances(['50', '30', '20'])).toEqual({ values: [50, 30, 20] })
  })
  it.each([
    [['50', '30', '30'], /add up to 110%/], [['50', '30', '10'], /add up to 90%/], [['50', '', ''], /at least two/], [['', ''], /at least one/],
    [['50.5', '30', ''], /whole numbers/], [['-5', '30', ''], /whole numbers/], [['80', '30', ''], /add up to 110%/],
  ])('says what is wrong with %j', (texts, text) => {
    expect(parseChances(/** @type {string[]} */ (texts))).toEqual({ error: expect.stringMatching(/** @type {RegExp} */ (text)) })
  })
  it('published chances become whole percents adding to 100, or none when one is missing', () => {
    expect(wholeChances({ home: 1 / 3, draw: 1 / 3, away: 1 / 3 }, ['home', 'draw', 'away'])).toEqual({ home: 34, draw: 33, away: 33 })
    expect(wholeChances({ home: 0.617, away: 0.383 }, ['home', 'away'])).toEqual({ home: 62, away: 38 })
    expect(wholeChances({ home: 0.6, away: 0.4 }, ['home', 'draw', 'away'])).toBeNull()
    expect(wholeChances(null, ['home', 'away'])).toBeNull()
  })
  it('asks for a draw only in football, and nothing where overtime would hide one', () => {
    expect(callOutcomes('football', true)).toEqual(['home', 'draw', 'away'])
    expect(callOutcomes('tennis', false)).toEqual(['home', 'away'])
    expect(callOutcomes('ice-hockey', true)).toBeNull()
  })
})

describe('keeping calls', () => {
  it('one a match, changeable until kick-off and not after', () => {
    const a = call()
    const b = call({ p: { home: 10, draw: 10, away: 80 } })
    expect(withCall([a], b, BEFORE)).toEqual([b])
    const list = [a]
    expect(withCall(list, b, Date.parse(a.kickoffUtc))).toBe(list)
  })
  it('is one call however often the game is listed: on two days, or renamed, or turned round (iteration 208)', () => {
    const list = [call()]
    for (const again of [call({ date: '2026-12-05' }), call({ matchId: 'leeds-united', home: 'Leeds United', away: 'Hull City' }), call({ matchId: 'm7', home: 'Hull', away: 'Leeds', kickoffUtc: '2026-12-04T17:00:00.000Z' })]) {
      expect(withCall(list, again, BEFORE)).toEqual([again])
    }
    expect(sameGame(call(), call({ matchId: 'm7', home: 'Hull', away: 'Leeds' }))).toBe('reversed')
  })
  it('keeps apart another meeting of the same two, and another sport', () => {
    expect(sameGame(call(), call({ date: '2027-04-04', kickoffUtc: '2027-04-04T15:00:00.000Z' }))).toBeNull()
    const nba = { sport: 'basketball', p: { home: 60, away: 40 } }
    expect(sameGame(call(nba), call({ ...nba, date: '2026-12-05', kickoffUtc: '2026-12-05T15:00:00.000Z' }))).toBeNull()
    expect(sameGame(call(), call(nba))).toBeNull()
  })
  it('keeps the newest', () => {
    const many = Array.from({ length: MAX_CALLS }, (_, i) => call({ matchId: `x${i}`, home: `Xteam${i}`, away: `Yteam${i}` }))
    const next = withCall(many, call(), BEFORE)
    expect(next).toHaveLength(MAX_CALLS)
    expect(next.at(-1)?.matchId).toBe('m1')
  })
  it('leaves out of the stored list what is not a call', () => {
    const good = call({ outcome: 'home', score: '2-1', market: { home: 60, draw: 20, away: 20 } })
    expect(cleanCalls([good, null, 3, {}, call({ p: { home: 90, draw: 30, away: 20 } }), call({ date: 'soon' })])).toEqual([good])
    expect(cleanCalls([{ ...call(), market: 'x', outcome: 'maybe', score: 3 }])).toEqual([call()])
    expect(cleanCalls({})).toEqual([])
  })
})

describe('settling', () => {
  it.each([['2-1', 'home'], ['1-1', 'draw'], ['0-3', 'away']])('%s is %s', (score, outcome) => {
    expect(settleCalls([call()], day({ result: { score } }))[0]).toMatchObject({ outcome, score })
  })
  it('the same list while there is nothing new, and a corrected score is taken', () => {
    const open = [call()]
    expect(settleCalls(open, day({}))).toBe(open)
    expect(settleCalls(open, new Map())).toBe(open)
    const done = settleCalls(open, day({ result: { score: '2-1' } }))
    expect(settleCalls(done, day({ result: { score: '2-1' } }))).toBe(done)
    expect(settleCalls(done, day({ result: { score: '2-2' } }))[0]).toMatchObject({ outcome: 'draw', score: '2-2' })
  })
  it('does not count a level score without a draw on offer, an unreadable result, or a call given after the start', () => {
    const two = call({ sport: 'basketball', p: { home: 60, away: 40 } })
    expect(settleCalls([two], day({ result: { score: '90-90' } }, 'basketball'))[0].outcome).toBe('none')
    expect(settleCalls([call()], day({ result: { status: 'void' } }))[0].outcome).toBe('none')
    expect(settleCalls([call()], day({ kickoffUtc: '2026-12-04T08:00:00Z', result: { score: '2-1' } }))[0].outcome).toBe('none')
  })
  it('follows a match merged into another row that lists the teams the other way', () => {
    const merged = day({ id: 'm9', formerIds: ['m1'], home: 'Hull', away: 'Leeds', result: { score: '0-2' } })
    expect(settleCalls([call()], merged)[0]).toMatchObject({ outcome: 'home', score: '2-0' })
  })
  it('looks up days that are played, still kept, and unsettled or just settled', () => {
    expect(RESULT_DAYS).toBe(RETAIN_DAYS)
    const list = [call(), call({ date: '2026-12-05' }), call({ date: '2026-11-01' }), call({ date: '2026-12-02', outcome: 'home' }), call({ date: '2026-12-01', outcome: 'home' })]
    expect(datesToCheck(list, '2026-12-04')).toEqual(['2026-12-04', '2026-12-02'])
  })
})

describe('the report', () => {
  it('scores by hand: 0 perfect, 2 certain and wrong', () => {
    expect(miss({ home: 100, draw: 0, away: 0 }, 'home')).toBe(0)
    expect(miss({ home: 100, draw: 0, away: 0 }, 'away')).toBe(2)
    expect(miss({ home: 50, draw: 30, away: 20 }, 'home')).toBeCloseTo(0.25 + 0.09 + 0.04, 10)
    expect(favourite({ home: 50, away: 50 })).toBeNull()
  })
  it('compares with the market on the same matches only, and leaves open and uncounted calls out', () => {
    const r = callReport([
      call({ outcome: 'home', market: { home: 60, draw: 20, away: 20 } }),
      call({ matchId: 'm2', outcome: 'away' }), call({ matchId: 'm3' }), call({ matchId: 'm4', outcome: 'none' }),
    ])
    expect(r.n).toBe(2)
    expect(r.favourite).toEqual({ n: 2, won: 1 })
    expect(r.even).toBeCloseTo(2 / 3, 10)
    expect(r.market).toEqual({ n: 1, you: expect.closeTo(0.38, 10), them: expect.closeTo(0.24, 10) })
    expect(r.model).toBeNull()
    expect(r.bands.map(({ lo, n, won, said }) => [lo, n, won, said])).toEqual([[20, 4, 1, 25], [40, 2, 1, 50]])
  })
  it('has nothing to say without results', () => {
    expect(callReport([call()])).toMatchObject({ n: 0, miss: null, even: null, market: null, bands: [] })
  })
})

describe('two lists put together (iteration 212)', () => {
  it('gives the same as comparing each call with every other, whatever the order, spelling or day', () => {
    const teams = ['Leeds United', 'Leeds', 'Hull City', 'Hull', 'Manchester United', 'Manchester City', 'Athletic Bilbao B', 'Athletic Club', 'Wolves', 'Wolverhampton Wanderers', 'Lazio Women', 'Lazio', '東京']
    let s = 7
    const pick = (/** @type {number} */ n) => (s = (s * 48271) % 2147483647) % n
    const some = (/** @type {number} */ n, /** @type {string} */ id) => Array.from({ length: n }, (_, i) => call({
      matchId: `${id}${i}`, sport: pick(4) ? 'football' : 'tennis', home: teams[pick(teams.length)], away: teams[pick(teams.length)],
      kickoffUtc: new Date(BEFORE + pick(200) * 3_600_000).toISOString(), at: new Date(BEFORE - pick(1e6) * 1000).toISOString(),
    }))
    for (let round = 0; round < 30; round++) {
      const mine = some(40, 'a')
      const more = [...some(40, 'b'), mine[3]]
      /** @type {Call[]} */
      const plain = []
      for (const c of more) if (![...mine, ...plain].some((x) => sameGame(x, c))) plain.push(c)
      expect(new Set(mergeCalls(mine, more))).toEqual(new Set([...mine, ...plain]))
    }
  })
})
