// Where saved accumulators are kept, and the one-time offer to bring this browser's
// saved accumulators into the account after signing in (backlog B4, ACC-06).
import { useState } from 'react'
import { Cloud, HardDrive, RefreshCw, Upload } from 'lucide-react'
import { ICON } from './ui.jsx'
import { useAuth } from '../hooks/useAuth.js'

/**
 * What the account does not hold yet, or refused, with a way to send it again; nothing when all is saved.
 * @param {{ slipApi: import('../hooks/useSlip.js').SlipState }} props
 */
export function SyncProblem({ slipApi: { sync, retrySync } }) {
  if (!sync?.unsent && !sync?.error) return null
  const one = sync.unsent === 1
  return (
    <>
      <p role="alert" className="sync-error">
        {sync.status === 'error' ? <>Could not load your accumulators: {sync.error}</>
          : sync.unsent ? <>{sync.unsent} {one ? 'accumulator is' : 'accumulators are'} not saved to your account yet: {sync.error} Keep this page open until {one ? 'it is' : 'they are'} saved.</>
            : <>A change was not saved to your account: {sync.error}</>}
      </p>
      {(sync.status === 'error' || sync.unsent > 0) && <button type="button" className="btn" onClick={retrySync}><RefreshCw {...ICON} size={14} /> Try again</button>}
    </>
  )
}

/**
 * The server could not say who is signed in (iteration 201): the list here is this browser's, and the account's
 * must not look lost (nor must someone without one be told they have one), as it did under "Sign in to keep them".
 * @param {{ recheck: () => void }} props
 */
export function AccountUnreached({ recheck }) {
  return (
    <>
      <p role="status" className="sync-error">Accounts could not be reached. If you have one, what is saved in it is not shown here until it can be; only what is kept in this browser is.</p>
      <button type="button" className="btn" onClick={recheck}><RefreshCw {...ICON} size={14} /> Try again</button>
    </>
  )
}

/** @param {{ slipApi: import('../hooks/useSlip.js').SlipState }} props */
export default function SyncNotice({ slipApi }) {
  const { sync } = slipApi
  const auth = useAuth()
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(/** @type {string | null} */ (null))
  const [error, setError] = useState(/** @type {string | null} */ (null))
  if (!sync) return null

  const doImport = async () => {
    setBusy(true)
    setError(null)
    try {
      const r = await slipApi.importLocal()
      setDone(r ? `Imported ${r.imported} accumulator${r.imported === 1 ? '' : 's'}${r.skipped ? ` (${r.skipped} already there or empty)` : ''}.` : null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="sync-notice no-print">
      {auth?.unreachable ? <AccountUnreached recheck={auth.recheck} /> : sync.status === 'local'
        ? <p className="muted"><HardDrive {...ICON} size={14} /> Kept in this browser only. Sign in to keep them in your account.</p>
        : <p className="muted"><Cloud {...ICON} size={14} /> {sync.status === 'loading' ? 'Loading your account’s accumulators…' : sync.unsent ? 'Saving to your account…' : 'Saved to your account.'}</p>}
      <SyncProblem slipApi={slipApi} />
      {sync.offer > 0 && (
        <div className="sync-offer" role="region" aria-label="Import from this browser">
          <p>This browser has {sync.offer} saved accumulator{sync.offer === 1 ? '' : 's'} from while you were not signed in. Add {sync.offer === 1 ? 'it' : 'them'} to your account? Results are graded again from our match records, so games older than 31 days will show as pending.</p>
          <button type="button" className="btn btn--primary" disabled={busy} onClick={doImport}><Upload {...ICON} size={14} /> {busy ? 'Importing…' : 'Import'}</button>
          <button type="button" className="btn btn--ghost" disabled={busy} onClick={slipApi.dismissImport}>Not now</button>
          {error && <p role="alert" className="sync-error">{error}</p>}
        </div>
      )}
      {done && <p role="status">{done}</p>}
    </div>
  )
}
