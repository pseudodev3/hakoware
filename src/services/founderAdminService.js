import { api } from '../lib/api';

export const getFounderMe = () => api.get('/founder/me');

export const refillFounderAura = (amount, mode = 'add') => api.post('/founder/aura-refill', { amount, mode });

export const unlockAllFounderStyles = () => api.post('/founder/unlock-all-styles', {});

export const listFounderUsers = (query = '', limit = 30) => {
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  params.set('limit', String(limit));
  return api.get(`/founder/users?${params}`);
};

export const setFounderUserSuspension = (userId, suspended, reason = '') => (
  api.post(`/founder/users/${encodeURIComponent(userId)}/suspend`, { suspended, reason })
);

export const revokeFounderUserSessions = (userId) => (
  api.post(`/founder/users/${encodeURIComponent(userId)}/revoke-sessions`, {})
);

export const sendFounderUserNotice = (userId, title, message) => (
  api.post(`/founder/users/${encodeURIComponent(userId)}/notice`, { title, message })
);

export const sendFounderBroadcast = (title, message) => (
  api.post('/founder/broadcast', { title, message })
);

export const cleanupFounderTestAccounts = () => api.delete('/founder/cleanup-test-accounts');
