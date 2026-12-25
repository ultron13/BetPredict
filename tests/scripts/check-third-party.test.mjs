// Iteration 133: the built site loads nothing from other sites and carries no analytics.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express from 'express'
import helmet from 'helmet'
import request from 'supertest'
import { htmlProblems, cssProblems, textProblems, cspProblems, thirdPartyProblems, run } from '../../scripts/check-third-party.mjs'
import { HELMET_OPTIONS } from '../../server/security-headers.mjs'

const file = (/** @type {string} */ p) => readFile(new URL(`../../${p}`, import.meta.url), 'utf8')

describe('htmlProblems', () => {
  it('passes the page BetPredict ships, links and own files', async () => {
    expect(htmlProblems(await file('index.html'))).toEqual([])
    expect(htmlProblems('<a href="https://example.com">x</a><img src="data:image/png;base64,AA"><script src="./a.js"></script><link rel="canonical" href="https://x.test/"><!-- <script src="https://x.test/a.js"></script> -->')).toEqual([])
  })
  it.each([
    ['<script async src="https://cdn.test/a.js"></script>', '<script> loads https://cdn.test/a.js'],
    ["<script src='//cdn.test/a.js'></script>", '<script> loads //cdn.test/a.js'],
    ['<script src=https://cdn.test/a.js></script>', '<script> loads https://cdn.test/a.js'],
    ['<link rel="stylesheet" href="https://fonts.test/css">', '<link> loads https://fonts.test/css'],
    ['<link rel="preconnect" href="https://fonts.test">', '<link> loads https://fonts.test'],
    ['<img src="/a.png" srcset="/a.png 1x, https://i.test/a.png 2x">', '<img> loads https://i.test/a.png'],
    ['<iframe src="https://ads.test"></iframe>', '<iframe> loads https://ads.test'],
    ['<script>track()</script>', 'an inline <script>'],
  ])('catches %s', (html, want) => expect(htmlProblems(html)).toEqual([want]))
})

it('cssProblems catches outside fonts, images and imports, not the bundled ones', () => {
  expect(cssProblems('@font-face{src:url(/assets/b.woff2)}a{background:url("data:image/svg+xml,x")}')).toEqual([])
  expect(cssProblems('@import "https://f.test/a.css";a{background:url(//i.test/p.gif)}')).toEqual(['a style loads //i.test/p.gif', 'a style loads https://f.test/a.css'])
})

describe('textProblems', () => {
  it('allows the known links and names any other host', () => {
    expect(textProblems('href:"https://www.gamcare.org.uk/x",ns:"http://www.w3.org/2000/svg"')).toEqual([])
    expect(textProblems('s.src="https://CDN.test/a.js";new WebSocket("wss://ws.test/")')).toEqual(['names an unknown host, cdn.test', 'names an unknown host, ws.test'])
    expect(textProblems('s.src="//cdn.test/a.js"')).toEqual(['names an unknown host, cdn.test'])
  })
  it('catches analytics served from our own address, which the CSP allows', () => {
    expect(textProblems('s.src="/_vercel/insights/script.js"')).toEqual(['contains Vercel Analytics or Speed Insights'])
    expect(textProblems('gtag("config","G-1")')).toEqual(['contains Google Analytics or Tag Manager'])
  })
})

describe('the Content-Security-Policy', () => {
  it('lets both copies load only our own files', async () => {
    const vercel = JSON.parse(await file('vercel.json'))
    const csps = /** @type {Array<{ headers: Array<{ key: string, value: string }> }>} */ (vercel.headers).flatMap((h) => h.headers).filter((h) => h.key === 'Content-Security-Policy').map((h) => h.value)
    expect(csps.length).toBeGreaterThan(0)
    for (const csp of csps) expect(cspProblems(csp)).toEqual([])
    const app = express().use(helmet(HELMET_OPTIONS)).get('/', (_req, res) => { res.end() })
    expect(cspProblems((await request(app).get('/')).headers['content-security-policy'] ?? '')).toEqual([])
  })
  it('catches a loosened policy', () => {
    expect(cspProblems("default-src 'self';script-src 'self' https://cdn.test 'unsafe-inline';connect-src *;script-src-elem 'unsafe-eval';img-src data: https:"))
      .toEqual(['script-src allows https://cdn.test', "script-src allows 'unsafe-inline'", 'connect-src allows *', "script-src-elem allows 'unsafe-eval'", 'img-src allows https:'])
    expect(cspProblems("script-src 'self' data:")).toEqual(['default-src is missing', 'script-src allows data:'])
  })
})

describe('a built site', () => {
  /** @type {string} */
  let dir
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'third-')); await mkdir(join(dir, 'assets')) })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  it('reads every built file, lazy chunks too, and fails the command', async () => {
    /** @type {string[]} */
    const log = []
    expect(await thirdPartyProblems(dir)).toEqual(['no index.html: run the build first'])
    await writeFile(join(dir, 'index.html'), '<script type="module" src="/assets/index-a.js"></script>')
    await writeFile(join(dir, 'assets', 'index-a.js'), 'let a=1')
    expect(await run({ distDir: dir, log: (m) => log.push(m) })).toBe(0)
    await writeFile(join(dir, 'assets', 'Lazy-b.js'), 'fetch("https://t.test/p")')
    await writeFile(join(dir, 'assets', 'a.css'), 'a{background:url(https://t.test/i.png)}')
    expect(await thirdPartyProblems(dir)).toEqual([
      'assets/Lazy-b.js: names an unknown host, t.test',
      'assets/a.css: a style loads https://t.test/i.png', 'assets/a.css: names an unknown host, t.test',
    ])
    expect(await run({ distDir: dir, log: (m) => log.push(m) })).toBe(1)
    expect(log.at(-1)).toMatch(/LINK_HOSTS/)
  })

  it('runs in verify and in CI', async () => {
    expect(JSON.parse(await file('package.json')).scripts.verify).toContain('npm run build && npm run budget && npm run third-party')
    expect(await file('.github/workflows/ci.yml')).toMatch(/run: npm run build\n[\s\S]*run: npm run third-party/)
  })
})
