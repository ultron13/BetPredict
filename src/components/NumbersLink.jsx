// The way to "What the numbers mean" from the places that show those numbers (UX review U5).
/** @param {{ children?: import('react').ReactNode }} props */
export function NumbersLink({ children = 'What do these numbers mean?' }) {
  const open = (/** @type {import('react').MouseEvent} */ e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return
    e.preventDefault()
    const date = new URLSearchParams(window.location.search).get('date')
    // The router reads the address on popstate, so this needs no `go` from the page.
    window.history.pushState(null, '', `/numbers${date ? `?date=${encodeURIComponent(date)}` : ''}`)
    window.dispatchEvent(new PopStateEvent('popstate'))
    window.scrollTo?.(0, 0)
  }
  return <a href="/numbers" onClick={open}>{children}</a>
}
