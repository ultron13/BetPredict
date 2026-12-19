// Live 2026-12-14: about twenty football games on 10–14 Dec were listed twice or three times on
// one slate under other spellings ("Leicester v Sheff Weds" / "Sheffield Wed" / "Sheffield
// Wednesday"); the copies were graded, or left pending, apart and counted more than once.
import { describe, it, expect } from 'vitest'
import { akinTeam, sameFixtureOnDay, fixtureIdentities } from '../../shared/identity.mjs'
import { sameMatch, buildSportMatches } from '../../scripts/lib/slate.mjs'
import { SPORTS, tipsFromProvider } from '../../scripts/lib/providers.mjs'
import { summariseSlates } from '../../scripts/lib/stats.mjs'
import { slate, match, tip } from '../fixtures.mjs'
import { partial } from '../fixtures.mjs'

const fx = (home, away, kickoffUtc) => ({ home, away, ...(kickoffUtc ? { kickoffUtc } : {}) })

describe('akin team names', () => {
  it('share a distinctive word\'s start, in the same squad, without two different club words', () => {
    expect(akinTeam('Sheff Weds', 'Sheffield Wednesday')).toBe(true)
    expect(akinTeam('Slavia Praha', 'Slavia Prague')).toBe(true)
    expect(akinTeam('Tochigi Uva FC', 'Tochigi City FC')).toBe(true)
    expect(akinTeam('Arsenal', 'Arsenal')).toBe(true)
    expect(akinTeam('Manchester United', 'Manchester City')).toBe(false)
    expect(akinTeam('Bristol Rovers', 'Bristol City')).toBe(false)
    expect(akinTeam('Eyupspor', 'Eyupspor U19')).toBe(false)
    expect(akinTeam('Werder Bremen (w)', 'Werder Bremen FC')).toBe(false)
    expect(akinTeam('Sporting FC', 'Sporting San Jose')).toBe(false) // only a generic word shared
    expect(akinTeam('Al-Shabab', 'Al-Msnaa')).toBe(false)
    expect(akinTeam('Chelsea 1', 'Chelsea 2')).toBe(false) // different numbers: two teams
    expect(akinTeam('Sarpsborg 08 FF', 'Sarpsborg 08')).toBe(true)
    expect(akinTeam('', 'Arsenal')).toBe(false)
  })
})

describe('one football game a day per team', () => {
  it.each([
    ['Leicester', 'Sheff Weds', 'Leicester', 'Sheffield Wednesday'],
    ['Slavia Praha', 'Slovan Liberec', 'Slavia Prague', 'Slovan Liberec'],
    ['LASK', 'Austria Wien', 'Lask Linz', 'Austria Vienna'],
    ['Fujieda MYFC', 'Tochigi Uva FC', 'Fujieda MYFC', 'Tochigi City FC'],
    ['Al Ahly Cairo', 'Asyut Petroleum', 'Al Ahly', 'Asyut Petrol'],
    ['AFC Leopards', 'APS Bomett', 'AFC Leopards', 'APS Bomet'],
  ])('%s v %s is %s v %s', (h1, a1, h2, a2) => {
    expect(sameFixtureOnDay(fx(h1, a1, '2026-12-13T16:00:00.000Z'), fx(h2, a2, '2026-12-13T17:00:00.000Z'))).toBe('same')
    expect(sameFixtureOnDay(fx(h1, a1), fx(a2, h2))).toBe('reversed')
  })
  it('keeps apart other days, other squads and two different clubs', () => {
    expect(sameFixtureOnDay(fx('Leicester', 'Sheff Weds', '2026-12-10T20:00:00.000Z'), fx('Leicester', 'Sheffield Wednesday', '2026-12-11T20:00:00.000Z'))).toBeNull()
    expect(sameFixtureOnDay(fx('Werder Bremen (w)', 'Eintracht Frankfurt (w)'), fx('Werder Bremen', 'Eintracht Frankfurt'))).toBeNull()
    expect(sameFixtureOnDay(fx('Eyupspor', 'Galatasaray'), fx('Eyupspor U19', 'Galatasaray (u19)'))).toBeNull()
    expect(sameFixtureOnDay(fx('Manchester United', 'Liverpool'), fx('Manchester City', 'Liverpool'))).toBeNull()
    expect(sameFixtureOnDay(fx('Arsenal', 'Chelsea'), fx('Arsenal', 'Everton'))).toBeNull()
    expect(sameFixtureOnDay(fx('Al Nassr', 'Al Shabab'), fx('Al-Shabab', 'Al-Msnaa'))).toBeNull()
    expect(sameFixtureOnDay(fx('Arsenal', 'Chelsea'), fx('Arsenal', 'Chelsea'))).toBe('same')
  })
})

describe('the fetch merges a second spelling into the fixture', () => {
  it('sameMatch: football on the same date; other sports keep the strict rule', () => {
    const a = fx('Leicester', 'Sheff Weds', '2026-12-10T20:00:00.000Z')
    const b = fx('Leicester', 'Sheffield Wednesday', '2026-12-10T21:00:00.000Z')
    expect(sameMatch('football', a, b)).toBe('same')
    expect(sameMatch('basketball', a, b)).toBeNull()
    expect(sameMatch('football', a, fx('Leicester', 'Sheffield Wednesday'))).toBeNull() // a date unknown
  })
  it('gives a Sports Mole entry spelt its own way to the bettingexpert fixture, not a row of its own', () => {
    const fixtures = [{ id: 'leicester-vs-sheffield-wednesday', home: 'Leicester', away: 'Sheffield Wednesday', kickoffUtc: '2026-12-10T21:00:00.000Z', kickoff: '21:00', link: 'https://www.bettingexpert.com/x', tips: [] }]
    const extras = new Map(/** @type {Array<[string, object]>} */ ([['leicester|sheff weds', { source: 'sm', home: 'Leicester', away: 'Sheff Weds', hg: 2, ag: 0, extra: [], link: 'https://www.sportsmole.co.uk/x', kickoffUtc: '2026-12-10T20:00:00.000Z', tips: tipsFromProvider({ source: 'sm', hg: 2, ag: 0, extra: [] }, 'Leicester', 'Sheff Weds') }]]))
    const out = buildSportMatches(SPORTS[0], partial(fixtures), partial(extras), '2026-12-10')
    expect(out).toHaveLength(1)
    expect(out[0].tips.length).toBeGreaterThan(0)
    expect(out[0].tips.every((t) => t.source === 'sm')).toBe(true)
  })
})

describe('the record counts such a game once', () => {
  it('leaves the second spelling out of the day\'s figures', () => {
    const s = slate('2026-12-10', [{ key: 'football', name: 'Football', matches: [
      match({ id: 'leicester-vs-sheffieldwed', home: 'Leicester', away: 'Sheffield Wed', result: { status: 'won', score: '2-0' } }),
      match({ id: 'leicester-vs-sheffield-wednesday', home: 'Leicester', away: 'Sheffield Wednesday', kickoffUtc: '2026-12-10T21:00:00.000Z', result: { status: 'won', score: '2-0' } }),
      match({ id: 'other', home: 'Arsenal', away: 'Everton', tips: [tip('sm', 'Match Result', 'Arsenal to win')], result: { status: 'lost', score: '0-1' } }),
    ] }])
    const ids = fixtureIdentities([s])
    expect(ids.duplicates.size).toBe(1)
    const [row] = summariseSlates([s])
    expect(row).toMatchObject({ won: 1, lost: 1, duplicates: 1 })
    expect(row.duplicateIds).toHaveLength(1)
  })
})

describe('spellings found on the 13 and 15 Dec slates', () => {
  // Live: "Sandefjord v Valerenga" / "Sandefjord v Vaalerenga" and "Viking v Ham-Kam" /
  // "Viking v Hamarkameratene" (13 Dec), "Al Hazem v Al Qadsiah" / "Al Hazem v Al-Qadisiyah" (15 Dec).
  it.each([
    ['Sandefjord', 'Valerenga', 'Sandefjord', 'Vaalerenga'],
    ['Viking', 'Ham-Kam', 'Viking', 'Hamarkameratene'],
    ['Al Hazem', 'Al Qadsiah', 'Al Hazem', 'Al-Qadisiyah'],
  ])('%s v %s is %s v %s', (h1, a1, h2, a2) => {
    expect(sameFixtureOnDay({ home: h1, away: a1 }, { home: h2, away: a2 })).toBe('same')
  })
  it('keeps clubs that only look alike apart', () => {
    expect(sameFixtureOnDay({ home: 'Concordia Chiajna', away: 'Steaua Bucuresti' }, { home: 'Concordia', away: 'FCSB' })).toBeNull()
  })
})
