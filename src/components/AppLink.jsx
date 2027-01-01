// A link to another page of the app from a component that is not given `go`. Keeps the chosen day.
/** @param {{ to: string, children: import('react').ReactNode }} props */
export function AppLink({ to, children }) {
  const open = (/** @type {import('react').MouseEvent} */ e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return
    e.preventDefault()
    const date = new URLSearchParams(window.location.search).get('date')
    // The router reads the address on popstate, so this needs no `go` from the page.
    window.history.pushState(null, '', `${to}${date ? `?date=${encodeURIComponent(date)}` : ''}`)
    window.dispatchEvent(new PopStateEvent('popstate'))
    window.scrollTo?.(0, 0)
  }
  return <a href={to} onClick={open}>{children}</a>
}
