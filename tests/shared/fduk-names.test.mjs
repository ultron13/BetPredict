// M-10: which football-data.co.uk division and teams a slate match is (docs/research/MODEL_WIRING.md §2).
// The league labels are real ones from the slates (local Redis, 2026-12-07..11).
import { describe, it, expect } from 'vitest'
import { divisionOf, matchTeam, resolveFixture, FDUK_DIVISIONS } from '../../shared/models/fduk-names.mjs'

describe('divisionOf (M-10)', () => {
  it.each([
    ['Premier League', 'E0'], ['Championship', 'E1'], ['ENGLAND - CHAMPIONSHIP', 'E1'],
    ['League One', 'E2'], ['ENGLAND - LEAGUE ONE', 'E2'], ['England League One', 'E2'],
    ['ENGLAND - NATIONAL LEAGUE', 'EC'], ['England National League', 'EC'],
    ['Scottish Premiership', 'SC0'], ['Bundesliga', 'D1'], ['2. Bundesliga', 'D2'],
    ['Serie A', 'I1'], ['ITALY - SERIE B', 'I2'], ['Italy Serie B', 'I2'],
    ['La Liga', 'SP1'], ['SPAIN - LALIGA2', 'SP2'], ['Ligue 1', 'F1'], ['France Ligue 2', 'F2'], ['FRANCE - LIGUE 2', 'F2'],
    ['Eredivisie', 'N1'], ['Primeira Liga', 'P1'], ['Turkish Super Lig', 'T1'], ['GREECE - SUPER LEAGUE', 'G1'],
  ])('%s → %s', (label, div) => {
    expect(divisionOf(label)).toBe(div)
    expect(FDUK_DIVISIONS[div]).toBeTruthy()
  })

  it.each([
    'Netherlands Eerste Divisie', 'GERMANY - REGIONALLIGA WEST', 'GERMANY - OBERLIGA NIEDERRHEIN', 'Egypt Premier League', 'EGYPT - PREMIER LEAGUE',
    'UKRAINE - PREMIER LEAGUE', 'Ukraine Premier League', 'SOUTH AFRICA - PREMIERSHIP', 'Algeria Ligue 1', 'Indian Super League',
    'INDONESIA - SUPER LEAGUE', 'SERBIA - SUPER LIGA', 'SAUDI ARABIA - SAUDI PRO LEAGUE', 'Australia A-League', 'Armenia First League',
    'ENGLAND - NATIONAL LEAGUE NORTH', 'ENGLAND - NATIONAL LEAGUE SOUTH', 'ENGLAND - ISTHMIAN LEAGUE PREMIER', 'ENGLAND - SOUTHERN PREMIER DIVISION SOUTH',
    'Liga F', 'SPAIN - LIGA F', 'MEXICO - LIGA MX FEMENIL APERTURA PLAYOFFS', 'Premier League Women', 'Serbia Prva Liga', 'Poland II Liga - East',
    'Super League', 'Primera Division', 'Brazil Serie A', '', null, undefined,
  ])('%s is not a covered league', (label) => {
    expect(divisionOf(label)).toBeNull()
  })

  it.each([
    'Europa League', 'INTERNATIONAL - EUROPA LEAGUE', 'Champions League', 'INTERNATIONAL - CHAMPIONS LEAGUE', 'Conference League',
    'FA Cup', 'ENGLAND - EFL TROPHY KNOCKOUT STAGE', 'AFC Champions League Two', 'ASEAN Club Championship', 'Copa del Rey', 'DFB-Pokal',
    'Championship play-offs', 'GEORGIA - EROVNULI LIGA 2 RELEGATION/PROMOTION PLAYOFFS',
  ])('%s is a cup or competition between leagues', (label) => {
    expect(divisionOf(label)).toBe('cup')
  })
})

describe('matchTeam (M-10)', () => {
  const E0 = ['Arsenal', 'Man City', 'Man United', "Nott'm Forest", 'Tottenham', 'West Ham', 'Wolves', 'Newcastle', 'Brighton', 'Sheffield United']
  const SP1 = ['Ath Madrid', 'Ath Bilbao', 'Real Madrid', 'Sociedad', 'Betis', 'Celta', 'Vallecano', 'Espanol', 'Barcelona']
  const D1 = ['Ein Frankfurt', "M'gladbach", 'FC Koln', 'Leverkusen', 'Bayern Munich', 'Dortmund', 'Hamburg', 'Schalke 04']
  it.each([
    ['Manchester United', E0, 'Man United'], ['Manchester City', E0, 'Man City'], ['Nottingham Forest', E0, "Nott'm Forest"],
    ['Tottenham Hotspur', E0, 'Tottenham'], ['West Ham United', E0, 'West Ham'], ['Wolverhampton Wanderers', E0, 'Wolves'],
    ['Newcastle United', E0, 'Newcastle'], ['Brighton & Hove Albion', E0, 'Brighton'],
    ['Atletico Madrid', SP1, 'Ath Madrid'], ['Athletic Club', SP1, 'Ath Bilbao'], ['Real Sociedad', SP1, 'Sociedad'], ['Real Betis', SP1, 'Betis'],
    ['Celta Vigo', SP1, 'Celta'], ['Rayo Vallecano', SP1, 'Vallecano'], ['Espanyol', SP1, 'Espanol'], ['Real Madrid', SP1, 'Real Madrid'],
    ['Eintracht Frankfurt', D1, 'Ein Frankfurt'], ['Borussia Mönchengladbach', D1, "M'gladbach"], ['1. FC Köln', D1, 'FC Koln'],
    ['Bayer Leverkusen', D1, 'Leverkusen'], ['Hamburger SV', D1, 'Hamburg'], ['Schalke 04', D1, 'Schalke 04'],
  ])('%s → %s', (name, teams, want) => {
    expect(matchTeam(name, teams)).toBe(want)
  })
  it('gives nothing for an unknown team, a different squad, or a name that fits two teams', () => {
    expect(matchTeam('Liverpool', E0)).toBeNull()
    expect(matchTeam('Arsenal Women', E0)).toBeNull()
    expect(matchTeam('Manchester United U21', E0)).toBeNull()
    expect(matchTeam('Sheffield', ['Sheffield United', 'Sheffield Weds'])).toBeNull()
    expect(matchTeam('Sheffield Wednesday', ['Sheffield United', 'Sheffield Weds'])).toBe('Sheffield Weds')
    expect(matchTeam('', E0)).toBeNull()
  })
  // Unmatched in `npm run model:names` on the owner's download (2026-12-12).
  const E2 = ['Sheffield United', 'Sheffield Weds', 'Barnsley']
  const P1 = ['Sp Lisbon', 'Sp Braga', 'Benfica', 'Porto']
  it.each([
    ['Sheff Weds', E2, 'Sheffield Weds'], ['Sheffield Wed', E2, 'Sheffield Weds'],
    ['Sporting Lisbon', P1, 'Sp Lisbon'], ['Sporting CP', P1, 'Sp Lisbon'], ['Sporting Braga', P1, 'Sp Braga'],
  ])('%s → %s (2026-12-12 aliases)', (name, teams, want) => {
    expect(matchTeam(name, teams)).toBe(want)
  })
  it('the new aliases do not cross clubs', () => {
    expect(matchTeam('Sheff Weds', ['Sheffield United'])).toBeNull()
    expect(matchTeam('Sporting Lisbon', ['Sp Braga'])).toBeNull()
  })
})

describe('resolveFixture (M-10)', () => {
  const fits = {
    E0: { teams: ['Arsenal', 'Man United', 'Chelsea', 'Liverpool'] },
    E1: { teams: ['Leeds', 'Burnley', 'Sunderland', 'Middlesbrough'] },
    D1: { teams: ['Hamburg', 'Schalke 04', 'Bayern Munich', 'Dortmund'] },
  }
  it('uses the league label, then matches both teams in that division', () => {
    expect(resolveFixture({ league: 'Premier League', home: 'Arsenal', away: 'Manchester United' }, fits)).toEqual({ ok: true, div: 'E0', home: 'Arsenal', away: 'Man United' })
  })
  it('places a match with no league only when exactly one fitted division has both teams', () => {
    expect(resolveFixture({ league: null, home: 'Hamburger SV', away: 'Schalke 04' }, fits)).toEqual({ ok: true, div: 'D1', home: 'Hamburg', away: 'Schalke 04' })
    expect(resolveFixture({ home: 'Arsenal', away: 'Leeds United' }, fits)).toEqual({ ok: false, reason: 'teams not found together in one fitted league' })
    const twice = { ...fits, X1: { teams: ['Arsenal', 'Chelsea'] } }
    expect(resolveFixture({ home: 'Arsenal', away: 'Chelsea' }, twice)).toEqual({ ok: false, reason: 'teams found in more than one fitted league' })
  })
  it('says why it cannot place a match', () => {
    expect(resolveFixture({ league: 'FA Cup', home: 'Arsenal', away: 'Chelsea' }, fits)).toEqual({ ok: false, reason: 'cup or competition between leagues' })
    expect(resolveFixture({ league: 'Egypt Premier League', home: 'Al Ahly', away: 'Zamalek' }, fits)).toEqual({ ok: false, reason: 'league not covered by football-data.co.uk' })
    expect(resolveFixture({ league: 'Ligue 1', home: 'PSG', away: 'Lyon' }, fits)).toEqual({ ok: false, reason: 'no fitted model for F1' })
    expect(resolveFixture({ league: 'Premier League', home: 'Arsenal', away: 'Everton' }, fits)).toEqual({ ok: false, reason: 'team not matched in E0: Everton' })
    expect(resolveFixture({ league: 'Championship', home: 'Leeds United', away: 'Arsenal' }, fits)).toEqual({ ok: false, reason: 'team not matched in E1: Arsenal' })
  })
})
