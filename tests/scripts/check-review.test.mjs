// Iteration 139: a green claude-review check means a review was posted.
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { postedReview, findReview, REVIEWER } from '../../scripts/ci/check-review.mjs'

const SINCE = '2026-12-25T14:24:34Z'
const by = (/** @type {string} */ login, /** @type {string} */ body, at = '2026-12-25T14:25:00Z') => ({ user: { login }, body, created_at: at })
const SUMMARY = '## Code review\n\nNo issues found. Checked for bugs and CLAUDE.md compliance.'

describe('postedReview', () => {
  it('counts the review summary and line comments of this run', () => {
    expect(postedReview({ summaries: [by(REVIEWER, SUMMARY)], lines: [], since: SINCE })).toEqual({ summaries: 1, lines: 0 })
    expect(postedReview({ summaries: [], lines: [by(REVIEWER, '**Bug**')], since: SINCE })).toEqual({ summaries: 0, lines: 1 })
  })
  it('ignores an earlier run, other people and the answer to a mention', () => {
    const others = [by(REVIEWER, SUMMARY, '2026-12-25T14:00:00Z'), by('someone', SUMMARY), by(REVIEWER, 'Sure, here is how that works.'), { user: null, body: null }]
    expect(postedReview({ summaries: others, lines: [by('someone', 'nit'), by(REVIEWER, 'old', '2026-12-24T00:00:00Z')], since: SINCE })).toEqual({ summaries: 0, lines: 0 })
  })
  it('refuses a start that is not a time, rather than counting everything or nothing', () => {
    expect(() => postedReview({ summaries: [], lines: [], since: '' })).toThrow(/SINCE/)
  })
})

describe('findReview', () => {
  const opts = { repo: 'o/r', pr: '7', since: SINCE, token: 't', wait: async () => {} }
  const answer = (/** @type {unknown} */ body, status = 200) => new Response(JSON.stringify(body), { status })
  it('looks again while a comment is not listed yet', async () => {
    let calls = 0
    const fetchFn = vi.fn(async (/** @type {string | URL | Request} */ url) => answer(String(url).includes('/issues/') && ++calls === 3 ? [by(REVIEWER, SUMMARY)] : []))
    expect(await findReview({ ...opts, fetchFn })).toEqual({ summaries: 1, lines: 0 })
    expect(calls).toBe(3)
  })
  it('gives up with nothing, and throws when GitHub does not answer: neither passes', async () => {
    expect(await findReview({ ...opts, fetchFn: async () => answer([]) })).toEqual({ summaries: 0, lines: 0 })
    await expect(findReview({ ...opts, fetchFn: async () => answer({}, 403) })).rejects.toThrow('403')
  })
})

describe('the workflow', () => {
  const wf = readFileSync(new URL('../../.github/workflows/claude-code-review.yml', import.meta.url), 'utf8')
  it('checks for the review after it, from a start noted before it, and cannot be told to pass anyway', () => {
    const order = ['id: start', 'uses: anthropics/claude-code-action@v1', 'run: node scripts/ci/check-review.mjs'].map((s) => wf.indexOf(s))
    expect(order.every((i) => i > 0)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(wf).toContain('SINCE: ${{ steps.start.outputs.at }}')
    expect(wf).not.toMatch(/continue-on-error|if: *always|\|\| true/)
  })
  it('keeps one review per pull request, and a token that can only read', () => {
    expect(wf).toMatch(/group: claude-review-\$\{\{ github\.event\.pull_request\.number \}\}\n {2}cancel-in-progress: true/)
    expect([...wf.matchAll(/^ +([\w-]+): write$/gm)].map((m) => m[1])).toEqual(['id-token'])
  })
})
