// Ingestion validation (scripts/lib/feed-validation.mjs): corrupted feed entries are quarantined
// or pruned before they reach a slate, and the source's report says so.
import { describe, it, expect, vi } from 'vitest'
import { validateEntries, validateList, validateOddsEvent, withCheck, checkFeed, textProblem, tipProblem, probsProblem, LIMITS } from '../../scripts/lib/feed-validation.mjs'
import { eventToEntry } from '../../scripts/lib/odds-api.mjs'

const NOW = new Date('2026-12-18T12:00:00Z')
const good = (over = {}) => ({
  source: 'sm', hg: 2, ag: 1, home: 'Arsenal', away: 'Chelsea', league: 'Premier League',
  kickoffUtc: '2026-12-18T15:00:00Z', kickoff: '15:00', link: 'https://www.sportsmole.co.uk/football/x.html',
  extra: [{ market: 'Match Result', pick: 'Arsenal to win', odds: null, oddsKind: null, confidence: null }],
  ...over,
})
const run = (entries, opts = {}) => {
  const log = vi.fn()
  const out = validateEntries('sm', new Map(Object.entries(entries)), { host: 'sportsmole.co.uk', now: NOW, log, ...opts })
  return { ...out, log }
}

describe('field checks', () => {
  it('textProblem rejects non-text, empty, long, control characters and markup', () => {
    expect(textProblem('Arsenal', 80, 'home')).toBeNull()
    expect(textProblem('Brighton & Hove Albion', 80, 'home')).toBeNull()
    expect(textProblem(5, 80, 'home')).toMatch(/not text/)
    expect(textProblem('  ', 80, 'home')).toMatch(/empty/)
    expect(textProblem('x'.repeat(81), 80, 'home')).toMatch(/longer than 80/)
    expect(textProblem('Ars\u0000enal', 80, 'home')).toMatch(/control/)
    expect(textProblem('<div class="team">Arsenal</div>', 80, 'home')).toMatch(/markup/)
    expect(textProblem('Arsenal&nbsp;FC', 80, 'home')).toMatch(/markup/)
  })

  it('tipProblem checks market, pick, odds and confidence', () => {
    expect(tipProblem({ market: 'Match Result', pick: 'Draw', odds: 3.4, confidence: 61 })).toBeNull()
    expect(tipProblem(null)).toMatch(/not an object/)
    expect(tipProblem({ market: '', pick: 'Draw' })).toMatch(/market is empty/)
    for (const odds of [1, 0, -2, 1e9, NaN, '2.1']) expect(tipProblem({ market: 'M', pick: 'P', odds })).toMatch(/odds/)
    expect(tipProblem({ market: 'M', pick: 'P', odds: LIMITS.oddsMax })).toBeNull()
    expect(tipProblem({ market: 'M', pick: 'P', confidence: 140 })).toMatch(/confidence/)
  })

  it('probsProblem wants a probability vector (draw may be absent or 0)', () => {
    expect(probsProblem({ home: 0.5, draw: 0.25, away: 0.25 })).toBeNull()
    expect(probsProblem({ home: 0.6, away: 0.4 })).toBeNull()
    expect(probsProblem({ home: 0.6, draw: 0, away: 0.4 })).toBeNull()
    expect(probsProblem({ home: 1.2, draw: 0, away: -0.2 })).toMatch(/outside/)
    expect(probsProblem({ home: 0.5, draw: 0.5, away: 0.5 })).toMatch(/sum to 1\.500/)
    expect(probsProblem('x')).toMatch(/not an object/)
  })
})

describe('validateEntries', () => {
  it('passes good entries through unchanged and logs nothing', () => {
    const { map, check, log } = run({ 'arsenal|chelsea': good() })
    expect([...map.values()]).toEqual([good()])
    expect(check).toEqual({ accepted: 1, rejected: 0, pruned: 0, reasons: [] })
    expect(log).not.toHaveBeenCalled()
  })

  it('quarantines entries with unusable identity, with reasons', () => {
    const { map, check, log } = run({
      ok: good(),
      html: good({ home: '<td>Arsenal</td>' }),
      same: good({ away: 'arsenal ' }),
      time: good({ kickoffUtc: 'NaN' }),
      far: good({ kickoffUtc: '2030-01-01T15:00:00Z' }),
      clock: good({ kickoff: '25 o clock' }),
      date: good({ matchDate: '18/12/2026' }),
      score: good({ hg: -1 }),
      link: good({ link: 'https://evil.example.com/x' }),
      http: good({ link: 'http://www.sportsmole.co.uk/x' }),
      notObj: 'garbage',
    })
    expect([...map.keys()]).toEqual(['ok'])
    expect(check.accepted).toBe(1)
    expect(check.rejected).toBe(10)
    expect(check.reasons).toHaveLength(LIMITS.reasonsKept)
    expect(check.reasons[0]).toMatch(/^html: home team contains markup/)
    expect(log).toHaveBeenCalledWith('warn', 'feed_entry_rejected', expect.objectContaining({ source: 'sm', match: 'link', problems: ['link points to evil.example.com, not sportsmole.co.uk'] }))
  })

  it('prunes bad tips and probabilities but keeps the match', () => {
    const entry = good({
      extra: [{ market: 'Match Result', pick: 'Draw', odds: 0 }, { market: 'Total Goals', pick: 'Over 2.5', odds: 1.9 }],
      probs: { home: 2, draw: 0, away: 0 }, probsSource: 'market',
    })
    const { map, check } = run({ 'arsenal|chelsea': entry })
    const kept = map.get('arsenal|chelsea')
    expect(kept.extra).toEqual([{ market: 'Total Goals', pick: 'Over 2.5', odds: 1.9 }])
    expect(kept).not.toHaveProperty('probs')
    expect(kept).not.toHaveProperty('probsSource')
    expect(check).toMatchObject({ accepted: 1, rejected: 0, pruned: 2 })
    expect(entry.extra).toHaveLength(2) // the source's object is not mutated
  })

  it('a tips field that is not a list becomes empty', () => {
    const { map, check } = run({ k: good({ tips: 'oops', extra: undefined }) })
    expect(map.get('k').tips).toEqual([])
    expect(check.pruned).toBe(1)
  })

  it('without a host, any https link is accepted', () => {
    expect(run({ k: good({ link: 'https://other.example.org/' }) }, { host: null }).check.rejected).toBe(0)
  })
})

describe('validateList', () => {
  it('checks a fixture list and keeps its order', () => {
    const f = (home, away) => ({ slug: `${home}-vs-${away}`, home, away, kickoff: 'TBD', link: `https://www.bettingexpert.com/football/${home}-vs-${away}` })
    const { list, check } = validateList('bettingexpert', [f('a', 'b'), f('c', 'c'), f('d', 'e'), null], { host: 'bettingexpert.com', now: NOW, log: () => {} })
    expect(list.map((x) => x.home)).toEqual(['a', 'd'])
    expect(check).toMatchObject({ accepted: 2, rejected: 2 })
    expect(check.reasons[0]).toMatch(/^1:c v c: home and away are the same team/)
  })
})

describe('validateOddsEvent', () => {
  const ev = (over = {}) => ({
    id: 'e1', home_team: 'Arsenal', away_team: 'Chelsea', commence_time: '2026-12-18T15:00:00Z',
    bookmakers: [
      { key: 'a', markets: [{ key: 'h2h', outcomes: [{ name: 'Arsenal', price: 1.8 }, { name: 'Chelsea', price: 4.5 }, { name: 'Draw', price: 3.7 }] }] },
      { key: 'b', markets: [{ key: 'h2h', outcomes: [{ name: 'Arsenal', price: 1e6 }, { name: 'Chelsea', price: 4.4 }, { name: 'Draw', price: 3.6 }] }] },
      { key: 'c', markets: [{ key: 'h2h', outcomes: [{ name: 'Arsenal', price: '1.9' }, { name: 'Chelsea', price: 4.4 }, { name: 'Draw', price: 3.6 }] }] },
    ],
    ...over,
  })

  it('removes impossible prices so they cannot skew the consensus', () => {
    const { event, problems, pruned } = validateOddsEvent(ev(), { now: NOW })
    expect(problems).toEqual([])
    expect(pruned).toBe(2)
    expect(event.bookmakers.map((b) => b.markets.length)).toEqual([1, 0, 0])
    // The consensus uses only the sane book: the 1e6 price would have made Arsenal the outsider.
    expect(eventToEntry(event).tips[0]).toMatchObject({ pick: 'Arsenal to win', odds: 1.8 })
  })

  it('rejects events with unusable teams or start', () => {
    expect(validateOddsEvent(null).problems).toEqual(['event is not an object'])
    expect(validateOddsEvent(ev({ home_team: '' }), { now: NOW }).problems[0]).toMatch(/home team is empty/)
    expect(validateOddsEvent(ev({ commence_time: undefined }), { now: NOW }).problems).toContain('commence_time is missing')
    expect(validateOddsEvent(ev({ commence_time: 'tomorrow' }), { now: NOW }).event).toBeNull()
  })

  it('tolerates missing bookmakers and markets', () => {
    expect(validateOddsEvent(ev({ bookmakers: undefined }), { now: NOW }).event.bookmakers).toEqual([])
    expect(validateOddsEvent(ev({ bookmakers: [{ key: 'x' }, 'junk'] }), { now: NOW }).event.bookmakers).toEqual([{ key: 'x', markets: [] }])
  })
})

describe('withCheck', () => {
  const rep = { status: 'ok', count: 3, at: 't' }
  it('leaves a clean report alone', () => {
    expect(withCheck(rep, { accepted: 3, rejected: 0, pruned: 0, reasons: [] })).toBe(rep)
  })
  it('records rejections and counts only accepted entries', () => {
    expect(withCheck(rep, { accepted: 2, rejected: 1, pruned: 0, reasons: ['k: bad'] })).toEqual({ status: 'ok', count: 2, at: 't', rejected: 1, pruned: 0, rejectReasons: ['k: bad'] })
  })
  it('a source whose every entry failed is an error', () => {
    expect(withCheck({ status: 'ok', count: 2, at: 't' }, { accepted: 0, rejected: 2, pruned: 0, reasons: ['k: bad'] })).toMatchObject({ status: 'error', count: 0, error: 'All 2 entries failed validation (k: bad)' })
    expect(withCheck({ status: 'error', count: 0, error: 'HTTP 500', at: 't' }, { accepted: 0, rejected: 1, pruned: 0, reasons: [] })).toMatchObject({ status: 'error', error: 'HTTP 500' })
  })
})

describe('checkFeed: a source read for the coming days too (iteration 144)', () => {
  const bad = { home: '<b>Arsenal</b>' }
  const feed = (/** @type {Record<string, object>} */ today, /** @type {Record<string, object>} */ tomorrow, status = 'ok') => ({
    map: new Map(Object.entries({ ...today, ...tomorrow })),
    later: new Map(Object.keys(tomorrow).map((k) => [k, '2026-12-19'])),
    report: { status, count: Object.keys(today).length, at: 't', ahead: { '2026-12-19': Object.keys(tomorrow).length, '2026-12-20': 0 } },
    starts: ['kept'],
  })
  const check = (/** @type {ReturnType<typeof feed>} */ r) => checkFeed('sa', r, { host: 'sportsmole.co.uk', now: NOW, log: vi.fn() })
  it('counts the day alone, and each coming day by itself, when an entry is dropped or trimmed', () => {
    const out = check(feed({ a: good(), b: good(bad) }, { c: good(), d: good(), e: good(bad) }))
    expect([...out.map.keys()]).toEqual(['a', 'c', 'd'])
    expect(out.report).toMatchObject({ status: 'ok', count: 1, rejected: 2, ahead: { '2026-12-19': 2, '2026-12-20': 0 } })
    expect(out.starts).toEqual(['kept'])
    const trimmed = check(feed({ a: good({ probs: { home: 9, draw: 0, away: 0 } }) }, { c: good() }))
    expect(trimmed.report).toMatchObject({ count: 1, rejected: 0, ahead: { '2026-12-19': 1 } })
  })
  it('is an error when the day itself lost every entry, though the coming days are fine', () => {
    expect(check(feed({ a: good(bad), b: good(bad) }, { c: good(), d: good(bad) })).report).toMatchObject({ status: 'error', count: 0, error: expect.stringMatching(/^All 2 entries of the day failed validation \(a: /), ahead: { '2026-12-19': 1 } })
  })
  it('stays as it was when the day had none and only a coming day lost some', () => {
    const out = check(feed({}, { c: good(), d: good(bad) }, 'empty')).report
    expect(out).toMatchObject({ status: 'empty', count: 0, rejected: 1 })
    expect(out).not.toHaveProperty('error')
  })
  it('a source read for one day counts what was accepted, as before', () => {
    const { later: _later, ...r } = feed({ a: good(), b: good(bad) }, {})
    expect(checkFeed('sm', r, { host: 'sportsmole.co.uk', now: NOW, log: vi.fn() }).report).toMatchObject({ count: 1, rejected: 1 })
  })
})
