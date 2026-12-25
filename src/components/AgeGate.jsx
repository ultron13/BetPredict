// First-visit 18+ confirmation (backlog B3). Content is not rendered until the visitor
// confirms they are 18 or older; the confirmation is remembered in this browser.
import { LEGAL_PATHS, LEGAL_PUBLISHED } from '../../shared/pages.mjs'
import { createContext, useState } from 'react'
import { RG_PATH } from './rg.jsx'

export const AGE_KEY = 'bp.age18'
/** Pages open without the 18+ question: support, and the legal pages once published. */
const OPEN_PATHS = [RG_PATH, ...(LEGAL_PUBLISHED ? LEGAL_PATHS : [])]
/** { confirmed, confirm } for the app, so leaving the support page re-checks the gate. */
export const AgeContext = createContext(/** @type {{ confirmed: boolean, confirm: () => void } | null} */ (null))

export function ageConfirmed() {
  try { return Boolean(window.localStorage.getItem(AGE_KEY)) } catch { return false }
}

/** @param {{ onConfirm: () => void }} props */
export function AgeGate({ onConfirm }) {
  const [under, setUnder] = useState(false)
  const confirm = () => {
    try { window.localStorage.setItem(AGE_KEY, new Date().toISOString()) } catch { /* private mode: confirmed for this visit only */ }
    onConfirm()
  }
  return (
    <div className="age-gate">
      <div className="age-card" role="dialog" aria-modal="true" aria-labelledby="age-title" aria-describedby="age-desc">
        <h1 id="age-title">BetPredict is for adults only</h1>
        {under ? (
          <p id="age-desc">
            Sorry, you need to be 18 or older to use BetPredict. If gambling is affecting you or someone you know,
            free and confidential help is available from <a href="https://www.gamblingtherapy.org" target="_blank" rel="noreferrer noopener">Gambling Therapy</a>.
          </p>
        ) : (
          <>
            <p id="age-desc">
              BetPredict shows betting predictions, odds and accumulators. They are analysis, not guarantees.
              You must be 18 or older (or the legal gambling age where you live, if higher) to continue.
            </p>
            <div className="age-actions">
              <button type="button" className="btn btn--primary" onClick={confirm}>I am 18 or older</button>
              <button type="button" className="btn" onClick={() => setUnder(true)}>I am under 18</button>
            </div>
            <p className="muted age-note">Your answer is remembered in this browser. <a href={RG_PATH}>Responsible gambling and support</a></p>
          </>
        )}
      </div>
    </div>
  )
}

/** Renders the app once the visitor has confirmed their age, the gate before that. */
/** @param {{ children?: import('react').ReactNode }} props */
export function AgeGated({ children }) {
  const [ok, setOk] = useState(ageConfirmed)
  const confirm = () => setOk(true)
  // The support page is always reachable, confirmed or not; the app shows the gate
  // again (via AgeContext) as soon as an unconfirmed visitor navigates elsewhere.
  if (ok || OPEN_PATHS.includes(window.location.pathname)) return <AgeContext.Provider value={{ confirmed: ok, confirm }}>{children}</AgeContext.Provider>
  return <AgeGate onConfirm={confirm} />
}
