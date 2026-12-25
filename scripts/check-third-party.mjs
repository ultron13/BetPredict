// `npm run third-party` (iteration 133): the built site must load nothing from anyone else and
// carry no analytics. BetPredict shows no consent banner because it sets no tracking (POPIA and
// GDPR review, docs/research/2026-12-22-GO_LIVE_COMPLIANCE.md); this keeps that true. It reads
// `dist` after the build and exits 1 on:
//   - a script, style, font, image or frame that a page would load from another site, or an
//     inline script;
//   - a host in the code that is not one of the known links (LINK_HOSTS);
//   - a known analytics or advertising script, also one served from our own address, as Vercel's
//     is, which the Content-Security-Policy would let through.
// check-third-party.test.mjs holds the Content-Security-Policy to the same rule, and
// e2e/smoke.mjs (the e2e run and the daily live check) watches what the pages request.
import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * Hosts the site may name: pages a visitor can choose to open, never anything the site loads.
 * Adding one is a decision: a link is fine; a script, pixel or API call to another site is not,
 * without the owner's yes and a consent notice.
 */
export const LINK_HOSTS = new Set([
  'betpredict-xi.vercel.app', // the site itself (link previews)
  // The sources, named and linked on Data sources
  'www.bettingexpert.com', 'www.sportsmole.co.uk', 'www.sportskeeda.com', 'www.statarea.com', 'www.soccervital.com',
  'the-odds-api.com', 'www.football-data.org', 'www.football-data.co.uk', 'footballwhispers.com', 'www.openligadb.de',
  // Gambling support services
  'www.gamblingtherapy.org', 'www.ncpgambling.org', 'www.gamstop.co.uk', 'www.gamcare.org.uk', 'www.gamblinghelponline.org.au',
  'www.gamblersanonymous.org', 'responsiblegambling.org.za',
  'inforegulator.org.za', // the privacy regulator, on Privacy
  // Never requested: the SVG namespace, and React's error-message link
  'www.w3.org', 'reactjs.org',
])

/** Marks of analytics and advertising scripts, wherever they are served from. @type {Array<[string, RegExp]>} */
const TRACKERS = [
  ['Vercel Analytics or Speed Insights', /\/_vercel\/(?:insights|speed-insights)|@vercel\/(?:analytics|speed-insights)/],
  ['Google Analytics or Tag Manager', /googletagmanager|google-analytics|\bgtag\(|\bGoogleAnalyticsObject\b/],
  ['Google Ads', /googlesyndication|doubleclick|\badsbygoogle\b/],
  ['Meta Pixel', /connect\.facebook\.net|\bfbq\(/],
  ['a session recorder (Hotjar, Clarity or FullStory)', /hotjar|clarity\.ms|fullstory/i],
  ['a product-analytics script', /posthog|mixpanel|amplitude\.com|cdn\.segment|plausible\.io|\bmatomo\b/i],
]

/** Whether a URL is the site's own: a path, or a data: URL. @param {string} url */
const isOwn = (url) => /^\s*data:/i.test(url) || !/^\s*(?:[a-z][a-z0-9+.-]*:|[\\/]{2})/i.test(url)

/** @param {string} tag @param {string} name */
const attr = (tag, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)
  return m ? m[1] ?? m[2] ?? m[3] ?? '' : null
}

/** What an HTML or SVG file would load from elsewhere. @param {string} raw */
export function htmlProblems(raw) {
  const html = raw.replace(/<!--[\s\S]*?-->/g, '')
  /** @type {string[]} */
  const out = []
  for (const m of html.matchAll(/<(script|link|img|iframe|frame|embed|object|source|video|audio|image|use)\b[^>]*>/gi)) {
    const [tag, name = ''] = m
    const el = name.toLowerCase()
    // These links are read by search engines, not loaded.
    if (el === 'link' && /^(?:canonical|alternate)$/i.test(attr(tag, 'rel') ?? '')) continue
    for (const a of ['src', 'href', 'xlink:href', 'data', 'poster']) {
      const url = attr(tag, a)
      if (url && !isOwn(url)) out.push(`<${el}> loads ${url}`)
    }
    for (const part of (attr(tag, 'srcset') ?? '').split(/,\s+/)) {
      const url = part.trim().split(/\s+/)[0]
      if (url && !isOwn(url)) out.push(`<${el}> loads ${url}`)
    }
    if (el === 'script' && attr(tag, 'src') === null && attr(tag, 'type') !== 'application/ld+json') out.push('an inline <script>')
  }
  return out
}

/** What a stylesheet would load from elsewhere. @param {string} css */
export function cssProblems(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const urls = [...text.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi), ...text.matchAll(/@import\s+(?:"([^"]*)"|'([^']*)')/gi)]
  return urls.map((m) => m[1] ?? m[2] ?? m[3] ?? '').filter((u) => u && !isOwn(u)).map((u) => `a style loads ${u.slice(0, 120)}`)
}

/** Hosts not in LINK_HOSTS, and known trackers, in any built text file. @param {string} text */
export function textProblems(text) {
  const hosts = new Set([...text.matchAll(/(?:\b(?:https?|wss?):|["'`])\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi)].map((m) => (m[1] ?? '').toLowerCase()))
  return [
    ...[...hosts].filter((h) => !LINK_HOSTS.has(h)).sort().map((h) => `names an unknown host, ${h}`),
    ...TRACKERS.filter(([, re]) => re.test(text)).map(([name]) => `contains ${name}`),
  ]
}

/** Every problem in a built site, as "file: problem". @param {string} distDir */
export async function thirdPartyProblems(distDir) {
  const entries = await readdir(distDir, { recursive: true, withFileTypes: true }).catch(() => [])
  const files = entries.filter((e) => e.isFile()).map((e) => relative(distDir, join(e.parentPath, e.name)))
    .filter((f) => /\.(?:html|m?js|css|svg)$/.test(f)).sort()
  if (!files.includes('index.html')) return ['no index.html: run the build first']
  /** @type {string[]} */
  const problems = []
  for (const f of files) {
    const text = await readFile(join(distDir, f), 'utf8')
    const found = [...(/\.(?:html|svg)$/.test(f) ? htmlProblems(text) : f.endsWith('.css') ? cssProblems(text) : []), ...textProblems(text)]
    problems.push(...found.map((p) => `${f}: ${p}`))
  }
  return problems
}

/**
 * Where a Content-Security-Policy would let the site load from someone else, or run code that is
 * not in its own files. `style-src` keeps 'unsafe-inline' (React's style attributes).
 * @param {string} csp
 */
export function cspProblems(csp) {
  const rules = new Map(csp.split(';').map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([name = '', ...v]) => [name.toLowerCase(), v]))
  /** @type {string[]} */
  const out = []
  if (!rules.has('default-src')) out.push('default-src is missing')
  for (const [name, values] of rules) {
    if (!/-src(?:-elem|-attr)?$/.test(name)) continue
    const data = name === 'img-src' || name === 'font-src'
    for (const v of values) {
      if (v === "'self'" || v === "'none'" || (v === 'data:' && data) || (v === "'unsafe-inline'" && name.startsWith('style-src'))) continue
      out.push(`${name} allows ${v}`)
    }
  }
  return out
}

export async function run({ distDir = 'dist', log = console.log } = {}) {
  const problems = await thirdPartyProblems(distDir)
  for (const p of problems) log(`third-party: ${p}`)
  if (problems.length) log('third-party: a new link to another site goes in LINK_HOSTS (scripts/check-third-party.mjs); analytics, ads and outside scripts need the owner\'s decision and a consent notice')
  else log('third-party: the site loads nothing from other sites and has no analytics')
  return problems.length ? 1 : 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await run()
