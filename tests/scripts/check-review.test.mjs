// Iterations 139 and 141: a green claude-review check means a review was posted and the changed files were opened.
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { postedReview, findReview, openedFiles, notOpened, refuseSummary, REVIEWER, DIFF_FILE } from '../../scripts/ci/check-review.mjs'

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
  it('does not take line comments without the summary, which comes last, for a finished review', async () => {
    const fetchFn = vi.fn(async (/** @type {string | URL | Request} */ url) => answer(String(url).includes('/pulls/') ? [by(REVIEWER, '**Bug**')] : []))
    expect(await findReview({ ...opts, fetchFn })).toEqual({ summaries: 0, lines: 1 })
    expect(fetchFn).toHaveBeenCalledTimes(8) // looked four times, at both lists
  })
  it('gives up with nothing, and throws when GitHub does not answer: neither passes', async () => {
    expect(await findReview({ ...opts, fetchFn: async () => answer([]) })).toEqual({ summaries: 0, lines: 0 })
    await expect(findReview({ ...opts, fetchFn: async () => answer({}, 403) })).rejects.toThrow('403')
  })
})

describe('what the review opened', () => {
  const use = (/** @type {string} */ id, /** @type {string} */ name, /** @type {unknown} */ input) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } })
  const result = (/** @type {string} */ id, is_error = false) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error }] } })
  const record = [
    { type: 'system', subtype: 'init' }, { type: 'user', message: { content: 'plain text' } },
    use('1', 'Read', { file_path: '/w/server/app.mjs' }), result('1'),
    use('2', 'Read', { file_path: DIFF_FILE }), result('2'),
    use('3', 'Read', { file_path: '/w/src/gone.js' }), result('3', true),
    use('4', 'Grep', { file_path: '/w/shared/slip.mjs' }), result('4'),
    use('5', 'Read', { file_path: '/elsewhere/server/auth.mjs' }), result('5'),
  ]
  it('counts files read, by their path in the repository, and not failed reads or searches', () => {
    expect([...openedFiles(record, '/w')]).toEqual(['server/app.mjs', 'review.diff', '../elsewhere/server/auth.mjs'])
    expect(openedFiles(null, '/w').size).toBe(0)
  })
  it('asks for the diff and every changed code file, not for documents or the lock file', () => {
    const changed = ['server/app.mjs', 'server/auth.mjs', 'src/a.css', '.github/workflows/ci.yml', 'Dockerfile', 'README.md', 'package-lock.json', 'public/icon.svg']
    expect(notOpened(changed, openedFiles(record, '/w'))).toEqual(['server/auth.mjs', 'src/a.css', '.github/workflows/ci.yml', 'Dockerfile'])
    expect(notOpened([], new Set())).toEqual([DIFF_FILE])
  })
})

describe('refuseSummary (iteration 143): the summary waits until every changed file was opened', () => {
  const line = (/** @type {unknown} */ m) => JSON.stringify(m)
  const read = (/** @type {string} */ id, /** @type {string} */ file) => [
    line({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Read', input: { file_path: file } }] } }),
    line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id }] } }),
  ]
  const post = { tool_name: 'Bash', tool_input: { command: 'gh pr comment 7 --body "## Code review"' } }
  const changed = ['server/app.mjs', 'src/a.css', 'README.md']
  it('names the files still to open, and lets the summary through once they are', () => {
    const some = [...read('1', '/w/review.diff'), ...read('2', '/w/server/app.mjs')]
    expect(refuseSummary(post, some.join('\n'), changed, '/w')).toMatch(/src\/a\.css/)
    expect(refuseSummary(post, some.join('\n'), changed, '/w')).not.toMatch(/server\/app|README/)
    expect(refuseSummary(post, [...some, ...read('3', 'src/a.css')].join('\n'), changed, '/w')).toBeNull()
  })
  it('leaves other commands alone, and reads past a half-written last line', () => {
    expect(refuseSummary({ tool_name: 'Bash', tool_input: { command: 'gh pr view 7' } }, '', changed, '/w')).toBeNull()
    expect(refuseSummary({}, '', changed, '/w')).toBeNull()
    expect(refuseSummary(post, [...read('1', '/w/review.diff'), '{"type":"assi'].join('\n'), [], '/w')).toBeNull()
  })
})

describe('the workflow', () => {
  const wf = readFileSync(new URL('../../.github/workflows/claude-code-review.yml', import.meta.url), 'utf8')
  it('checks for the review after it, from a start noted before it, and cannot be told to pass anyway', () => {
    const order = ['id: start', 'uses: anthropics/claude-code-action@v1', 'run: node "$RUNNER_TEMP/check-review.mjs"'].map((s) => wf.indexOf(s))
    expect(order.every((i) => i > 0)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(wf).toContain('SINCE: ${{ steps.start.outputs.at }}')
    expect(wf).not.toMatch(/continue-on-error|if: *always|\|\| true/)
  })
  it('holds the summary back with the same script, taken from main so a change cannot rewrite its own check', () => {
    expect(wf).toContain('git show HEAD^1:scripts/ci/check-review.mjs > "$RUNNER_TEMP/check-review.mjs"')
    const text = /^ {10}settings: \|\n((?: {12}.*\n)+)/m.exec(wf)?.[1] ?? ''
    const [hook] = JSON.parse(text).hooks.PreToolUse
    expect(hook.matcher).toBe('Bash')
    expect(hook.hooks[0].command).toBe("CHANGED='${{ runner.temp }}/changed-files' GITHUB_WORKSPACE='${{ github.workspace }}' node '${{ runner.temp }}/check-review.mjs' before-summary")
  })
  it('gives the check the run\'s record and the changed files, and the reviewer tools that cannot change the code', () => {
    expect(wf).toContain('RECORD: ${{ steps.claude-review.outputs.execution_file }}')
    expect(wf).toContain(`> ${DIFF_FILE}`)
    expect(wf).toContain('CHANGED: ${{ runner.temp }}/changed-files')
    const allowed = /--allowedTools "([^"]+)"/.exec(wf)?.[1]?.split(',') ?? []
    expect(allowed).toContain('Read')
    expect(allowed.filter((t) => /^(?:Edit|Write|Bash$|Bash\((?!gh pr (?:view|comment):))/.test(t))).toEqual([])
  })
  it('names only skills that exist', () => {
    const skills = [...wf.matchAll(/\.claude\/skills\/[\w-]+\/SKILL\.md/g)].map((m) => m[0])
    expect(skills).toHaveLength(2)
    for (const f of skills) expect(readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')).toContain('name:')
  })
  it('keeps one review per pull request, and a token that can only read', () => {
    expect(wf).toMatch(/group: claude-review-\$\{\{ github\.event\.pull_request\.number \}\}\n {2}cancel-in-progress: true/)
    expect([...wf.matchAll(/^ +([\w-]+): write$/gm)].map((m) => m[1])).toEqual(['id-token'])
  })
})
