// The way to "What the numbers mean" from the places that show those numbers (UX review U5).
import { AppLink } from './AppLink.jsx'

/** @param {{ children?: import('react').ReactNode }} props */
export const NumbersLink = ({ children = 'What do these numbers mean?' }) => <AppLink to="/numbers">{children}</AppLink>
