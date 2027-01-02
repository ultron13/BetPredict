// Parts of a page that few visits need, loaded apart from the main script (iteration 145). For
// those who do need one it is asked for as the app starts (`early`), and drawn at once if it has
// arrived, so it does not push the page down later. A failed load is never kept: a part with a
// `room` offers to try again there, and any part is tried again when it is next shown.
import { createElement, useCallback, useEffect, useState } from 'react'

/**
 * @template {Record<string, unknown>} M
 * @param {() => Promise<M>} load the module's dynamic import @param {() => boolean} early
 * @returns {(<P extends object>(pick: (m: M) => import('react').FunctionComponent<P>, room?: import('react').ReactNode | ((props: P) => import('react').ReactNode)) => import('react').FunctionComponent<P>) & { load: () => void }}
 *   makes one of the module's components; `room` keeps its place while it loads
 *   (a function of the part's props where its size depends on them). Its `load` asks for
 *   the module ahead of need
 */
export function lazyParts(load, early) {
  /** @type {M | null} */
  let ready = null
  const get = () => load().then((m) => (ready = m))
  const ahead = () => { get().catch(() => {}) }
  if (early()) ahead()
  /** @template {object} P @param {(m: M) => import('react').FunctionComponent<P>} pick @param {import('react').ReactNode | ((props: P) => import('react').ReactNode)} [room] */
  const part = (pick, room = null) => /** @param {P} props */ function Part(props) {
    const [m, setM] = useState(ready)
    const [failed, setFailed] = useState(false)
    const fetch = useCallback(() => { get().then(setM, () => setFailed(true)) }, [])
    useEffect(() => { if (!m) fetch() }, [m, fetch])
    if (m) return createElement(pick(m), props)
    if (failed && room) return <button type="button" className="btn" onClick={fetch}>Could not load this. Try again</button>
    return typeof room === 'function' ? room(props) : room
  }
  return Object.assign(part, { load: ahead })
}
