// Fixture identity across sources (backlog B10, ING-06/07/10): the same match listed by
// two providers under different team spellings, or kick-off times a few minutes apart,
// is one match; the same tip from one provider is stored once; market names map to one
// vocabulary. Conservative by design: when in doubt two entries stay separate (a missed
// merge shows a duplicate row; a wrong merge would attach one match's tips to another).

// Letters NFD does not decompose (Ł, Ø, ß, Đ, Æ) first: "Widzew Łódź" = "Widzew Lodz" (live 2026-12-13).
/** @type {Record<string, string>} */
const SPECIAL = { ł: 'l', Ł: 'l', ø: 'o', Ø: 'o', ß: 'ss', đ: 'd', Đ: 'd', æ: 'ae', Æ: 'ae' }
/** @param {unknown} s */
const fold = (s) => String(s ?? '').replace(/[łŁøØßđĐæÆ]/g, (c) => SPECIAL[c]).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
// A written-out umlaut between consonants ("Duesseldorf", "Nuernberg") = the plain vowel that
// NFD leaves after "Düsseldorf". Between consonants only, so "Queens" or "Rueda" are untouched
// in meaning either way: both spellings of a name get the same key.
/** @param {string} w */
const umlaut = (w) => w.replace(/([b-df-hj-np-tv-z])(ue|oe|ae)(?=[b-df-hj-np-tv-z])/g, (/** @type {string} */ _, /** @type {string} */ c, /** @type {string} */ d) => c + d[0])
// Initials written with dots or spaces ("L. R. Vicenza") = written together ("LR Vicenza").
/** @param {string[]} words @returns {string[]} */
function joinInitials(words) {
  /** @type {string[]} */
  const out = []
  let run = false
  for (const w of words) {
    if (w.length === 1 && run) out[out.length - 1] += w
    else out.push(w)
    run = w.length === 1 && (run || out[out.length - 1].length === 1)
  }
  return out
}

// Words that carry no identity on their own: dropped from keys, and never enough to
// match a team by themselves ("United" must not match every United).
export const DROP = new Set(['fc', 'afc', 'cf', 'sc', 'fk', 'kf', 'nk', 'as', 'sk', 'ac', 'the', 'club', 'football', 'calcio', 'cd', 'ud', 'sv', 'vfb', 'vfl', 'bk', 'if'])
export const GENERIC = new Set(['united', 'city', 'town', 'rovers', 'athletic', 'county', 'wanderers', 'albion', 'real', 'sporting', 'olympic', 'olympique', 'dynamo', 'dinamo', 'inter', 'saint', 'st', 'borough', 'hotspur', 'rangers', 'celtic', 'women', 'u21', 'u23', 'u19', 'u20', 'u18', 'ii', 'b', 'reserves'])
// Squad qualifiers: a reserve, youth or women's side is a different team.
const SQUAD = /\b(u\d{2}|ii|b|reserves?|women|w)\b/
const SQUAD_WORD = /^(u\d{2}|ii|b|reserves?|women|w)$/

// Common short forms, by their key. Only unambiguous ones.
/** @type {Record<string, string>} */
export const TEAM_ALIASES = {
  'man utd': 'manchester united', 'man united': 'manchester united', 'manchester utd': 'manchester united',
  'man city': 'manchester city',
  spurs: 'tottenham hotspur', tottenham: 'tottenham hotspur',
  wolves: 'wolverhampton wanderers', wolverhampton: 'wolverhampton wanderers',
  'nottm forest': 'nottingham forest', "nott'm forest": 'nottingham forest',
  'sheff utd': 'sheffield united', 'sheffield utd': 'sheffield united', 'sheff wed': 'sheffield wednesday',
  psg: 'paris saint germain', 'paris sg': 'paris saint germain', 'paris st germain': 'paris saint germain',
  'inter milan': 'internazionale', 'inter': 'internazionale',
  'atletico': 'atletico madrid', 'atl madrid': 'atletico madrid',
  'bayern': 'bayern munich', 'bayern munchen': 'bayern munich',
  'gladbach': 'borussia monchengladbach', "m'gladbach": 'borussia monchengladbach',
  'leverkusen': 'bayer leverkusen', 'dortmund': 'borussia dortmund',
  qpr: 'queens park rangers', hearts: 'heart of midlothian', nijmegen: 'nec', 'nec nijmegen': 'nec',
  'dundee utd': 'dundee united', 'leeds utd': 'leeds united', 'newcastle utd': 'newcastle united',
  'west ham utd': 'west ham united', 'cambridge utd': 'cambridge united', 'oxford utd': 'oxford united',
  // football-data.org spells these out (IMP-03-11); "Athletic Club" keys to "athletic".
  'west brom': 'west bromwich albion', 'athletic bilbao': 'athletic',
  // Slate spellings of Europa League sides (I-24, OpenLigaDB).
  'union sg': 'union saint gilloise', 'b leverkusen': 'bayer leverkusen',
  'peterborough utd': 'peterborough united', 'rotherham utd': 'rotherham united', 'carlisle utd': 'carlisle united',
  // Live 2026-12-13: these split one 12 Dec fixture into a graded row and a pending one.
  'sporting lisbon': 'sporting cp', 'sporting clube de portugal': 'sporting cp', 'borussia mbach': 'borussia monchengladbach',
  'stade brestois 29': 'brest', 'stade brestois': 'brest', 'mk dons': 'milton keynes dons',
  'rapid wien': 'rapid vienna', 'g osaka': 'gamba osaka', 'c osaka': 'cerezo osaka', 'atletico madrileno': 'atletico madrid b',
  'erzurum bb': 'erzurumspor', 'bb erzurumspor': 'erzurumspor',
  // Live 2026-12-13: Sports Mole's short names split three Eredivisie/Primeira Liga fixtures in two.
  psv: 'psv eindhoven', az: 'az alkmaar',
  'pusamania borneo': 'borneo samarinda', 'borneo fc samarinda': 'borneo samarinda',
  guimaras: 'vitoria guimaras', 'vitoria sc': 'vitoria guimaras', 'vitoria de guimaras': 'vitoria guimaras',
  // Live 2026-12-13: football-data.org's Ligue 1 names; Rennes v Monaco and Lyon v Marseille
  // found no fixture there and waited on SoccerVital instead.
  'olympique lyonnais': 'lyon', 'stade rennais 1901': 'rennes', 'stade rennais': 'rennes',
  'es troyes': 'troyes', 'estac troyes': 'troyes', 'rc lens': 'lens', 'racing de lens': 'lens',
  // OpenLigaDB's Europa/Conference League names against the slate's (live 2026-12-13: H Beer
  // Sheva v Juventus and Getafe v Inter Escaldes found no fixture; a scan of 10–14 Dec found these).
  'union st gilloise': 'union saint gilloise', 'crvena zvezda': 'red star belgrade',
  'st truiden': 'sint truiden', 'vv sint truiden': 'sint truiden', 'agf aarhus': 'agf',
  pafos: 'paphos', 'celtic glasgow': 'celtic', 'sparta prague': 'sparta praha',
  olympiakos: 'olympiacos', 'olympiakos piraeus': 'olympiacos', 'olympiacos piraeus': 'olympiacos',
  'zalgiris kaunas': 'kauno zalgiris', 'ofi crete': 'ofi',
  ferencvarosi: 'ferencvaros', 'ferencvarosi tc': 'ferencvaros', 'ferencvaros budapest': 'ferencvaros',
  'h beer sheva': 'hapoel beer sheva', 'hapol beer sheva': 'hapoel beer sheva',
  'inter descaldes': 'inter escaldes',
  // Guatemala (live 2026-12-14: bettingexpert and Statarea listed the same playoff twice)
  'antigua guatemala': 'antigua gfc',
  // Live 2026-12-13/15: one Eliteserien and one Saudi Pro League fixture each listed twice.
  vaalerenga: 'valerenga', 'ham kam': 'hamarkameratene', 'al qadisiyah': 'al qadsiah',
}

/** A team's key: accents, case, punctuation and filler words removed; known short forms expanded. */
// teamKey is pure and called with the same few thousand names over and over (statistics,
// ticket grading, twin settlement): 18 s of the stats computation on four live slates
// (2026-12-13) was spent recomputing it. Bounded, so a long-lived server cannot grow it forever.
/** @type {Map<string, string>} */
const KEY_CACHE = new Map()
const KEY_CACHE_MAX = 20_000
/** @param {unknown} name @returns {string} */
export function teamKey(name) {
  const k = String(name ?? '')
  const hit = KEY_CACHE.get(k)
  if (hit !== undefined) return hit
  const v = computeTeamKey(k)
  if (KEY_CACHE.size >= KEY_CACHE_MAX) KEY_CACHE.clear()
  KEY_CACHE.set(k, v)
  return v
}

/** @param {string} name */
function computeTeamKey(name) {
  const words = womenAsW(joinInitials(fold(name).replace(/&/g, ' and ').replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean).map(umlaut)))
  const joined = words.join(' ')
  if (TEAM_ALIASES[joined]) return TEAM_ALIASES[joined]
  const kept = joinSpor(words.map((w) => w.replace(/'/g, '')).filter((w) => w && !DROP.has(w)))
  const key = kept.join(' ')
  if (TEAM_ALIASES[key]) return TEAM_ALIASES[key]
  // A reserve or youth side of an aliased club ("Athletic Bilbao B" = "Athletic Club B").
  const squad = kept.length > 1 && SQUAD_WORD.test(kept[kept.length - 1]) ? kept[kept.length - 1] : null
  const base = squad && TEAM_ALIASES[kept.slice(0, -1).join(' ')]
  return base ? `${base} ${squad}` : key
}

// A women's side is written "Lazio Women", "Lazio (w)", "Lazio Ladies", "Atletico Madrid
// Femenino (w)": one qualifier, "w", so the squad check compares like with like (2026-12-13).
const WOMEN = new Set(['women', 'womens', 'ladies', 'frauen', 'femenino', 'feminino', 'femminile', 'feminin', 'feminine', 'w'])
/** @param {string[]} words */
function womenAsW(words) {
  /** @type {string[]} */
  const out = []
  for (const w of words) {
    if (!WOMEN.has(w)) out.push(w)
    else if (out.length && !out.includes('w')) out.push('w')
    else if (!out.length) out.push(w)
  }
  return out
}

// Turkish clubs are written "Somaspor" and "Soma Spor" by different sources: join a
// trailing "spor" onto the word before it so both spellings key alike (live 2026-12-13).
/** @param {string[]} words */
function joinSpor(words) {
  /** @type {string[]} */
  const out = []
  for (const w of words) {
    if (w === 'spor' && out.length && !/^\d+$/.test(out[out.length - 1])) out[out.length - 1] += 'spor'
    else out.push(w)
  }
  return out
}

/**
 * Whether two names are the same team: equal keys, or every word of the shorter name
 * appears in the longer and at least one of those words is distinctive (not generic, 4+
 * letters). A squad qualifier (U21, II, Women) must agree.
 * @param {unknown} a
 * @param {unknown} b
 */
export function sameTeam(a, b) {
  const ka = teamKey(a)
  const kb = teamKey(b)
  if (!ka || !kb) return false
  if (ka === kb) return true
  if (SQUAD.test(ka) !== SQUAD.test(kb) || (ka.match(SQUAD)?.[0] ?? '') !== (kb.match(SQUAD)?.[0] ?? '')) return false
  const [short, long] = ka.length <= kb.length ? [ka, kb] : [kb, ka]
  const sw = short.split(' ')
  const lw = new Set(long.split(' '))
  return sw.every((w) => lw.has(w)) && sw.some((w) => w.length >= 4 && !GENERIC.has(w))
}

/** Minutes past midnight UTC for an ISO time, or past midnight for "HH:MM"; null if unknown. */
/** @param {string | null | undefined} k */
function minutesOf(k) {
  if (!k) return null
  const iso = /^\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2})/.exec(k)
  if (iso) return +iso[1] * 60 + +iso[2]
  const hm = /^(\d{1,2}):(\d{2})$/.exec(k)
  return hm ? +hm[1] * 60 + +hm[2] : null
}

/**
 * Kick-offs within `tolerance` minutes (across midnight); unknown on either side does not rule a match out.
 * @param {string | null | undefined} a
 * @param {string | null | undefined} b
 */
export function kickoffsAgree(a, b, tolerance = 15) {
  const x = minutesOf(a)
  const y = minutesOf(b)
  if (x == null || y == null) return true
  const d = Math.abs(x - y)
  return Math.min(d, 1440 - d) <= tolerance
}

/**
 * 'same' when both teams match in order, 'reversed' when they match the other way round,
 * null otherwise. Entries are { home, away, kickoffUtc? }. Kick-offs must agree only when
 * both are known in UTC: a bare "15:00" is in a zone the source does not state (and the
 * Odds API's is the server's), so two of those cannot be compared.
 * @param {FixtureLike} a
 * @param {FixtureLike} b
 * @returns {'same' | 'reversed' | null}
 */
export function sameFixture(a, b, tolerance = 15) {
  if (!kickoffsAgree(a.kickoffUtc, b.kickoffUtc, tolerance)) return null
  if (sameTeam(a.home, b.home) && sameTeam(a.away, b.away)) return 'same'
  if (sameTeam(a.home, b.away) && sameTeam(a.away, b.home)) return 'reversed'
  return null
}

/** @param {string} k */
const squadOf = (k) => k.match(SQUAD)?.[0] ?? ''

/**
 * Two spellings that may name one team: the same team, or the same squad sharing a distinctive
 * word's first four letters ("Sheff Weds" / "Sheffield Wednesday", "Slavia Praha" / "Slavia
 * Prague", "Tochigi Uva" / "Tochigi City"). Too loose alone: only `sameFixtureOnDay` uses it, beside
 * a team that matches outright on one day's football slate.
 * @param {unknown} a
 * @param {unknown} b
 */
export function akinTeam(a, b) {
  if (sameTeam(a, b)) return true
  const ka = teamKey(a)
  const kb = teamKey(b)
  if (!ka || !kb || squadOf(ka) !== squadOf(kb)) return false
  // Different club words on each side ("Manchester United" / "Manchester City") are two clubs.
  const wa = ka.split(' ')
  const wb = kb.split(' ')
  /** @param {string[]} ws @param {string[]} other */
  const generic = (ws, other) => ws.some((w) => GENERIC.has(w) && !other.includes(w))
  if (generic(wa, wb) && generic(wb, wa)) return false
  // So are different numbers or single letters on each side ("Chelsea 1" / "Chelsea 2").
  /** @param {string[]} ws @param {string[]} other */
  const tag = (ws, other) => ws.some((w) => (/\d/.test(w) || w.length === 1) && !other.includes(w))
  if (tag(wa, wb) && tag(wb, wa)) return false
  /** @param {string} k */
  const stems = (k) => k.split(' ').filter((w) => w.length >= 4 && !GENERIC.has(w) && !/^\d+$/.test(w)).map((w) => w.slice(0, 4))
  const sb = new Set(stems(kb))
  return stems(ka).some((w) => sb.has(w))
}

/**
 * For two football entries of one slate: like sameFixture without the times, and also 'same' /
 * 'reversed' when one side is the same team and the other is akin. Football has no double-headers
 * (sameMatch, I-05), so a team on one day's slate plays one game, and the other side is one team
 * spelt two ways (live 2026-12-14: about twenty games on 10–14 Dec were listed twice or three times
 * under other spellings, "Leicester v Sheff Weds" / "Sheffield Wed" / "Sheffield Wednesday", and
 * the copies were graded, or left pending, apart). Kick-off dates must agree where both are stated.
 * @param {FixtureLike} a
 * @param {FixtureLike} b
 * @returns {'same' | 'reversed' | null}
 */
export function sameFixtureOnDay(a, b) {
  const da = kickoffDate(a)
  const db = kickoffDate(b)
  if (da && db && da !== db) return null
  const rel = sameFixture({ home: a.home, away: a.away }, { home: b.home, away: b.away })
  if (rel) return rel
  /** @param {unknown} h1 @param {unknown} a1 @param {unknown} h2 @param {unknown} a2 */
  const pair = (h1, a1, h2, a2) => (sameTeam(h1, h2) && akinTeam(a1, a2)) || (akinTeam(h1, h2) && sameTeam(a1, a2))
  if (pair(a.home, a.away, b.home, b.away)) return 'same'
  if (pair(a.home, a.away, b.away, b.home)) return 'reversed'
  return null
}

// Market names as providers write them → the vocabulary the app uses.
/** @type {Array<[RegExp, string]>} */
const MARKETS = [
  [/^(match result|result|1x2|full[- ]time result|ft result|match winner|winner|to win)$/, 'Match Result'],
  [/^(both teams to score|btts|both teams score|gg\/ng)$/, 'Both Teams To Score'],
  [/^(total goals|goals|over\/under|goals over\/under|over\/under goals|total goals over\/under)$/, 'Total Goals'],
  [/^(correct score|exact score|scoreline)$/, 'Correct Score'],
  [/^(double chance)$/, 'Double Chance'],
  [/^(draw no bet|dnb)$/, 'Draw No Bet'],
  [/^(moneyline|money line|ml)$/, 'Moneyline'],
  [/^(total points|points total|over\/under points)$/, 'Total Points'],
  [/^(total runs|runs)$/, 'Total Runs'],
  [/^(first goal|first goalscorer team|team to score first|first to score|first team to score)$/, 'First Goal'],
]
/** A provider's market name in the app's vocabulary; unknown names are kept, tidied. @param {unknown} name */
export function canonicalMarket(name) {
  const t = String(name ?? '').replace(/\s+/g, ' ').trim()
  const k = t.toLowerCase()
  for (const [re, out] of MARKETS) if (re.test(k)) return out
  return t
}

/**
 * The identity of a tip: one provider, one market, one pick (case and spacing ignored).
 * @param {{ source?: unknown, market?: unknown, pick?: unknown }} t
 */
export const tipKey = (t) => `${t.source}|${canonicalMarket(t.market).toLowerCase()}|${String(t.pick ?? '').replace(/\s+/g, ' ').trim().toLowerCase()}`

/**
 * Tips with duplicates (same tipKey) removed, keeping the first.
 * @template {{ source?: unknown, market?: unknown, pick?: unknown }} T
 * @param {T[]} [tips]
 * @returns {T[]}
 */
export function dedupeTips(tips = []) {
  const seen = new Set()
  return tips.filter((t) => {
    const k = tipKey(t)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

// ---------------------------------------------------------------------------
// One fixture across slates (I-01). Preview sites publish days ahead, so the same match
// sits on several daily slates and would be graded and counted once per slate. A fixture
// is one sport, the same home and away team keys (in that order) and the same kick-off
// date. When a kick-off date is not stated (SportsMole's "TBD"), entries on slates at most
// PREVIEW_DAYS apart are taken as the same fixture. Each fixture is counted on one slate:
// the one dated on its kick-off date, else a settled one, else the latest. Stored slates
// are never changed: statistics dedupe on read.

export const PREVIEW_DAYS = 3

/**
 * @typedef {{ home?: unknown, away?: unknown, kickoffUtc?: string | null }} FixtureLike
 * @typedef {{ id: string, home?: unknown, away?: unknown, kickoffUtc?: string | null, tips?: unknown[], result?: { twinOf?: string | null } | null }} SlateMatch
 * @typedef {{ key: string, matches: SlateMatch[] }} SlateSport
 * @typedef {{ slateDate: string, sports: SlateSport[] }} Slate
 * @typedef {{ key: string, slateDate: string, kick: string | null, settled: number, twin: string | null, tipped: boolean }} Occurrence
 * @typedef {{ items: Occurrence[], dates: Set<string>, kick: string | null }} Cluster
 */
/** @param {string} d */
const dayNo = (d) => Math.floor(Date.parse(`${d}T00:00:00Z`) / 86_400_000)

/** The kick-off date (YYYY-MM-DD, UTC) when a full UTC time is stated; otherwise null. @param {{ kickoffUtc?: unknown } | null | undefined} m */
export function kickoffDate(m) {
  const k = m?.kickoffUtc
  return typeof k === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(k) ? k.slice(0, 10) : null
}

/** The key of one match on one slate. @param {string} slateDate @param {string} sportKey @param {string} id */
export const occurrenceKey = (slateDate, sportKey, id) => `${slateDate}|${sportKey}|${id}`

/** @param {Cluster} cluster @param {Occurrence} e */
function fits(cluster, e) {
  if (cluster.dates.has(e.slateDate)) return false // one slate never lists a fixture twice on purpose
  if (cluster.kick && e.kick) return cluster.kick === e.kick
  return [...cluster.dates].some((d) => Math.abs(dayNo(d) - dayNo(e.slateDate)) <= PREVIEW_DAYS)
}

/** @param {Occurrence} e @returns {Array<number | string>} */
const rank = (e) => [e.twin ? 0 : 1, e.kick === e.slateDate ? 1 : 0, e.settled ? 1 : 0, e.slateDate]
/** @param {Occurrence} a @param {Occurrence} b */
function better(a, b) {
  const [x, y] = [rank(a), rank(b)]
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] > y[i] ? a : b
  return a
}

/**
 * Fixture identities over a set of slates: `idOf` maps each occurrence key to its fixture
 * id; `duplicates` holds the occurrences to leave out when counting (all but the preferred
 * one of each fixture).
 * @param {Array<Slate | null | undefined>} slates
 * @returns {{ idOf: Map<string, string>, duplicates: Set<string> }}
 */
export function fixtureIdentities(slates) {
  /** @type {Map<string, Occurrence[]>} */
  const groups = new Map()
  const seen = new Set()
  /** @type {Map<string, Array<{ m: SlateMatch, g: string }>>} */
  const onDay = new Map() // slate date → its football entries and their groups
  for (const s of slates) {
    if (!s) continue
    for (const sp of s.sports ?? []) {
      for (const m of sp.matches ?? []) {
        const key = occurrenceKey(s.slateDate, sp.key, m.id)
        if (seen.has(key)) continue // the same entry repeated: computeStats counts it once already
        seen.add(key)
        let g = `${sp.key}|${teamKey(m.home)}|${teamKey(m.away)}`
        // A football entry spelt another way on the same slate joins the group of the first
        // (sameFixtureOnDay; live 2026-12-14: "Leicester v Sheffield Wed" and "Leicester v
        // Sheffield Wednesday" were both graded won and counted twice).
        if (sp.key === 'football') {
          const day = onDay.get(s.slateDate) ?? /** @type {Array<{ m: SlateMatch, g: string }>} */ (onDay.set(s.slateDate, []).get(s.slateDate))
          const twin = day.find((x) => x.g !== g && sameFixtureOnDay(x.m, m) === 'same')
          if (twin) g = twin.g
          day.push({ m, g })
        }
        const list = groups.get(g) ?? /** @type {Occurrence[]} */ (groups.set(g, []).get(g))
        // A copy settled from the same fixture on another slate (`twinOf`) ranks below the
        // copy settled from a result source, and is never the one counted while that slate is
        // in the set (2026-12-13: "Liverpool v Leeds United", settled from "Liverpool v Leeds",
        // has another team key, so it would have been counted twice).
        const twin = m.result?.twinOf ?? null
        list.push({ key, slateDate: s.slateDate, kick: kickoffDate(m), settled: m.result ? (twin ? 1 : 2) : 0, twin, tipped: (m.tips ?? []).length > 0 })
      }
    }
  }
  /** @type {Map<string, string>} */
  const idOf = new Map()
  /** @type {Set<string>} */
  const duplicates = new Set()
  // One slate can list a fixture twice under two spellings ("Benfica v Ofi Crete" and "Benfica v
  // OFI", live 2026-12-13: 22 such pairs in 10–14 Dec, ten of them graded twice). Same teams on
  // one slate, kick-offs equal or one not stated: one fixture. The copy kept is settled, then
  // tipped, then dated; only it takes part in the clustering across slates below.
  /** @type {Map<string, Occurrence>} */
  const sameSlate = new Map() // dropped copy's key → kept copy's key
  for (const [g, list] of groups) {
    // Football only: elsewhere the same teams can meet twice in a day (a baseball doubleheader).
    if (!g.startsWith('football|')) continue
    /** @type {Occurrence[]} */
    const kept = []
    for (const e of list) {
      const k = kept.find((x) => x.slateDate === e.slateDate && (!x.kick || !e.kick || x.kick === e.kick))
      if (!k) { kept.push(e); continue }
      const [win, lose] = sameSlateRank(e) > sameSlateRank(k) ? [e, k] : [k, e]
      if (win === e) kept[kept.indexOf(k)] = e
      win.kick ??= lose.kick
      sameSlate.set(lose.key, win)
    }
    groups.set(g, kept)
  }
  const dates = new Set(slates.map((s) => s?.slateDate))
  for (const [g, list] of groups) {
    /** @type {Cluster[]} */
    const clusters = []
    // Dated entries first, so an undated one joins the fixture whose date it fits.
    for (const e of [...list].sort((a, b) => (b.kick ? 1 : 0) - (a.kick ? 1 : 0) || a.slateDate.localeCompare(b.slateDate))) {
      const c = clusters.find((cl) => fits(cl, e))
      if (c) {
        c.items.push(e)
        c.dates.add(e.slateDate)
        c.kick ??= e.kick
      } else clusters.push({ items: [e], dates: new Set([e.slateDate]), kick: e.kick })
    }
    for (const c of clusters) {
      const keep = c.items.reduce(better)
      const id = `${g}|${c.kick ?? keep.slateDate}`
      for (const e of c.items) {
        idOf.set(e.key, id)
        if (e !== keep || (e.twin && dates.has(e.twin))) duplicates.add(e.key)
      }
    }
  }
  for (const [key, win] of sameSlate) {
    let w = win
    for (let next = sameSlate.get(w.key); next; next = sameSlate.get(w.key)) w = next
    const id = idOf.get(w.key)
    if (id !== undefined) idOf.set(key, id)
    duplicates.add(key)
  }
  return { idOf, duplicates }
}

/** Which of two copies of a fixture on one slate is counted: settled, then tipped, then dated. */
/** @param {Occurrence} e */
const sameSlateRank = (e) => e.settled * 4 + (e.tipped ? 2 : 0) + (e.kick ? 1 : 0)

/**
 * Slates with each fixture kept on its preferred slate only. New objects are made only for
 * slates that lose a match; the input is never modified. Generic over the caller's slate type
 * (which carries more than `Slate` names), so callers keep their own field types.
 * @template S
 * @param {S[]} input slates, each shaped as `Slate`
 * @param {{ duplicates: Set<string> }} [ids]
 * @returns {S[]}
 */
export function dedupeSlates(input, ids = fixtureIdentities(/** @type {Slate[]} */ (/** @type {unknown} */ (input)))) {
  if (!ids.duplicates.size) return input
  const slates = /** @type {Slate[]} */ (/** @type {unknown} */ (input))
  return /** @type {S[]} */ (/** @type {unknown} */ (slates.map((s) => {
    /** @param {SlateSport} sp @param {SlateMatch} m */
    const drop = (sp, m) => ids.duplicates.has(occurrenceKey(s.slateDate, sp.key, m.id))
    if (!s.sports.some((sp) => sp.matches.some((m) => drop(sp, m)))) return s
    return { ...s, sports: s.sports.map((sp) => ({ ...sp, matches: sp.matches.filter((m) => !drop(sp, m)) })) }
  })))
}
