// Iteration 73: reading an error body (shared/problem.mjs). The standard members first, the
// legacy ones as the fallback.
import { describe, it, expect } from 'vitest'
import { readProblem, problemType, PROBLEM_URN } from '../../shared/problem.mjs'

describe('readProblem', () => {
  it('takes the code from `type` and the message from `detail`', () => {
    expect(readProblem({ type: `${PROBLEM_URN}email_taken`, title: 'Conflict', status: 409, detail: 'That email is already registered.', requestId: 'r1' }))
      .toEqual({ code: 'email_taken', message: 'That email is already registered.', type: 'urn:betpredict:problem:email_taken', requestId: 'r1' })
  })

  it('prefers the standard members when both are present', () => {
    expect(readProblem({ type: `${PROBLEM_URN}new_code`, detail: 'The new text.', error: 'old_code', message: 'The old text.' }))
      .toMatchObject({ code: 'new_code', message: 'The new text.' })
  })

  it('falls back to the legacy `error` and `message`', () => {
    expect(readProblem({ error: 'rate_limited', message: 'Too many attempts.' })).toEqual({ code: 'rate_limited', message: 'Too many attempts.', type: null, requestId: null })
    // A `type` that is not this API's (another service, or `about:blank`) names no code.
    expect(readProblem({ type: 'about:blank', error: 'csrf' })).toMatchObject({ code: 'csrf', type: 'about:blank' })
    expect(readProblem({ type: 'https://example.com/probs/out-of-credit', title: 'Out of credit' })).toMatchObject({ code: null, message: null })
  })

  it('ignores empty and non-text members', () => {
    expect(readProblem({ type: PROBLEM_URN, detail: '  ', message: 'Fallback.', error: 42 })).toMatchObject({ code: null, message: 'Fallback.' })
    expect(readProblem({ detail: 7, requestId: ['x'] })).toEqual({ code: null, message: null, type: null, requestId: null })
  })

  it('reads nothing from a body that is not an object', () => {
    for (const body of [null, undefined, 'error', 3, ['x']]) expect(readProblem(body)).toEqual({ code: null, message: null, type: null, requestId: null })
  })

  it('round-trips with problemType', () => {
    expect(readProblem({ type: problemType('not_found') }).code).toBe('not_found')
    expect(problemType('Not A Code')).toBe('about:blank')
  })
})
