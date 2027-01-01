// "Check it yourself" on How we grade (iteration 195): the fingerprint of each set of accumulators as posted
// (scripts/lib/posted-record.mjs), its file, and a check of a file somebody kept. The file is read in the
// browser; only its fingerprint is asked about.
import { useEffect, useState } from 'react'
import { Panel, ErrorState, LoadingSkeleton } from './ui.jsx'
import { fetchJson } from '../lib/api.js'
import { fmtDateShort, fmtDateTime } from '../lib/format.js'

/** @typedef {Omit<import('../../scripts/lib/posted-record.mjs').PostedEntry, 'content'>} Entry */
const FIRST = 4
/** @type {Record<Entry['kind'], string>} */
const KINDS = { daily: 'Daily accumulators', combos: 'Combos', mixed: 'Mixed accumulators' }
const nameOf = (/** @type {Entry} */ e) => `${KINDS[e.kind]}${e.batch ? `, batch ${e.batch}` : ''}, ${fmtDateShort(e.date)}${e.version > 1 ? `, version ${e.version}` : ''}`

/** When it was recorded against the first kick-off it knows of. @param {Entry} e */
export function timing(e) {
  if (!e.accumulators) return 'These accumulators were withdrawn.'
  if (!e.firstKickOff) return 'The sources gave no kick-off times.'
  const when = Date.parse(e.recordedAt) < Date.parse(e.firstKickOff) ? 'Before' : 'After'
  return `${when} the first kick-off, ${fmtDateTime(e.firstKickOff)}.${e.unknownKickOffs ? ' Some matches had no stated time.' : ''}`
}

/** @param {string} [fingerprint] @param {AbortSignal} [signal] @returns {Promise<Entry[]>} */
async function load(fingerprint, signal) {
  const data = /** @type {{ entries?: Entry[] } | null} */ (await fetchJson(`/api/posted${fingerprint ? `?fingerprint=${fingerprint}` : ''}`, { signal }))
  if (!Array.isArray(data?.entries)) throw new Error('unexpected answer')
  return data.entries
}

function CheckFile() {
  const [answer, setAnswer] = useState('')
  const check = async (/** @type {File | undefined} */ file) => {
    if (!file) return
    setAnswer('Checking…')
    try {
      const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
      const [found] = await load([...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join(''))
      setAnswer(found
        ? `It matches: ${nameOf(found)}, recorded ${fmtDateTime(found.recordedAt)}.`
        : 'No fingerprint of ours matches this file. It was changed, or it is not one of these files.')
    } catch {
      setAnswer('The check could not be made. Try again in a minute.')
    }
  }
  return (
    <div className="panel-pad posted-file">
      <label>Check a file you kept <input type="file" accept=".json,application/json" onChange={(e) => check(e.target.files?.[0])} /></label>
      <p className="muted">The file stays on your device. Only its fingerprint is looked up.</p>
      <p role="status">{answer}</p>
    </div>
  )
}

export function PostedRecord() {
  const [state, setState] = useState(/** @type {{ entries?: Entry[], error?: unknown }} */ ({}))
  const [attempt, setAttempt] = useState(0)
  const [all, setAll] = useState(false)
  useEffect(() => {
    const ctrl = new AbortController()
    load(undefined, ctrl.signal)
      .then((entries) => setState({ entries }))
      .catch((/** @type {unknown} */ error) => { if (!ctrl.signal.aborted) setState({ error }) })
    return () => ctrl.abort()
  }, [attempt])
  const { entries, error } = state
  return (
    <Panel title="Check that we changed nothing" id="posted">
      <ul className="prose-list">
        <li>When we post our accumulators, we write their selections to a file and publish its fingerprint: a code (SHA-256) that is different if anything in the file is.</li>
        <li>If a posted set changes, the new one is added as version 2. The first stays listed.</li>
        <li>To check us, download a file before the matches, or note its fingerprint. Later, check your file here, or compare the code with any SHA-256 tool.</li>
        <li>Each file names the fingerprint before it, so taking one out later would show.</li>
        <li><strong>What this does not prove:</strong> the times are ours, and nobody outside BetPredict confirms them yet. It is proof only to someone who kept a file or fingerprint. It says nothing about how good the selections are.</li>
        <li>It covers our own accumulators, not each source&apos;s picks. Files can be downloaded for 31 days; fingerprints stay.</li>
      </ul>
      {error !== undefined ? <ErrorState title="The fingerprints could not be loaded" error={/** @type {{ details?: unknown[] } | null} */ (error)} onRetry={() => { setState({}); setAttempt((n) => n + 1) }} />
        : !entries ? <LoadingSkeleton rows={4} label="Loading fingerprints" />
          : !entries.length ? <p className="panel-pad">None yet. The first is added when the next accumulators are posted.</p>
            : (
              <>
                <ul className="posted-list" aria-label="Fingerprints, newest first">
                  {(all ? entries : entries.slice(0, FIRST)).map((e) => (
                    <li key={e.hash}>
                      <strong>{nameOf(e)}</strong>
                      <span className="muted">Recorded <time dateTime={e.recordedAt}>{fmtDateTime(e.recordedAt)}</time>. {timing(e)}</span>
                      <code>{e.hash}</code>
                      <a href={`/api/posted-file?fingerprint=${e.hash}`} download aria-label={`Download the file: ${nameOf(e)}`}>Download the file</a>
                    </li>
                  ))}
                </ul>
                {!all && entries.length > FIRST && <p className="panel-pad"><button type="button" className="btn" onClick={() => setAll(true)}>Show all {entries.length}</button></p>}
                <CheckFile />
              </>
            )}
    </Panel>
  )
}
