// B10: the source registry (TEST.md ING-01).
import { describe, it, expect } from 'vitest'
import { SOURCES, SOURCE_IDS, ROBOTS_CHECKED, RESTRICTED_SOURCE_IDS, sourceById, sourceGate, sourceHost, termsPolicy, permittedSources } from '../../shared/sources.mjs'
import { PROVIDERS } from '../../src/lib/providers.js'
import { SPORTS } from '../../scripts/lib/providers.mjs'

describe('source registry', () => {
  it('ING-01 declares every provider once with id, kind, sports, URL, robots and terms notes and env var', () => {
    expect(new Set(SOURCE_IDS).size).toBe(SOURCES.length)
    for (const s of SOURCES) {
      expect(s.id).toMatch(/^[a-z]+$/)
      expect(['scrape', 'api', 'static']).toContain(s.kind)
      expect(['fixtures', 'expert', 'market', 'stats']).toContain(s.role)
      expect(s.sports.length).toBeGreaterThan(0)
      for (const sp of s.sports) expect(SPORTS.map((x) => x.key)).toContain(sp)
      expect(s.url).toMatch(/^https:\/\//)
      expect(s.robots.length).toBeGreaterThan(20)
      expect(s.terms.length).toBeGreaterThan(20)
      expect(s.envVar === null || /^[A-Z_]+$/.test(s.envVar)).toBe(true)
      if (s.kind === 'scrape') expect(s.paths.length).toBeGreaterThan(0)
    }
    expect(ROBOTS_CHECKED).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    // The UI's provider list and the registry name the same external providers.
    expect(PROVIDERS.filter((p) => p.kind !== 'model').map((p) => p.id).sort()).toEqual([...SOURCE_IDS].sort())
    for (const s of SOURCES) expect(PROVIDERS.find((p) => p.id === s.id).tipSources).toEqual(s.tipSources)
  })
  it('only the keyed API needs an env var, and the registry holds no secrets', () => {
    expect(SOURCES.filter((s) => s.envVar).map((s) => [s.id, s.envVar])).toEqual([['oddsapi', 'THE_ODDS_API_KEY'], ['footballdata', 'FOOTBALL_DATA_API_KEY']])
    expect(JSON.stringify(SOURCES)).not.toMatch(/apiKey=|key=[A-Za-z0-9]{8,}/)
  })
  it('gates sources: disabled, not configured, enabled, unknown', () => {
    expect(sourceGate('sk', { disabled: new Set(['sk']) })).toBe('disabled')
    expect(sourceGate('oddsapi', { env: {} })).toBe('not_configured')
    expect(sourceGate('oddsapi', { env: { THE_ODDS_API_KEY: 'k' } })).toBe('enabled')
    expect(sourceGate('oddsapi', { disabled: new Set(['oddsapi']), env: { THE_ODDS_API_KEY: 'k' } })).toBe('disabled')
    expect(sourceGate('sm')).toBe('enabled')
    expect(sourceGate('nope')).toBe('unknown')
    expect(sourceById('nope')).toBeNull()
    expect(sourceHost(sourceById('sk'))).toBe('sportskeeda.com')
    expect(sourceHost({ url: '' })).toBeNull()
  })
  it('go-live review (2026-12-22): the sources whose terms forbid this use are marked restricted and gated by the terms policy', () => {
    expect([...RESTRICTED_SOURCE_IDS].sort()).toEqual(['bet', 'bettingexpert', 'sm', 'sv'])
    for (const id of RESTRICTED_SOURCE_IDS) expect(sourceById(id).terms).not.toMatch(/not reviewed/i)
    expect(sourceById('bettingexpert').terms).toContain('All scraping of content published on bettingexpert is prohibited')
    // Fail-safe default: unset means enforce everywhere except the test runner.
    expect(termsPolicy({ NODE_ENV: 'production' })).toBe('enforce')
    expect(termsPolicy({ NODE_ENV: 'development' })).toBe('enforce')
    expect(termsPolicy({ NODE_ENV: 'production', SOURCE_TERMS: 'nonsense' })).toBe('enforce')
    expect(termsPolicy({ NODE_ENV: 'test' })).toBe('personal')
    expect(termsPolicy({ NODE_ENV: 'test', SOURCE_TERMS: 'enforce' })).toBe('enforce')
    expect(termsPolicy({ NODE_ENV: 'production', SOURCE_TERMS: 'personal' })).toBe('personal')
    expect([...permittedSources({ SOURCES_PERMITTED: ' bet, sv ,,' })]).toEqual(['bet', 'sv'])

    const live = { NODE_ENV: 'production' }
    for (const id of RESTRICTED_SOURCE_IDS) expect(sourceGate(id, { env: live })).toBe('restricted')
    expect(sourceGate('sa', { env: live })).toBe('enabled')
    expect(sourceGate('sk', { env: live })).toBe('enabled')
    expect(sourceGate('bet', { env: { ...live, SOURCES_PERMITTED: 'bet' } })).toBe('enabled')
    expect(sourceGate('bet', { env: { ...live, SOURCE_TERMS: 'personal' } })).toBe('enabled')
    // A source switched off in the console stays off, whatever the policy.
    expect(sourceGate('bet', { disabled: new Set(['bet']), env: { ...live, SOURCES_PERMITTED: 'bet' } })).toBe('disabled')
  })
})
