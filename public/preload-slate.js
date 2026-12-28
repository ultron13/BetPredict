// Sets the theme early, and preloads today's slate (/api/slate) while the app's script downloads; the app's own request
// then reuses the response. Only for an undated URL: with ?date= the app asks for that day,
// and an unused preload wastes a download and logs a warning. Kept out of the bundle so it
// starts at once; same-origin, so the CSP (script-src 'self') allows it.
;(() => {
  // The theme before the first paint, or a light page flashes dark (src/hooks/useTheme.js applies the same rule).
  let theme = null
  try { theme = window.localStorage.getItem('betpredict.theme') } catch { /* blocked storage: the device's */ }
  if (theme !== 'light' && theme !== 'dark') theme = window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  document.documentElement.dataset.theme = theme
  if (new URLSearchParams(window.location.search).has('date')) return
  // The app is up already and has asked for itself: on a return visit its script comes from the
  // browser's cache, before this one, and the day was downloaded twice (iteration 149).
  if (document.getElementById('root')?.hasChildNodes()) return
  const link = document.createElement('link')
  link.rel = 'preload'
  link.as = 'fetch'
  link.crossOrigin = 'anonymous'
  // The same URLs as the app's requests (src/lib/api.js). Results opens on the latest day with
  // results, so it asks for the list of days first (src/hooks/useAppData.js).
  link.href = window.location.pathname === '/results' ? '/api/dates' : '/api/slate?legs=packed'
  document.head.append(link)
})()
