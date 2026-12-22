// Iteration 77: the account client reads the API's problem documents by their standard members
// (`type`, `detail`), which are all the API sends now; an older `{ error, message }` body (a
// proxy, a cached reply) still reads the same.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { register, login } from '../../src/lib/auth.js'

afterEach(() => { vi.unstubAllGlobals() })

/** @param {number} status @param {unknown} body */
const answer = (status, body) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json' } })))

describe('account errors', () => {
  it("takes the code from `type` and the server's text from `detail`, with the field", async () => {
    answer(409, { type: 'urn:betpredict:problem:email_taken', title: 'Conflict', status: 409, detail: 'That email cannot be used for a new account right now.', field: 'email', requestId: 'r-12345678' })
    await expect(register('a@b.co', 'long enough password')).rejects.toMatchObject({ code: 'email_taken', message: 'That email cannot be used for a new account right now.', field: 'email' })
  })

  it("uses the app's own text when the problem has no detail", async () => {
    answer(401, { type: 'urn:betpredict:problem:invalid_credentials', title: 'Unauthorized', status: 401 })
    const e = await login('a@b.co', 'x').catch((/** @type {unknown} */ err) => err)
    expect(e).toMatchObject({ code: 'invalid_credentials', field: null })
    expect(/** @type {Error} */ (e).message).not.toBe('')
    expect(/** @type {Error} */ (e).message).not.toMatch(/urn:/)
  })

  it('still reads an older body that has only `error` and `message`', async () => {
    answer(403, { error: 'account_disabled', message: 'This account is disabled.' })
    await expect(login('a@b.co', 'x')).rejects.toMatchObject({ code: 'account_disabled', message: 'This account is disabled.' })
  })

  it('a 429 with no body reads as rate_limited', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 429 })))
    await expect(login('a@b.co', 'x')).rejects.toMatchObject({ code: 'rate_limited' })
  })
})
