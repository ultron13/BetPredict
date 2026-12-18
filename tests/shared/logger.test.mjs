// The structured logger (shared/logger.mjs): JSON lines, levels, redaction, error flattening.
import { describe, it, expect, vi } from 'vitest'
import { createLogger, sanitize, isSecretKey, REDACTED, logger } from '../../shared/logger.mjs'

const capture = (opts = {}) => {
  const lines = []
  const log = createLogger({ now: () => new Date('2026-12-18T10:00:00Z'), write: (level, line) => lines.push([level, line]), ...opts })
  return { log, lines, parsed: () => lines.map(([, l]) => JSON.parse(l)) }
}

describe('createLogger', () => {
  it('writes one JSON object per line with level, msg, time and the fields', () => {
    const { log, lines, parsed } = capture()
    log('info', 'request', { requestId: 'r-1', status: 200 })
    expect(lines[0][0]).toBe('info')
    expect(parsed()[0]).toEqual({ level: 'info', msg: 'request', time: '2026-12-18T10:00:00.000Z', requestId: 'r-1', status: 200 })
  })

  it('drops lines under the configured level and treats an unknown level as info', () => {
    const { log, parsed } = capture({ level: 'warn' })
    log('debug', 'a'); log('info', 'b'); log('warn', 'c'); log('error', 'd'); log('verbose', 'e')
    expect(parsed().map((l) => l.msg)).toEqual(['c', 'd'])
    expect(capture({ level: 'nonsense' }).log.level).toBe('debug')
    expect(capture({ level: 'ERROR' }).log.level).toBe('error')
  })

  it('never lets a field forge the envelope', () => {
    const { log, parsed } = capture()
    log('warn', 'real', { level: 'debug', msg: 'fake', time: 'then' })
    expect(parsed()[0]).toMatchObject({ level: 'warn', msg: 'real', time: '2026-12-18T10:00:00.000Z' })
  })

  it('redacts secret-looking fields at any depth', () => {
    const { log, lines } = capture()
    log('info', 'x', { password: 'hunter22', nested: { headers: { authorization: 'Bearer abc', cookie: 's=1' }, apiKey: 'k' }, tokens: 1234, keys: ['a'] })
    const line = lines[0][1]
    for (const secret of ['hunter22', 'Bearer abc', 's=1', '"k"']) expect(line).not.toContain(secret)
    expect(JSON.parse(line)).toMatchObject({ password: REDACTED, nested: { headers: { authorization: REDACTED, cookie: REDACTED }, apiKey: REDACTED }, tokens: 1234, keys: ['a'] })
  })

  it('child loggers carry their bindings', () => {
    const { log, parsed } = capture()
    log.child({ source: 'statarea' })('warn', 'source_failed', { error: 'HTTP 503' })
    expect(parsed()[0]).toMatchObject({ source: 'statarea', error: 'HTTP 503' })
  })

  it('pretty format is one readable line', () => {
    const { log, lines } = capture({ format: 'pretty' })
    log('error', 'redis_error', { error: 'connect ECONNREFUSED', port: 6379 })
    expect(lines[0]).toEqual(['error', 'ERROR redis_error error="connect ECONNREFUSED" port=6379'])
  })

  it('the default sink sends errors to stderr and the rest to stdout', () => {
    const out = vi.spyOn(console, 'log').mockImplementation(() => {})
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const log = createLogger()
      log('info', 'hello'); log('warn', 'careful'); log('error', 'boom')
      expect(out).toHaveBeenCalledTimes(2)
      expect(JSON.parse(err.mock.calls[0][0])).toMatchObject({ level: 'error', msg: 'boom' })
    } finally {
      out.mockRestore(); err.mockRestore()
    }
  })

  it('the process logger exists and is callable', () => {
    expect(typeof logger).toBe('function')
    expect(typeof logger.child).toBe('function')
  })
})

describe('sanitize', () => {
  it('flattens errors (stack only when asked), cuts cycles, depth and bigints', () => {
    const e = Object.assign(new Error('nope'), { code: 'ECONNRESET' })
    expect(sanitize({ e })).toEqual({ e: { name: 'Error', message: 'nope', code: 'ECONNRESET' } })
    expect(sanitize(e, { stack: true })).toHaveProperty('stack')
    const a = { b: {} }; a.b.a = a
    expect(sanitize(a)).toEqual({ b: { a: '[circular]' } })
    expect(JSON.stringify(sanitize({ a: { b: { c: { d: { e: { f: { g: 1 } } } } } } }))).toContain('[truncated]')
    expect(sanitize({ n: 10n })).toEqual({ n: '10' })
  })

  it('matches secret names at the end, not counters or lists', () => {
    for (const k of ['password', 'newPassword', 'csrfToken', 'access_token', 'Authorization', 'cookie', 'set-cookies', 'apiKey', 'api_key', 'MFA_KEY', 'sessionId', 'clientSecret', 'credentials']) expect(isSecretKey(k)).toBe(true)
    for (const k of ['tokens', 'promptTokens', 'keys', 'userId', 'requestId', 'status']) expect(isSecretKey(k)).toBe(false)
  })
})
