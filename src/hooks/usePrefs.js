// Viewer preferences kept in this browser: the odds format and the teams they follow.
// Nothing here goes to the server; a signed-out visitor gets the same features.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { ODDS_FORMAT_IDS, setCurrentOddsFormat } from '../lib/odds.js'

export const ODDS_KEY = 'betpredict.oddsFormat'
export const FOLLOW_KEY = 'betpredict.followedTeams'
/** A cap so a stored list can never grow without bound. */
export const MAX_FOLLOWED = 200

/** A team's key for following: case, accents and spacing do not matter. */
export const teamKey = (name) =>
  String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

const read = (key) => {
  try { return window.localStorage.getItem(key) } catch { return null }
}
const write = (key, value) => {
  try { window.localStorage.setItem(key, value) } catch { /* private mode: kept for this visit */ }
}

export function storedOddsFormat() {
  const v = read(ODDS_KEY)
  return ODDS_FORMAT_IDS.includes(v) ? v : 'decimal'
}

/** Followed teams as display names, newest last. Malformed storage reads as none. */
export function storedFollowed() {
  try {
    const v = JSON.parse(read(FOLLOW_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((t) => typeof t === 'string' && t.trim()).slice(-MAX_FOLLOWED) : []
  } catch {
    return []
  }
}

export function usePrefsState() {
  const [oddsFormat, setOddsFormatState] = useState(storedOddsFormat)
  // Set during render, so every fmtOdds call in this render already uses the new format.
  setCurrentOddsFormat(oddsFormat)
  const setOddsFormat = useCallback((f) => {
    if (!ODDS_FORMAT_IDS.includes(f)) return
    write(ODDS_KEY, f)
    setOddsFormatState(f)
  }, [])

  const [followed, setFollowed] = useState(storedFollowed)
  const followedKeys = useMemo(() => new Set(followed.map(teamKey)), [followed])
  const isFollowed = useCallback((team) => followedKeys.has(teamKey(team)), [followedKeys])
  const toggleFollow = useCallback((team) => {
    const k = teamKey(team)
    if (!k) return
    setFollowed((list) => {
      const next = list.some((t) => teamKey(t) === k) ? list.filter((t) => teamKey(t) !== k) : [...list, String(team).trim()].slice(-MAX_FOLLOWED)
      write(FOLLOW_KEY, JSON.stringify(next))
      return next
    })
  }, [])

  // A change made in another tab applies here too.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === ODDS_KEY) setOddsFormatState(storedOddsFormat())
      if (e.key === FOLLOW_KEY) setFollowed(storedFollowed())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  return useMemo(() => ({ oddsFormat, setOddsFormat, followed, isFollowed, toggleFollow }), [oddsFormat, setOddsFormat, followed, isFollowed, toggleFollow])
}

const fallback = { oddsFormat: 'decimal', setOddsFormat: () => {}, followed: [], isFollowed: () => false, toggleFollow: () => {} }
export const PrefsContext = createContext(fallback)
export const usePrefs = () => useContext(PrefsContext)

/** Whether a match involves a followed team. */
export const involvesFollowed = (m, isFollowed) => Boolean(m && (isFollowed(m.home) || isFollowed(m.away)))
