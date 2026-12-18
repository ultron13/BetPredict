import { lazy } from 'react'

/**
 * A page component (the pages take no props from the router), loaded on demand.
 * @typedef {import('react').ComponentType<Record<string, unknown>>} PageComponent
 * @typedef {import('react').LazyExoticComponent<PageComponent> & { preload: () => Promise<{ default: PageComponent }> }} LazyPage
 */

/**
 * React.lazy with preload(): the app calls it as soon as it knows the route, so a lazy page's
 * chunk downloads while the slate loads instead of after it (2026-12-12: on a cold visit to
 * /sources the chunk started only once /api/slate answered). One import per page; a failed
 * one may be retried.
 * @param {() => Promise<{ default: PageComponent }>} load the page module's dynamic import
 * @returns {LazyPage}
 */
export function lazyPage(load) {
  /** @type {Promise<{ default: PageComponent }> | null} */
  let pending = null
  const once = () => {
    if (!pending) pending = load().catch((/** @type {unknown} */ e) => { pending = null; throw e })
    return pending
  }
  return Object.assign(lazy(once), { preload: once })
}
