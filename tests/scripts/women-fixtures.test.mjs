// Live 2026-12-13: bettingexpert lists women's games with bare club names ("Sassuolo v Lazio")
// and keeps "women" only in the link, so they read as, and could merge with, the men's games.
import { describe, it, expect } from 'vitest'
import { parseFixtures, withSquad } from '../../scripts/lib/providers.mjs'
import { sameTeam, sameFixture, teamKey } from '../../shared/identity.mjs'

const row = (sport, slug, time, home, away) => `<a href="/${sport}/${slug}"><div class="font-os x">${time}</div><div class="font-ms truncate a">${home}</div><div class="font-ms truncate b">${away}</div></a>`

describe("women's and youth games keep their qualifier", () => {
  it('puts the qualifier from the link back on each name', () => {
    expect(withSquad('lazio-women-vs-sassuolo-women', 'Lazio')).toBe('Lazio Women')
    expect(withSquad('a-u19-vs-b-u19', 'Bayern')).toBe('Bayern U19')
    expect(withSquad('lazio-women-vs-sassuolo-women', 'Lazio (w)')).toBe('Lazio (w)') // already marked
    expect(withSquad('lazio-vs-roma', 'Lazio')).toBe('Lazio')
    expect(withSquad('lazio-women-vs-roma', 'Lazio')).toBe('Lazio') // one side only: not a squad game
  })
  it('parses a women\'s game as women\'s teams, so it never matches the men\'s fixture', () => {
    const html = row('football', 'lazio-women-vs-sassuolo-women', '12:30', 'Sassuolo', 'Lazio') + row('football', 'lazio-vs-roma', '11:30', 'Lazio', 'Roma')
    const [w, men] = parseFixtures(html, 'football')
    expect([w.home, w.away]).toEqual(['Sassuolo Women', 'Lazio Women'])
    expect([men.home, men.away]).toEqual(['Lazio', 'Roma'])
    expect(sameFixture(w, { home: 'Sassuolo', away: 'Lazio' })).toBeNull()
  })
  it('reads every spelling of a women\'s side as the same squad', () => {
    for (const [a, b] of [['Lazio Women', 'Lazio (w)'], ['Atletico Madrid Femenino (w)', 'Atletico Madrid Women'], ['Chelsea Ladies', 'Chelsea Women'], ['VfL Wolfsburg (w)', 'VfL Wolfsburg Frauen']]) {
      expect([a, b, sameTeam(a, b)]).toEqual([a, b, true])
    }
    for (const [a, b] of [['Lazio Women', 'Lazio'], ['Chelsea Ladies', 'Chelsea'], ['Lazio Women', 'Lazio U20']]) {
      expect([a, b, sameTeam(a, b)]).toEqual([a, b, false])
    }
    expect(teamKey('Women')).toBe('women')
  })
})

describe('Statarea names carry one women\'s marker', () => {
  it('drops a trailing "(w)" only when the name already says Women', async () => {
    const { oneWomenMark } = await import('../../scripts/lib/providers.mjs')
    expect(oneWomenMark('Brighton & Hove Albion Women (w)')).toBe('Brighton & Hove Albion Women')
    expect(oneWomenMark('Granada Femenino (w)')).toBe('Granada Femenino')
    expect(oneWomenMark('Athletic Club (w)')).toBe('Athletic Club (w)')
    expect(oneWomenMark('Arsenal')).toBe('Arsenal')
  })
})
