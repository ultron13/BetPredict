// Which football-data.co.uk division and teams a slate match is (M-10; docs/research/
// MODEL_WIRING.md §2). The site's league labels come from several sources in several formats
// ("Ligue 1", "France Ligue 2", "FRANCE - LIGUE 2"), and football-data.co.uk spells teams in
// short forms ("Man United", "Ath Madrid"). A wrong match would put one club's strength on
// another, so every doubt resolves to no match: the model then gives no forecast.
//
// The football-data.co.uk spellings in FDUK_ALIASES are from memory of its files, not checked
// against them (Claude does not fetch the site); `npm run model:names` (M-14) measures the
// match rate on the owner's downloaded files.
import { teamKey, sameTeam } from '../identity.mjs'

/** football-data.co.uk's division codes (www.football-data.co.uk/notes.txt). */
export const FDUK_DIVISIONS = {
  E0: 'Premier League', E1: 'Championship', E2: 'League One', E3: 'League Two', EC: 'National League',
  SC0: 'Scottish Premiership', SC1: 'Scottish Championship', SC2: 'Scottish League One', SC3: 'Scottish League Two',
  D1: 'Bundesliga', D2: '2. Bundesliga', I1: 'Serie A', I2: 'Serie B', SP1: 'La Liga', SP2: 'Segunda División',
  F1: 'Ligue 1', F2: 'Ligue 2', N1: 'Eredivisie', B1: 'Belgian Pro League', P1: 'Primeira Liga', T1: 'Süper Lig', G1: 'Super League Greece',
}

/** @param {unknown} s */
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

// Cups, continental and international competitions, play-offs: teams from different leagues or
// one-off games, which a per-league fit cannot price.
const CUP = /\b(cup|copa|coppa|pokal|coupe|taca|trophy|shield|champions league|europa|conference league|nations league|club championship|friendl\w*|international|qualif\w*|play-?offs?|super ?cup|supercopa|knockout)\b/
// Women's, youth and reserve competitions are not in football-data.co.uk's files.
const NOT_SENIOR_MEN = /\b(women|womens|femenil|feminine|feminin\w*|frauen|liga f|wsl|u\d{2}|youth|reserves?|primavera)\b/

// Countries a label may name, as prefix ("ENGLAND - …", "France Ligue 2") or adjective
// ("Scottish …"), and which of football-data.co.uk's countries each is.
/** @type {Array<[RegExp, string]>} */
const COUNTRY = [
  [/^(england|english|efl)\b/, 'england'], [/^(scotland|scottish|spfl)\b/, 'scotland'], [/^(germany|german)\b/, 'germany'],
  [/^(italy|italian)\b/, 'italy'], [/^(spain|spanish)\b/, 'spain'], [/^(france|french)\b/, 'france'],
  [/^(netherlands|dutch|holland)\b/, 'netherlands'], [/^(belgium|belgian)\b/, 'belgium'], [/^(portugal|portuguese)\b/, 'portugal'],
  [/^(turkey|turkish|turkiye)\b/, 'turkey'], [/^(greece|greek)\b/, 'greece'],
]

// [competition pattern (whole rest of the label), division, country it belongs to]. A bare
// label (no country) maps only where the name is unambiguous in practice.
/** @type {Array<[RegExp, string, string]>} */
const RULES = [
  [/^premier league$/, 'E0', 'england'], [/^championship$/, 'E1', 'england'], [/^league one$/, 'E2', 'england'],
  [/^league two$/, 'E3', 'england'], [/^national league$/, 'EC', 'england'],
  [/^premiership$/, 'SC0', 'scotland'], [/^championship$/, 'SC1', 'scotland'], [/^league one$/, 'SC2', 'scotland'], [/^league two$/, 'SC3', 'scotland'],
  [/^bundesliga$/, 'D1', 'germany'], [/^2\.? bundesliga$/, 'D2', 'germany'],
  [/^serie a$/, 'I1', 'italy'], [/^serie b$/, 'I2', 'italy'],
  [/^(la ?liga|laliga|primera division)$/, 'SP1', 'spain'], [/^(la ?liga ?2|laliga ?2|segunda division|la liga hypermotion)$/, 'SP2', 'spain'],
  [/^ligue 1$/, 'F1', 'france'], [/^ligue 2$/, 'F2', 'france'], [/^eredivisie$/, 'N1', 'netherlands'],
  [/^(jupiler pro league|pro league|first division a)$/, 'B1', 'belgium'], [/^(primeira liga|liga portugal)$/, 'P1', 'portugal'],
  [/^(super lig|super league)$/, 'T1', 'turkey'], [/^super league$/, 'G1', 'greece'],
]
// Bare names that belong to more than one country: never mapped without a country.
const AMBIGUOUS_BARE = new Set(['primera division', 'super league', 'pro league', 'first division a', 'premiership'])
// Bare names mapped although another country uses them, because the site's English-language
// sources use them for this one (a wrong guess is caught by team matching: both teams must be
// in that division's fit).
/** @type {Record<string, string>} */
const DEFAULT_COUNTRY = { premiership: 'scotland' }

/**
 * The football-data.co.uk division of a league label: a code such as 'E0', 'cup' for a cup or
 * a competition between leagues, or null when the league is not one football-data.co.uk covers.
 * @param {unknown} label
 * @returns {string | null}
 */
export function divisionOf(label) {
  let s = fold(label)
  if (!s) return null
  if (NOT_SENIOR_MEN.test(s)) return null
  if (CUP.test(s)) return 'cup'
  let country = null
  const dash = s.indexOf(' - ')
  if (dash >= 0) {
    const head = s.slice(0, dash)
    country = COUNTRY.find(([re]) => re.test(head))?.[1] ?? 'other'
    s = s.slice(dash + 3)
  } else {
    const hit = COUNTRY.find(([re]) => re.test(s))
    if (hit) {
      country = hit[1]
      s = s.replace(hit[0], '').trim()
    }
  }
  s = s.replace(/^(efl|spfl|sky bet|cinch|william hill)\s+/, '').replace(/^saudi\s+/, '')
  if (!country) {
    // No country named: a label like "Egypt Premier League" or "Australia A-League" names a
    // country we do not list, so only the bare competition names below can map.
    const rule = RULES.find(([re, , c]) => re.test(s) && (!AMBIGUOUS_BARE.has(s) || DEFAULT_COUNTRY[s] === c))
    return rule ? rule[1] : null
  }
  if (country === 'other') return null
  const rule = RULES.find(([re, , c]) => c === country && re.test(s))
  return rule ? rule[1] : null
}

// football-data.co.uk short forms → the names `teamKey` knows (keys as teamKey makes them).
// From memory of its files: verify with `npm run model:names` on real files (M-14).
/** @type {Record<string, string>} */
export const FDUK_ALIASES = {
  'ath madrid': 'atletico madrid', 'ath bilbao': 'athletic', sociedad: 'real sociedad', betis: 'real betis',
  celta: 'celta vigo', vallecano: 'rayo vallecano', espanol: 'espanyol', 'ein frankfurt': 'eintracht frankfurt',
  koln: '1 koln', 'fc koln': '1 koln', hamburg: 'hamburger', 'sheffield weds': 'sheffield wednesday',
  newcastle: 'newcastle united', brighton: 'brighton and hove albion', 'west ham': 'west ham united',
  'st etienne': 'saint etienne', 'paris sg': 'paris saint germain', 'nott m forest': 'nottingham forest',
  // Checked against the owner's downloaded files (2026-12-12): P1 spells Sporting "Sp Lisbon".
  'sp lisbon': 'sporting lisbon', 'sp braga': 'sporting braga',
}

// Slate spellings that need the same canonical form.
/** @type {Record<string, string>} */
const SLATE_ALIASES = {
  'athletic club': 'athletic', '1 fc koln': '1 koln', 'hamburger sv': 'hamburger',
  // Seen on the slates, unmatched in `npm run model:names` (2026-12-12).
  'sheff weds': 'sheffield wednesday', 'sheffield wed': 'sheffield wednesday', 'sporting cp': 'sporting lisbon',
}

/** One canonical key for a name from either side. @param {unknown} name */
function canon(name) {
  const k = teamKey(name)
  return FDUK_ALIASES[k] ?? SLATE_ALIASES[k] ?? k
}

/**
 * The one name in `teams` (football-data.co.uk spellings) that is `name`, or null when none or
 * more than one is.
 * @param {unknown} name
 * @param {string[]} teams
 * @returns {string | null}
 */
export function matchTeam(name, teams) {
  const c = canon(name)
  if (!c) return null
  const exact = teams.filter((t) => canon(t) === c)
  if (exact.length === 1) return exact[0]
  if (exact.length > 1) return null
  const loose = teams.filter((t) => sameTeam(canon(t), c))
  return loose.length === 1 ? loose[0] : null
}

/**
 * Where a slate match sits in the fitted divisions: { ok: true, div, home, away } with
 * football-data.co.uk spellings, or { ok: false, reason }. `fits` is { E0: { teams: [...] }, … }.
 * @param {{ league?: unknown, home?: unknown, away?: unknown }} match
 * @param {Record<string, { teams: string[] }>} fits
 * @returns {{ ok: true, div: string, home: string, away: string } | { ok: false, reason: string }}
 */
export function resolveFixture(match, fits) {
  const div = divisionOf(match.league)
  if (div === 'cup') return { ok: false, reason: 'cup or competition between leagues' }
  if (match.league && fold(match.league) && !div) return { ok: false, reason: 'league not covered by football-data.co.uk' }
  if (div) {
    if (!fits[div]) return { ok: false, reason: `no fitted model for ${div}` }
    const home = matchTeam(match.home, fits[div].teams)
    const away = matchTeam(match.away, fits[div].teams)
    if (!home || !away) return { ok: false, reason: `team not matched in ${div}: ${[!home && match.home, !away && match.away].filter(Boolean).join(', ')}` }
    return { ok: true, div, home, away }
  }
  /** @type {Array<{ ok: true, div: string, home: string, away: string }>} */
  const found = []
  for (const [d, f] of Object.entries(fits)) {
    const home = matchTeam(match.home, f.teams)
    const away = matchTeam(match.away, f.teams)
    if (home && away) found.push({ ok: true, div: d, home, away })
  }
  if (found.length === 1) return found[0]
  return { ok: false, reason: found.length ? 'teams found in more than one fitted league' : 'teams not found together in one fitted league' }
}
