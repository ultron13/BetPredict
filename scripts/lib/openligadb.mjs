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
export const englishName = (name) => EXONYM_RE.reduce((s, [re, en]) => s.replace(re, en), String(name ?? '').trim())

const MATCHDAY = /Spieltag/i
const NOT_90_MINUTES = /verl|elfm|n\.\s?v|i\.\s?e|penalt|extra/i
const MIN_GAME_MS = 105 * 60_000

/** { finals, fixtures } from one league's getmatchdata answer. */
export function parseOpenLigaMatches(matches, { competition, now = new Date(), tz = undefined }) {
  const finals = []
  const fixtures = []
  for (const m of Array.isArray(matches) ? matches : []) {
    const home = englishName(m?.team1?.teamName)
    const away = englishName(m?.team2?.teamName)
    const kick = Date.parse(m?.matchDateTimeUTC ?? '')
    if (!home || !away || !Number.isFinite(kick)) continue
    fixtures.push({ home, away, utcDate: new Date(kick).toISOString(), competition, status: m.matchIsFinished ? 'FINISHED' : 'SCHEDULED' })
    if (m.matchIsFinished !== true || !MATCHDAY.test(m.group?.groupName ?? '')) continue
    if (now.getTime() < kick + MIN_GAME_MS) continue
    const results = m.matchResults ?? []
    if (results.some((r) => NOT_90_MINUTES.test(r?.resultName ?? ''))) continue
    const end = results.find((r) => r?.resultName === 'Endergebnis')
    if (!end || !Number.isInteger(end.pointsTeam1) || !Number.isInteger(end.pointsTeam2)) continue
    finals.push({ home, away, hg: end.pointsTeam1, ag: end.pointsTeam2, date: localDate(new Date(kick), tz) })
  }
  return { finals, fixtures }
}

/** Every configured league, one request each. A failed league is recorded in `report.errors`. */
export async function openLigaResults({ fetchJson = getJson, now = new Date(), tz = undefined, report = /** @type {Record<string, any>} */ ({}), leagues = OPENLIGADB_LEAGUES } = {}) {
  const finals = []
  const fixtures = []
  report.errors ??= []
  for (const { shortcut, season, competition } of leagues) {
    try {
      const json = await fetchJson(`${OPENLIGADB_URL}/getmatchdata/${shortcut}/${season}`, { retries: 1, timeoutMs: 20000, headers: { 'User-Agent': OPENLIGADB_UA } })
      const out = parseOpenLigaMatches(json, { competition, now, tz })
      finals.push(...out.finals)
      fixtures.push(...out.fixtures)
      report.olChecked = true
    } catch (e) {
      report.errors.push(`openligadb ${shortcut}: ${e.message}`)
    }
  }
  return { finals, fixtures }
}
