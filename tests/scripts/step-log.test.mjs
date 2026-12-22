// Iteration 74: the pipeline steps' structured lines (scripts/lib/step-log.mjs) and the
// logger's format default (shared/logger.mjs logFormat).
import { describe, it, expect, vi } from 'vitest'
import { stepLog } from '../../scripts/lib/step-log.mjs'
import { createLogger, logFormat } from '../../shared/logger.mjs'

describe('stepLog', () => {
  it('writes each call as a line with its step, the text without its tag, and the fields', () => {
    const log = vi.fn()
    const s = stepLog('settle', log)
    s.log('[settle] newly settled 3 matches, backfilled per-tip grades on 1', { settled: 3, backfilled: 1 })
    s.warn('[settle] 1 result-source error(s): x', { sourceErrors: 1 })
    s.error('fatal without a tag')
    expect(log.mock.calls).toEqual([
      ['info', 'newly settled 3 matches, backfilled per-tip grades on 1', { step: 'settle', settled: 3, backfilled: 1 }],
      ['warn', '1 result-source error(s): x', { step: 'settle', sourceErrors: 1 }],
      ['error', 'fatal without a tag', { step: 'settle' }],
    ])
  })

  it("keeps another step's tag as its step", () => {
    const log = vi.fn()
    stepLog('fetch', log).warn('[model] live monitor unavailable (x); the model is off this run')
    expect(log).toHaveBeenCalledWith('warn', 'live monitor unavailable (x); the model is off this run', { step: 'model' })
  })

  it('makes one JSON line a search can filter by step and value', () => {
    /** @type {string[]} */
    const lines = []
    const logger = createLogger({ write: (_l, line) => { lines.push(line) }, now: () => new Date('2026-12-22T10:00:00Z') })
    stepLog('fetch', logger).log('[fetch] 2 sports, 14 matches, 40 tips', { date: '2026-12-22', matches: 14 })
    expect(JSON.parse(lines[0])).toEqual({ level: 'info', msg: '2 sports, 14 matches, 40 tips', time: '2026-12-22T10:00:00.000Z', step: 'fetch', date: '2026-12-22', matches: 14 })
  })

  it('works as a bare function (passed as a `log` callback)', () => {
    const log = vi.fn()
    const { log: info } = stepLog('fetch', log)
    info('[acca-ai] summarised 3 tickets')
    expect(log).toHaveBeenCalledWith('info', 'summarised 3 tickets', { step: 'acca-ai' })
  })
})

describe('logFormat', () => {
  it('follows LOG_FORMAT when set, else pretty on a terminal and JSON elsewhere', () => {
    expect(logFormat({}, false)).toBe('json')
    expect(logFormat({}, true)).toBe('pretty')
    expect(logFormat({ LOG_FORMAT: 'json' }, true)).toBe('json')
    expect(logFormat({ LOG_FORMAT: 'pretty' }, false)).toBe('pretty')
    expect(logFormat({ LOG_FORMAT: 'yaml' }, false)).toBe('json')
    expect(logFormat({ LOG_FORMAT: ' json ' }, true)).toBe('json') // trimmed, as server/config.mjs checks it
    expect(logFormat({ LOG_FORMAT: '' }, true)).toBe('pretty')
  })
})
