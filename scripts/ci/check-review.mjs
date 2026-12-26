// Fails the claude-review check unless the change was reviewed. A green check used to say only that
// the run ended: 9 of the pull requests 352 to 365 had one and no review (iteration 139), and
// others had a "No issues found" after a few seconds (iteration 141). So it asks two things:
//   - GitHub holds a review summary by the review app from this run (it is posted last, so a run
//     that stopped after a line comment does not pass);
//   - the run's own record shows that the diff and every changed code file were opened.
// It cannot tell how well they were read.
//
// Asking for it in the instructions was not enough: none of the first three runs opened every
// file with Read (iteration 143; it can also print a file with cat, whole or not, which does not
// count: the record would not tell how much it saw). So the same script also runs inside the
// review, before each command (`before-summary`, a PreToolUse hook): it refuses the summary while a
// file is unopened, and names the files. The check afterwards stays, in case the hook did not run.
//
//   REPO=owner/name PR=123 SINCE=2026-12-25T14:24:34Z GITHUB_TOKEN=... RECORD=<the action's
//   execution file> CHANGED=<git diff --name-only -z> node scripts/ci/check-review.mjs
import { readFile } from 'node:fs/promises'
import { posix } from 'node:path'
import { pathToFileURL } from 'node:url'

export const REVIEWER = 'claude[bot]'
const TRIES = 4
const WAIT_MS = 5000

/** The pull request's diff, written by the workflow for the reviewer. */
export const DIFF_FILE = 'review.diff'
/** Files the review must open; of the rest (documents, images, the lock file) the diff is enough. */
const MUST_OPEN = /(?:\.(?:[cm]?[jt]sx?|json|ya?ml|css|html|sh)|(?:^|\/)Dockerfile)$/
const NOT_WRITTEN_BY_HAND = /(?:^|\/)package-lock\.json$/

/** @typedef {{ user?: { login?: string } | null, body?: string | null, created_at?: string }} Comment */

/**
 * What the review posted since `since`: its summary, or comments on lines. The same app also answers
 * mentions, so an ordinary comment counts only when it is a review summary.
 * @param {{ summaries: Comment[], lines: Comment[], since: string }} found
 */
export function postedReview({ summaries, lines, since }) {
  const start = Date.parse(since)
  if (!Number.isFinite(start)) throw new Error(`SINCE is not a time: ${since}`)
  const ours = (/** @type {Comment} */ c) => c.user?.login === REVIEWER && Date.parse(c.created_at ?? '') >= start
  return {
    summaries: summaries.filter((c) => ours(c) && /^\s*#+ *code review\b/i.test(c.body ?? '')).length,
    lines: lines.filter(ours).length,
  }
}

/**
 * Look for the review, a few times: a comment can take a moment to be listed.
 * @param {{ repo: string, pr: string, since: string, token: string, fetchFn?: typeof fetch, wait?: (ms: number) => Promise<unknown> }} opts
 */
export async function findReview({ repo, pr, since, token, fetchFn = fetch, wait = (ms) => new Promise((r) => { setTimeout(r, ms) }) }) {
  /** @param {string} path @returns {Promise<Comment[]>} */
  const list = async (path) => {
    const res = await fetchFn(`https://api.github.com/repos/${repo}/${path}/${pr}/comments?per_page=100&since=${encodeURIComponent(since)}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    })
    if (!res.ok) throw new Error(`GitHub answered ${res.status} for the comments of pull request ${pr}`)
    return res.json()
  }
  let found = { summaries: 0, lines: 0 }
  for (let i = 0; i < TRIES; i++) {
    if (i) await wait(WAIT_MS)
    const [summaries, lines] = await Promise.all([list('issues'), list('pulls')])
    found = postedReview({ summaries, lines, since })
    if (found.summaries > 0) break
  }
  return found
}

/**
 * The files a run opened with Read, as paths in the repository. A read that failed does not count.
 * @param {unknown} record the action's execution file: the run's messages @param {string} root the checkout
 */
export function openedFiles(record, root) {
  /** @typedef {{ type?: string, id?: string, name?: string, input?: { file_path?: unknown }, tool_use_id?: string, is_error?: boolean }} Block */
  const blocks = (Array.isArray(record) ? record : []).flatMap((m) => /** @type {Block[]} */ (Array.isArray(m?.message?.content) ? m.message.content : []))
  const answered = new Set(blocks.filter((b) => b.type === 'tool_result' && !b.is_error).map((b) => b.tool_use_id))
  return new Set(blocks.filter((b) => b.type === 'tool_use' && b.name === 'Read' && answered.has(b.id) && typeof b.input?.file_path === 'string')
    .map((b) => posix.relative(root, posix.resolve(root, String(b.input?.file_path)))))
}

/**
 * What the review should have opened and did not. @param {string[]} changed @param {Set<string>} opened
 */
export const notOpened = (changed, opened) => [DIFF_FILE, ...changed.filter((f) => MUST_OPEN.test(f) && !NOT_WRITTEN_BY_HAND.test(f))].filter((f) => !opened.has(f))

/**
 * Why the reviewer may not post its summary yet, or null when it may.
 * @param {{ tool_name?: string, tool_input?: { command?: unknown } }} call the command it is about to run
 * @param {string} transcript the session so far, one JSON message per line
 * @param {string[]} changed @param {string} root the checkout
 */
export function refuseSummary(call, transcript, changed, root) {
  if (call.tool_name !== 'Bash' || !/\bgh\s+pr\s+comment\b/.test(String(call.tool_input?.command ?? ''))) return null
  const record = transcript.split('\n').flatMap((l) => { try { return [JSON.parse(l)] } catch { return [] } }) // the last line may be half written
  const missed = notOpened(changed, openedFiles(record, root))
  if (!missed.length) return null
  return `Not posted: you have not opened every changed file yet. Open each of these with Read, whole or in parts, look for problems in them, then post the summary again, updated with what you found: ${missed.join(', ')}`
}

/* c8 ignore start -- the command line around the functions above */
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { REPO: repo = '', PR: pr = '', SINCE: since = '', GITHUB_TOKEN: token = '', RECORD: record = '', CHANGED: changed = '', GITHUB_WORKSPACE: root = process.cwd() } = process.env
  if (process.argv[2] === 'before-summary') {
    let input = ''
    for await (const part of process.stdin) input += part
    const call = JSON.parse(input)
    const list = (await readFile(changed, 'utf8')).split('\0').filter(Boolean)
    const why = refuseSummary(call, await readFile(call.transcript_path, 'utf8'), list, root)
    if (why) process.stderr.write(`${why}\n`)
    process.exit(why ? 2 : 0) // 2 stops the command and shows the reviewer the reason
  }
  if (!repo || !/^\d+$/.test(pr) || !since || !token || !changed) {
    process.stderr.write('check-review: set REPO, PR (a number), SINCE, GITHUB_TOKEN, RECORD and CHANGED\n')
    process.exit(2)
  }
  const fail = (/** @type {string} */ title, /** @type {string} */ text) => {
    process.stdout.write(`::error title=${title}::${text}\n`)
    process.exit(1)
  }
  const { summaries, lines } = await findReview({ repo, pr, since, token })
  if (!summaries || !record) fail('This change was not reviewed', 'The review ended without its summary. Run this job again, or review the change by hand. A pull request that changes claude-code-review.yml is never reviewed: the review app accepts only the version on main.')
  const files = (await readFile(changed, 'utf8')).split('\0').filter(Boolean)
  const missed = notOpened(files, openedFiles(JSON.parse(await readFile(record, 'utf8')), root))
  if (missed.length) fail('The review did not open every changed file', `Not opened: ${missed.join(', ')}. Run this job again, or review these by hand.`)
  process.stdout.write(`check-review: reviewed (summary and ${lines} line comments; every changed code file was opened)\n`)
}
/* c8 ignore stop */
