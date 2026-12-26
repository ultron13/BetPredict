// Parts of a page that few visits need, loaded apart from the main script (iteration 145). For
// those who do need one it is asked for as the app starts (`early`), and drawn at once if it has
// arrived, so it does not push the page down later. One that cannot load is left out.
import { createElement, lazy, Suspense, useState } from 'react'

/**
 * @template {Record<string, unknown>} M
 * @param {() => Promise<M>} load the module's dynamic import @param {() => boolean} early
 * @returns {<P extends object>(pick: (m: M) => import('react').FunctionComponent<P>, room?: import('react').ReactNode) => import('react').FunctionComponent<P>}
 *   makes one of the module's components; `room` keeps its place while it loads
 */
export function lazyParts(load, early) {
  /** @type {M | null} */
  let ready = null
  const get = () => load().then((m) => (ready = m))
  if (early()) get().catch(() => {}) // tried again where it is shown
  return (pick, room = null) => {
    /** @typedef {ReturnType<typeof pick>} C */
    const Later = lazy(() => get().then((m) => ({ default: pick(m) }), () => ({ default: /** @type {C} */ (() => null) })))
    return function Part(props) {
      // Chosen once: another component under the reader would drop the keyboard's focus.
      const [Shown] = useState(() => (ready ? pick(ready) : /** @type {C} */ (/** @type {unknown} */ (Later))))
      return <Suspense fallback={room}>{createElement(Shown, props)}</Suspense>
    }
  }
}
