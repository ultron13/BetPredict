// The sample data behind `npm run demo` (iteration 186).
import { describe, it, expect } from 'vitest'
import { seedDemo, refusal, claim, DEMO_URL, MARKER, GAME_MS } from '../../scripts/demo.mjs'
import { demoSlate, demoScore, demoTeams, pairings, DEMO_LEAGUES } from '../../scripts/lib/demo-data.mjs'
import { storedSlateProblems } from '../../scripts/lib/stored-slate.mjs'
import { computeStats } from '../../scripts/lib/stats.mjs'
import { addDays } from '../../shared/dates.mjs'
import { clone, partial } from './../fixtures.mjs'

const NOW = new Date('2026-12-31T10:00:00Z')

/** A store in memory that keeps copies, as Redis does. */
function memoryStore() {
  const slates = new Map()
  const posted = []
  const listed = new Set()
  return {
    slates,
    posted,
    listPosted: async () => [...posted],
    appendPosted: async (entry) => { posted.push(entry); return true },
    getClient: async () => partial({}),
    getSlate: async (date) => (slates.has(date) ? clone(slates.get(date)) : null),
    saveSlate: async (date, slate, { index = true } = {}) => {
      expect(storedSlateProblems(slate, date)).toEqual([])
      slates.set(date, clone(slate))
      if (index) listed.add(date)
    },
    listDates: async () => [...listed].sort().reverse(),
  }
}
const matchesOf = (slate) => slate.sports.flatMap((s) => s.matches)

describe('sample days', () => {
  it('names every team once, however names are normalised', () => {
    expect(new Set(demoTeams()).size).toBe(40)
  })

  it('pairs every team once a day and brings no pairing back within eight days', () => {
    const teams = DEMO_LEAGUES['Sample League North']
    const seen = new Set()
    for (let i = 0; i < 9; i++) {
      const day = pairings(teams, addDays('2026-12-31', i))
      expect(new Set(day.flat()).size).toBe(10)
      for (const p of day) seen.add([...p].sort().join('|'))
    }
    expect(seen.size).toBe(45)
  })

  it('gives a date the same games, picks and scores every time', () => {
    const opts = { now: NOW, tz: 'Africa/Johannesburg' }
    expect(demoSlate('2027-01-01', opts)).toEqual(demoSlate('2027-01-01', opts))
    expect(demoScore('2027-01-01', 'football', 'Alderwick', 'Dunmarsh')).toEqual(demoScore('2027-01-01', 'football', 'Alderwick', 'Dunmarsh'))
  })

  it('starts every game of today later than now, late in the evening too', () => {
    const late = new Date('2026-12-31T19:00:00Z') // 21:00 in Johannesburg
    const games = matchesOf(demoSlate('2026-12-31', { now: late, tz: 'Africa/Johannesburg' }))
    expect(games).toHaveLength(20)
    for (const m of games) {
      expect(Date.parse(m.kickoffUtc)).toBeGreaterThan(late.getTime())
      expect(Date.parse(m.kickoffUtc)).toBeLessThan(Date.parse('2026-12-31T22:00:00Z'))
    }
  })
})

describe('seedDemo', () => {
  it('fills the past, today and the two days ahead, grades what is over and has accumulators, combos and mixed ones', async () => {
    const store = memoryStore()
    const { added, settled } = await seedDemo(store, { now: NOW, pastDays: 3 })
    expect(added).toBe(6)
    expect(settled).toBe(60)
    expect(await store.listDates()).toEqual(['2026-12-31', '2026-12-30', '2026-12-29', '2026-12-28'])
    const today = store.slates.get('2026-12-31')
    expect(matchesOf(today).some((m) => m.result)).toBe(false)
    expect(today.accumulators.filter((a) => a.status === 'built').length).toBeGreaterThan(10)
    expect(today.combos.tickets.length).toBeGreaterThan(3)
    expect(today.mixed.batches).toHaveLength(1)
    // What was posted is recorded, oldest day first and not for the days ahead (iteration 195).
    expect([...new Set(store.posted.map((e) => e.date))]).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'])
    expect(store.posted.filter((e) => e.date === '2026-12-31').map((e) => e.kind)).toEqual(['daily', 'combos', 'mixed'])
    const stats = computeStats(await Promise.all((await store.listDates()).map((d) => store.getSlate(d))), NOW)
    expect(JSON.stringify(stats)).toContain('"won"')
  })

  it('a later run changes nothing posted, grades the games that ended, and adds the next day', async () => {
    const store = memoryStore()
    await seedDemo(store, { now: NOW, pastDays: 1 })
    const before = clone(store.slates.get('2026-12-31'))
    expect(await seedDemo(store, { now: NOW, pastDays: 1 })).toEqual({ added: 0, settled: 0 })

    // An hour on, the day counts as fetched again, as real ones are.
    await seedDemo(store, { now: new Date('2026-12-31T11:00:00Z'), pastDays: 1 })
    expect(store.slates.get('2026-12-31').generatedAt).toBe('2026-12-31T11:00:00.000Z')
    // Half an hour into the next day in Johannesburg: every game is over.
    const over = new Date('2026-12-31T22:30:00Z')
    expect(Math.max(...matchesOf(before).map((m) => Date.parse(m.kickoffUtc))) + GAME_MS).toBeLessThan(over.getTime())
    const tomorrowGames = matchesOf(store.slates.get('2027-01-01')).map((m) => m.id)
    const r = await seedDemo(store, { now: over, pastDays: 1 })
    expect(r.settled).toBe(20)
    const after = store.slates.get('2026-12-31')
    expect(matchesOf(after).every((m) => m.result)).toBe(true)
    expect(after.accumulators).toEqual(before.accumulators)
    expect(after.combos.tickets.map((t) => t.id)).toEqual(before.combos.tickets.map((t) => t.id))
    // The day saved ahead became today: same games, now listed with combos.
    expect((await store.listDates())[0]).toBe('2027-01-01')
    expect(matchesOf(store.slates.get('2027-01-01')).map((m) => m.id)).toEqual(tomorrowGames)
    expect(store.slates.get('2027-01-01').combos.tickets.length).toBeGreaterThan(0)
  })
})

describe('where sample data may go', () => {
  it('takes only a numbered database on this machine', () => {
    expect(refusal(DEMO_URL)).toBeNull()
    expect(refusal('redis://localhost:6380/2')).toBeNull()
    expect(refusal('redis://127.0.0.1:6379')).toMatch(/of its own/)
    expect(refusal('redis://127.0.0.1:6379/0')).toMatch(/of its own/)
    expect(refusal('rediss://user:secret@db.example.com:6379/9')).toBe('sample data goes only to a Redis on this machine, not to db.example.com')
    expect(refusal('nonsense')).toMatch(/not a Redis address/)
  })

  const client = (/** @type {Record<string, string>} */ data) => ({
    data,
    get: async (key) => data[key] ?? null,
    dbSize: async () => Object.keys(data).length,
    set: async (key, value) => { data[key] = value },
    flushDb: async () => { for (const k of Object.keys(data)) delete data[k] },
  })

  it('never writes to or empties a database it did not make', async () => {
    const other = client({ 'slate:2026-12-31': 'real' })
    await expect(claim(other, { fresh: true })).rejects.toThrow(/already holds other data/)
    expect(other.data).toEqual({ 'slate:2026-12-31': 'real' })
  })

  it('keeps its own data unless asked to start over', async () => {
    const own = client({})
    await claim(own)
    own.data['slate:2026-12-31'] = 'sample'
    await claim(own)
    expect(Object.keys(own.data)).toEqual([MARKER, 'slate:2026-12-31'])
    await claim(own, { fresh: true })
    expect(Object.keys(own.data)).toEqual([MARKER])
  })
})
