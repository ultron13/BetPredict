// Responsible-gambling messaging shared by every page that shows odds or accumulators
// (PROMPT.md §4 rule 6, backlog B3).
export const RG_PATH = '/responsible-gambling'

/** Link to the RG page: in-app navigation when `go` is given, a normal link otherwise. */
/** @param {{ go?: ((path: string) => void) | null, children?: import('react').ReactNode }} props */
export function RgLink({ go, children = 'Responsible gambling' }) {
  return (
    <a href={RG_PATH} onClick={go ? (e) => { e.preventDefault(); go(RG_PATH) } : undefined}>{children}</a>
  )
}

/** A short notice: 18+, not a guarantee, where to get help. */
/** @param {{ go?: ((path: string) => void) | null, children?: import('react').ReactNode }} props */
export function RgNotice({ go, children }) {
  return (
    <p className="rg-notice" role="note">
      <strong>18+.</strong> {children ?? 'Predictions and estimated chances are not guarantees, and an accumulator loses if any selection loses.'}{' '}
      Set a budget and stop when it is spent. <RgLink go={go}>Responsible gambling and support</RgLink>.
    </p>
  )
}
