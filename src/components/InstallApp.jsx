// "Install the app" in the menu (iteration 148): where the browser offers it, and how to do it on
// an iPhone or iPad, whose browsers have no such offer. Nothing where it is already installed.
import { useSyncExternalStore } from 'react'
import { install, installOffer, onInstallOffer } from '../lib/install.js'

/** An iPhone or iPad (which can call itself a Mac), in a browser tab. */
export function appleTab(nav = window.navigator) {
  const apple = /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1)
  return apple && !(/** @type {Navigator & { standalone?: boolean }} */ (nav).standalone)
}

export default function InstallApp() {
  const offer = useSyncExternalStore(onInstallOffer, installOffer)
  if (offer) return <button type="button" className="btn sidebar-install" onClick={() => { install().catch(() => {}) }}>Install the app</button>
  if (!appleTab()) return null
  return (
    <details className="sidebar-install">
      <summary>Install the app</summary>
      Tap your browser&apos;s Share button, then Add to Home Screen. The app keeps its own sign-in and saved accumulators.
    </details>
  )
}
