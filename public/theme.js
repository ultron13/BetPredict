// The theme, set before anything is drawn, or a light page flashes dark (iteration 184). index.html loads it
// without async for that reason, so keep it tiny. src/hooks/useTheme.js applies the same rule afterwards.
;(() => {
  let theme = null
  try { theme = window.localStorage.getItem('betpredict.theme') } catch { /* blocked storage: the device's */ }
  if (theme !== 'light' && theme !== 'dark') theme = window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  document.documentElement.dataset.theme = theme
})()
