// ACC-07: no UI or API text, and no prompt given to the model, promises a result.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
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
