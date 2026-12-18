// Client for the signed-in user's stored assistant conversations (server/conversations.mjs).
import { apiCall } from './http.js'

const path = (/** @type {string} */ id) => `/api/conversations/${encodeURIComponent(id)}`

export const remoteConversations = {
  list: () => apiCall('GET', '/api/conversations'),
  get: (/** @type {string} */ id) => apiCall('GET', path(id)),
  rename: (/** @type {string} */ id, /** @type {string} */ title) => apiCall('PATCH', path(id), { title }),
  remove: (/** @type {string} */ id) => apiCall('DELETE', path(id)),
}
