// B4 slice 2: saved accumulators follow the account when signed in (ACC-06).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, renderHook, screen, waitFor, act } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { useSlipState, SAVED_KEY, importedKey, MAX_SAVED_ACCOUNT } from '../../src/hooks/useSlip.js'
import { remoteAccumulators, SyncError, fromServer, syncFields } from '../../src/lib/accumulators.js'
import SyncNotice from '../../src/components/SyncNotice.jsx'
import { partial } from '../fixtures.mjs'

const D = '2026-12-05'
const leg = (n) => ({ key: `${D}|football|m${n}|Match Result|Team${n} to win`, date: D, sport: 'football', matchId: `m${n}`, home: `Team${n}`, away: `Other${n}`, market: 'Match Result', pick: `Team${n} to win`, odds: 2, oddsKind: 'bookmaker', prob: 0.5 })
const ANN = { id: 'u-ann', email: 'ann@example.com', role: 'user' }
const BOB = { id: 'u-bob', email: 'bob@example.com', role: 'user' }

/** An in-memory stand-in for /api/accumulators, recording every call. */
function fakeRemote(initial = {}) {
  const byUser = new Map(Object.entries(initial))
  let n = 0
  const calls = []
  let who = null
  const list = () => byUser.get(who) ?? []
  const remote = {
    calls,
    as: (u) => { who = u },
    failNext: null,
    list: vi.fn(async () => { calls.push(['list']); return list().map((a) => ({ ...a })) }),
    create: vi.fn(async (s) => {
      calls.push(['create', s.name])
      if (remote.failNext) { const e = remote.failNext; remote.failNext = null; throw e }
      const a = { ...syncFields(s), id: `srv${++n}`, results: {}, rev: 1, updatedAt: '2026-12-05T10:00:00.000Z' }
      byUser.set(who, [a, ...list()])
      return fromServer(a)
    }),
    updateDelay: 0,
    update: vi.fn(async (id, s, ifRev) => {
      calls.push(['update', id, s.name])
      if (remote.updateDelay) await new Promise((r) => setTimeout(r, remote.updateDelay))
      const cur = list().find((a) => a.id === id)
      // As the server does (B-04): a stale revision is refused.
      if (ifRev !== undefined && ifRev !== (cur.rev ?? 0)) throw new SyncError(409, 'This accumulator was changed somewhere else. The latest version is shown.', 'conflict')
      byUser.set(who, list().map((a) => (a.id === id ? { ...a, ...syncFields(s), rev: (a.rev ?? 0) + 1 } : a)))
      return fromServer(list().find((a) => a.id === id))
    }),
    /** Another device edits the record on the server. */
    editElsewhere: (id, patch) => byUser.set(who, list().map((a) => (a.id === id ? { ...a, ...patch, rev: (a.rev ?? 0) + 1 } : a))),
    remove: vi.fn(async (id) => { calls.push(['remove', id]); byUser.set(who, list().filter((a) => a.id !== id)); return null }),
    importItems: vi.fn(async (items) => {
      calls.push(['import', items.length])
      const have = new Set(list().map((a) => a.clientId))
      let imported = 0
      for (const it of items) {
        if (have.has(it.id)) continue
        byUser.set(who, [{ ...syncFields(it), id: `srv${++n}`, clientId: it.id, results: it.results }, ...list()])
        imported++
      }
      return { imported, skipped: items.length - imported }
    }),
  }
  return remote
}

const local = [
  { id: 'loc1', name: 'Browser one', legs: [leg(1)], stake: 10, currency: 'R', savedAt: '2026-12-04T10:00:00Z', placedAt: '2026-12-04T10:00:00Z' },
  { id: 'loc2', name: 'Empty', legs: [], savedAt: '2026-12-04T09:00:00Z' },
]

beforeEach(() => { window.localStorage.clear() })
afterEach(() => vi.unstubAllGlobals())

describe('saved accumulators with an account', () => {
  it('a full account never deletes a bet on the server to make room: the server refuses the new one and the notice says so', async () => {
    const full = Array.from({ length: MAX_SAVED_ACCOUNT }, (_, i) => ({ id: `srv-old${i}`, name: `Old ${i}`, legs: [leg(i % 9)], stake: null, currency: '', placedAt: '2026-12-01T10:00:00Z', results: {} }))
    const remote = fakeRemote({ 'u-ann': full })
    remote.as('u-ann')
    remote.failNext = new SyncError(409, 'You can keep at most 200 saved accumulators. Delete some first.', 'limit')
    const { result } = renderHook(() => useSlipState({ user: ANN, remote }))
    await waitFor(() => expect(result.current.sync.status).toBe('ready'))
    expect(result.current.saved).toHaveLength(MAX_SAVED_ACCOUNT)
    act(() => { result.current.track([leg(1)], 'One too many') })
    await waitFor(() => expect(result.current.sync.error).toMatch(/at most 200 saved accumulators/))
    expect(remote.remove).not.toHaveBeenCalled()
    expect(result.current.saved.map((x) => x.id)).toEqual(full.map((x) => x.id))
  })

  it('signed in: loads the server list, leaves the browser list alone, and restores it on sign-out', async () => {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify(local))
    const remote = fakeRemote({ 'u-ann': [{ id: 'srvA', name: 'On the server', legs: [leg(2)], stake: null, currency: '', placedAt: null, results: {} }] })
    remote.as('u-ann')
    const { result, rerender } = renderHook(({ user }) => useSlipState({ user, remote }), { initialProps: { user: null } })
    expect(result.current.sync.status).toBe('local')
    expect(result.current.saved.map((s) => s.id)).toEqual(['loc1', 'loc2'])

    rerender({ user: ANN })
    expect(result.current.saved).toEqual([]) // never the browser list under the account
    expect(result.current.sync.status).toBe('loading')
    await waitFor(() => expect(result.current.sync.status).toBe('ready'))
    expect(result.current.saved.map((s) => s.name)).toEqual(['On the server'])
    expect(result.current.sync.offer).toBe(1) // loc1; the empty one is not offered
    expect(JSON.parse(window.localStorage.getItem(SAVED_KEY)).map((s) => s.id)).toEqual(['loc1', 'loc2'])
    expect(remote.calls).toEqual([['list']]) // loading pushes nothing back

    rerender({ user: null })
    expect(result.current.saved.map((s) => s.id)).toEqual(['loc1', 'loc2'])
    expect(result.current.sync.status).toBe('local')
  })

  it('save, edit, results, duplicate, delete: each becomes one API call', async () => {
    const remote = fakeRemote()
    remote.as('u-ann')
    const { result } = renderHook(() => useSlipState({ user: ANN, remote }))
    await waitFor(() => expect(result.current.sync.status).toBe('ready'))

    act(() => { result.current.add(leg(1)) })
    act(() => { result.current.setName('Saturday') })
    act(() => { result.current.save() })
    await waitFor(() => expect(result.current.saved[0]?.id).toBe('srv1')) // the server's id replaces the local one
    expect(result.current.slip.id).toBe('srv1') // the slip keeps editing the same accumulator
    expect(remote.calls.slice(1)).toEqual([['create', 'Saturday']])

    act(() => { result.current.setPlaced('srv1', true) })
    await waitFor(() => expect(remote.calls.at(-1)).toEqual(['update', 'srv1', 'Saturday']))
    const n = remote.calls.length
    act(() => { result.current.recordResults(new Map([['srv1', { [leg(1).key]: 'won' }]])) })
    await new Promise((r) => setTimeout(r, 20))
    expect(remote.calls.length).toBe(n) // results are graded on the server, never sent

    act(() => { result.current.duplicate('srv1') })
    await waitFor(() => expect(result.current.saved.map((s) => s.id)).toEqual(['srv2', 'srv1']))
    expect(result.current.saved[0].name).toBe('Saturday (copy)')

    act(() => { result.current.removeSaved('srv1') })
    await waitFor(() => expect(remote.calls.at(-1)).toEqual(['remove', 'srv1']))
    expect(result.current.saved.map((s) => s.id)).toEqual(['srv2'])
    expect(window.localStorage.getItem(SAVED_KEY)).toBeNull() // nothing written to the browser list
  })

  it('B-04-6 quick edits in one tab are sent one after another with the right revision: no false conflict', async () => {
    const remote = fakeRemote({ 'u-ann': [{ id: 'srvA', name: 'A', legs: [leg(1)], stake: null, currency: '', placedAt: null, results: {}, rev: 4 }] })
    remote.as('u-ann')
    remote.updateDelay = 30 // each edit is still in flight when the next is made
    const { result } = renderHook(() => useSlipState({ user: ANN, remote }))
    await waitFor(() => expect(result.current.sync.status).toBe('ready'))
    act(() => { result.current.setPlaced('srvA', true) })
    act(() => { result.current.setSavedStake('srvA', 10, 'R') })
    act(() => { result.current.setPlaced('srvA', false) })
    await waitFor(() => expect(remote.update).toHaveBeenCalledTimes(3))
    await new Promise((r) => setTimeout(r, 120))
    expect(remote.update.mock.calls.map((c) => c[2])).toEqual([4, 5, 6])
    expect(result.current.sync.error).toBeNull()
    expect((await remote.list())[0].rev).toBe(7)
  })

  it('B-04-7 an edit made on another device: the stale edit is refused, the latest version loaded, and the user told', async () => {
    const remote = fakeRemote({ 'u-ann': [{ id: 'srvA', name: 'A', legs: [leg(1)], stake: 5, currency: 'R', placedAt: null, results: {}, rev: 1 }] })
    remote.as('u-ann')
    const { result } = renderHook(() => useSlipState({ user: ANN, remote }))
    await waitFor(() => expect(result.current.sync.status).toBe('ready'))
    remote.editElsewhere('srvA', { stake: 50 })
    act(() => { result.current.setSavedStake('srvA', 7, 'R') })
    await waitFor(() => expect(result.current.sync.error).toMatch(/changed somewhere else/))
    await waitFor(() => expect(result.current.saved[0].stake).toBe(50)) // the other device's edit stands
    expect((await remote.list())[0]).toMatchObject({ stake: 50, rev: 2 })
  })

  it('an account list above the browser cap of 50 is never trimmed (which would delete on the server)', async () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ id: `s${i}`, name: `N${i}`, legs: [leg(i)], stake: null, currency: '', placedAt: null, results: {} }))
    const remote = fakeRemote({ 'u-ann': many })
    remote.as('u-ann')
    const { result } = renderHook(() => useSlipState({ user: ANN, remote }))
    await waitFor(() => expect(result.current.saved).toHaveLength(60))
    act(() => { result.current.track([leg(99)], 'One more') })
    await waitFor(() => expect(result.current.saved).toHaveLength(61))
    await waitFor(() => expect(remote.calls.at(-1)).toEqual(['create', 'One more']))
    expect(remote.calls.some(([c]) => c === 'remove')).toBe(false)
  })

  it('reloadSaved loads the account list again (after the assistant saved to it)', async () => {
    const remote = fakeRemote({ 'u-ann': [] })
    remote.as('u-ann')
    const { result } = renderHook(() => useSlipState({ user: ANN, remote }))
    await waitFor(() => expect(result.current.sync.status).toBe('ready'))
    await remote.create({ name: 'Saved from chat', legs: [leg(1)] }) // as the server-side tool would
    act(() => { result.current.reloadSaved() })
    await waitFor(() => expect(result.current.saved.map((s) => s.name)).toEqual(['Saved from chat']))
    expect(remote.calls.filter(([c]) => c === 'list')).toHaveLength(2)
    expect(remote.calls.filter(([c]) => c === 'create')).toHaveLength(1) // not pushed back as new
  })

  it('a failed save is taken back and reported; a failed load is reported', async () => {
    const remote = fakeRemote()
    remote.as('u-ann')
    const { result } = renderHook(() => useSlipState({ user: ANN, remote }))
    await waitFor(() => expect(result.current.sync.status).toBe('ready'))
    remote.failNext = new SyncError(409, 'You can keep at most 200 saved accumulators. Delete some first.')
    act(() => { result.current.track([leg(1)], 'Too many') })
    await waitFor(() => expect(result.current.sync.error).toMatch(/at most 200/))
    expect(result.current.saved).toEqual([])

    const broken = { ...fakeRemote(), list: vi.fn(async () => { throw new SyncError(0, 'Could not reach the server.') }) }
    const { result: r2 } = renderHook(() => useSlipState({ user: BOB, remote: broken }))
    await waitFor(() => expect(r2.current.sync).toMatchObject({ status: 'error', error: 'Could not reach the server.' }))
  })

  it('a bet tracked while the list is still on its way is kept and saved (iteration 167)', async () => {
    const remote = fakeRemote({ 'u-ann': [{ id: 'srv-old', name: 'Old', legs: [leg(2)], results: {}, rev: 1 }] })
    remote.as('u-ann')
    let answer = () => {}
    const list = remote.list.getMockImplementation()
    remote.list.mockImplementationOnce(async () => { await new Promise((r) => { answer = () => r(undefined) }); return list() })
    const { result } = renderHook(() => useSlipState({ user: ANN, remote }))
    act(() => { result.current.track([leg(1)], 'Early') })
    expect(result.current.saved.map((s) => s.name)).toEqual(['Early'])
    await waitFor(() => expect(remote.list).toHaveBeenCalled())
    await act(async () => { answer() })
    await waitFor(() => expect(result.current.saved.map((s) => s.id)).toEqual(['srv1', 'srv-old']))
    expect(remote.calls.filter(([c]) => c !== 'list')).toEqual([['create', 'Early']])
  })

  it('changes made while the list loads again are kept, unless another device changed the same bet', async () => {
    const old = (id) => ({ id, name: id, legs: [leg(2)], stake: null, currency: '', results: {}, rev: 1 })
    const remote = fakeRemote({ 'u-ann': ['a', 'b', 'c'].map(old).map(fromServer) })
    remote.as('u-ann')
    const { result } = renderHook(() => useSlipState({ user: ANN, remote }))
    await waitFor(() => expect(result.current.saved).toHaveLength(3))
    let answer = () => {}
    const list = remote.list.getMockImplementation()
    remote.list.mockImplementationOnce(async () => { await new Promise((r) => { answer = () => r(undefined) }); return list() })
    act(() => { result.current.reloadSaved() })
    await waitFor(() => expect(remote.list).toHaveBeenCalledTimes(2))
    act(() => { result.current.setSavedStake('a', 5, 'R'); result.current.setSavedStake('b', 6, 'R'); result.current.removeSaved('c'); result.current.track([leg(1)], 'New') })
    remote.editElsewhere('b', { name: 'b elsewhere' })
    await act(async () => { answer() })
    await waitFor(() => expect(result.current.saved.map((s) => [s.name, s.stake])).toEqual([['New', null], ['a', 5], ['b elsewhere', null]]))
    expect(result.current.sync.error).toMatch(/changed somewhere else/)
    await waitFor(() => expect(remote.calls.filter(([c]) => c !== 'list').map((c) => c.slice(0, 2))).toEqual(expect.arrayContaining([['create', 'New'], ['update', 'a'], ['remove', 'c']])))
    expect(remote.calls.some(([c, id]) => c === 'update' && id === 'b')).toBe(false)
  })

  it('a bet the server could not be reached for stays in the list, says so, and is sent again', async () => {
    const remote = fakeRemote({ 'u-ann': [] })
    remote.as('u-ann')
    const { result } = renderHook(() => useSlipState({ user: ANN, remote }))
    await waitFor(() => expect(result.current.sync.status).toBe('ready'))
    remote.failNext = new SyncError(0, 'Could not reach the server.')
    act(() => { result.current.track([leg(1)], 'Offline') })
    await waitFor(() => expect(result.current.sync).toMatchObject({ unsent: 1, error: 'Could not reach the server.' }))
    expect(result.current.saved.map((s) => s.name)).toEqual(['Offline'])
    const leave = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(leave)
    expect(leave.defaultPrevented).toBe(true)
    // An edit that does not get through is sent again too.
    act(() => { window.dispatchEvent(new Event('online')) })
    await waitFor(() => expect(result.current.saved.map((s) => s.id)).toEqual(['srv1']))
    expect(result.current.sync).toMatchObject({ unsent: 0, error: null })
    remote.update.mockImplementationOnce(async () => { throw new SyncError(503, 'Try later.') })
    act(() => { result.current.setSavedStake('srv1', 9, 'R') })
    await waitFor(() => expect(result.current.sync.unsent).toBe(1))
    act(() => { result.current.retrySync() })
    await waitFor(() => expect(result.current.sync).toMatchObject({ unsent: 0, error: null }))
    expect((await remote.list())[0].stake).toBe(9)
    const calm = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(calm)
    expect(calm.defaultPrevented).toBe(false)
  })

  it('a bet tracked after the list failed to load is saved once it loads', async () => {
    const remote = fakeRemote({ 'u-ann': [] })
    remote.as('u-ann')
    remote.list.mockImplementationOnce(async () => { throw new SyncError(0, 'Could not reach the server.') })
    const { result } = renderHook(() => useSlipState({ user: ANN, remote }))
    await waitFor(() => expect(result.current.sync.status).toBe('error'))
    act(() => { result.current.track([leg(1)], 'Kept') })
    act(() => { result.current.retrySync() })
    await waitFor(() => expect(result.current.saved.map((s) => s.id)).toEqual(['srv1']))
  })

  it('ACC-06 imports the browser list once; the offer does not come back', async () => {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify(local))
    const remote = fakeRemote()
    remote.as('u-ann')
    const { result, unmount } = renderHook(() => useSlipState({ user: ANN, remote }))
    await waitFor(() => expect(result.current.sync.offer).toBe(1))
    let out
    await act(async () => { out = await result.current.importLocal() })
    expect(out).toEqual({ imported: 1, skipped: 0 })
    expect(result.current.saved.map((s) => s.name)).toEqual(['Browser one'])
    expect(result.current.sync.offer).toBe(0)
    expect(window.localStorage.getItem(importedKey('u-ann'))).toBeTruthy()
    await act(async () => { await result.current.importLocal() }) // a repeat adds nothing
    expect(result.current.saved).toHaveLength(1)
    unmount()

    const again = renderHook(() => useSlipState({ user: ANN, remote }))
    await waitFor(() => expect(again.result.current.sync.status).toBe('ready'))
    expect(again.result.current.sync.offer).toBe(0)
    // Another account on this browser still gets the offer; "Not now" stops it.
    remote.as('u-bob')
    const bob = renderHook(() => useSlipState({ user: BOB, remote }))
    await waitFor(() => expect(bob.result.current.sync.offer).toBe(1))
    act(() => { bob.result.current.dismissImport() })
    expect(bob.result.current.sync.offer).toBe(0)
    expect(window.localStorage.getItem(importedKey('u-bob'))).toBe('dismissed')
  })
})

describe('SyncNotice', () => {
  const base = { importLocal: vi.fn(), dismissImport: vi.fn() }
  it('says where accumulators are kept', () => {
    const { rerender } = render(<SyncNotice slipApi={partial({ ...base, sync: { status: 'local', error: null, offer: 0 } })} />)
    expect(screen.getByText(/Kept in this browser only/)).toBeInTheDocument()
    rerender(<SyncNotice slipApi={partial({ ...base, sync: { status: 'loading', error: null, offer: 0 } })} />)
    expect(screen.getByText(/Loading your account/)).toBeInTheDocument()
    rerender(<SyncNotice slipApi={partial({ ...base, sync: { status: 'ready', error: 'boom', offer: 0 } })} />)
    expect(screen.getByText('Saved to your account.')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('A change was not saved to your account: boom')
    rerender(<SyncNotice slipApi={partial({ ...base, sync: { status: 'error', error: 'down', offer: 0 } })} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load your accumulators: down')
    rerender(<SyncNotice slipApi={partial({ ...base, sync: { status: 'ready', error: 'Could not reach the server.', offer: 0, unsent: 1 } })} />)
    expect(screen.getByRole('alert')).toHaveTextContent('1 accumulator is not saved to your account yet: Could not reach the server. Keep this page open until it is saved.')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(screen.queryByText('Saved to your account.')).toBeNull()
    rerender(<SyncNotice slipApi={partial({ ...base, sync: null })} />)
    expect(screen.queryByText(/account/)).toBeNull()
  })
  it('imports or dismisses, and reports failures', async () => {
    const user = userEvent.setup()
    const importLocal = vi.fn().mockRejectedValueOnce(new Error('Could not reach the server.')).mockResolvedValueOnce({ imported: 2, skipped: 1 })
    const dismissImport = vi.fn()
    render(<SyncNotice slipApi={partial({ importLocal, dismissImport, sync: { status: 'ready', error: null, offer: 3 } })} />)
    const offer = screen.getByRole('region', { name: 'Import from this browser' })
    expect(offer).toHaveTextContent('This browser has 3 saved accumulators')
    expect(offer).toHaveTextContent('games older than 31 days will show as pending')
    await user.click(screen.getByRole('button', { name: 'Import' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server.')
    await user.click(screen.getByRole('button', { name: 'Import' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Imported 2 accumulators (1 already there or empty).')
    await user.click(screen.getByRole('button', { name: 'Not now' }))
    expect(dismissImport).toHaveBeenCalled()
  })
})

describe('accumulators client', () => {
  const res = (body, status = 200) => new Response(body == null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  it('sends the CSRF header on changes, maps server data, and turns failures into SyncError', async () => {
    const fn = vi.fn(async (url, opts) => {
      if (opts.method === 'GET') return res([{ id: 'a', name: '', legs: [], stake: null, currency: '', placedAt: null, cashOut: null, results: { k: 'won' }, updatedAt: 't', summary: {} }])
      if (opts.method === 'DELETE') return new Response(null, { status: 204 })
      if (url === '/api/accumulators/import') return res({ imported: 1, skipped: 0 })
      return res({ id: 'b', name: 'X', legs: [], createdAt: 'c' }, 201)
    })
    vi.stubGlobal('fetch', fn)
    expect(await remoteAccumulators.list()).toEqual([{ id: 'a', name: 'Untitled', legs: [], stake: null, totalOdds: null, currency: '', placedAt: null, cashOut: null, savedAt: 't', results: { k: 'won' }, source: 'custom', rev: null }])
    expect((await remoteAccumulators.create({ name: 'X', legs: [], source: 'betpredict', results: { k: 'won' } })).savedAt).toBe('c')
    const sent = JSON.parse(fn.mock.calls[1][1].body)
    expect(sent).toMatchObject({ name: 'X', source: 'betpredict' })
    expect(sent.results).toBeUndefined()
    expect(fn.mock.calls[1][1].headers['X-Requested-With']).toBe('BetPredict')
    expect(fn.mock.calls[0][1].headers['X-Requested-With']).toBeUndefined()
    await remoteAccumulators.update('a/b', { name: 'Y' })
    expect(fn.mock.calls[2][0]).toBe('/api/accumulators/a%2Fb')
    expect(await remoteAccumulators.remove('a')).toBeNull()
    expect(await remoteAccumulators.importItems([{ id: 'loc', legs: [leg(1)], results: { k: 'won' } }])).toEqual({ imported: 1, skipped: 0 })
    expect(JSON.parse(fn.mock.calls[4][1].body).items[0].id).toBe('loc')
    expect(JSON.parse(fn.mock.calls[4][1].body).items[0]).not.toHaveProperty('results') // graded on the server (iteration 92)
    // A ticket tracked in this browser keeps its origin when moved into the account (2026-12-14).
    await remoteAccumulators.importItems([{ id: 'bp', legs: [leg(1)], results: {}, source: 'betpredict' }])
    expect(JSON.parse(fn.mock.calls[5][1].body).items[0].source).toBe('betpredict')

    vi.stubGlobal('fetch', vi.fn(async () => res({ error: 'limit', message: 'Too many.' }, 409)))
    await expect(remoteAccumulators.create({ legs: [] })).rejects.toMatchObject({ status: 409, message: 'Too many.' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('oops', { status: 500 })))
    await expect(remoteAccumulators.list()).rejects.toMatchObject({ status: 500, message: 'The server answered 500.' })
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    await expect(remoteAccumulators.list()).rejects.toBeInstanceOf(SyncError)
  })
})
