// B10 slice 2: fixture identity across sources (TEST.md ING-06, ING-07, ING-10).
import { describe, it, expect } from 'vitest'
import { teamKey, sameTeam, kickoffsAgree, sameFixture, canonicalMarket, tipKey, dedupeTips } from '../../shared/identity.mjs'

describe('team identity', () => {
  it('normalises accents, case, punctuation, filler words and known short forms', () => {
    expect(teamKey('Atlético Madrid')).toBe('atletico madrid')
    expect(teamKey('AFC Bournemouth')).toBe('bournemouth')
    expect(teamKey('Brighton & Hove Albion')).toBe('brighton and hove albion')
    expect(teamKey('Man Utd')).toBe('manchester united')
    expect(teamKey("Nott'm Forest")).toBe('nottingham forest')
    expect(teamKey('PSG')).toBe('paris saint germain')
    expect(teamKey('Paris Saint-Germain')).toBe('paris saint germain')
  })
  it('matches variants of the same team', () => {
    for (const [a, b] of [
      ['Manchester United', 'Man Utd'], ['Brighton', 'Brighton & Hove Albion'], ['Wolves', 'Wolverhampton Wanderers'],
      ['Tottenham Hotspur', 'Spurs'], ['Bayern München', 'Bayern Munich'], ['Leeds United', 'Leeds'], ['FC Barcelona', 'Barcelona'],
      // FRESH: SportsMole short names against football-data.org full names (settlement)
      ['Qpr', 'Queens Park Rangers FC'], ['Hearts', 'Heart of Midlothian FC'], ['Dundee Utd', 'Dundee United FC'],
      ['Nijmegen', 'NEC'], ['Nottm Forest', 'Nottingham Forest FC'], ['Inter Milan', 'FC Internazionale Milano'], ['FC Koln', '1. FC Köln'],
    ]) expect([a, b, sameTeam(a, b)]).toEqual([a, b, true])
  })
  it('keeps different teams apart: generic words, other clubs of a city, reserve and women sides', () => {
    for (const [a, b] of [
      ['Manchester United', 'Manchester City'], ['Leeds United', 'United'], ['Real Madrid', 'Atletico Madrid'],
      ['Arsenal', 'Arsenal U21'], ['Chelsea', 'Chelsea Women'], ['Inter', 'Inter Miami'], ['Sheffield United', 'Sheffield Wednesday'],
      ['', 'Arsenal'], ['FC', 'FC'],
    ]) expect([a, b, sameTeam(a, b)]).toEqual([a, b, false])
  })
  // Live 2026-12-13: on the 12 Dec slate these fixtures were listed twice, once graded and
  // once pending for good, because the sources spell a team differently.
  // Live 2026-12-13: these spellings listed one fixture twice on today's slate.
  it('matches "Spor" written apart, reserve sides of aliased clubs, and renamed Borneo', () => {
    for (const [a, b] of [['Soma Spor Dernegi', 'Somaspor'], ['68 Aksaray Belediyespor', '68 Aksaray Belediye Spor'], ['Petkim Spor', 'Petkimspor'],
      ['Athletic Club B', 'Athletic Bilbao B'], ['Pusamania Borneo', 'Borneo Samarinda'], ['Pusamania Borneo', 'Borneo FC Samarinda']]) {
      expect([a, b, sameTeam(a, b)]).toEqual([a, b, true])
    }
    for (const [a, b] of [['Athletic Club', 'Athletic Bilbao B'], ['Istanbul', 'Istanbulspor'], ['Spor Toto', 'Totospor']]) {
      expect([a, b, sameTeam(a, b)]).toEqual([a, b, false])
    }
    expect(teamKey('Spor Toto')).toBe('spor toto')
    expect(teamKey('Isparta 32 Spor')).toBe('isparta 32 spor')
  })
  // Live 2026-12-13: Sports Mole's "Psv", "Az" and "Guimaraes" listed three fixtures twice.
  it("matches Sports Mole's short Dutch and Portuguese club names", () => {
    for (const [a, b] of [['Psv', 'PSV Eindhoven'], ['PSV', 'PSV Eindhoven'], ['Az', 'AZ Alkmaar'], ['AZ', 'AZ Alkmaar'],
      ['Guimaraes', 'Vitória SC'], ['Guimarães', 'Vitória de Guimarães'], ['Vitoria Guimaraes', 'Vitória SC']]) {
      expect([a, b, sameTeam(a, b)]).toEqual([a, b, true])
    }
    for (const [a, b] of [['Psv', 'Jong PSV'], ['Az', 'AZ (w)'], ['Psv', 'Ajax'], ['Az', 'Jong AZ'], ['Guimaraes', 'Vitória Setúbal']]) {
      expect([a, b, sameTeam(a, b)]).toEqual([a, b, false])
    }
  })
  it('matches the spellings that split fixtures on 12 Dec', () => {
    for (const [a, b] of [
      ['Sporting Lisbon', 'Sporting CP'], ['Sporting Lisbon', 'Sporting Clube de Portugal'], ['Borussia Mbach', 'Borussia Monchengladbach'], ['Borussia Moenchengladbach', 'Borussia Mönchengladbach'],
      ['Brest', 'Stade Brestois 29'], ['Stade Brestois', 'Brest'], ['Mk Dons', 'Milton Keynes Dons'], ['MK Dons', 'Milton Keynes Dons FC'],
      ['Erzurum BB', 'Erzurumspor FK'], ['BB Erzurumspor', 'Erzurumspor'],
    ]) expect([a, b, sameTeam(a, b)]).toEqual([a, b, true])
    for (const [a, b] of [['Sporting Lisbon', 'Sporting Gijon'], ['Brest', 'Brestois Rovers'], ['Mk Dons', 'AFC Wimbledon'], ['Erzurum BB', 'Erzincanspor']]) {
      expect([a, b, sameTeam(a, b)]).toEqual([a, b, false])
    }
  })
  // Live 2026-12-13: a scan of the 11-13 Dec slates found fixtures listed twice because of
  // written-out umlauts, letters NFD does not decompose (Ł), dotted initials and short forms.
  it('matches transliterations, dotted initials and short forms seen on 11-13 Dec', () => {
    for (const [a, b] of [
      ['Fortuna Dusseldorf', 'Fortuna Duesseldorf'], ['Nuernberg', 'Nürnberg'], ['Borussia Moenchengladbach', 'Borussia Mönchengladbach'],
      ['Widzew Lodz', 'Widzew Łódź'], ['L. R. Vicenza', 'LR Vicenza'], ['Rapid Wien', 'Rapid Vienna'],
      ['G-Osaka', 'Gamba Osaka'], ['C-Osaka', 'Cerezo Osaka'], ['Atletico Madrileno', 'Atletico Madrid B'],
    ]) expect([a, b, sameTeam(a, b)]).toEqual([a, b, true])
    for (const [a, b] of [
      ['Queens Park Rangers', 'QPR'], ['Brøndby', 'Brondby IF'],
    ]) expect([a, b, sameTeam(a, b)]).toEqual([a, b, true])
    for (const [a, b] of [
      ['LKS Lodz', 'Widzew Lodz'], ['Atletico Madrid B', 'Atletico Madrid'], ['Bayern Munich (w)', 'Bayern Munich'],
      ['Gamba Osaka', 'Cerezo Osaka'], ['Rapid Wien', 'Austria Wien'],
    ]) expect([a, b, sameTeam(a, b)]).toEqual([a, b, false])
  })
  it('IMP-03-11 matches the short forms football-data.org spells out (found settling 7 Dec)', () => {
    expect(sameTeam('West Brom', 'West Bromwich Albion FC')).toBe(true)
    expect(sameTeam('Athletic Bilbao', 'Athletic Club')).toBe(true)
  })
})

describe('ING-06 the same fixture from two sources', () => {
  it('matches team variants with kick-offs within ±15 minutes, in either orientation', () => {
    const at = (hm) => `2026-12-05T${hm}:00.000Z`
    const be = { home: 'Manchester United', away: 'Wolverhampton Wanderers', kickoff: '15:00', kickoffUtc: at('15:00') }
    expect(sameFixture(be, { home: 'Man Utd', away: 'Wolves', kickoffUtc: at('15:10') })).toBe('same')
    expect(sameFixture(be, { home: 'Wolves', away: 'Man Utd', kickoffUtc: at('14:45') })).toBe('reversed')
    expect(sameFixture(be, { home: 'Man Utd', away: 'Wolves' })).toBe('same') // the source gave no time
    expect(sameFixture(be, { home: 'Man Utd', away: 'Wolves', kickoffUtc: at('15:16') })).toBeNull()
    expect(sameFixture(be, { home: 'Man City', away: 'Wolves', kickoffUtc: at('15:00') })).toBeNull()
    // Bare local times in unstated zones are never compared: 15:00 and 17:00 may be the same moment.
    expect(sameFixture({ ...be, kickoffUtc: undefined }, /** @type {object} */ ({ home: 'Man Utd', away: 'Wolves', kickoff: '17:00' }))).toBe('same')
    expect(sameFixture({ home: 'A Team', away: 'B Team', kickoffUtc: '2026-12-04T23:55:00.000Z' }, { home: 'A Team', away: 'B Team', kickoffUtc: '2026-12-05T00:05:00.000Z' })).toBe('same')
  })
  it('compares kick-off minutes across midnight; unknown times do not decide', () => {
    expect(kickoffsAgree('23:50', '00:04')).toBe(true)
    expect(kickoffsAgree('23:40', '00:04')).toBe(false)
    expect(kickoffsAgree('TBD', '15:00')).toBe(true)
    expect(kickoffsAgree(null, undefined)).toBe(true)
    expect(kickoffsAgree('15:00', '15:30', 30)).toBe(true)
  })
})

describe('ING-07 and ING-10: tips and markets', () => {
  it('maps provider market names to the app vocabulary and keeps unknown ones tidied', () => {
    for (const [raw, out] of [
      ['1X2', 'Match Result'], ['Full Time Result', 'Match Result'], ['BTTS', 'Both Teams To Score'], ['Both teams to score', 'Both Teams To Score'],
      ['Over/Under', 'Total Goals'], ['Goals', 'Total Goals'], ['Exact score', 'Correct Score'], ['DNB', 'Draw No Bet'], ['Money Line', 'Moneyline'],
      ['Total Points', 'Total Points'], ['  Player   to score ', 'Player to score'], [null, ''],
    ]) expect(canonicalMarket(raw)).toBe(out)
  })
  it('stores a tip once per provider, market and pick, ignoring case and spacing', () => {
    const tips = [
      { source: 'sk', market: 'Total Goals', pick: 'Over 2.5' },
      { source: 'sk', market: 'Goals', pick: 'over  2.5' },
      { source: 'sm', market: 'Total Goals', pick: 'Over 2.5' }, // another provider: kept
      { source: 'sk', market: 'Total Goals', pick: 'Under 2.5' },
    ]
    expect(dedupeTips(tips)).toEqual([tips[0], tips[2], tips[3]])
    expect(tipKey(tips[1])).toBe('sk|total goals|over 2.5')
    expect(dedupeTips()).toEqual([])
  })
})

// 2026-12-13: "Egnatia Rrogozhinë to win" was graded void for "Kf Egnatia" v Kauno Zalgiris:
// KF (Albania, Kosovo) and NK (Slovenia, Croatia) are club-type prefixes like FC and FK.
describe('KF and NK club prefixes', () => {
  it('are dropped like FC and FK', async () => {
    const { teamKey, sameTeam } = await import('../../shared/identity.mjs')
    expect(teamKey('Kf Egnatia')).toBe('egnatia')
    expect(teamKey('NK Celje')).toBe('celje')
    expect(sameTeam('Egnatia Rrogozhinë', 'Kf Egnatia')).toBe(true)
    expect(sameTeam('NK Celje', 'Celje')).toBe(true)
    expect(sameTeam('NK Maribor', 'NK Celje')).toBe(false)
  })
})

// 2026-12-13: "Brighton v As Monaco" (11 Dec slate) did not join "Brighton v Monaco", settled on
// the 10 Dec slate: fixture identity compares team keys, and AS is a club prefix like FC.
describe('AS club prefix', () => {
  it('is dropped like FC', async () => {
    const { teamKey, sameTeam } = await import('../../shared/identity.mjs')
    expect(teamKey('As Monaco')).toBe('monaco')
    expect(teamKey('AS Roma')).toBe('roma')
    expect(teamKey('Las Palmas')).toBe('las palmas')
    expect(sameTeam('AS Monaco', 'Monaco')).toBe(true)
  })
})

// 2026-12-13: a match settled from its copy on another slate (`twinOf`) must not be counted
// again: "Liverpool v Leeds United" (10 Dec) took the 0-0 of "Liverpool v Leeds" (12 Dec),
// whose team key differs, and both would have counted.
describe('fixture identity and twin-settled copies', () => {
  const m = (id, home, away, result, extra = {}) => ({ id, home, away, ...(result ? { result } : {}), ...extra })
  const day = (slateDate, matches) => ({ slateDate, sports: [{ key: 'football', matches }] })
  it('never counts a twin copy while its source slate is in the set', async () => {
    const { fixtureIdentities, dedupeSlates } = await import('../../shared/identity.mjs')
    const slates = [
      day('2026-12-10', [m('liverpool-vs-leedsunited', 'Liverpool', 'Leeds United', { score: '0-0', twinOf: '2026-12-12' }, { kickoffUtc: '2026-12-12T15:00:00.000Z' }),
        m('jag', 'Jagiellonia', 'Crystal Palace', { score: '2-2' })]),
      day('2026-12-11', [m('jag2', 'Jagiellonia', 'Crystal Palace', { score: '2-2', twinOf: '2026-12-10' })]),
      day('2026-12-12', [m('liverpool-vs-leeds', 'Liverpool', 'Leeds', { score: '0-0' }, { kickoffUtc: '2026-12-12T15:00:00.000Z' })]),
    ]
    const kept = dedupeSlates(slates, fixtureIdentities(slates)).flatMap((s) => s.sports[0].matches.map((x) => `${s.slateDate}:${x.id}`))
    expect(kept.sort()).toEqual(['2026-12-10:jag', '2026-12-12:liverpool-vs-leeds'])
  })
  it('counts one copy of a fixture one slate lists under two spellings (live 2026-12-13: 22 pairs)', async () => {
    const { fixtureIdentities, dedupeSlates } = await import('../../shared/identity.mjs')
    const tips = [{ source: 'sa', market: 'Match Result', pick: 'Benfica to win' }]
    const slates = [
      day('2026-12-10', [
        m('benfica-vs-oficrete', 'Benfica', 'Ofi Crete', { score: '6-1' }, { tips, kickoffUtc: '2026-12-10T20:00:00.000Z' }),
        m('benfica-vs-ofi', 'Benfica', 'OFI', { score: '6-1' }, { tips }), // undated copy: the same fixture
        m('mjallby-vs-pafos', 'Mjallby', 'Pafos FC', { score: '0-1' }, { tips }),
        m('mjaellby-vs-pafos', 'Mjallby', 'Paphos FC', null, { kickoffUtc: '2026-12-10T17:45:00.000Z', tips: [] }), // open, no tip
      ]),
      // Another sport: the same teams twice in a day stay two games (a doubleheader).
      { slateDate: '2026-12-10', sports: [{ key: 'baseball', matches: [m('g1', 'Mets', 'Braves', { score: '3-2' }), m('g2', 'Mets', 'Braves', { score: '1-4' })] }] },
    ]
    const ids = fixtureIdentities(slates)
    const kept = dedupeSlates(slates, ids).flatMap((s) => s.sports.flatMap((sp) => sp.matches.map((x) => x.id)))
    expect(kept.sort()).toEqual(['benfica-vs-oficrete', 'g1', 'g2', 'mjallby-vs-pafos'])
    // the dropped copy shares the kept one's fixture id
    expect(ids.idOf.get('2026-12-10|football|benfica-vs-ofi')).toBe(ids.idOf.get('2026-12-10|football|benfica-vs-oficrete'))
  })
  it('keeps two dated games of the same teams on different dates apart, even on one slate', async () => {
    const { fixtureIdentities } = await import('../../shared/identity.mjs')
    const slates = [day('2026-12-10', [
      m('a', 'Getafe', 'Escaldes', null, { kickoffUtc: '2026-12-10T17:45:00.000Z' }),
      m('b', 'Getafe', 'Escaldes', null, { kickoffUtc: '2026-12-17T17:45:00.000Z' }),
    ])]
    expect(fixtureIdentities(slates).duplicates.size).toBe(0)
  })
  it('counts a twin copy when its source slate is outside the set', async () => {
    const { fixtureIdentities } = await import('../../shared/identity.mjs')
    const slates = [day('2026-12-11', [m('jag2', 'Jagiellonia', 'Crystal Palace', { score: '2-2', twinOf: '2026-12-10' })])]
    expect(fixtureIdentities(slates).duplicates.size).toBe(0)
  })
})

describe('teamKey memo', () => {
  it('returns the same key from the cache as computed', async () => {
    const { teamKey } = await import('../../shared/identity.mjs')
    for (const n of ['Borussia Mönchengladbach', 'AS Monaco', 'Kf Egnatia', '', null, undefined]) expect(teamKey(n)).toBe(teamKey(n))
    expect(teamKey(null)).toBe(teamKey(''))
  })
})

describe('football-data.org Ligue 1 names (live 2026-12-13: Rennes v Monaco, Lyon v Marseille had no fixture)', () => {
  it.each([
    ['Lyon', 'Olympique Lyonnais'], ['Rennes', 'Stade Rennais FC 1901'], ['Rennes', 'Stade Rennais'],
    ['Estac Troyes', 'ES Troyes AC'], ['Troyes', 'ES Troyes AC'], ['RC Lens', 'Racing Club de Lens'], ['Lens', 'Racing Club de Lens'],
  ])('%s is %s', (a, b) => expect(sameTeam(a, b)).toBe(true))
  it('keeps other sides apart', () => {
    expect(sameTeam('Lyon', 'Lyon (w)')).toBe(false)
    expect(sameTeam('Rennes', 'Lens')).toBe(false)
  })
})

describe('OpenLigaDB European names (live 2026-12-13: H Beer Sheva v Juventus, Getafe v Inter Escaldes had no fixture)', () => {
  it.each([
    ['Union St Gilloise', 'Union Saint-Gilloise'], ['Crvena Zvezda', 'Red Star Belgrade'], ['St Truiden', 'VV Sint-Truiden'],
    ['Agf', 'AGF Aarhus'], ['Pafos FC', 'Paphos FC'], ['Celtic', 'Celtic Glasgow'], ['Sparta Praha', 'Sparta Prague'],
    ['Olympiakos Piraeus', 'Olympiacos Piraeus'], ['Olympiacos', 'Olympiacos Piraeus'], ['FK Zalgiris Kaunas', 'FK Kauno Žalgiris'],
    ['OFI', 'OFI Crete'], ['Ferencvarosi TC', 'Ferencváros Budapest'], ['H Beer Sheva', 'Hapoel Beer Sheva'],
    ['Inter Escaldes', "Inter Club d'Escaldes"],
  ])('%s is %s', (a, b) => expect(sameTeam(a, b)).toBe(true))
  it('keeps other sides apart', () => {
    expect(sameTeam('Celtic', 'Celtic (w)')).toBe(false)
    expect(sameTeam('Inter Escaldes', 'Inter Milan')).toBe(false)
    expect(sameTeam('Sparta Praha', 'Sparta Rotterdam')).toBe(false)
    expect(sameTeam('Zalgiris Vilnius', 'FK Kauno Žalgiris')).toBe(false)
  })
})

describe('Guatemala names (live 2026-12-14: Antigua Guatemala v Club Xelaju and Antigua GFC v Xelaju were two rows)', () => {
  it('matches bettingexpert\'s and Statarea\'s names for Antigua', () => {
    expect(sameTeam('Antigua Guatemala', 'Antigua GFC')).toBe(true)
    expect(sameTeam('Club Xelaju', 'Xelaju')).toBe(true)
    expect(sameTeam('Antigua GFC', 'Antigua and Barbuda')).toBe(false)
  })
  it('treats the two rows as one fixture', () => {
    expect(sameFixture({ home: 'Antigua Guatemala', away: 'Club Xelaju' }, { home: 'Antigua GFC', away: 'Xelaju' })).toBe('same')
  })
})
