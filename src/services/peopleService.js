import { api } from '../lib/api';
import { invalidateResource } from '../lib/resourceCache';
import { RESOURCE_KEYS } from './bootstrapService';
const pendingInMemory = new Map();

export const people = {
  person: username => api.get(`/people/${encodeURIComponent(username)}`),
  connection: id => api.get(`/people/connections/${encodeURIComponent(id)}`),
  tablePeer: (code, peerId) => api.get(`/people/tables/${encodeURIComponent(code)}/peers/${encodeURIComponent(peerId)}`),
  connections: () => api.get('/people/connections'),
  chat: (id, before) => api.get(`/people/connections/${id}/messages${before ? `?before=${before}` : ''}`),
  presence: (id, typing = false) => api.post(`/people/connections/${encodeURIComponent(id)}/presence`, { typing: Boolean(typing) }),
  report: (username, reason, note) => api.post(`/people/${encodeURIComponent(username)}/report`, { reason, note }),
  reportConnection: (id, reason, note) => api.post(`/people/connections/${encodeURIComponent(id)}/report`, { reason, note }),
  reportTablePeer: (code, peerId, reason, note) => api.post(`/people/tables/${encodeURIComponent(code)}/peers/${encodeURIComponent(peerId)}/report`, { reason, note }),
};
export const refreshConnections = () => {
  invalidateResource(RESOURCE_KEYS.notifications);
  window.dispatchEvent(new Event('hakoware-notifications-read'));
  window.dispatchEvent(new Event('hakoware-people-refresh'));
};
export const seeConnection = async connection => {
  await api.post(`/people/connections/${connection.id}/seen`, { revision: connection.revision });
  refreshConnections();
};
export const connectionAction = async (userId, connection, action, values = {}) => {
  const username = connection.partner?.username;
  const endpoint = action === 'REQUEST'
    ? connection.id
      ? `/people/connections/${encodeURIComponent(connection.id)}/connect`
      : connection.tableCode && connection.peerId
        ? `/people/tables/${encodeURIComponent(connection.tableCode)}/peers/${encodeURIComponent(connection.peerId)}/connect`
        : `/people/${encodeURIComponent(username)}/connect`
    : action === 'BLOCK' && !connection.id
      ? connection.tableCode && connection.peerId
        ? `/people/tables/${encodeURIComponent(connection.tableCode)}/peers/${encodeURIComponent(connection.peerId)}/block`
        : `/people/${encodeURIComponent(username)}/block`
      : `/people/connections/${connection.id}/action`;
  const targetKey = connection.id || (connection.tableCode && connection.peerId ? `table:${connection.tableCode}:${connection.peerId}` : username);
  const storageKey = `hakoware:connection-pending:${userId}:${targetKey}:${action}`;
  const intent = JSON.stringify([action, values]);
  let saved = pendingInMemory.get(storageKey);
  try { saved = JSON.parse(sessionStorage.getItem(storageKey)) || saved; } catch { /* Keep the in-memory retry when storage is full or denied. */ }
  const payload = saved?.intent === intent ? saved.payload : { action, ...values, revision: connection.revision || 0, clientId: crypto.randomUUID() };
  pendingInMemory.set(storageKey, { intent, payload });
  try { sessionStorage.setItem(storageKey, JSON.stringify({ intent, payload })); } catch { /* In-flight key remains stable. */ }
  const clear = () => {
    if (pendingInMemory.get(storageKey)?.payload.clientId === payload.clientId) pendingInMemory.delete(storageKey);
    try { if (JSON.parse(sessionStorage.getItem(storageKey))?.payload.clientId === payload.clientId) sessionStorage.removeItem(storageKey); } catch { /* No stored request. */ }
  };
  try { const result = await api.post(endpoint, payload); clear(); refreshConnections(); return result.connection; }
  catch (error) { if (error.status >= 400 && error.status < 500) clear(); throw error; }
};
