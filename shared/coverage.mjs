// Settlement coverage (I-03). A tipped match settles only if some result source lists it:
// football-data.org (football, its free-plan competitions), SoccerVital match pages (football
// with a SoccerVital tip, I-16), Statarea date pages (football with a Statarea tip, outside
// competitions where extra time is possible, I-24), The Odds API (basketball and
// cricket, with THE_ODDS_API_KEY). TheSportsDB's free key is also asked, but it returns a
// few events a day, so it is not counted as covering anything. Settlement records on each
// unsettled tipped match whether a source lists it (`resultSource`); 48 h after kick-off a
// match no source lists is "no result source" instead of pending, and the gaps are counted
// per competition. Nothing is inferred: a match never checked stays pending.
import { sameTeam, kickoffDate, dedupeSlates, PREVIEW_DAYS } from './identity.mjs'
import { pickHeadline, normalizeMatch } from './predictions.mjs'

/**
 * @typedef {{ provider: string | null, competition: string | null, checkedAt?: string }} ResultSource
 * @typedef {Omit<import('./predictions.mjs').PredMatch, 'tips'> & { id?: string, kickoffUtc?: string | null, stats?: unknown, result?: unknown, resultSource?: ResultSource, tips?: Array<import('./predictions.mjs').Tip & { sourceUrl?: string | null }> }} CovMatch
 * @typedef {{ slateDate: string, sports?: Array<{ key: string, matches?: CovMatch[] }> }} CovSlate
 * @typedef {{ home?: string, away?: string, utcDate?: string, competition?: string | null }} ProviderFixture
 */

export const NO_SOURCE_HOURS = 48
export const ODDS_API_RESULT_SPORTS = new Set(['basketball', 'cricket'])
export const UNKNOWN_COMPETITION = 'Competition not stated'

const DAY = 86_400_000
// A SoccerVital match page: settlement reads the final score there (I-15), so a football
// match with a SoccerVital tip linking to one has a result source (I-16).
const SV_PAGE = /^https:\/\/www\.soccervital\.com\/[^/?#]+\.html$/
/** @param {CovMatch} m */
const hasSoccerVitalPage = (m) => (m.tips ?? []).some((t) => t.source === 'sv' && SV_PAGE.test(t.sourceUrl ?? ''))
// I-24: Statarea's date page states the score of every match it tipped, once the day is over,
// but not whether extra time was played. In a competition where a tie can go to extra time
// its score is not used, so such a match has no Statarea result source. It states no match
// status at all, which the I-24 rule asks for, so it is a source only when enabled
// (STATAREA_RESULTS=1; settle passes `statarea`).
export const EXTRA_TIME_POSSIBLE = /\b(CUP|SUPERCUP|POKAL|COPA|COPPA|COUPE|TACA|TAÇA|TROPHY|SHIELD|KNOCKOUT|PLAY-?OFFS?|FINALS?)\b/i
/** @param {CovMatch} m */
const hasStatareaTip = (m) => !EXTRA_TIME_POSSIBLE.test(m.league ?? '') && (m.tips ?? []).some((t) => t.source === 'sa')
/** @param {string} d */
const dayNo = (d) => Math.floor(Date.parse(`${d}T00:00:00Z`) / DAY)

/**
 * Whether settlement will find a final score for this match, as far as the slate can tell
 * when tickets are built (2026-12-14: legs on Sportskeeda-only games no source lists, such as
 * Al Nassr v Al Shabab and Anderlecht v Charleroi, kept about one ticket a day pending for
 * ever). Football: football-data.org covers it (its statistics are attached, `m.stats`), it
 * has a SoccerVital match page, or (with Statarea results on) a Statarea tip outside
 * competitions with extra time. Other sports are not judged here (true).
 * @param {CovMatch} m @param {string} sportKey @param {{ statarea?: boolean }} [opts]
 */
export function mayHaveResultSource(m, sportKey, { statarea = false } = {}) {
  if (sportKey !== 'football') return true
  return Boolean(m?.stats) || hasSoccerVitalPage(m) || (statarea && hasStatareaTip(m))
}

/** Whether a match has a tip that can be graded. @param {CovMatch} m */
export const isTipped = (m) => Boolean(pickHeadline(normalizeMatch(m).tips))

/**
 * A provider fixture for a slate match: same teams in order, on the kick-off date or within the preview window.
 * @param {CovMatch} m @param {string} slateDate @param {ProviderFixture[]} fixtures
 */
function findFixture(m, slateDate, fixtures) {
  const kd = kickoffDate(m)
  return fixtures.find((f) => {
    if (!sameTeam(m.home, f.home) || !sameTeam(m.away, f.away)) return false
    const fd = String(f.utcDate ?? '').slice(0, 10)
    if (kd) return fd === kd
    const gap = dayNo(fd) - dayNo(slateDate)
    return gap >= -1 && gap <= PREVIEW_DAYS
  }) ?? null
}

/**
 * Record on each unsettled tipped match whether a result source lists it. `fixtures` are
 * football-data.org's fixtures of the window (any status) and `fdChecked` says that request
 * succeeded (`fdTo` is the window's last date); without it football is left unmarked, and so
 * is a match kicking off after `fdTo`. Returns the number of matches whose
 * mark changed (an unchanged mark keeps its first `checkedAt`).
 * @param {CovSlate} slate
 * @param {{ fixtures?: ProviderFixture[], fdChecked?: boolean, fdTo?: string | null, oddsApi?: boolean, statarea?: boolean, openLiga?: ProviderFixture[] }} [opts]
 * @param {Date} [now]
 */
export function markResultSources(slate, { fixtures = [], fdChecked = false, fdTo = null, oddsApi = false, statarea = false, openLiga = [] } = {}, now = new Date()) {
  let n = 0
  const checkedAt = now.toISOString()
  for (const sp of slate.sports ?? []) {
    for (const m of sp.matches ?? []) {
      if (m.result || !isTipped(m)) continue
      /** @type {ResultSource} */
      let source
      if (sp.key === 'football') {
        const sv = hasSoccerVitalPage(m)
        const sa = statarea && hasStatareaTip(m)
        const ol = openLiga.length ? findFixture(m, slate.slateDate, openLiga) : null
        if (!fdChecked && !sv && !sa && !ol) continue
        // Kicking off after the window asked for: not checked yet.
        const kd = kickoffDate(m)
        if (fdTo && kd && kd > fdTo) {
          if (m.resultSource) { delete m.resultSource; n++ } // an earlier run's mark no longer applies
          continue
        }
        const f = fdChecked ? findFixture(m, slate.slateDate, fixtures) : null
        source = f ? { provider: 'football-data.org', competition: f.competition ?? m.league ?? null }
          : ol ? { provider: 'OpenLigaDB', competition: ol.competition ?? m.league ?? null }
            : { provider: sv ? 'SoccerVital' : sa ? 'Statarea' : null, competition: m.league ?? null }
      } else {
        source = { provider: oddsApi && ODDS_API_RESULT_SPORTS.has(sp.key) ? 'the-odds-api' : null, competition: m.league ?? null }
      }
      const was = m.resultSource
      if (was && was.provider === source.provider && was.competition === source.competition) continue // unchanged
      m.resultSource = { ...source, checkedAt }
      n++
    }
  }
  return n
}

/** The instant from which an unsettled, unlisted match counts as "no result source". @param {CovMatch} m @param {string} slateDate */
function noSourceFrom(m, slateDate) {
  const k = Date.parse(m.kickoffUtc ?? '')
  const start = Number.isFinite(k) ? k : Date.parse(`${slateDate}T00:00:00Z`) + DAY
  return start + NO_SOURCE_HOURS * 3_600_000
}

/** True when no result source lists the match and its kick-off was 48 h or more ago. @param {CovMatch | null | undefined} m @param {string} slateDate */
export function isNoResultSource(m, slateDate, now = new Date()) {
  if (!m || m.result || !m.resultSource || m.resultSource.provider !== null) return false
  return now.getTime() >= noSourceFrom(m, slateDate)
}

/**
 * Tipped matches per sport and competition over the given slates, each fixture once (I-01):
 * tipped, settled, listed by a result source, no result source (and how many of those are
 * past the 48 h mark), and unchecked. Rows with the most gaps first.
 * @param {Array<CovSlate | null | undefined>} slates
 */
export function settlementCoverage(slates, now = new Date()) {
  /** @typedef {{ tipped: number, settled: number, listed: number, noSource: number, noSourceFinal: number, unchecked: number }} Counts */
  /** @type {Map<string, Counts & { sport: string, competition: string }>} */
  const rows = new Map()
  /** @returns {Counts} */
  const blank = () => ({ tipped: 0, settled: 0, listed: 0, noSource: 0, noSourceFinal: 0, unchecked: 0 })
  const totals = blank()
  for (const s of dedupeSlates(/** @type {CovSlate[]} */ (slates.filter(Boolean)))) {
    for (const sp of s.sports ?? []) {
      for (const m of sp.matches ?? []) {
        if (!isTipped(m) && !m.result) continue
        const competition = m.resultSource?.competition ?? m.league ?? UNKNOWN_COMPETITION
        const key = `${sp.key}|${competition}`
        const r = rows.get(key) ?? /** @type {Counts & { sport: string, competition: string }} */ (rows.set(key, { sport: sp.key, competition, ...blank() }).get(key))
        /** @param {keyof Counts} k */
        const bump = (k) => { r[k]++; totals[k]++ }
        bump('tipped')
        if (m.result) bump('settled')
        else if (!m.resultSource) bump('unchecked')
        else if (m.resultSource.provider) bump('listed')
        else {
          bump('noSource')
          if (isNoResultSource(m, s.slateDate, now)) bump('noSourceFinal')
        }
      }
    }
  }
  const list = [...rows.values()].sort((a, b) => b.noSource - a.noSource || b.tipped - a.tipped || a.competition.localeCompare(b.competition))
  return { rows: list, totals }
}
