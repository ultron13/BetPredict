// Ships a loop's work without waiting for the owner (owner's rule, 2026-12-11: "manage the
// PR requests automatically ... after testing ... merge"). Each loop prompt runs
// `npm run loop:ship` after committing:
//
// 1. push the loop branch and open a pull request into main (or reuse the open one);
// 2. wait for the required CI checks. If any fails, stop without merging: the next
//    iteration fixes it. Never merge with --admin, never weaken a check;
// 3. if main moved on, bring the branch up to date (branch protection needs that) and wait
//    for the checks again;
// 4. merge. That deploys production, so wait until production serves the merge and check
//    /api/health;
// 5. delete the remote branch and fast-forward the local loop branch to main, so the next
//    iteration commits on top of what is live. The next ship opens a new pull request.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { pathToFileURL } from 'node:url'
import { SCOPE, DOMAIN } from './rollback-drill.mjs'

export const REQUIRED_CHECKS = ['secrets', 'verify', 'e2e', 'image']

/**
 * The state of the required checks on a pull request's head commit. A check can appear more
 * than once (push and pull_request runs); every run must succeed.
 * @param {Array<{ name?: string, status?: string, conclusion?: string | null }>} rollup gh's statusCheckRollup
 * @returns {'passed' | 'failed' | 'pending'}
 */
export function checksState(rollup) {
  const runs = rollup.filter((r) => REQUIRED_CHECKS.includes(r.name ?? ''))
  if (runs.some((r) => r.status === 'COMPLETED' && r.conclusion !== 'SUCCESS')) return 'failed'
  const done = (/** @type {string} */ name) => {
    const own = runs.filter((r) => r.name === name)
    return own.length > 0 && own.every((r) => r.status === 'COMPLETED' && r.conclusion === 'SUCCESS')
  }
  return REQUIRED_CHECKS.every(done) ? 'passed' : 'pending'
}

const defaultSh = async (/** @type {string} */ cmd, /** @type {string[]} */ args) => (await promisify(execFile)(cmd, args, { maxBuffer: 16 * 1024 * 1024 })).stdout

/**
 * @param {{ sh?: (cmd: string, args: string[]) => Promise<string>, fetch?: typeof globalThis.fetch,
 *   sleep?: (ms: number) => Promise<void>, log?: (msg: string) => void, tries?: number }} deps
 */
export async function shipLoopBranch({ sh = defaultSh, fetch = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = (m) => console.error(m), tries = 120 } = {}) {
  const git = (/** @type {string[]} */ ...a) => sh('git', a)
  const gh = (/** @type {string[]} */ ...a) => sh('gh', a)
  const json = async (/** @type {Promise<string>} */ p) => JSON.parse(await p)

  const branch = (await git('branch', '--show-current')).trim()
  if (!branch || branch === 'main') throw new Error('loop:ship ships a loop branch, not from main')
  await git('fetch', 'origin', 'main')
  if (Number((await git('rev-list', '--count', 'origin/main..HEAD')).trim()) === 0) return { status: 'nothing_to_ship' }

  await git('push', '-u', 'origin', branch)
  const open = await json(gh('pr', 'list', '--head', branch, '--state', 'open', '--json', 'number'))
  let pr = open[0]?.number
  if (!pr) {
    const title = (await git('log', '-1', '--format=%s')).trim() || `loop: ${branch}`
    const url = await gh('pr', 'create', '--base', 'main', '--head', branch, '--title', title, '--body',
      `Opened by \`npm run loop:ship\` from the loop branch \`${branch}\`. It merges itself once the ${REQUIRED_CHECKS.join(', ')} checks pass (owner's rule, 2026-12-11).\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)`)
    pr = Number(url.match(/\/pull\/(\d+)/)?.[1])
  }
  log(`PR #${pr} for ${branch}`)

  for (let round = 0; round < 5; round++) {
    let state = 'pending'
    for (let i = 0; i < tries && state === 'pending'; i++) {
      state = checksState((await json(gh('pr', 'view', String(pr), '--json', 'statusCheckRollup'))).statusCheckRollup ?? [])
      if (state === 'pending') await sleep(15_000)
    }
    if (state === 'failed') return { status: 'checks_failed', pr }
    if (state === 'pending') throw new Error(`PR #${pr}: checks did not finish in time`)

    const merge = (await json(gh('pr', 'view', String(pr), '--json', 'mergeStateStatus'))).mergeStateStatus
    if (merge === 'BEHIND') {
      // main moved on: update the branch on GitHub, take that commit locally, check again.
      await gh('pr', 'update-branch', String(pr))
      await git('pull', '--ff-only', 'origin', branch)
      continue
    }
    if (merge === 'UNKNOWN') { await sleep(5_000); continue }
    if (!['CLEAN', 'HAS_HOOKS', 'UNSTABLE'].includes(merge)) return { status: 'blocked', pr, reason: merge }

    await gh('pr', 'merge', String(pr), '--merge')
    const mergeCommit = (await json(gh('pr', 'view', String(pr), '--json', 'mergeCommit'))).mergeCommit?.oid
    await git('push', 'origin', '--delete', branch)
    await git('fetch', 'origin', 'main')
    await git('merge', '--ff-only', 'origin/main')
    log(`merged PR #${pr} as ${mergeCommit}; waiting for production`)
    return { status: 'merged', pr, mergeCommit, production: await production(mergeCommit) }
  }
  throw new Error(`PR #${pr}: could not be brought up to date with main`)

  /** @param {string} sha */
  async function production(sha) {
    for (let i = 0; i < tries; i++) {
      const d = await json(sh('vercel', ['api', `/v13/deployments/${DOMAIN}`, '--scope', SCOPE]))
      if (d.meta?.githubCommitSha === sha && d.readyState === 'READY') {
        for (let j = 0; j < tries; j++) {
          const res = await fetch(`https://${DOMAIN}/api/health`, { headers: { 'cache-control': 'no-cache' } })
          if (res.status === 200 && (await res.json()).redis === true) return 'healthy'
          await sleep(5_000)
        }
        return 'unhealthy'
      }
      await sleep(10_000)
    }
    return 'not_deployed'
  }
}

/* v8 ignore start -- CLI entry */
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  shipLoopBranch()
    .then((out) => { console.log(JSON.stringify(out)); if (out.status !== 'merged' && out.status !== 'nothing_to_ship') process.exit(2) })
    .catch((e) => { console.error(e.message); process.exit(1) })
}
/* v8 ignore stop */
