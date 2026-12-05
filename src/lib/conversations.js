// Client for the signed-in user's stored assistant conversations (server/conversations.mjs).
import { apiCall } from './http.js'

const path = (id) => `/api/conversations/${encodeURIComponent(id)}`

export const remoteConversations = {
  list: () => apiCall('GET', '/api/conversations'),
  get: (id) => apiCall('GET', path(id)),
  rename: (id, title) => apiCall('PATCH', path(id), { title }),
  remove: (id) => apiCall('DELETE', path(id)),
}
