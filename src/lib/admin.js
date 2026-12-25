// Admin API client (server/admin.mjs). Every call goes through apiCall, so a failure is an
// ApiError with the server's status, code and message.
import { apiCall } from './http.js'

// What each admin endpoint answers, as far as the Admin page reads it (server/admin.mjs).
/**
 * @typedef {{ status?: string, count?: number | null, error?: string | null, aheadFailed?: string[] }} SourceRun a source's last fetch; `aheadFailed`: coming days it could not be read for
 * @typedef {{ id: string, name: string, kind?: string, configured?: boolean, envVar?: string | null, enabled: boolean,
 *   lastRun?: SourceRun | null }} AdminSource
 * @typedef {{ id: string, type?: string, status?: string, startedAt?: string | null, durationMs?: number | null,
 *   error?: string | null }} AdminJob a fetch run
 * @typedef {{ status?: string, count?: number | null, retries?: number, ms?: number | null, error?: string | null, aheadFailed?: string[] }} JobSourceReport
 * @typedef {{ rejected: number, conflicts: number, reasons?: string[] }} JobValidation results validation in a settle run
 * @typedef {{ settled?: number, backfilled?: number, days?: number, finals?: number, sources?: Record<string, number>,
 *   validation?: JobValidation, sourceErrors?: number, archivedDays?: number | null }} SettleJobMeta a settle run's totals (scripts/settle.mjs)
 * @typedef {AdminJob & { meta?: ({ sources?: Record<string, JobSourceReport | number> } & Omit<SettleJobMeta, 'sources'>) | null }} AdminJobDetail
 * @typedef {{ at?: string, error?: string | null, ran?: boolean, steps?: string[], reason?: string }} AutoTick
 * @typedef {{ enabled: boolean, minutes?: number, lastTick?: AutoTick | null, nextAt?: string | null,
 *   dailyBuildAt?: string | null }} AutoState the in-process updater (server/auto-update.mjs)
 * @typedef {{ available?: boolean, running?: { startedAt?: string } | null,
 *   last?: { by?: string, exitCode?: number | null, endedAt?: string } | null, auto?: AutoState | null }} RefreshState
 * @typedef {{ status: string, days?: number | null, minutes?: number | null, count?: number | null, target?: string | null, note?: string | null }} SloObjective
 * @typedef {{ status: string, objectives: Partial<Record<'slate' | 'matches' | 'settlement' | 'backup' | 'model', SloObjective | null>> }} SloReport
 * @typedef {{ slateDate?: string | null, generatedAt?: string | null, slo?: SloReport | null, slateAgeMinutes?: number | null,
 *   matches?: number, unlisted?: number, unpriced?: number, withoutProbabilities?: number, withoutPredictions?: number,
 *   unsettledPast?: number, pastMatches?: number, retainedDays?: number, noResultSource?: number | null,
 *   coverageGaps?: Array<{ sport: string, competition: string, noSource: number, tipped: number }>,
 *   sourcesWithProblems: Array<{ id: string } & SourceRun> }} Quality
 * @typedef {{ id: string, email: string, role: string, disabled?: boolean, excludedUntil?: string | null,
 *   mfaEnabled?: boolean, createdAt?: string }} AdminUser
 * @typedef {{ 'assistant.enabled'?: boolean, 'assistant.model'?: string | null, 'assistant.ratePerMin'?: number | null,
 *   'assistant.maxToolRounds'?: number | null }} AssistantSettings
 * @typedef {{ tool: string, calls: number, errors: number }} ToolUsage
 * @typedef {{ id: string, at?: string, by?: string, byEmail?: string | null, action: string, target?: string,
 *   targetEmail?: string | null, before?: Record<string, unknown> | null, after?: Record<string, unknown> | null }} AuditEntry
 */

const A = '/api/admin'
export const admin = {
  sources: () => /** @type {Promise<AdminSource[]>} */ (apiCall('GET', `${A}/sources`)),
  setSource: (/** @type {string} */ id, /** @type {boolean} */ enabled) => apiCall('PUT', `${A}/sources/${encodeURIComponent(id)}`, { enabled }),
  jobs: ({ failures = false, limit = 20 } = {}) => /** @type {Promise<AdminJob[]>} */ (apiCall('GET', `${A}/jobs?limit=${limit}${failures ? '&failures=1' : ''}`)),
  job: (/** @type {string} */ id) => /** @type {Promise<AdminJobDetail>} */ (apiCall('GET', `${A}/jobs/${encodeURIComponent(id)}`)),
  refreshState: () => /** @type {Promise<RefreshState>} */ (apiCall('GET', `${A}/refresh`)),
  refresh: () => apiCall('POST', `${A}/refresh`),
  quality: () => /** @type {Promise<Quality>} */ (apiCall('GET', `${A}/quality`)),
  users: () => /** @type {Promise<AdminUser[]>} */ (apiCall('GET', `${A}/users`)),
  updateUser: (/** @type {string} */ id, /** @type {Record<string, unknown>} */ patch) => apiCall('PATCH', `${A}/users/${encodeURIComponent(id)}`, patch),
  settings: () => /** @type {Promise<AssistantSettings>} */ (apiCall('GET', `${A}/settings`)),
  saveSettings: (/** @type {Record<string, unknown>} */ patch) => apiCall('PUT', `${A}/settings`, patch),
  usage: () => /** @type {Promise<ToolUsage[]>} */ (apiCall('GET', `${A}/usage`)),
  audit: ({ limit = 20 } = {}) => /** @type {Promise<AuditEntry[]>} */ (apiCall('GET', `${A}/audit?limit=${limit}`)),
}
