/// <reference types="vite/client" />
// Installing BetPredict as an app (iteration 148): the browser's offer, kept until the visitor
// asks for it, and the offline worker (scripts/lib/service-worker.mjs).

/** @typedef {Event & { prompt: () => Promise<unknown> }} InstallEvent */

/** @type {InstallEvent | null} */
let offer = null
/** @type {Set<() => void>} */
const listeners = new Set()
const set = (/** @type {InstallEvent | null} */ e) => { offer = e; for (const fn of listeners) fn() }

export const installOffer = () => offer
export const onInstallOffer = (/** @type {() => void} */ fn) => { listeners.add(fn); return () => { listeners.delete(fn) } }

/** Asks the browser to install; it accepts one use of its offer. */
export async function install() {
  const e = offer
  set(null)
  await e?.prompt()
}

/** After the page's own downloads, so a first visit is no slower. */
export const WORKER_DELAY_MS = 5000

/** Keeps the browser's offer instead of letting it show its own banner, and starts the offline worker. */
export function watchInstall({ worker = import.meta.env.PROD } = {}) {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); set(/** @type {InstallEvent} */ (e)) })
  window.addEventListener('appinstalled', () => set(null))
  if (!worker || !navigator.serviceWorker) return
  // Without it (private windows, a full disk) the site works as before.
  const start = () => setTimeout(() => { navigator.serviceWorker.register('/sw.js').catch(() => {}) }, WORKER_DELAY_MS)
  if (document.readyState === 'complete') start()
  else window.addEventListener('load', start, { once: true })
}
