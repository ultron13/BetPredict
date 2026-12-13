// Live 2026-12-13: OpenRouter refused every request with "free-models-per-day" until midnight
// UTC, and the assistant told users it was "busy, try again in a minute".
import { describe, it, expect } from 'vitest'
import { chat, chatStream, errorCode } from '../../scripts/lib/openrouter.mjs'
import { errorText, quotaResetText } from '../../src/lib/assistant.js'

const daily = { message: 'Rate limit exceeded: free-models-per-day. Add 10 credits…', code: 429, metadata: { limit_source: 'openrouter_free_tier_daily' } }
const reply = (status, body) => async () => new Response(JSON.stringify(body), { status })

describe('the free daily allowance is told apart from a short rate limit', () => {
  it('codes errors', () => {
    expect(errorCode(429, daily)).toBe('quota')
    expect(errorCode(429, { message: 'Rate limit exceeded: free-models-per-day' })).toBe('quota')
    expect(errorCode(429, { message: 'Rate limit exceeded: free-models-per-min' })).toBe('rate_limited')
    expect(errorCode(429, null)).toBe('rate_limited')
    expect(errorCode(502, daily)).toBe('upstream')
  })
  it('throws quota from both clients', async () => {
    await expect(chat({ apiKey: 'k', messages: [], fetchImpl: reply(429, { error: daily }) })).rejects.toMatchObject({ code: 'quota' })
    await expect(chat({ apiKey: 'k', messages: [], fetchImpl: reply(200, { error: daily }) })).rejects.toMatchObject({ code: 'quota' })
    await expect(chatStream({ apiKey: 'k', messages: [], onText: () => {}, fetchImpl: reply(429, { error: daily }) })).rejects.toMatchObject({ code: 'quota' })
    await expect(chatStream({ apiKey: 'k', messages: [], onText: () => {}, fetchImpl: async () => new Response('nope', { status: 429 }) })).rejects.toMatchObject({ code: 'rate_limited' })
  })
  it('tells the user when the assistant is back, in their own clock', () => {
    const now = new Date('2026-12-13T13:10:00Z')
    expect(quotaResetText(now, 'Africa/Johannesburg')).toBe('02:00')
    expect(errorText('assistant_quota', now, 'Africa/Johannesburg')).toBe("The assistant has used today's free allowance of questions. It is available again from 02:00 (midnight UTC).")
    expect(errorText('assistant_busy')).toMatch(/busy/)
  })
})
