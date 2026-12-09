// B-15: Testing Library's getByRole checks every element with the role for visibility, walking
// each one's ancestors with getComputedStyle. On a page with ~60 buttons in jsdom that is ~1 s
// per query (1,126 ms, against 124 ms without the check), and on a loaded machine the heavy UI
// tests ran past their time limits. These queries match by role and name among all elements
// (hidden: true) and then require the matches to be visible, checking only those. They are no
// looser than getByRole: a hidden match fails, and a hidden duplicate of a visible element
// counts as a second match.
import { within, waitFor, isInaccessible } from '@testing-library/react'

function mustBeVisible(els, role, options) {
  const hidden = els.filter((el) => isInaccessible(el))
  if (hidden.length === els.length) {
    throw new Error(`Found ${els.length} ${role} "${options?.name ?? ''}", but every match is hidden from the accessibility tree`)
  }
  return els.filter((el) => !hidden.includes(el))
}

/** Role queries over `container` (default: the whole document) that only accept visible elements. */
export function visible(container = document.body) {
  const q = within(container)
  const getByRole = (role, options = {}) => {
    const el = q.getByRole(role, { ...options, hidden: true }) // throws on none or several
    mustBeVisible([el], role, options)
    return el
  }
  return {
    getByRole,
    getAllByRole: (role, options = {}) => mustBeVisible(q.getAllByRole(role, { ...options, hidden: true }), role, options),
    findByRole: (role, options = {}, waitOptions) => waitFor(() => getByRole(role, options), waitOptions),
  }
}
