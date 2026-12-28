import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { render, screen, act } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { useTheme, currentTheme, setThemeChoice, THEME_KEY } from '../../src/hooks/useTheme.js'

function Toggle() {
  const { theme, toggle } = useTheme()
  return <button type="button" onClick={toggle}>{theme}</button>
}

/** The device's own setting, which can change while the page is open. */
function device(/** @type {boolean} */ light) {
  /** @type {Set<() => void>} */
  const changed = new Set()
  const q = { matches: light, addEventListener: (/** @type {string} */ _t, /** @type {() => void} */ f) => { changed.add(f) }, removeEventListener: (/** @type {string} */ _t, /** @type {() => void} */ f) => { changed.delete(f) } }
  vi.stubGlobal('matchMedia', () => q)
  return (/** @type {boolean} */ to) => act(() => { q.matches = to; changed.forEach((f) => f()) })
}
const theme = () => document.documentElement.dataset.theme

afterEach(() => { act(() => setThemeChoice('auto')); window.localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('theme', () => {
  it('follows the device until one is chosen, and again when asked (iteration 184, review U20)', async () => {
    const turn = device(true)
    render(<Toggle />)
    expect(theme()).toBe('light')
    expect(window.localStorage.getItem(THEME_KEY)).toBeNull() // looking is not choosing
    turn(false)
    expect(theme()).toBe('dark')
    turn(true)
    await userEvent.click(screen.getByRole('button', { name: 'light' }))
    expect(theme()).toBe('dark')
    expect(window.localStorage.getItem(THEME_KEY)).toBe('dark')
    act(() => setThemeChoice('auto'))
    expect(theme()).toBe('light')
  })
  it('is dark where the device says nothing, and the button switches both ways', async () => {
    render(<Toggle />)
    expect(theme()).toBe('dark')
    await userEvent.click(screen.getByRole('button', { name: 'dark' }))
    expect(currentTheme()).toBe('light')
    await userEvent.click(screen.getByRole('button', { name: 'light' }))
    expect(theme()).toBe('dark')
  })
  it('follows a theme switched in another tab, ignoring other keys and bad values', () => {
    render(<Toggle />)
    const other = (/** @type {string} */ key, /** @type {string} */ v) => act(() => { window.localStorage.setItem(key, v); window.dispatchEvent(new StorageEvent('storage', { key, newValue: v })) })
    other(THEME_KEY, 'light')
    expect(screen.getByRole('button', { name: 'light' })).toBeInTheDocument()
    other('other', 'dark')
    expect(theme()).toBe('light')
    other(THEME_KEY, 'neon')
    expect(theme()).toBe('dark') // the device's
    act(() => setThemeChoice('neon'))
    expect(window.localStorage.getItem(THEME_KEY)).toBe('neon')
  })
  it('still switches for this visit with storage blocked', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    render(<Toggle />)
    await userEvent.click(screen.getByRole('button', { name: 'dark' }))
    expect(theme()).toBe('light')
  })
  it('the early script blocks the first paint: no async, defer or module, and ahead of the app', () => {
    const page = new DOMParser().parseFromString(readFileSync(resolve(process.cwd(), 'index.html'), 'utf8'), 'text/html')
    const scripts = [...page.querySelectorAll('script[src]')]
    expect(scripts[0].getAttributeNames()).toEqual(['src'])
    expect(scripts[0].getAttribute('src')).toBe('/theme.js')
    expect(page.head.contains(scripts[0])).toBe(true)
  })
  it('the early script picks the same theme as the app', () => {
    const early = readFileSync(resolve(process.cwd(), 'public/theme.js'), 'utf8')
    for (const light of [true, false]) for (const stored of ['light', 'dark', 'auto', 'neon', null]) {
      device(light)
      if (stored) window.localStorage.setItem(THEME_KEY, stored); else window.localStorage.removeItem(THEME_KEY)
      act(() => { window.dispatchEvent(new StorageEvent('storage', { key: THEME_KEY })) })
      new Function(early)()
      expect(theme(), `${stored} on a ${light ? 'light' : 'dark'} device`).toBe(currentTheme())
    }
  })
})

// WCAG AA: text tokens ≥ 4.5:1 on every surface, in both themes.
const css = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8')
function tokens(selector) {
  const i = css.indexOf(`${selector} {`)
  const block = css.slice(i, css.indexOf('\n}', i))
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]))
}
const lum = (h) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

describe('contrast', () => {
  const light = tokens(':root')
  const dark = { ...light, ...tokens(":root[data-theme='dark']") }
  const TEXT = ['ink', 'ink-2', 'ink-3', 'link', 'won', 'lost', 'pending', 'void', 'k-expert', 'k-market', 'k-model']
  for (const [name, t] of [['light', light], ['dark', dark]]) {
    it(`${name} theme text tokens pass AA on every surface`, () => {
      const fails = []
      for (const fg of TEXT) for (const bg of ['surface', 'surface-2', 'canvas']) {
        const r = ratio(t[fg], t[bg])
        if (r < 4.5) fails.push(`${fg} on ${bg}: ${r.toFixed(2)}`)
      }
      expect(fails).toEqual([])
    })
  }
  // Live axe 2026-12-14: the light theme's Postponed badge (--void on --void-bg) was 4.34:1.
  // Only hex backgrounds are checked (the dark theme's badge backgrounds are translucent).
  const darkOwn = tokens(":root[data-theme='dark']")
  for (const [name, t, own] of [['light', light, light], ['dark', dark, darkOwn]]) {
    it(`${name} theme status badges pass AA on their own background`, () => {
      const fails = []
      for (const k of ['won', 'lost', 'pending', 'void']) {
        if (!own[`${k}-bg`]) continue // a translucent background in this theme
        // The status colour, and muted text on that tint (a selected builder option sits on --won-bg).
        for (const fg of [k, 'ink-2', 'ink-3']) {
          const r = ratio(t[fg], own[`${k}-bg`])
          if (r < 4.5) fails.push(`${fg} on ${k}-bg: ${r.toFixed(2)}`)
        }
      }
      expect(fails).toEqual([])
    })
  }
  it('white text on the dark accent passes AA', () => {
    expect(ratio('#ffffff', dark.accent)).toBeGreaterThanOrEqual(4.5)
  })
})

// UI-A11Y-01: an outline is only removed where a replacement focus style exists.
describe('visible focus', () => {
  it('every rule that removes the outline on focus gives another indicator', () => {
    const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(([, sel, body]) => [sel.trim(), body])
    const removes = rules.filter(([sel, body]) => /:focus/.test(sel) && /outline:\s*(none|0)\b/.test(body))
    // Allowed without a replacement: <main tabindex=-1>, focused by code after navigation, never by Tab.
    const ALLOWED = ['.content:focus']
    const indicated = (sel) => {
      const base = sel.replace(/:focus(-visible)?/, '')
      return rules.some(([s, body]) => /(?:^|;|\s)(box-shadow|stroke|outline):\s*(?!none\b|0\b)[^;\s]/.test(body) && (s === sel || s.startsWith(base) || s.includes(`${base}:focus`)))
    }
    const missing = removes.map(([sel]) => sel).filter((sel) => !ALLOWED.includes(sel) && !indicated(sel))
    expect(missing).toEqual([])
    expect(css).toMatch(/\.palette-search:focus-within \{ box-shadow: inset 0 -2px 0 var\(--link\); \}/)
  })
  it('reduced motion turns animations and transitions off everywhere', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{ animation: none !important; transition: none !important; \}/)
  })
})

// B16 responsive fixes, found at 320 px in the browser (jsdom has no layout, so the rules are pinned).
describe('narrow-screen layout rules', () => {
  it.each([
    ['page grid column can shrink below a wide table', /\.page \{ display: grid; gap: 20px; grid-template-columns: minmax\(0, 1fr\);/],
    ['accumulator card column can shrink too', /\.acca \{ display: grid; grid-template-columns: minmax\(0, 1fr\);/],
    ['accumulator action buttons wrap', /\.acca-actions \{ display: flex; flex-wrap: wrap;/],
    ['icon buttons never shrink (the menu button was squeezed to 18 px)', /\.icon-btn \{\n {2}position: relative; display: inline-grid; place-items: center; flex-shrink: 0;/],
    ['top-bar touch targets are 44 px on touch screens', /@media \(pointer: coarse\) \{ \.topbar \.icon-btn \{ width: 44px; height: 44px; \} \}/],
    ['only the live chip shrinks to its dot on narrow phones, keeping its label for screen readers (X-2)', /@media \(max-width: 420px\) \{\n {2}\.origin--live \.origin-label \{ position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset\(50%\);/],
    ['source names on the Overview wrap rather than being cut (live 2026-12-14 at 390 px: "BetPredict M…", "The Odds …")', /\.sync-name \{ font-weight: 500; min-width: 0; overflow-wrap: anywhere; \}/],
    ['external links are at least 24 px high (B-35, WCAG 2.5.8: 20 px on /sources)', /\.ext-link \{ position: relative; display: inline-flex; align-items: center; gap: 4px; min-height: 24px;/],
    ['main controls are 44 px on touch phones (B-35)', /@media \(pointer: coarse\) and \(max-width: 480px\) \{\n {2}\.btn, \.sporttab, \.pick-opt, \.palette-trigger, \.daychip, select, input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\) \{ min-height: 44px; \}\n {2}\.icon-btn \{ min-width: 44px; min-height: 44px; \}/],
    ['a day chip keeps "116 matches" on one line (live 2026-12-14 at 375 px it wrapped)', /\.daychip-rec \{ font-size: 11px; color: var\(--ink-3\); white-space: nowrap; \}/],
    ['Tracker filter counts use a muted colour, not opacity (live 2026-12-14 axe: 3.99:1 on white, 3.49:1 on green)', /\.seg-count \{ margin-left: 6px; font-size: 11px; color: var\(--ink-3\); \}\n\.is-on > \.seg-count \{ color: inherit; \}/],
    ["a page-level loading skeleton fills the screen, so the footer is not shoved off it (CLS, live 2026-12-14; a page's own one too, 2026-12-18)", /\.content > \.skeleton, \.content > \.page > \.skeleton:only-child \{ min-height: 100vh; align-content: start; \}/],
    ['a day\'s count placeholder keeps its room but is not shown', /\n\.is-placeholder \{ visibility: hidden; \}/],
    ['long page titles truncate instead of running under the status', /\.topbar-title h1, \.topbar-sub \{ overflow: hidden; text-overflow: ellipsis; white-space: nowrap; \}/],
  ])('%s', (_name, re) => {
    expect(css).toMatch(re)
  })
})
