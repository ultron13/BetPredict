// Notices on this device while BetPredict is closed (iteration 151): the browser's permission, its
// subscription, and telling the server what this account asked for. The offline worker shows them
// (scripts/lib/service-worker.mjs); server/push-notices.mjs decides what is sent.
import { apiCall } from './http.js'
import { setPush } from '../hooks/useNotices.js'

/** @typedef {{ matches: boolean, tickets: boolean, ticketsSeen: string, matchesSeen: Record<string, string>, follow: import('../../shared/following.mjs').Followed[] }} Wanted */

export const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
/** The visitor has told the browser never to show ours; only the browser's settings can undo it. */
export const pushBlocked = () => Notification.permission === 'denied'

/** The worker, also on a first visit, when it is not there yet (src/lib/install.js starts it late). */
async function worker() {
  if (!(await navigator.serviceWorker.getRegistration())) await navigator.serviceWorker.register('/sw.js')
  return navigator.serviceWorker.ready
}

const bytes = (/** @type {string} */ key) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const same = (/** @type {ArrayBuffer | null | undefined} */ a, /** @type {Uint8Array} */ b) => !a || (a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]))

/** This browser's subscription, made anew when it was made for another key than the site's. */
async function subscription() {
  const { key } = /** @type {{ key: string }} */ (await apiCall('GET', '/api/push/key'))
  const { pushManager } = await worker()
  const applicationServerKey = bytes(key)
  const had = await pushManager.getSubscription()
  if (had && same(had.options?.applicationServerKey, applicationServerKey)) return had
  await had?.unsubscribe()
  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
}

/** @param {Wanted} wanted */
const send = async (wanted) => apiCall('PUT', '/api/push/device', { subscription: (await subscription()).toJSON(), ...wanted, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })

/** Asks the browser and turns them on for this account; false when the visitor said no. @param {string} userId @param {Wanted} wanted */
export async function pushOn(userId, wanted) {
  // First, and before anything waits: a browser asks only straight after a press.
  if ((await Notification.requestPermission()) !== 'granted') return false
  await send(wanted)
  setPush(userId)
  return true
}

export async function pushOff() {
  setPush('')
  const had = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()
  if (!had) return
  // Whichever fails, the other is enough to stop them.
  await Promise.allSettled([apiCall('DELETE', '/api/push/device', { endpoint: had.endpoint }), had.unsubscribe()])
}

/** Keeps the server up to date with what is wanted, and with the current sign-in. @param {Wanted} wanted */
export async function pushSync(wanted) {
  if (!canPush() || Notification.permission !== 'granted') return pushOff()
  await send(wanted)
}
