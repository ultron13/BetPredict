// Admin API client (server/admin.mjs). Every call goes through apiCall, so a failure is an
// ApiError with the server's status, code and message.
import { apiCall } from './http.js'

const A = '/api/admin'
export const admin = {
  sources: () => apiCall('GET', `${A}/sources`),
  setSource: (id, enabled) => apiCall('PUT', `${A}/sources/${encodeURIComponent(id)}`, { enabled }),
  jobs: ({ failures = false, limit = 20 } = {}) => apiCall('GET', `${A}/jobs?limit=${limit}${failures ? '&failures=1' : ''}`),
  job: (id) => apiCall('GET', `${A}/jobs/${encodeURIComponent(id)}`),
  refreshState: () => apiCall('GET', `${A}/refresh`),
  refresh: () => apiCall('POST', `${A}/refresh`),
  quality: () => apiCall('GET', `${A}/quality`),
  users: () => apiCall('GET', `${A}/users`),
  updateUser: (id, patch) => apiCall('PATCH', `${A}/users/${encodeURIComponent(id)}`, patch),
  settings: () => apiCall('GET', `${A}/settings`),
  saveSettings: (patch) => apiCall('PUT', `${A}/settings`, patch),
  usage: () => apiCall('GET', `${A}/usage`),
  audit: ({ limit = 20 } = {}) => apiCall('GET', `${A}/audit?limit=${limit}`),
}
