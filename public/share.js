// Opens the accumulator a share link names (server/share.mjs). A file of its own because the CSP
// allows no inline script; `replace`, so that Back does not return to the empty page.
;(() => {
  const link = document.getElementById('open')
  if (link instanceof HTMLAnchorElement) window.location.replace(link.href)
})()
