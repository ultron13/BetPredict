// The Bet tracker's backup file: written and read there only, so kept out of the script every visit loads.
import { MAX_SAVED, savedFromStorage } from '../hooks/useSlip.js'
/** @typedef {import('../hooks/useSlip.js').Saved} Saved */

export const BACKUP_APP = 'betpredict'
export const BACKUP_VERSION = 1
export const MAX_BACKUP_BYTES = 1_000_000

/** A downloadable backup of the saved accumulators (including tracked bets). @param {Saved[]} saved */
export function backupJson(saved, now = new Date()) {
  return JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: now.toISOString(), saved }, null, 2)
}

/**
 * Read a backup file's text. Every entry is validated the same way as stored data;
 * anything malformed is dropped. Throws an Error with a user-facing message.
 * @param {unknown} text
 */
export function parseBackup(text) {
  if (typeof text !== 'string' || text.length > MAX_BACKUP_BYTES) throw new Error('The file is too large to be a BetPredict backup.')
  let data
  try { data = JSON.parse(text.replace(/^\ufeff/, '')) } catch { throw new Error('This is not a BetPredict backup file.') }
  if (data?.app !== BACKUP_APP || !Array.isArray(data.saved)) throw new Error('The file is not a BetPredict backup.')
  if (data.version !== BACKUP_VERSION) throw new Error(`Backup version ${data.version} is not supported.`)
  // `beyond`: entries past the first MAX_SAVED, which are not read (the message says so).
  return { entries: savedFromStorage(data.saved), skipped: Math.max(0, Math.min(data.saved.length, MAX_SAVED) - savedFromStorage(data.saved).length), beyond: Math.max(0, data.saved.length - MAX_SAVED) }
}
