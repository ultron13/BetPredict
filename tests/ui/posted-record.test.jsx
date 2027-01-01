// "Check that we changed nothing" on How we grade (iteration 195).
import { createHash } from 'node:crypto'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { PostedRecord, timing } from '../../src/components/PostedRecord.jsx'

const TEXT = '{"match":"Atlético v B"}\n'
const HASH = createHash('sha256').update(TEXT).digest('hex')
const entry = (over = {}) => ({ n: 1, date: '2026-12-05', kind: /** @type {const} */ ('daily'), version: 1, recordedAt: '2026-12-05T00:02:00.000Z', postedAt: null, firstKickOff: '2026-12-05T15:00:00.000Z', unknownKickOffs: 0, accumulators: 66, hash: HASH, previous: null, ...over })
const answer = (/** @type {object} */ body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
afterEach(() => vi.unstubAllGlobals())

describe('the fingerprints', () => {
  it('says whether each was recorded before the first kick-off', () => {
    expect(timing(entry())).toMatch(/^Before the first kick-off, 5 Dec/)
    expect(timing(entry({ recordedAt: '2026-12-05T15:00:00.000Z', unknownKickOffs: 2 }))).toMatch(/^After the first kick-off.* Some matches had no stated time\.$/)
    expect(timing(entry({ firstKickOff: null }))).toBe('The sources gave no kick-off times.')
    expect(timing(entry({ accumulators: 0 }))).toBe('These accumulators were withdrawn.')
  })

  it('lists them with their files, a few at first, and checks a kept file without sending it', async () => {
    const entries = [entry(), ...['b', 'c', 'd', 'e'].map((c, i) => entry({ hash: c.repeat(64), kind: 'mixed', batch: i + 1, version: 2 }))]
    const fetchFn = vi.fn(async (/** @type {string} */ url) => answer({ entries: url.includes('?') ? entries.filter((e) => url.endsWith(e.hash)) : entries }))
    vi.stubGlobal('fetch', fetchFn)
    render(<PostedRecord />)
    const list = await screen.findByRole('list', { name: 'Fingerprints, newest first' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(4)
    expect(within(list).getByText('Mixed accumulators, batch 1, Sat 5 Dec, version 2')).toBeInTheDocument()
    expect(within(list).getByRole('link', { name: 'Download the file: Daily accumulators, Sat 5 Dec' })).toHaveAttribute('href', `/api/posted-file?fingerprint=${HASH}`)
    await userEvent.click(screen.getByRole('button', { name: 'Show all 5' }))
    expect(within(list).getAllByRole('listitem')).toHaveLength(5)

    const input = screen.getByLabelText('Check a file you kept')
    await userEvent.upload(input, new File([TEXT], 'kept.json', { type: 'application/json' }))
    expect(await screen.findByText(/^It matches: Daily accumulators, Sat 5 Dec, recorded/)).toBeInTheDocument()
    expect(fetchFn).toHaveBeenLastCalledWith(`/api/posted?fingerprint=${HASH}`, expect.not.objectContaining({ body: expect.anything() }))
    await userEvent.upload(input, new File([TEXT.replace('B', 'C')], 'kept.json', { type: 'application/json' }))
    expect(await screen.findByText(/^No fingerprint of ours matches this file/)).toBeInTheDocument()
    fetchFn.mockImplementation(async () => answer({}, 500))
    await userEvent.upload(input, new File([TEXT], 'kept.json', { type: 'application/json' }))
    expect(await screen.findByText(/^The check could not be made/)).toBeInTheDocument()
  })

  it('says when there are none, and can try again', async () => {
    const fetchFn = vi.fn(async () => answer({}, 503))
    vi.stubGlobal('fetch', fetchFn)
    render(<PostedRecord />)
    expect(await screen.findByText('The fingerprints could not be loaded')).toBeInTheDocument()
    fetchFn.mockImplementation(async () => answer({ entries: [] }))
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText(/^None yet/)).toBeInTheDocument()
  })
})
