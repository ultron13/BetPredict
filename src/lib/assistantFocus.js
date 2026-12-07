// Setter MatchRow calls when a match is expanded, so the assistant knows the focus. Its own
// module so the assistant panel can load on demand (I-09).
import { createContext } from 'react'

export const AssistantFocusContext = createContext(null)
