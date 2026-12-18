// Final scores from OpenLigaDB (I-24): https://api.openligadb.de, open, no key, no sign-up.
// Checked 2026-12-11:
// - data licence (www.openligadb.de/lizenz): ODbL 1.0, free use including commercial, with
//   attribution "Daten von OpenLigaDB (www.openligadb.de), lizenziert unter ODbL 1.0"
//   where users can find it (the Data sources page shows it);
// - API terms (www.openligadb.de/nutzungsbedingungen): fair use, a few requests a day
//   outside live matches, back off on 429/5xx, and an identifying User-Agent with a contact;
//   data is entered by users without editorial review;
// - robots.txt on www.openligadb.de disallows admin and page paths only; the API host has
//   none.
// Hence: one request per league per run, only matches the source marks finished, only the
// "Endergebnis" of a matchday ("N. Spieltag") game, never one with extra time or penalties
// recorded, and never before its kick-off. Leagues are community-maintained per season: the
// shortcuts below are the 2026/27 ones that held results on 2026-12-11.
import { getJson } from './http.mjs'
import { localDate } from '../../shared/dates.mjs'

export const OPENLIGADB_URL = 'https://api.openligadb.de'
export const OPENLIGADB_UA = 'BetPredict/1.0 (+https://betpredict-xi.vercel.app)'
export const OPENLIGADB_LEAGUES = [
  { shortcut: 'ucl', season: 2026, competition: 'Champions League' },
  { shortcut: 'uel2026', season: 2026, competition: 'Europa League' },
  { shortcut: 'uecl2026', season: 2026, competition: 'Conference League' },
]

// German place and club names as the slates' sources spell them in English. Whole words.
const EXONYMS = [
  ['Roter Stern', 'Red Star'], ['Stade Rennes', 'Stade Rennais'], ['Beer Scheva', 'Beer Sheva'],
  ['Mailand', 'Milan'], ['Prag', 'Prague'], ['Belgrad', 'Belgrade'], ['München', 'Munich'],
  ['Lissabon', 'Lisbon'], ['Piräus', 'Piraeus'], ['Olympiakos', 'Olympiacos'], ['Kreta', 'Crete'],
  ['Athen', 'Athens'], ['Rom', 'Roma'], ['Brügge', 'Brugge'], ['Kopenhagen', 'Copenhagen'],
  ['Tiflis', 'Tbilisi'], ['Nikosia', 'Nicosia'], ['Wien', 'Vienna'], ['Pilsen', 'Plzen'],
  ['ZSKA', 'CSKA'], ['Neapel', 'Napoli'],
]
/** @type {Array<[RegExp, string]>} */
const EXONYM_RE = EXONYMS.map(([de, en]) => [new RegExp(`(?<!\\p{L})${de}(?!\\p{L})`, 'gu'), en])

/** An OpenLigaDB team name with German place names in English ("Sparta Prag" → "Sparta Prague"). */
export const englishName = (/** @type {unknown} */ name) => EXONYM_RE.reduce((s, [re, en]) => s.replace(re, en), String(name ?? '').trim())

/**
 * One getmatchdata entry, as far as it is read; every field is checked before use.
 * @typedef {{ team1?: { teamName?: string }, team2?: { teamName?: string }, matchDateTimeUTC?: string,
 *   matchIsFinished?: boolean, group?: { groupName?: string },
 *   matchResults?: Array<{ resultName?: string, pointsTeam1?: number, pointsTeam2?: number } | null> }} OlMatch
 * @typedef {{ home: string, away: string, hg: number, ag: number, date: string | null }} OlFinal
 * @typedef {{ home: string, away: string, utcDate: string, competition: string, status: 'FINISHED' | 'SCHEDULED' }} OlFixture
 * @typedef {{ shortcut: string, season: number, competition: string }} OlLeague
 * @typedef {{ errors?: string[], olChecked?: boolean, [k: string]: unknown }} OlReport
 */

const MATCHDAY = /Spieltag/i
const NOT_90_MINUTES = /verl|elfm|n\.\s?v|i\.\s?e|penalt|extra/i
const MIN_GAME_MS = 105 * 60_000

/**
 * { finals, fixtures } from one league's getmatchdata answer.
 * @param {unknown} matches
 * @param {{ competition: string, now?: Date, tz?: string }} opts
 */
export function parseOpenLigaMatches(matches, { competition, now = new Date(), tz = undefined }) {
  /** @type {OlFinal[]} */
  const finals = []
  /** @type {OlFixture[]} */
  const fixtures = []
  for (const m of /** @type {Array<OlMatch | null>} */ (Array.isArray(matches) ? matches : [])) {
    const home = englishName(m?.team1?.teamName)
    const away = englishName(m?.team2?.teamName)
    const kick = Date.parse(m?.matchDateTimeUTC ?? '')
    if (!home || !away || !Number.isFinite(kick)) continue
    if (!m) continue
    fixtures.push({ home, away, utcDate: new Date(kick).toISOString(), competition, status: m.matchIsFinished ? 'FINISHED' : 'SCHEDULED' })
    if (m.matchIsFinished !== true || !MATCHDAY.test(m.group?.groupName ?? '')) continue
    if (now.getTime() < kick + MIN_GAME_MS) continue
    const results = m.matchResults ?? []
    if (results.some((r) => NOT_90_MINUTES.test(r?.resultName ?? ''))) continue
    const end = results.find((r) => r?.resultName === 'Endergebnis')
    if (!end || !Number.isInteger(end.pointsTeam1) || !Number.isInteger(end.pointsTeam2)) continue
    finals.push({ home, away, hg: Number(end.pointsTeam1), ag: Number(end.pointsTeam2), date: localDate(new Date(kick), tz) })
  }
  return { finals, fixtures }
}

/**
 * Every configured league, one request each. A failed league is recorded in `report.errors`.
 * @param {{ fetchJson?: (url: string, opts: import('./http.mjs').FetchOpts) => Promise<unknown>, now?: Date,
 *   tz?: string, report?: OlReport, leagues?: OlLeague[] }} [opts]
 */
export async function openLigaResults({ fetchJson = getJson, now = new Date(), tz = undefined, report = {}, leagues = OPENLIGADB_LEAGUES } = {}) {
  /** @type {OlFinal[]} */
  const finals = []
  /** @type {OlFixture[]} */
  const fixtures = []
  const errors = (report.errors ??= [])
  for (const { shortcut, season, competition } of leagues) {
    try {
      const json = await fetchJson(`${OPENLIGADB_URL}/getmatchdata/${shortcut}/${season}`, { retries: 1, timeoutMs: 20000, headers: { 'User-Agent': OPENLIGADB_UA } })
      const out = parseOpenLigaMatches(json, { competition, now, tz })
      finals.push(...out.finals)
      fixtures.push(...out.fixtures)
      report.olChecked = true
    } catch (e) {
      errors.push(`openligadb ${shortcut}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return { finals, fixtures }
}
