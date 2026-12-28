// Notices sent to a phone or computer while BetPredict is closed (iteration 151): the two in-app ones
// (shared/notices.mjs), to devices whose account turned them on (server/push.mjs). Called by the
// `notices` schedule through POST /api/cron/notices, twice an hour.
//
// Rules, on top of "facts only" (betpredict-data-rules):
//   - nothing to an account on a break, a blocked one, or a device that has signed out;
//   - nothing at night by the device's own clock, nor kept for a phone that is off until then;
//   - nothing while a tracked bet of today or yesterday is lost: a notice must not follow a loss
//     with something to bet on;
//   - each notice once: it is claimed before it is sent, so a repeated or overlapping run is silent.
import webpush from 'web-push'
import { addDays, localDate, slateZone } from '../shared/dates.mjs'
import { activeExclusion } from '../shared/self-exclusion.mjs'
import { NAMED, postedCount, startingSoon } from '../shared/notices.mjs'
import { gradeWithStored, settleTracked } from '../shared/slip.mjs'
import { MAX_SAVED_PER_USER } from '../scripts/lib/db.mjs'
import { logger } from '../shared/logger.mjs'

/**
 * @typedef {import('../scripts/lib/db.mjs').Db} Db
 * @typedef {import('../scripts/lib/db.mjs').PushDevice} PushDevice
 * @typedef {import('../shared/notices.mjs').Slate} Slate
 * @typedef {{ title: string, body: string, url: string, tag: string }} Message what the offline worker shows (scripts/lib/service-worker.mjs)
 * @typedef {'sent' | 'gone' | 'failed'} Outcome `gone`: the browser has dropped the subscription
 * @typedef {(device: PushDevice, message: Message, ttlSec: number) => Promise<Outcome>} Send
 */

/** Night, by the device's clock: from 23:00 to 08:00. */
export const NIGHT = { from: 23, to: 8 }
/** A run stops starting accounts after this long, well inside the function's 300 s; the next run goes on. */
export const RUN_MS = 120_000
const AT_ONCE = 10
const SEND_TIMEOUT_MS = 10_000
const CLAIM_SEC = 2 * 24 * 60 * 60

/** The push services of the browsers there are. The address comes from the visitor: nothing else is ever called. */
const HOSTS = [/^fcm\.googleapis\.com$/, /^(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^(?:[a-z0-9-]+\.)*push\.apple\.com$/, /^(?:[a-z0-9-]+\.)*notify\.windows\.com$/]
/** @param {unknown} endpoint @returns {endpoint is string} */
export function isPushAddress(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > 1000) return false
  try {
    const u = new URL(endpoint)
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && HOSTS.some((h) => h.test(u.hostname))
  } catch { return false }
}

/**
 * Sends one notice, encrypted for its device, so the push service in between cannot read it.
 * @param {{ keys: { publicKey: string, privateKey: string }, contact: string, fetchImpl?: typeof fetch, log?: import('../shared/logger.mjs').LogFn }} opts
 *   `contact`: who a push service can reach about these notices, a mailto: or https: address
 * @returns {Send}
 */
export const pushSender = ({ keys, contact, fetchImpl = fetch, log = logger }) => async (device, message, ttlSec) => {
  const host = new URL(device.endpoint).hostname
  try {
    if (!isPushAddress(device.endpoint)) return 'gone'
    const { endpoint, headers, body } = webpush.generateRequestDetails({ endpoint: device.endpoint, keys: device.keys }, JSON.stringify(message),
      { vapidDetails: { subject: contact, ...keys }, TTL: ttlSec, urgency: 'normal', contentEncoding: 'aes128gcm' })
    const { 'Content-Length': _length, TTL, ...rest } = /** @type {Record<string, string>} */ (headers)
    const res = await fetchImpl(endpoint, { method: 'POST', headers: { ...rest, TTL: String(TTL) }, body: new Uint8Array(/** @type {Buffer} */ (body)), redirect: 'error', signal: AbortSignal.timeout(SEND_TIMEOUT_MS) })
    if (res.ok) return 'sent'
    // 404 and 410: unsubscribed. 403: made for another key than ours. None will ever work again.
    if ([403, 404, 410].includes(res.status)) return 'gone'
    log('warn', 'push_refused', { host, status: res.status })
  } catch (e) {
    // Never the address: it is all anyone needs to reach the device.
    log('warn', 'push_failed', { host, error: /** @type {Error} */ (e).name })
  }
  return 'failed'
}

/** @param {string | null | undefined} timeZone @param {Date} now */
function isNight(timeZone, now) {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: timeZone ?? slateZone() }).format(now))
  return hour >= NIGHT.from || hour < NIGHT.to
}

/** Seconds from `now` until `hour` o'clock on a clock of `timeZone` that has not passed it today. @param {string | null | undefined} timeZone @param {number} hour @param {Date} now */
function secondsUntil(timeZone, hour, now) {
  const [h = 0, m = 0, s = 0] = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZone: timeZone ?? slateZone() }).format(now).split(':').map(Number)
  return hour * 3600 - (h * 3600 + m * 60 + s)
}

/**
 * Has a tracked bet with a selection today or yesterday been lost?
 * @param {Db} db @param {string} userId @param {Map<string, Slate>} recent today's and yesterday's slates
 */
async function lostLately(db, userId, recent) {
  const placed = (await db.listAccumulators(userId, MAX_SAVED_PER_USER)).filter((a) => a.placedAt && a.legs.some((/** @type {{ date?: string }} */ l) => recent.has(l.date ?? '')))
  return placed.some((a) => settleTracked(a, gradeWithStored(a, recent).grades).status === 'lost')
}

/** @param {import('../shared/notices.mjs').SoonMatch[]} soon @param {string} today @param {string} timeZone @returns {Message} */
export function matchesMessage(soon, today, timeZone) {
  const time = (/** @type {string} */ at) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).format(new Date(at))
  const first = /** @type {import('../shared/notices.mjs').SoonMatch} */ (soon[0])
  const url = `/predictions?teams=followed${first.date === today ? '' : `&date=${first.date}`}`
  if (soon.length === 1) return { title: `${first.home} v ${first.away}`, body: `A match you follow starts at ${time(first.at)}.`, url, tag: 'matches' }
  const more = soon.length - NAMED
  return {
    title: `${soon.length} matches you follow start soon`,
    body: `${soon.slice(0, NAMED).map((m) => `${m.home} v ${m.away} at ${time(m.at)}`).join('; ')}${more > 0 ? `; and ${more} more` : ''}.`,
    url, tag: 'matches',
  }
}
/** @param {number} count @returns {Message} */
export const ticketsMessage = (count) => ({ title: 'Today\'s accumulators are posted', body: `${count} ticket${count === 1 ? '' : 's'}. For information only, 18+.`, url: '/accumulators', tag: 'tickets' })

/**
 * One run. Returns counts only: nothing about who was told what.
 * @param {{ getDb: () => Promise<Db>, store: { getSlate: (date: string) => Promise<unknown> }, contact: string,
 *   send?: Send | null, now?: () => Date, runMs?: number, log?: import('../shared/logger.mjs').LogFn }} opts
 */
export async function runPushNotices({ getDb, store, contact, send = null, now = () => new Date(), runMs = RUN_MS, log = logger }) {
  const out = { devices: 0, sent: 0, failed: 0, removed: 0, held: 0, left: 0 }
  const db = await getDb()
  const devices = await db.allPushDevices()
  out.devices = devices.length
  if (!devices.length) return out
  const deliver = send ?? pushSender({ keys: await db.pushKeys(), contact, log })
  const at = now()
  const today = String(localDate(at, slateZone()))
  const [yesterdays, todays, tomorrows] = /** @type {(Slate | null)[]} */ (await Promise.all([addDays(today, -1), today, addDays(today, 1)].map((d) => store.getSlate(d))))
  const recent = new Map(/** @type {Array<[string, Slate]>} */ ([yesterdays, todays].flatMap((s) => (s ? [[s.slateDate, s]] : []))))
  const count = postedCount(todays)

  /** @param {PushDevice} d @param {string[]} claims @param {Message} message @param {number} ttlSec */
  const tell = async (d, claims, message, ttlSec) => {
    const outcome = await deliver(d, message, ttlSec)
    if (outcome === 'sent') out.sent++
    else if (outcome === 'gone') {
      await db.deletePushDevice(d.userId, d.id)
      out.removed++
    } else {
      // Tried again at the next run, if there is still something to say.
      for (const c of claims) await db.releasePushNotice(d.id, c)
      out.failed++
    }
    return outcome
  }

  /** @param {string} userId @param {PushDevice[]} own */
  const account = async (userId, own) => {
    const user = await db.getUser(userId)
    if (!user || user.disabled) {
      for (const d of own) await db.deletePushDevice(userId, d.id)
      out.removed += own.length
      return
    }
    if (activeExclusion(user, at.getTime())) { out.held += own.length; return }
    const due = own.filter((d) => !isNight(d.timeZone, at)).map((d) => ({
      d, soon: d.matches ? startingSoon([todays, tomorrows], d.follow, d.matchesSeen ?? {}, at.getTime()) : [],
      tickets: d.tickets && count > 0 && (d.ticketsSeen ?? '') < today,
    })).filter((x) => x.soon.length || x.tickets)
    if (!due.length) return
    if (await lostLately(db, userId, recent)) { out.held += due.length; return }
    for (const { d, soon, tickets } of due) {
      // How long a phone that is off may still be sent it: never into its night (iteration 174, G8).
      const evening = secondsUntil(d.timeZone, NIGHT.from, at)
      /** @type {{ m: typeof soon[number], claim: string }[]} */
      const fresh = []
      for (const m of soon) {
        const claim = `match|${m.key}|${m.at}`
        if (await db.claimPushNotice(d.id, claim, CLAIM_SEC)) fresh.push({ m, claim })
      }
      if (fresh.length) {
        // Kept for an unreachable phone only until the first of them starts: after that it would be wrong.
        const first = Math.min(...fresh.map((f) => Date.parse(f.m.at)))
        const outcome = await tell(d, fresh.map((f) => f.claim), matchesMessage(fresh.map((f) => f.m), today, d.timeZone ?? slateZone()), Math.min(evening, Math.max(60, Math.round((first - at.getTime()) / 1000))))
        if (outcome === 'gone') continue
      }
      // Nor past the end of the slate's day, when they are no longer today's.
      const claim = `tickets|${today}`
      if (tickets && await db.claimPushNotice(d.id, claim, CLAIM_SEC)) await tell(d, [claim], ticketsMessage(count), Math.min(6 * 60 * 60, evening, secondsUntil(slateZone(), 24, at)))
    }
  }

  /** @type {Map<string, PushDevice[]>} */
  const byUser = new Map()
  for (const d of devices) byUser.set(d.userId, [...(byUser.get(d.userId) ?? []), d])
  const accounts = [...byUser]
  const until = Date.now() + runMs
  for (let i = 0; i < accounts.length; i += AT_ONCE) {
    if (Date.now() >= until) { out.left = accounts.length - i; break }
    await Promise.all(accounts.slice(i, i + AT_ONCE).map(([id, own]) => account(id, own).catch((/** @type {Error} */ e) => {
      out.failed++
      log('error', 'push_account_failed', { userId: id, error: e.message })
    })))
  }
  log('info', 'push_notices_run', out)
  return out
}
