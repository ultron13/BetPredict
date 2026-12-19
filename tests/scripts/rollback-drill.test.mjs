import { describe, it, expect, vi } from 'vitest'
import { rollbackDrill, DOMAIN } from '../../scripts/rollback-drill.mjs'
import { partial } from '../fixtures.mjs'

/** A fake Vercel: the domain serves `current`; rollback/promote move it. */
function fakeVercel({ failRollback = false } = {}) {
  const state = { current: 'dpl_A', calls: [] }
  const list = [{ uid: 'dpl_A', url: 'a.vercel.app' }, { uid: 'dpl_B', url: 'b.vercel.app' }]
  const byUrl = { 'a.vercel.app': 'dpl_A', 'b.vercel.app': 'dpl_B' }
  const vercel = vi.fn(async (args) => {
    state.calls.push(args.slice(0, 2).join(' '))
    if (args[0] === 'api' && args[1] === `/v13/deployments/${DOMAIN}`) return JSON.stringify({ id: state.current })
    if (args[0] === 'api') return JSON.stringify({ deployments: list })
    if (args[0] === 'rollback') { if (failRollback) throw new Error('rollback refused'); state.current = byUrl[args[1]]; return '' }
    if (args[0] === 'promote') { state.current = byUrl[args[1]]; return '' }
    throw new Error(`unexpected ${args}`)
  })
  return { state, vercel }
}
const ok = async () => ({ status: 200, json: async () => ({ status: 'ok', redis: true }) })
const fast = { sleep: async () => {}, log: () => {} }

describe('rollbackDrill', () => {
  it('rolls back to the previous Ready deployment, checks health, then promotes the current one back', async () => {
    const { state, vercel } = fakeVercel()
    const out = await rollbackDrill({ vercel, fetch: partial(ok), ...fast })
    expect(out).toMatchObject({ from: 'dpl_A', to: 'dpl_B', steps: [{ step: 'rollback', serving: 'dpl_B', healthy: true }, { step: 'promote', serving: 'dpl_A', healthy: true }] })
    expect(state.calls).toContain('rollback b.vercel.app')
    expect(state.calls).toContain('promote a.vercel.app')
    expect(state.current).toBe('dpl_A')
  })

  it('still promotes the current deployment back when the rollback fails, and reports the failure', async () => {
    const { state, vercel } = fakeVercel({ failRollback: true })
    await expect(rollbackDrill({ vercel, fetch: partial(ok), ...fast })).rejects.toThrow('rollback refused')
    expect(state.calls).toContain('promote a.vercel.app')
    expect(state.current).toBe('dpl_A')
  })

  it('fails when the site does not become healthy in time', async () => {
    const { vercel } = fakeVercel()
    const down = async () => ({ status: 503, json: async () => ({ redis: false }) })
    await expect(rollbackDrill({ vercel, fetch: partial(down), ...fast, tries: 2 })).rejects.toThrow(/^rollback failed \(.*did not serve dpl_B healthily in time\); promoting back also failed \(.*did not serve dpl_A/)
  })

  it('reports a failed promote-back on its own when the rollback itself worked', async () => {
    const { vercel } = fakeVercel()
    let calls = 0
    const flaky = async () => (++calls <= 1 ? ok() : { status: 503, json: async () => ({ redis: false }) })
    await expect(rollbackDrill({ vercel, fetch: partial(flaky), ...fast, tries: 2 })).rejects.toThrow(/^promoting back failed: .*did not serve dpl_A/)
  })

  it('needs an earlier deployment', async () => {
    const vercel = async (args) => (args[1].startsWith('/v13') ? JSON.stringify({ id: 'dpl_A' }) : JSON.stringify({ deployments: [{ uid: 'dpl_A', url: 'a' }] }))
    await expect(rollbackDrill({ vercel, fetch: partial(ok), ...fast })).rejects.toThrow('no earlier Ready production deployment')
  })
})
