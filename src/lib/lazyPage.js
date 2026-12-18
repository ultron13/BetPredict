import { lazy } from 'react'

/**
 * A page component loaded on demand, with its own props.
 * @template P the page's props
 * @typedef {import('react').LazyExoticComponent<import('react').FunctionComponent<P>> & { preload: () => Promise<{ default: import('react').FunctionComponent<P> }> }} LazyPage
 */

/**
 * React.lazy with preload(): the app calls it as soon as it knows the route, so a lazy page's
 * chunk downloads while the slate loads instead of after it (2026-12-12: on a cold visit to
 * /sources the chunk started only once /api/slate answered). One import per page; a failed
 * one may be retried.
 * @template P the page's props
 * @param {() => Promise<{ default: import('react').FunctionComponent<P> }>} load the page module's dynamic import
 * @returns {LazyPage<P>}
 */
export function lazyPage(load) {
  /** @type {Promise<{ default: import('react').FunctionComponent<P> }> | null} */
  let pending = null
  const once = () => {
    if (!pending) pending = load().catch((/** @type {unknown} */ e) => { pending = null; throw e })
    return pending
  }
  return Object.assign(lazy(once), { preload: once })
}
