// The current time, refreshed every `ms` (default a minute): for countdowns such as a cool-off.
// `null` reads the time once and never ticks (nothing to count down).
import { useEffect, useState } from 'react'

export function useNow(ms = 60_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (ms == null) return undefined
    const id = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(id)
  }, [ms])
  return now
}
