// Historical football results and closing odds from football-data.co.uk (backlog A6), for the
// fitted Dixon–Coles model (A7) and the walk-forward backtest against the closing market (A8).
//
// The site (www.football-data.co.uk/notes.txt) publishes one CSV per division and season at
// /mmz4281/{season}/{div}.csv, e.g. /mmz4281/2425/E0.csv for the 2024/25 Premier League:
// Div, Date (dd/mm/yy or dd/mm/yyyy), Time, HomeTeam, AwayTeam, FTHG, FTAG, … and odds columns,
// among them Pinnacle's closing prices PSCH / PSCD / PSCA and the market average AvgCH / AvgCD /
// AvgCA. Older files have no Time and no closing columns.
//
// Use (owner decision, 2026-12-11): its robots.txt allows ordinary agents but blocks named AI
// crawlers, and it publishes no licence. BetPredict's own job downloads the files under an honest
// name (FDUK_UA: neither an AI crawler's name nor a browser disguise), checks robots.txt for that
// name before every download, fetches a file at most once a day (never again once its season is
// over), and keeps the raw files private: mode 600 in a git-ignored folder, never served. Only
// statistics derived from them are shown, credited to the site. Claude does not fetch the site.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { OPENLIGADB_UA } from '../openligadb.mjs'

export const FDUK_URL = 'https://www.football-data.co.uk'
/** The app's own name, the one OpenLigaDB already gets. */
export const FDUK_UA = OPENLIGADB_UA
/** Where the raw CSVs are kept (git-ignored). */
export const FDUK_DIR = 'data/football-data-uk'

/**
 * A decimal 1X2 price triple.
 * @typedef {{ home: number, draw: number, away: number }} Triple
 */
/**
 * A finished match from one CSV.
 * @typedef {{ div: string | null, date: string, time: string | null, home: string, away: string, hg: number, ag: number,
 *   closing: Triple | null, avgClosing: Triple | null }} FdukRow
 */
/** What fetch is used for here: a GET with headers, answering status, ok and text. @typedef {(url: string, init: { headers: Record<string, string> }) => Promise<{ status: number, ok: boolean, text: () => Promise<string> }>} FetchLike */

/** '2425' for the season starting in 2024. The site's files start with 1993/94. @param {number} startYear */
export function seasonCode(startYear) {
  if (!Number.isInteger(startYear) || startYear < 1993 || startYear > 2098) throw new RangeError(`no football-data.co.uk season starting in ${startYear}`)
  const two = (/** @type {number} */ y) => String(y % 100).padStart(2, '0')
  return `${two(startYear)}${two(startYear + 1)}`
}

/** @param {number} startYear @param {string} div */
export function csvUrl(startYear, div) {
  if (!/^[A-Z]{1,3}\d?$/.test(div)) throw new RangeError(`not a football-data.co.uk division code: ${div}`)
  return `${FDUK_URL}/mmz4281/${seasonCode(startYear)}/${div}.csv`
}

/** One CSV line into cells; double-quoted cells may hold commas ("" is a quote). */
/** @param {string} line */
function cells(line) {
  /** @type {string[]} */
  const out = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++ }
      else if (ch === '"') quoted = false
      else cur += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { out.push(cur); cur = '' }
    else cur += ch
  }
  out.push(cur)
  return out.map((c) => c.trim())
}

/** dd/mm/yy or dd/mm/yyyy → 'YYYY-MM-DD', or null when it is not a real date. @param {string | undefined} s */
function isoDate(s) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(s ?? '')
  if (!m) return null
  const y = m[3].length === 2 ? (Number(m[3]) < 50 ? 2000 : 1900) + Number(m[3]) : Number(m[3])
  const d = new Date(Date.UTC(y, Number(m[2]) - 1, Number(m[1])))
  if (d.getUTCFullYear() !== y || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[1])) return null
  return d.toISOString().slice(0, 10)
}

const goals = (/** @type {string | undefined} */ s) => (/^\d+$/.test(s ?? '') ? Number(s) : null)
const price = (/** @type {string | undefined} */ s) => { const x = Number(s); return s && Number.isFinite(x) && x > 1 ? x : null }
/**
 * A 1X2 price triple, or null unless all three are real decimal odds.
 * @param {(name: string) => string | undefined} get @param {string} h @param {string} d @param {string} a
 * @returns {Triple | null}
 */
function triple(get, h, d, a) {
  const home = price(get(h))
  const draw = price(get(d))
  const away = price(get(a))
  return home && draw && away ? { home, draw, away } : null
}

/**
 * Finished matches from one CSV: [{ div, date, time, home, away, hg, ag, closing, avgClosing }],
 * closing being Pinnacle's closing 1X2 (PSCH/PSCD/PSCA) and avgClosing the market average's, each
 * null when a column is missing or not a valid price. Rows with no score or no valid date are left
 * out. Throws when the text is not a results CSV (an error page, say).
 * @param {unknown} text
 * @returns {FdukRow[]}
 */
export function parseFootballDataCsv(text) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim())
  const head = cells(lines[0] ?? '')
  const col = (/** @type {string[]} */ ...names) => { for (const n of names) { const i = head.indexOf(n); if (i >= 0) return i } return -1 }
  const ix = { div: col('Div'), date: col('Date'), time: col('Time'), home: col('HomeTeam', 'HT'), away: col('AwayTeam', 'AT'), hg: col('FTHG', 'HG'), ag: col('FTAG', 'AG') }
  if (ix.date < 0 || ix.home < 0 || ix.away < 0 || ix.hg < 0 || ix.ag < 0) throw new Error('not a football-data.co.uk results CSV (no Date, HomeTeam, AwayTeam, FTHG and FTAG header)')
  /** @type {FdukRow[]} */
  const rows = []
  for (const line of lines.slice(1)) {
    const c = cells(line)
    const get = (/** @type {string} */ name) => { const i = head.indexOf(name); return i >= 0 ? c[i] : undefined }
    const date = isoDate(c[ix.date])
    const hg = goals(c[ix.hg])
    const ag = goals(c[ix.ag])
    const home = c[ix.home]
    const away = c[ix.away]
    if (!date || hg === null || ag === null || !home || !away) continue
    rows.push({
      div: ix.div >= 0 ? c[ix.div] || null : null,
      date,
      time: ix.time >= 0 && /^\d{1,2}:\d{2}$/.test(c[ix.time] ?? '') ? c[ix.time].padStart(5, '0') : null,
      home, away, hg, ag,
      closing: triple(get, 'PSCH', 'PSCD', 'PSCA'),
      avgClosing: triple(get, 'AvgCH', 'AvgCD', 'AvgCA'),
    })
  }
  return rows
}

/** Rows as fitDC's matches: { date (with the kick-off time when known), home, away, hg, ag }. @param {FdukRow[]} rows */
export const toFitMatches = (rows) => rows.map((r) => ({ date: r.time ? `${r.date}T${r.time}` : r.date, home: r.home, away: r.away, hg: r.hg, ag: r.ag }))

/**
 * Whether robots.txt lets `userAgent` fetch `path`. The group naming the agent's product token
 * applies (case-insensitive), else the * group; within it the longest matching Allow or Disallow
 * wins, Allow on a tie. An empty Disallow allows everything. Wildcards are treated literally: the
 * paths used here have none.
 * @param {unknown} robotsTxt @param {string} userAgent @param {string} path
 */
export function robotsAllows(robotsTxt, userAgent, path) {
  const token = String(userAgent).split(/[\s/]/)[0].toLowerCase()
  /** @typedef {{ allow: boolean, path: string }} Rule */
  /** @type {Array<{ agents: string[], rules: Rule[] }>} */
  const groups = []
  /** @type {{ agents: string[], rules: Rule[] } | null} */
  let cur = null
  let lastWasAgent = false
  for (const raw of String(robotsTxt).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim()
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line)
    if (!m) continue
    const key = m[1].toLowerCase()
    const val = m[2].trim()
    if (key === 'user-agent') {
      if (!lastWasAgent || !cur) { cur = { agents: [], rules: [] }; groups.push(cur) }
      cur.agents.push(val.toLowerCase())
      lastWasAgent = true
    } else {
      lastWasAgent = false
      if (cur && (key === 'allow' || key === 'disallow')) cur.rules.push({ allow: key === 'allow', path: val })
    }
  }
  const group = groups.find((g) => g.agents.includes(token)) ?? groups.find((g) => g.agents.includes('*'))
  if (!group) return true
  /** @type {Rule | null} */
  let best = null
  for (const r of group.rules) {
    if (!r.path || !path.startsWith(r.path)) continue
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r
  }
  return best ? best.allow : true
}

/** @param {FetchLike} fetchImpl @param {string} url */
async function get(fetchImpl, url) {
  const res = await fetchImpl(url, { headers: { 'User-Agent': FDUK_UA } })
  return { status: res.status, ok: res.ok, text: await res.text() }
}

/** A season is over (its file no longer changes) from 15 July of its second year. */
const seasonOver = (/** @type {number} */ startYear, /** @type {Date} */ now) => now >= new Date(Date.UTC(startYear + 1, 6, 15))

/**
 * One division's season: { rows, fromCache, file }. Uses the cached copy when it was downloaded
 * on the same UTC day, or at any time once the season is over; otherwise checks robots.txt for
 * FDUK_UA and downloads the file once. A failed or non-CSV download is not cached. Pass the same
 * `robots` object ({}) to every call of one run so robots.txt is read once per run, not per file.
 * @param {{ season: number, div: string, dir?: string, fetchImpl?: FetchLike, now?: Date, robots?: { text?: string } }} opts
 */
export async function loadSeason({ season, div, dir = FDUK_DIR, fetchImpl = globalThis.fetch, now = new Date(), robots = /** @type {{ text?: string }} */ ({}) }) {
  const url = csvUrl(season, div)
  const base = join(dir, `${div}-${seasonCode(season)}`)
  const file = `${base}.csv`
  let meta = null
  try { meta = JSON.parse(await readFile(`${base}.json`, 'utf8')) } catch { meta = null }
  if (meta?.fetchedAt) {
    const fetched = new Date(meta.fetchedAt)
    if (fetched.toISOString().slice(0, 10) === now.toISOString().slice(0, 10) || seasonOver(season, fetched)) {
      return { rows: parseFootballDataCsv(await readFile(file, 'utf8')), fromCache: true, file }
    }
  }
  if (robots.text === undefined) {
    const r = await get(fetchImpl, `${FDUK_URL}/robots.txt`)
    robots.text = r.ok ? r.text : '' // no robots.txt: nothing is disallowed
  }
  const rules = robots.text
  const path = new URL(url).pathname
  if (!robotsAllows(rules, FDUK_UA, path)) throw new Error(`football-data.co.uk robots.txt disallows ${path} for ${FDUK_UA}`)
  const res = await get(fetchImpl, url)
  if (!res.ok) throw new Error(`football-data.co.uk: HTTP ${res.status} for ${path}`)
  const rows = parseFootballDataCsv(res.text)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await writeFile(file, res.text, { mode: 0o600 })
  await writeFile(`${base}.json`, JSON.stringify({ url, fetchedAt: now.toISOString() }), { mode: 0o600 })
  return { rows, fromCache: false, file }
}
