import { lazy } from 'react'

/**
 * React.lazy with preload(): the app calls it as soon as it knows the route, so a lazy page's
 * chunk downloads while the slate loads instead of after it (2026-12-12: on a cold visit to
 * /sources the chunk started only once /api/slate answered). One import per page; a failed
 * one may be retried.
 */
export function lazyPage(load) {
  let pending = null
  const once = () => {
    if (!pending) pending = load().catch((e) => { pending = null; throw e })
    return pending
  }
  const Page = lazy(once)
  Page.preload = once
  return Page
}
