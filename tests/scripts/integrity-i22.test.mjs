// I-22 (loop 10, 2026-12-09): defects found on the live 9 Dec data after the first midnight
// build with I-20/I-21.
//  - 8 Dec's mixed batch was copied into 9 Dec's slate (tomorrow's slate inherited `mixed`).
//  - 5 mixed batches in 7 hours: 6-11 "new" games an hour passed a fixed threshold of 3.
//  - bettingexpert's fixture list groups games under date headings ("Wednesday, 9 December
//    2026"); the parser ignored them, so 225 games of the next day sat undated on 8 Dec.
import { describe, it, expect } from 'vitest'
import { parseFixtures, parseEventSchemas } from '../../scripts/lib/providers.mjs'
import { nextDaySlate, dropOtherDayMatches } from '../../scripts/lib/exclusions.mjs'
import { carryForward } from '../../scripts/lib/slate.mjs'
import { addMixedBatch, stampMixedResults } from '../../shared/mixed.mjs'
import { slate, match, tip } from '../fixtures.mjs'

const row = (sport, slug, time, home, away) => `<a href="/${sport}/${slug}"><div class="font-os x">${time}</div><div class="font-ms truncate a">${home}</div><div class="font-ms truncate b">${away}</div></a>`
const m = (id, kickoffUtc, p = 0.6) => match({
  id, home: `H${id}`, away: `A${id}`, kickoffUtc, probs: { home: p, draw: (1 - p) / 2, away: (1 - p) / 2 },
  tips: [tip('model', 'Match Result', `H${id} to win`, { prob: p }), tip('model', 'Total Goals', 'Over 2.5', { prob: 0.7 })],
})
const day = (date, ids) => slate(date, [{ key: 'football', name: 'Football', matches: ids.map((id) => m(id, `${date}T18:00:00.000Z`)) }])
const ids = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}${i}`)

describe('IMP-22 bettingexpert date headings date the fixture list', () => {
  it('IMP-22-1 a listed time takes the date of the heading above it (the page shows Danish time: 2026-12-13)', () => {
    const html = `<h3>Events starting soon</h3><div><h4 class="x">Wednesday, 9 December 2026</h4>${row('ice-hockey', 'a-vs-b', '18:00', 'A', 'B')}${row('ice-hockey', 'c-vs-d', '23:30', 'C', 'D')}`
      + `<h4>Thursday, 10 December 2026</h4>${row('ice-hockey', 'e-vs-f', '00:30', 'E', 'F')}${row('ice-hockey', 'g-vs-h', 'Live', 'G', 'H')}</div><h4>Information</h4>`
    const fx = parseFixtures(html, 'ice-hockey')
    expect(fx.map((f) => [f.slug, f.kickoffUtc ?? null])).toEqual([
      ['a-vs-b', '2026-12-09T17:00:00.000Z'],
      ['c-vs-d', '2026-12-09T22:30:00.000Z'],
      ['e-vs-f', '2026-12-09T23:30:00.000Z'], // 00:30 in Copenhagen is still 9 Dec in UTC
      ['g-vs-h', null], // no clock time: nothing to date
    ])
    // No heading: unchanged (undated).
    expect(parseFixtures(row('ice-hockey', 'a-vs-b', '18:00', 'A', 'B'), 'ice-hockey')[0].kickoffUtc).toBeUndefined()
  })
})

describe('IMP-22 mixed batches stay on their own day', () => {
  it('IMP-22-2 tomorrow\'s slate never inherits today\'s batches; carryForward drops another day\'s', () => {
    const today = day('2026-12-08', ['t0'])
    today.mixed = { batches: [{ id: '2026-12-08-mix1', batch: 1, tickets: [] }] }
    const taken = dropOtherDayMatches(Object.assign(today, { sports: [...today.sports, { key: 'basketball', name: 'Basketball', matches: [m('nba', '2026-12-09T17:00:00.000Z')] }] }), '2026-12-08').taken
    const next = nextDaySlate(today, taken, '2026-12-09')
    expect(next.mixed).toBeUndefined()
    const prev = day('2026-12-09', ['x'])
    prev.mixed = { batches: [{ id: '2026-12-08-mix1', batch: 1 }, { id: '2026-12-09-mix2', batch: 2 }] }
    expect(carryForward(prev, day('2026-12-09', [])).mixed.batches.map((b) => b.id)).toEqual(['2026-12-09-mix2'])
  })

  it('IMP-22-3 a new batch needs a new day in the window or 15% new games', () => {
    const slates = [day('2026-12-09', ids('a', 60)), day('2026-12-10', ids('b', 40))]
    const first = addMixedBatch([], slates).batches
    slates[1].sports[0].matches.push(...ids('n', 11).map((id) => m(id, '2026-12-10T18:00:00.000Z')))
    expect(addMixedBatch(first, slates).added).toBeNull() // 11 of 100: under 15%
    slates[1].sports[0].matches.push(...ids('o', 4).map((id) => m(id, '2026-12-10T18:00:00.000Z')))
    expect(addMixedBatch(first, slates).added).toMatchObject({ newMatches: 15 })
    // The day after's first previews: a new batch even with a few games.
    const withDayAfter = [...slates, day('2026-12-11', ids('c', 2))]
    expect(addMixedBatch(first, withDayAfter).added?.days).toEqual(['2026-12-09', '2026-12-10', '2026-12-11'])
  })

  it('IMP-22-4 a leg whose game moved to another day\'s slate is graded from where it is now', () => {
    const today = day('2026-12-09', ids('a', 6))
    const { added } = addMixedBatch([], [today, day('2026-12-10', ids('b', 6))])
    today.mixed = { batches: [added] }
    const leg = added.tickets.find((t) => t.status === 'built').legs.find((l) => l.date === '2026-12-09')
    // The game turned out to be on 10 Dec: it left today's slate for 10 Dec's.
    const moved = today.sports[0].matches.find((x) => x.id === leg.matchId)
    today.sports[0].matches = today.sports[0].matches.filter((x) => x !== moved)
    const tenth = day('2026-12-10', [])
    tenth.sports[0].matches.push({ ...moved, result: { status: 'won', score: '1-0', tipResults: moved.tips.map(() => 'won') } })
    stampMixedResults(today, new Map([['2026-12-09', today], ['2026-12-10', tenth]]))
    // stampMixedResults writes the grade onto the stored leg.
    expect(/** @type {{ result?: string }} */ (leg).result).toBe('won')
  })
})

// Live 2026-12-13: read as UTC, every bettingexpert time was an hour behind football-data.org's
// official schedule (Arsenal v Bournemouth "15:00", official 14:00 UTC).
describe('bettingexpert times are Danish wall-clock time', () => {
  it('converts a listed time and a schema start, winter and summer, and keeps an explicit offset', () => {
    const list = `<h4>Sunday, 13 December 2026</h4>${row('football', 'arsenal-vs-bournemouth', '15:00', 'Arsenal', 'Bournemouth')}<h4>Sunday, 13 June 2027</h4>${row('football', 'c-vs-d', '20:00', 'C', 'D')}`
    const [ars, cd] = parseFixtures(list, 'football')
    expect([ars.kickoff, ars.kickoffUtc]).toEqual(['14:00', '2026-12-13T14:00:00.000Z'])
    expect(cd.kickoffUtc).toBe('2027-06-13T18:00:00.000Z') // summer time: two hours ahead
    const ld = (start) => `<script type="application/ld+json">${JSON.stringify({ '@type': 'SportsEvent', url: 'https://www.bettingexpert.com/football/x-vs-y', startDate: start })}</script>`
    expect(parseEventSchemas(ld('2026-12-13T15:00:00.000Z')).get('/football/x-vs-y').kickoffUtc).toBe('2026-12-13T14:00:00.000Z')
    expect(parseEventSchemas(ld('2026-12-13T15:00')).get('/football/x-vs-y').kickoffUtc).toBe('2026-12-13T14:00:00.000Z')
    expect(parseEventSchemas(ld('2026-12-13T15:00:00+00:00')).get('/football/x-vs-y').kickoffUtc).toBe('2026-12-13T15:00:00.000Z')
  })
})
