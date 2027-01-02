// M-34: pipeline service-level objectives (TEST.md M34-1..2).
import { describe, it, expect } from 'vitest'
import request from 'supertest'
import { pipelineSlo, SLO_TARGETS } from '../../server/slo.mjs'
import { createApp } from '../../server/app.mjs'
import { partial } from '../fixtures.mjs'

const NOW = Date.parse('2026-12-11T12:00:00Z')
const ago = (min) => new Date(NOW - min * 60_000).toISOString()
const model = (fitDate) => ({ divisions: { E0: { fitDate }, I2: { fitDate: '2026-11-01' } } })

describe('pipelineSlo thresholds (M34-1)', () => {
  it('grades each objective ok, warn or breach at its targets', () => {
    expect(SLO_TARGETS.slate).toEqual({ okMinutes: 90, warnMinutes: 240 })
    const at = (slateMin, settleMin, fit) => pipelineSlo({ slateGeneratedAt: ago(slateMin), slateMatches: 40, jobs: [{ type: 'cron:settle', status: 'ok', finishedAt: ago(settleMin) }], model: model(fit), now: NOW })
    const ok = at(30, 40, '2026-12-07')
    expect(ok.status).toBe('ok')
    expect(ok.objectives).toMatchObject({ slate: { status: 'ok', minutes: 30 }, settlement: { status: 'ok', minutes: 40 }, model: { status: 'ok', days: 4 } })
    expect(at(90, 40, '2026-12-07').objectives.slate.status).toBe('ok') // the target itself is met
    expect(at(91, 40, '2026-12-07').objectives.slate.status).toBe('warn')
    expect(at(241, 40, '2026-12-07').objectives.slate.status).toBe('breach')
    expect(at(30, 200, '2026-12-07')).toMatchObject({ status: 'warn', objectives: { settlement: { status: 'warn' } } })
    expect(at(30, 40, '2026-11-29').objectives.model).toMatchObject({ status: 'warn', days: 12 }) // the newest fit counts
    expect(at(30, 40, '2026-11-20')).toMatchObject({ status: 'breach', objectives: { model: { status: 'breach' } } })
  })

  it('live 2026-12-25: a fresh slate with no matches is a breach, a nearly empty one a warning', () => {
    const at = (slateMatches) => pipelineSlo({ slateGeneratedAt: ago(5), slateMatches, jobs: [{ type: 'cron:settle', status: 'ok', finishedAt: ago(5) }], now: NOW })
    expect(at(0)).toMatchObject({ status: 'breach', objectives: { slate: { status: 'ok' }, matches: { status: 'breach', count: 0 } } })
    expect(at(8)).toMatchObject({ status: 'warn', objectives: { matches: { status: 'warn', count: 8 } } })
    expect(at(10)).toMatchObject({ status: 'ok', objectives: { matches: { status: 'ok', count: 10 } } })
    expect(at(null).objectives.matches.status).toBe('unknown')
  })

  it('no model file is off, not a problem; what cannot be measured is unknown', () => {
    const r = pipelineSlo({ slateGeneratedAt: ago(10), jobs: [{ type: 'cron:settle', status: 'error', finishedAt: ago(5) }, { type: 'cron:fetch', status: 'ok', finishedAt: ago(5) }], model: null, now: NOW })
    expect(r.objectives.model.status).toBe('off')
    expect(r.objectives.settlement).toMatchObject({ status: 'unknown', note: expect.stringMatching(/no successful settle/) }) // a failed run does not count
    expect(r.status).toBe('unknown')
    expect(pipelineSlo({ now: NOW }).objectives).toMatchObject({ slate: { status: 'unknown' }, settlement: { status: 'unknown', note: expect.stringMatching(/unavailable/) } })
    expect(pipelineSlo({ slateGeneratedAt: ago(5), jobs: [{ type: 'cron:settle', status: 'ok', finishedAt: ago(5) }], model: { divisions: {} }, now: NOW }).objectives.model.status).toBe('unknown')
  })
})

describe('a server that updates itself has no cron:settle record (iteration 186)', () => {
  const settled = (jobs) => pipelineSlo({ slateGeneratedAt: ago(5), slateMatches: 40, jobs, now: NOW }).objectives.settlement
  it('reads the run\'s own record, one with a failed result source included, and takes the newest', () => {
    expect(settled([{ type: 'settle', status: 'ok', finishedAt: ago(20) }])).toMatchObject({ status: 'ok', minutes: 20 })
    expect(settled([{ type: 'settle', status: 'partial', finishedAt: ago(20) }])).toMatchObject({ status: 'ok', minutes: 20 })
    expect(settled([{ type: 'settle', status: 'error', finishedAt: ago(20) }]).status).toBe('unknown')
    expect(settled([{ type: 'cron:settle', status: 'ok', finishedAt: ago(300) }, { type: 'settle', status: 'ok', finishedAt: ago(30) }])).toMatchObject({ status: 'ok', minutes: 30 })
  })
})

describe('/api/health carries the objectives without changing its status code (M34-2)', () => {
  const slate = { slateDate: '2026-12-11', generatedAt: new Date(Date.now() - 600 * 60_000).toISOString(), sports: [] }
  const store = { ping: async () => true, listDates: async () => ['2026-12-11'], getSlate: async () => slate }
  const db = { listJobs: async () => [{ type: 'cron:settle', status: 'ok', finishedAt: new Date().toISOString() }] }

  it('a stale slate is a breach in the body; the response is still 200 while Redis is up', async () => {
    const app = createApp({ store, db: partial(db), distDir: '/nonexistent', log: () => {}, loadModel: async () => null })
    const res = await request(app).get('/api/health')
    expect(res.status).toBe(200)
    expect(res.body.status).toBe('ok')
    expect(res.body.slo).toMatchObject({ status: 'breach', objectives: { slate: { status: 'breach' }, matches: { status: 'breach', count: 0 }, settlement: { status: 'ok' }, model: { status: 'off' } } })
  })

  it('caches the objectives briefly, and reports null when they cannot be read', async () => {
    let reads = 0
    const counted = { ...store, getSlate: async () => { reads++; return slate } }
    const app = createApp({ store: counted, db: partial(db), distDir: '/nonexistent', log: () => {}, loadModel: async () => null })
    await request(app).get('/api/health')
    await request(app).get('/api/health')
    expect(reads).toBe(1)
    const broken = createApp({ store: { ...store, listDates: async () => { throw new Error('boom') } }, db: partial(db), distDir: '/nonexistent', log: () => {}, loadModel: async () => null })
    const res = await request(broken).get('/api/health')
    expect(res.status).toBe(200)
    expect(res.body.slo).toBeNull()
  })
})

describe('the backup objective (S10-1, S10-3)', () => {
  const settle = { type: 'cron:settle', status: 'ok', finishedAt: ago(10) }
  const at = (backupMin, extra = {}) => pipelineSlo({ slateGeneratedAt: ago(10), jobs: [settle, ...(backupMin == null ? [] : [{ type: 'cron:backup', status: 'ok', finishedAt: ago(backupMin) }])], backups: true, now: NOW, ...extra })

  it('grades the last successful backup: met within 26 h, look soon within 50 h, then missed', () => {
    expect(SLO_TARGETS.backup).toEqual({ okHours: 26, warnHours: 50 })
    expect(at(60).objectives.backup).toMatchObject({ status: 'ok', minutes: 60, target: 'a successful backup within 26 h' })
    expect(at(26 * 60).objectives.backup.status).toBe('ok')
    expect(at(26 * 60 + 1)).toMatchObject({ status: 'warn', objectives: { backup: { status: 'warn' } } })
    expect(at(50 * 60 + 1)).toMatchObject({ status: 'breach', objectives: { backup: { status: 'breach' } } })
  })

  it('is missed at once when the newest copy lacks most accounts, without saying how many (iteration 216)', () => {
    const jobs = [settle, { type: 'cron:backup', status: 'ok', finishedAt: ago(60), meta: { suspect: true } }]
    const r = at(null, { jobs })
    expect(r).toMatchObject({ status: 'breach', objectives: { backup: { status: 'breach', note: expect.stringMatching(/Accounts are missing/) } } })
    expect(JSON.stringify(r.objectives.backup)).not.toMatch(/\d/)
    expect(at(null, { jobs: [...jobs, { type: 'cron:backup', status: 'ok', finishedAt: ago(5), meta: {} }] }).objectives.backup.status).toBe('ok')
  })

  it('unknown with no successful backup on record; off where no backup is scheduled', () => {
    expect(at(null).objectives.backup).toMatchObject({ status: 'unknown', note: expect.stringMatching(/no successful backup/) })
    const failedOnly = at(null, { jobs: [settle, { type: 'cron:backup', status: 'error', finishedAt: ago(5) }] })
    // Was 'unknown', which alerts nobody, for as long as every backup failed (iteration 217).
    expect(failedOnly.objectives.backup).toMatchObject({ status: 'breach', note: expect.stringMatching(/tries failed/) })
    const container = pipelineSlo({ slateGeneratedAt: ago(10), slateMatches: 40, jobs: [settle], backups: false, now: NOW })
    expect(container.objectives.backup).toMatchObject({ status: 'off', note: expect.stringMatching(/no scheduled backup/) })
    expect(container.status).toBe('ok')
  })

  it('the newest successful run counts, whatever order the records come in', () => {
    const r = pipelineSlo({ slateGeneratedAt: ago(10), jobs: [{ type: 'cron:settle', status: 'ok', finishedAt: ago(300) }, settle], backups: false, now: NOW })
    expect(r.objectives.settlement).toMatchObject({ status: 'ok', minutes: 10 })
  })

  it('/api/health finds a backup far older than the recent job list, from the last-success record', async () => {
    const slate = { slateDate: '2026-12-11', generatedAt: new Date().toISOString(), sports: [] }
    const store = { ping: async () => true, listDates: async () => ['2026-12-11'], getSlate: async () => slate }
    const recent = Array.from({ length: 200 }, (_, i) => ({ type: 'cron:fetch', status: 'ok', finishedAt: new Date(Date.now() - i * 60_000).toISOString() }))
    const backupAt = new Date(Date.now() - 20 * 3_600_000).toISOString()
    const db = {
      listJobs: async (n) => recent.slice(0, n),
      lastSuccessfulJob: async (type) => (type === 'cron:backup' ? { type, status: 'ok', finishedAt: backupAt } : type === 'cron:settle' ? { type, status: 'ok', finishedAt: new Date().toISOString() } : null),
    }
    const app = createApp({ store, db: partial(db), distDir: '/nonexistent', log: () => {}, loadModel: async () => null, backupScheduled: true })
    const res = await request(app).get('/api/health')
    expect(res.body.slo.objectives.backup).toMatchObject({ status: 'ok', minutes: 1200 })
    expect(res.body.slo.objectives.settlement.status).toBe('ok')
    const off = createApp({ store, db: partial(db), distDir: '/nonexistent', log: () => {}, loadModel: async () => null, backupScheduled: false })
    expect((await request(off).get('/api/health')).body.slo.objectives.backup.status).toBe('off')
  })

  it('/api/health skips the recent job list when both last-success records exist (2026-12-17)', async () => {
    const slate = { slateDate: '2026-12-11', generatedAt: new Date().toISOString(), sports: [] }
    const store = { ping: async () => true, listDates: async () => ['2026-12-11'], getSlate: async () => slate }
    const at = new Date().toISOString()
    let listed = 0
    const db = { listJobs: async () => { listed++; return [] }, lastSuccessfulJob: async (type) => ({ type, status: 'ok', finishedAt: at }) }
    const app = createApp({ store, db: partial(db), distDir: '/nonexistent', log: () => {}, loadModel: async () => null, backupScheduled: true })
    const res = await request(app).get('/api/health')
    expect(res.body.slo.objectives.settlement.status).toBe('ok')
    expect(res.body.slo.objectives.backup.status).toBe('ok')
    expect(listed).toBe(0)
  })
})
