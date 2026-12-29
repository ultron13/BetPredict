// ACC-07: no UI or API text, and no prompt given to the model, promises a result.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { SYSTEM_PROMPT } from '../../server/assistant.mjs'
import * as accaAi from '../../scripts/lib/acca-ai.mjs'

export const BANNED = /guaranteed|risk[- ]free|safe bet|\bbankers?\b|sure win/i
const ROOT = join(import.meta.dirname, '..', '..')
const files = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f)
  return statSync(p).isDirectory() ? files(p) : [p]
})

describe('ACC-07 wording', () => {
  it('the assistant and accumulator prompts never use the banned phrases', () => {
    expect(BANNED.test(SYSTEM_PROMPT)).toBe(false)
    const prompt = accaAi.accaPrompt({ size: 6, combinedProb: 0.1, legs: [{ home: 'A', away: 'B', sport: 'football', market: 'Match Result', pick: 'A to win', prob: 0.5, probFrom: 'market', backers: ['sm'] }] }, { sm: { name: 'SportsMole' } })
    expect(BANNED.test(JSON.stringify(prompt))).toBe(false)
  })
  it('no UI, server or shared source file contains them', () => {
    const hits = ['src', 'server', 'shared', 'scripts']
      .flatMap((d) => files(join(ROOT, d)))
      .filter((f) => /\.(m?js|jsx)$/.test(f))
      .filter((f) => BANNED.test(readFileSync(f, 'utf8')))
    expect(hits).toEqual([])
  })
})

// Iteration 184 (review U18): words of ours that mean nothing to a visitor. In what a page can say, not in names or comments.
const INSIDE = /\bslates?\b|\bledger\b|\bretained\b|\bredis\b|\bJSON\b|integration report|settlement run|\bprovider/i
// Iteration 185: one word each. A bet is an accumulator (a combo when every selection of a match is in it), its parts are selections.
const ONE_WORD = /\blegs?\b|\btickets?\b|\bslips?\b|\baccas?\b/i
/** Text a component can show: JSX text, and strings with a space in them or a capital first. @param {string} file */
function shown(file, text = readFileSync(file, 'utf8'), words = INSIDE) {
  /** @type {string[]} */
  const out = []
  const visit = (/** @type {import('typescript').Node} */ n) => {
    const isText = ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)
    const code = ts.isJsxAttribute(n.parent ?? n) && /^(?:className|id|key|href)$/.test(/** @type {import('typescript').JsxAttribute} */ (n.parent).name.getText())
    const counted = ts.isCallExpression(n.parent ?? n) && /** @type {import('typescript').CallExpression} */ (n.parent).expression.getText() === 'plural' // plural(3, 'selection')
    if ((ts.isJsxText(n) || (isText && !code && (counted || / |^[A-Z]/.test(n.text)))) && words.test(n.text)) out.push(n.text.replace(/\s+/g, ' ').trim())
    ts.forEachChild(n, visit)
  }
  ts.forEachChild(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX), visit)
  return out
}

describe('U18 plain words', () => {
  it('finds them in text and strings, not in code', () => {
    expect(shown('x.jsx', "const slate = 'slate'; const a = <p className=\"slate panel\" title=\"On this slate\">Slates {`${n} in Redis`}</p> // slate")).toEqual(['On this slate', 'Slates', 'in Redis'])
  })
  it("no page a visitor sees uses them (the administrators' may)", () => {
    // From the repository's root: a checkout under a folder named "admin" must not exempt every file.
    const checked = files(join(ROOT, 'src'))
      .filter((f) => /\.jsx?$/.test(f) && !/[Aa]dmin|pages.Health\.jsx$/.test(f.slice(ROOT.length + 1))) // Health.jsx: its technical checks are for administrators
    expect(checked.length).toBeGreaterThan(50)
    const hits = checked.flatMap((f) => shown(f).filter((t) => !/^Not JSON:|application\/json/.test(t)).map((t) => `${f.slice(ROOT.length + 1)}: ${t}`))
    expect(hits).toEqual([])
  })
  it('calls a bet an accumulator and its parts selections, in pages, share links and notices', () => {
    expect(shown('x.jsx', "const legs = { label: 'Legs' }; const a = <p className=\"leg note\">{legs} ticket {`a ${n} leg`}{plural(n, 'slip')}</p>", ONE_WORD)).toEqual(['Legs', 'ticket', 'leg', 'slip'])
    const checked = [...files(join(ROOT, 'src')), ...files(join(ROOT, 'shared')), join(ROOT, 'server/push-notices.mjs'), join(ROOT, 'server/share.mjs')].filter((f) => /\.m?jsx?$/.test(f) && !/[Aa]dmin/.test(f.slice(ROOT.length + 1)))
    expect(checked.length).toBeGreaterThan(80)
    expect(checked.flatMap((f) => shown(f, undefined, ONE_WORD).filter((t) => !/^[a-z]+(?:-[a-z]+)+$|^\[data-/.test(t)).map((t) => `${f.slice(ROOT.length + 1)}: ${t}`))).toEqual([])
  })
})
