// The source registry (backlog B10): every provider BetPredict reads, declared once. The
// ingestion pipeline gates and reports by it; the admin console (B11) toggles `enabled`
// (stored in Redis, default on). No secrets here: `envVar` names the variable a source
// needs, never its value.
//
// robots: what each site's robots.txt says about the paths BetPredict fetches, checked on
// the date given (re-check before relying on it). terms: what the site's terms of use say, or
// that they were not reviewed.
//
// use: 'restricted' when the source's terms forbid how BetPredict uses it (go-live review,
// docs/research/2026-12-22-GO_LIVE_COMPLIANCE.md). A restricted source runs only under the
// `personal` terms policy, or once the owner has written permission and lists it in
// SOURCES_PERMITTED (sourceGate, termsPolicy).

export const ROBOTS_CHECKED = '2026-12-05'
const NOT_REVIEWED = 'Terms of use not reviewed. Review them before relying on this source in production.'
const BETTINGEXPERT_TERMS = 'Read 2026-12-22 (www.bettingexpert.com terms, §12 "Scraping of Content"): "All scraping of content published on bettingexpert is prohibited"; §1: its content is protected by copyright. Restricted: needs written permission for a public site.'

export const SOURCES = [
  {
    id: 'bettingexpert', name: 'bettingexpert', role: 'fixtures', kind: 'scrape',
    sports: ['football', 'tennis', 'basketball', 'ice-hockey', 'american-football', 'baseball', 'cricket', 'handball', 'volleyball'],
    url: 'https://www.bettingexpert.com', paths: ['/{sport}'],
    robots: 'Sport pages (/{sport}) are allowed for all user agents; only AmazonBot, RogerBot and SemrushBot are blocked from the whole site.',
    terms: BETTINGEXPERT_TERMS, use: 'restricted', envVar: null, tipSources: [],
  },
  {
    id: 'sm', name: 'SportsMole', role: 'expert', kind: 'scrape', sports: ['football'],
    url: 'https://www.sportsmole.co.uk', paths: ['/football/preview/', '/football/{club}/preview/{match}-prediction-….html', '/football/{club}/{competition}/preview/{match}-prediction-….html'],
    robots: 'The preview index and preview articles are allowed for all user agents (only /preview/preview-index/ and utility paths are disallowed).',
    terms: 'Reported 2026-12-22 (search summary of its terms page, not read directly): the site may be used for "personal, private, and non-commercial purposes"; copying or republishing needs the prior written consent of North Star Network or the copyright owner. Treated as restricted until the terms are read and permission is obtained.',
    use: 'restricted', envVar: null, tipSources: ['sm'],
  },
  {
    id: 'sk', name: 'Sportskeeda', role: 'expert', kind: 'scrape', sports: ['football', 'basketball', 'cricket'],
    url: 'https://www.sportskeeda.com', paths: ['/news-sitemap.xml', '/football/prediction', '/football', '/basketball', '/basketball/nba', '/cricket', '/{sport}/{match}-prediction-…'],
    robots: 'These paths are allowed for generic crawlers (User-agent: *), but the site blocks named AI crawlers from everything (GPTBot, ClaudeBot, CCBot, anthropic-ai and others). BetPredict fetches as a generic client and its data reaches an AI assistant: decide whether that is acceptable before production use.',
    terms: NOT_REVIEWED, envVar: null, tipSources: ['sk'],
  },
  {
    id: 'sa', name: 'Statarea', role: 'expert', kind: 'scrape', sports: ['football'],
    url: 'https://www.statarea.com', paths: ['/predictions/date/{date}'],
    robots: 'Checked 2026-12-07: "User-agent: * / Allow: /"; no AI crawler is blocked.',
    terms: 'Read 2026-12-07 (www.statarea.com/help/terms): users may not share or reproduce *purchased* information; nothing is said about the free predictions page or automated reading. Only the free page is read, and only its published 1 / X / 2 tip is kept, with the percentage it gives that tip (from iteration 147: to check how often such tips win; only totals are shown).',
    envVar: null, tipSources: ['sa'], statesChance: true,
  },
  {
    id: 'sv', name: 'SoccerVital', role: 'expert', kind: 'scrape', sports: ['football'],
    url: 'https://www.soccervital.com', paths: ['/soccer-games/?date={DD-MM-YYYY}'],
    robots: 'Checked 2026-12-08: "User-Agent: * / Disallow: /thisgo/"; the day pages are allowed and no AI crawler is named.',
    terms: 'Read 2026-12-08 (www.soccervital.com/terms/, last modified 20/05/2021): "You agree not to reproduce, duplicate, copy, sell, resell or exploit any portion of the Service." Told this, the user chose to use it, switched on, for personal use (2026-12-08). Only the stated 1 / X / 2 tip, the Over/Under 2.5 tip and the predicted score are kept; its odds are not used. Restricted for a public site (go-live review, 2026-12-22).',
    use: 'restricted', envVar: null, tipSources: ['sv'],
  },
  {
    id: 'bet', name: 'bettingexpert tipsters', role: 'expert', kind: 'scrape',
    sports: ['football', 'basketball', 'tennis', 'ice-hockey', 'baseball', 'american-football', 'cricket', 'handball', 'volleyball'],
    url: 'https://www.bettingexpert.com', paths: ['/{sport}/{match}'],
    robots: 'Checked 2026-12-18: match pages are allowed for all user agents (only /goto/, /go/, /ajax-connector/ and some locale paths are disallowed; AmazonBot, RogerBot and SemrushBot are blocked).',
    terms: BETTINGEXPERT_TERMS, use: 'restricted',
    envVar: null, tipSources: ['bet'],
  },
  {
    id: 'oddsapi', name: 'The Odds API', role: 'market', kind: 'api', sports: ['football', 'basketball', 'cricket'],
    url: 'https://the-odds-api.com', paths: ['/v4/sports', '/v4/sports/{key}/odds', '/v4/sports/{key}/scores'],
    robots: 'Not applicable: a keyed REST API used within its request quota.',
    terms: 'Use is governed by the API plan for the configured key (request quota per month).', envVar: 'THE_ODDS_API_KEY', tipSources: ['oddsapi'],
  },
  {
    id: 'footballdata', name: 'football-data.org', role: 'stats', kind: 'api', sports: ['football'],
    url: 'https://www.football-data.org', paths: ['/v4/matches', '/v4/competitions/{code}/standings', '/v4/competitions/{code}/matches'],
    robots: 'Not applicable: a keyed REST API used within its request quota.',
    terms: 'Free plan: 10 requests a minute and 12 competitions (docs and pricing page, read 2026-12-05). No attribution or commercial-use terms were found in the docs; terms of use not otherwise reviewed.',
    envVar: 'FOOTBALL_DATA_API_KEY', tipSources: [],
  },
  {
    id: 'curated', name: 'FootballWhispers · DailySports · JohnnyBet', role: 'expert', kind: 'static', sports: ['football'],
    url: 'https://footballwhispers.com', paths: [],
    robots: 'Not applicable: a hand-collected set stored in the repository; nothing is fetched.',
    terms: NOT_REVIEWED, envVar: null, tipSources: ['fw', 'ds', 'jb'],
  },
]

/**
 * Sources of historical data for model fitting and backtests (A6), kept apart from SOURCES:
 * they feed no slate, so the fetch pipeline, the Sources page and the admin switches do not
 * list them.
 */
export const DATA_SOURCES = [
  {
    id: 'fduk', name: 'football-data.co.uk', role: 'history', kind: 'download', sports: ['football'],
    url: 'https://www.football-data.co.uk', paths: ['/robots.txt', '/mmz4281/{season}/{div}.csv'],
    userAgent: 'BetPredict/1.0 (+https://betpredict-xi.vercel.app)',
    robots: 'Allows ordinary agents but blocks named AI crawlers (research, 2026-12-04). The loader reads robots.txt before every download and obeys the group for its own name, else the * group.',
    terms: 'The site publishes no licence. Owner decision (2026-12-11): BetPredict downloads under its own honest name, at most once a day per file, keeps the raw CSVs private (git-ignored, mode 600, never served) and shows only derived statistics, credited to the site.',
  },
]

export const SOURCE_IDS = SOURCES.map((s) => s.id)
export const sourceById = (/** @type {string} */ id) => SOURCES.find((s) => s.id === id) ?? null

/** @typedef {'enforce' | 'personal'} TermsPolicy */

/**
 * How the sources' terms apply (go-live review, 2026-12-22). `SOURCE_TERMS=enforce`: a
 * restricted source runs only if SOURCES_PERMITTED lists it. `SOURCE_TERMS=personal`: the
 * owner's earlier choice for a private site; restricted sources run. Unset, it is `enforce`,
 * except under the test runner (NODE_ENV=test), whose fixtures exercise every source. Fail-safe:
 * a run that does not say otherwise, on Vercel, on a server or by hand, keeps to the terms.
 * @param {Record<string, string | undefined>} [env]
 * @returns {TermsPolicy}
 */
export function termsPolicy(env = {}) {
  const v = String(env.SOURCE_TERMS ?? '').trim()
  if (v === 'enforce' || v === 'personal') return v
  const nodeEnv = env.NODE_ENV ?? (typeof process !== 'undefined' ? process.env.NODE_ENV : undefined)
  return nodeEnv === 'test' ? 'personal' : 'enforce'
}

/** The restricted sources the owner has written permission for: SOURCES_PERMITTED, comma-separated ids. */
export const permittedSources = (/** @type {Record<string, string | undefined>} */ env = {}) =>
  new Set(String(env.SOURCES_PERMITTED ?? '').split(',').map((x) => x.trim()).filter(Boolean))

/** The ids whose terms restrict BetPredict's use. */
export const RESTRICTED_SOURCE_IDS = SOURCES.filter((s) => s.use === 'restricted').map((s) => s.id)

/**
 * Whether a source may run: `disabled` (turned off in the admin console), `restricted` (its
 * terms forbid this use and the owner has not recorded permission; termsPolicy), `not_configured`
 * (its env var is missing) or `enabled`.
 * @param {string} id
 * @param {{ disabled?: Set<string>, env?: Record<string, string | undefined> }} [options]
 * @returns {'unknown' | 'disabled' | 'restricted' | 'not_configured' | 'enabled'}
 */
export function sourceGate(id, { disabled = new Set(), env = {} } = {}) {
  const s = sourceById(id)
  if (!s) return 'unknown'
  if (disabled.has(id)) return 'disabled'
  if (s.use === 'restricted' && termsPolicy(env) === 'enforce' && !permittedSources(env).has(id)) return 'restricted'
  if (s.envVar && !env[s.envVar]) return 'not_configured'
  return 'enabled'
}

/** The host a source is fetched from (for attributing retries). */
export const sourceHost = (/** @type {{ url?: string | null }} */ s) => (s.url ? new URL(s.url).hostname.replace(/^www\./, '') : null)
