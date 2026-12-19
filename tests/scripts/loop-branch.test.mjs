import { describe, it, expect } from 'vitest'
import { branchName, parseLoopState, ensureLoopBranch } from '../../scripts/loop-branch.mjs'

const state = (prompt, startedAt = '2026-12-10T14:22:33Z') =>
  `---\nactive: true\niteration: 1\nmax_iterations: 80\ncompletion_promise: "X"\nstarted_at: "${startedAt}"\n---\n\n${prompt}\n`

/** A fake git: `branches` exist locally; records every call. */
function fakeGit({ current = 'main', branches = ['main'], mainAhead = false, fetchFails = false, switchFails = false } = {}) {
  const calls = []
  const git = async (args) => {
    calls.push(args.join(' '))
    const [cmd] = args
    if (cmd === 'branch' && args[1] === '--show-current') return `${current}\n`
    if (cmd === 'rev-parse') { if (branches.includes(args[2].replace('refs/heads/', ''))) return 'abc\n'; throw new Error('unknown ref') }
    if (cmd === 'fetch') { if (fetchFails) throw new Error('offline'); return '' }
    if (cmd === 'merge-base') { if (mainAhead) return ''; throw new Error('not ancestor') }
    if (cmd === 'switch') { if (switchFails) throw new Error('your local changes would be overwritten'); current = args.at(-1) === 'origin/main' || args.at(-1) === 'main' ? args.at(-2) : args.at(-1); return '' }
    throw new Error(`unexpected git ${args.join(' ')}`)
  }
  return { git, calls, get current() { return current } }
}

describe('parseLoopState', () => {
  it('reads the start time and the prompt', () => {
    expect(parseLoopState(state('Read PROMPT_IMPROVE.md and do one iteration.'))).toEqual({ startedAt: '2026-12-10T14:22:33Z', prompt: 'Read PROMPT_IMPROVE.md and do one iteration.' })
  })
  it('refuses a state file without a start time', () => {
    expect(() => parseLoopState('---\nactive: true\n---\nx')).toThrow('started_at')
  })
})

describe('branchName', () => {
  it.each([
    ['Read PROMPT_IMPROVE.md and do one iteration.', 'loop/improve-20261210-142233'],
    ['Read PROMPT_FRESH_DATA.md', 'loop/fresh-data-20261210-142233'],
    ['Read PROMPT_ACCA_TICKETS.md', 'loop/acca-tickets-20261210-142233'],
    ['Read PROMPT.md and build', 'loop/build-20261210-142233'],
    ['Read VERCEL.md in the repo root', 'loop/vercel-20261210-142233'],
    ['Read RALPH_LP.md', 'loop/ralph-lp-20261210-142233'],
    ['Fix the flaky test', 'loop/task-20261210-142233'],
  ])('%s -> %s', (prompt, name) => {
    expect(branchName({ prompt, startedAt: '2026-12-10T14:22:33Z' })).toBe(name)
  })
  it('gives two loop starts two different branches', () => {
    const a = branchName({ prompt: 'Read VERCEL.md', startedAt: '2026-12-10T14:22:33Z' })
    const b = branchName({ prompt: 'Read VERCEL.md', startedAt: '2026-12-10T14:22:34Z' })
    expect(a).not.toBe(b)
  })
})

describe('ensureLoopBranch', () => {
  const read = async () => state('Read PROMPT_IMPROVE.md')

  it('creates the loop branch from the newest main on the first iteration', async () => {
    const g = fakeGit()
    expect(await ensureLoopBranch({ git: g.git, readState: read })).toEqual({ branch: 'loop/improve-20261210-142233', action: 'created', base: 'origin/main' })
    expect(g.calls).toContain('fetch origin main')
    expect(g.calls).toContain('switch -c loop/improve-20261210-142233 origin/main')
  })

  it('bases the branch on local main when it has commits not yet pushed', async () => {
    const g = fakeGit({ mainAhead: true })
    expect((await ensureLoopBranch({ git: g.git, readState: read })).base).toBe('main')
  })

  it('uses local main when GitHub cannot be reached', async () => {
    const g = fakeGit({ fetchFails: true })
    expect((await ensureLoopBranch({ git: g.git, readState: read })).base).toBe('main')
  })

  it('does nothing on later iterations of the same loop', async () => {
    const g = fakeGit({ current: 'loop/improve-20261210-142233', branches: ['main', 'loop/improve-20261210-142233'] })
    expect(await ensureLoopBranch({ git: g.git, readState: read })).toEqual({ branch: 'loop/improve-20261210-142233', action: 'kept' })
    expect(g.calls.some((c) => c.startsWith('switch'))).toBe(false)
  })

  it('switches back to the loop branch if an iteration left it', async () => {
    const g = fakeGit({ current: 'main', branches: ['main', 'loop/improve-20261210-142233'] })
    expect((await ensureLoopBranch({ git: g.git, readState: read })).action).toBe('switched')
    expect(g.calls).toContain('switch loop/improve-20261210-142233')
  })

  it('fails clearly when no loop is running', async () => {
    const missing = async () => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }) }
    await expect(ensureLoopBranch({ git: fakeGit().git, readState: missing })).rejects.toThrow('no active Ralph loop')
  })

  it('passes on any other read error', async () => {
    const broken = async () => { throw new Error('EACCES') }
    await expect(ensureLoopBranch({ git: fakeGit().git, readState: broken })).rejects.toThrow('EACCES')
  })

  it('reports why git refused to switch, without discarding anything', async () => {
    const g = fakeGit({ switchFails: true })
    await expect(ensureLoopBranch({ git: g.git, readState: read })).rejects.toThrow(/could not switch to loop\/improve-20261210-142233: your local changes/)
  })
})
