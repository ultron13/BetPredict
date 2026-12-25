// Fails the claude-review check when no review was posted (iteration 139). The review plugin first
// asks a small model whether the pull request needs a review at all, and stops without a word when
// it says no: 9 of the 14 pull requests 352 to 365 had a green check and no review. So the check
// counts what GitHub holds: a review summary or a line comment by the review app, from this run.
//
//   REPO=owner/name PR=123 SINCE=2026-12-25T14:24:34Z GITHUB_TOKEN=... node scripts/ci/check-review.mjs
import { pathToFileURL } from 'node:url'

export const REVIEWER = 'claude[bot]'
const TRIES = 4
const WAIT_MS = 5000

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
    if (found.summaries + found.lines > 0) break
  }
  return found
}

/* c8 ignore start -- the command line around the two functions above */
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { REPO: repo = '', PR: pr = '', SINCE: since = '', GITHUB_TOKEN: token = '' } = process.env
  if (!repo || !/^\d+$/.test(pr) || !since || !token) {
    process.stderr.write('check-review: set REPO, PR (a number), SINCE and GITHUB_TOKEN\n')
    process.exit(2)
  }
  const { summaries, lines } = await findReview({ repo, pr, since, token })
  if (summaries + lines === 0) {
    process.stdout.write('::error title=No review was posted::The review ended without a summary or a comment, so this change has not been reviewed. Run this job again, or review the change by hand. A pull request that changes claude-code-review.yml is never reviewed: the review app accepts only the version on main.\n')
    process.exit(1)
  }
  process.stdout.write(`check-review: reviewed (${summaries} summary, ${lines} line comments)\n`)
}
/* c8 ignore stop */
