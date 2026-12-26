// Iteration 145: one key for a competition however a source writes it. The names are from live slates, December 2026.
import { describe, it, expect } from 'vitest'
import { competitionKey } from '../../shared/competition.mjs'

const same = (/** @type {string[]} */ ...names) => expect([...new Set(names.map(competitionKey))], names.join(' = ')).toHaveLength(1)

describe('competitionKey', () => {
  it('joins the spellings of one competition', () => {
    same('Premier League', 'ENGLAND - PREMIER LEAGUE', 'England Premier League')
    same('Europa League', 'UEFA Europa League', 'INTERNATIONAL - EUROPA LEAGUE')
    same('Conference League', 'UEFA Europa Conference League', 'INTERNATIONAL - CONFERENCE LEAGUE')
    same('La Liga', 'LaLiga', 'SPAIN - LALIGA', 'Spain La Liga')
    same('SPAIN - LALIGA2', 'La Liga 2')
    same('Serie A', 'ITALY - SERIE A')
    same('Italy Serie B', 'ITALY - SERIE B')
    same('Bundesliga', 'GERMANY - BUNDESLIGA', 'Germany Bundesliga')
    same('Liga Portugal', 'Primeira Liga', 'PORTUGAL - LIGA PORTUGAL')
    same('Scottish Premiership', 'SCOTLAND - PREMIERSHIP')
    same('Süper Lig', 'TURKEY - SUPER LIG')
    same('J. League', 'JAPAN - J. LEAGUE')
    same('Vietnam V.League 1', 'VIETNAM - V-LEAGUE')
    same('Algeria Ligue 1', 'ALGERIA - LIGUE 1')
  })
  it('leaves out the group and the round', () => {
    same('ITALY - SERIE C GRP. A', 'ITALY - SERIE C GRP. B', 'Italy Serie C')
    same('SPAIN - SEGUNDA FEDERACION - GROUP 1', 'SPAIN - SEGUNDA FEDERACION - GROUP 5')
    same('PORTUGAL - LIGA 3 ZONA A', 'PORTUGAL - LIGA 3 ZONA B')
    same('TURKEY - CUP KNOCKOUT STAGE', 'Turkey Cup')
    same('EuroCup Group D', 'EuroCup')
  })
  it('keeps competitions apart that only look alike', () => {
    const names = ['Premier League', 'Egypt Premier League', 'WALES - PREMIER LEAGUE', 'GHANA - PREMIER LEAGUE', 'England Premier League Cup', 'Bundesliga', '2. Bundesliga', 'Frauen-Bundesliga',
      'SPAIN - LALIGA', 'SPAIN - LALIGA2', 'ENGLAND - CHAMPIONSHIP', 'SCOTLAND - CHAMPIONSHIP', 'Europa League', 'Conference League', 'Super League', 'GREECE - SUPER LEAGUE', 'Greece Super League 2',
      'PORTUGAL - LIGA PORTUGAL', 'PORTUGAL - LIGA PORTUGAL 2', 'UNITED ARAB EMIRATES - PRO LEAGUE', 'UNITED ARAB EMIRATES - U23 PRO LEAGUE', 'CAF Champions League', 'Serie A', 'Serie B', 'ALGERIA - LIGUE 1']
    expect(new Set(names.map(competitionKey)).size).toBe(names.length)
  })
  it('keeps names in other alphabets apart', () => {
    const names = ['Премьер-лига', 'Первая лига', '中超', 'Ελλάδα Σούπερ Λίγκα']
    expect(new Set(names.map(competitionKey)).size).toBe(names.length)
    expect(names.map(competitionKey)).not.toContain('')
  })
  it('has no key for no name', () => {
    expect([null, undefined, '', ' - '].map(competitionKey)).toEqual(['', '', '', ''])
  })
})
