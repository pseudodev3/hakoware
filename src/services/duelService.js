import { api } from '../lib/api';
import { fetchResource, invalidateResource, peekResource, seedResource } from '../lib/resourceCache';
import { RESOURCE_KEYS } from './bootstrapService';

const DUELS_KEY = 'duels-list';
const duelKey = (id) => `duel:${id}`;

export const peekDuels = () => peekResource(DUELS_KEY);
export const prefetchDuels = () => fetchResource(DUELS_KEY, () => api.get('/duels'), { ttl: 15000 });
export const peekDuel = (id) => (id ? peekResource(duelKey(id)) : null);

export const getDuels = async () => {
  const data = await api.get('/duels');
  seedResource(DUELS_KEY, data);
  return data;
};
export const getDuel = async id => {
  const data = await api.get(`/duels/${encodeURIComponent(id)}`);
  seedResource(duelKey(id), data);
  return data;
};
export const getOpenTable = ticketId => api.get(`/duels/open-table${ticketId ? `?ticket=${encodeURIComponent(ticketId)}` : ''}`);
export const enterOpenTable = clientId => api.post('/duels/open-table/enter', { clientId });
export const leaveOpenTable = ticketId => api.post('/duels/open-table/leave', { ticketId });
const refreshActivity = () => {
  invalidateResource(DUELS_KEY);
  invalidateResource(RESOURCE_KEYS.notifications);
  invalidateResource(RESOURCE_KEYS.aura);
  invalidateResource(RESOURCE_KEYS.you);
  invalidateResource(RESOURCE_KEYS.user);
  window.dispatchEvent(new Event('hakoware-notifications-read'));
  window.dispatchEvent(new Event('hakoware-duels-refresh'));
};
export const markDuelSeen = async view => {
  if (!view.matchId) return;
  await api.post(`/duels/${view.id}/seen`, { matchId: view.matchId, revision: view.revision });
  refreshActivity();
};
export const makeDuelMove = async (userId, view, action, values = {}) => {
  const endpoint = action === 'INVITE' ? 'invite' : action === 'PLAY' ? 'play' : 'respond';
  const payload = { revision: view.revision, ...(action === 'INVITE' ? { previousMatchId: view.matchId } : { matchId: view.matchId }),
    ...(endpoint === 'respond' ? { action } : {}), ...values };
  const signature = JSON.stringify([view.id, endpoint, payload]);
  const storageKey = `hakoware:duel-pending:${userId}`;
  let pending;
  try { pending = JSON.parse(sessionStorage.getItem(storageKey)); } catch { /* Storage can be unavailable. */ }
  const clientId = pending?.signature === signature ? pending.clientId : crypto.randomUUID();
  const clearPending = () => {
    try {
      const stored = JSON.parse(sessionStorage.getItem(storageKey));
      if (stored?.clientId === clientId) sessionStorage.removeItem(storageKey);
    } catch { /* No persisted key. */ }
  };
  try { sessionStorage.setItem(storageKey, JSON.stringify({ signature, clientId })); } catch { /* The in-flight request still has its key. */ }
  try {
    const result = await api.post(`/duels/${view.id}/${endpoint}`, { ...payload, clientId });
    clearPending();
    refreshActivity();
    return result;
  } catch (error) {
    if (error.status >= 400 && error.status < 500) {
      clearPending();
    }
    throw error;
  }
};
