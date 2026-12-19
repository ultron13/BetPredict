import { describe, it, expect } from 'vitest'
import { checksState, shipLoopBranch, REQUIRED_CHECKS } from '../../scripts/loop-ship.mjs'
import { partial } from '../fixtures.mjs'

const run = (name, status, conclusion) => ({ __typename: 'CheckRun', name, status, conclusion })
const all = (conclusion = 'SUCCESS', status = 'COMPLETED') => REQUIRED_CHECKS.flatMap((n) => [run(n, status, conclusion), run(n, status, conclusion)])

describe('checksState', () => {
  it('passes only when every run of every required check succeeded', () => {
    expect(checksState(all())).toBe('passed')
  })
  it('is pending while a required check is missing or still running', () => {
    expect(checksState(all().filter((r) => r.name !== 'e2e'))).toBe('pending')
    expect(checksState([...all(), run('verify', 'IN_PROGRESS', null)])).toBe('pending')
  })
  it('fails as soon as any required run finished without success', () => {
    expect(checksState([...all(), run('verify', 'COMPLETED', 'FAILURE')])).toBe('failed')
    expect(checksState([...all().filter((r) => r.name !== 'image'), run('image', 'COMPLETED', 'CANCELLED')])).toBe('failed')
  })
  it('ignores checks that are not required (such as a Vercel status)', () => {
    expect(checksState([...all(), partial({ __typename: 'StatusContext', context: 'Vercel', state: 'FAILURE' })])).toBe('passed')
  })
})

/** A fake world: git, gh and vercel answers, recording every call. */
function world({ branch = 'loop/vercel-20261211-000000', ahead = 1, openPr = null, checks = [all()], mergeState = ['CLEAN'], prodServes = ['old', 'MERGESHA'], healthy = true } = {}) {
  const calls = []
  let c = 0; let m = 0; let p = 0
  const sh = async (cmd, args) => {
    const line = `${cmd} ${args.join(' ')}`
    calls.push(line)
    if (cmd === 'git' && args[0] === 'branch') return `${branch}\n`
    if (cmd === 'git' && args[0] === 'rev-list') return `${ahead}\n`
    if (cmd === 'git') return ''
    if (cmd === 'gh' && args[1] === 'list') return JSON.stringify(openPr ? [{ number: openPr }] : [])
    if (cmd === 'gh' && args[1] === 'create') return 'https://github.com/o/r/pull/9\n'
    if (cmd === 'gh' && args[1] === 'view' && args.includes('statusCheckRollup')) return JSON.stringify({ statusCheckRollup: checks[Math.min(c++, checks.length - 1)] })
    if (cmd === 'gh' && args[1] === 'view' && args.includes('mergeStateStatus')) return JSON.stringify({ mergeStateStatus: mergeState[Math.min(m++, mergeState.length - 1)] })
    if (cmd === 'gh' && args[1] === 'view' && args.includes('mergeCommit')) return JSON.stringify({ mergeCommit: { oid: 'MERGESHA' } })
    if (cmd === 'gh') return ''
    if (cmd === 'vercel') return JSON.stringify({ meta: { githubCommitSha: prodServes[Math.min(p++, prodServes.length - 1)] }, readyState: 'READY' })
    throw new Error(`unexpected ${line}`)
  }
  const fetch = async () => /** @type {Response} */ (partial({ status: healthy ? 200 : 503, json: async () => ({ redis: healthy }) }))
  return { sh, fetch, calls, sleep: async () => {}, log: () => {} }
}

describe('shipLoopBranch', () => {
  it('pushes, opens a PR, waits for green checks, merges without --admin and checks production', async () => {
    const w = world({ checks: [[], all('', 'IN_PROGRESS'), all()] })
    const out = await shipLoopBranch(w)
    expect(out).toEqual({ status: 'merged', pr: 9, mergeCommit: 'MERGESHA', production: 'healthy' })
    expect(w.calls).toContain('git push -u origin loop/vercel-20261211-000000')
    expect(w.calls.some((l) => l.startsWith('gh pr create --base main --head loop/vercel-20261211-000000'))).toBe(true)
    expect(w.calls).toContain('gh pr merge 9 --merge')
    expect(w.calls.some((l) => l.includes('--admin'))).toBe(false)
    // remote branch removed; the local loop branch catches up with main for the next iteration
    expect(w.calls).toContain('git push origin --delete loop/vercel-20261211-000000')
    expect(w.calls).toContain('git merge --ff-only origin/main')
  })

  it('reuses the PR that is already open for the branch', async () => {
    const w = world({ openPr: 12 })
    expect((await shipLoopBranch(w)).pr).toBe(12)
    expect(w.calls.some((l) => l.startsWith('gh pr create'))).toBe(false)
  })

  it('does not merge when a check fails, and says so', async () => {
    const w = world({ checks: [[...all(), run('verify', 'COMPLETED', 'FAILURE')]] })
    expect(await shipLoopBranch(w)).toMatchObject({ status: 'checks_failed', pr: 9 })
    expect(w.calls.some((l) => l.startsWith('gh pr merge'))).toBe(false)
  })

  it('brings a branch that main has moved past up to date, then waits for the checks again', async () => {
    const w = world({ mergeState: ['BEHIND', 'CLEAN'] })
    expect((await shipLoopBranch(w)).status).toBe('merged')
    expect(w.calls).toContain('gh pr update-branch 9')
    expect(w.calls).toContain('git pull --ff-only origin loop/vercel-20261211-000000')
  })

  it('stops when checks never finish in time', async () => {
    const w = world({ checks: [[]] })
    await expect(shipLoopBranch({ ...w, tries: 3 })).rejects.toThrow('checks did not finish')
  })

  it('reports production that does not become healthy after the merge', async () => {
    const w = world({ healthy: false })
    expect(await shipLoopBranch({ ...w, tries: 3 })).toMatchObject({ status: 'merged', production: 'unhealthy' })
  })

  it('reports production that never serves the merge', async () => {
    const w = world({ prodServes: ['old'] })
    expect(await shipLoopBranch({ ...w, tries: 3 })).toMatchObject({ status: 'merged', production: 'not_deployed' })
  })

  it('has nothing to ship when the branch has no commits beyond main', async () => {
    const w = world({ ahead: 0 })
    expect(await shipLoopBranch(w)).toEqual({ status: 'nothing_to_ship' })
    expect(w.calls.some((l) => l.startsWith('git push'))).toBe(false)
  })

  it('never ships from main itself', async () => {
    await expect(shipLoopBranch(world({ branch: 'main' }))).rejects.toThrow('not from main')
  })

  it('refuses a merge state GitHub will not allow (for example a conflict)', async () => {
    const w = world({ mergeState: ['DIRTY'] })
    expect(await shipLoopBranch(w)).toMatchObject({ status: 'blocked', reason: 'DIRTY' })
    expect(w.calls.some((l) => l.startsWith('gh pr merge'))).toBe(false)
  })
})
