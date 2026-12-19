import { api } from '../lib/api';

export const getOpenSeatState = async () => api.get('/open-seat');

export const openMySeat = async ({ durationMinutes = 30, tag = 'UNWINDING', note = '', quietNudge = false } = {}) =>
  api.post('/open-seat', { durationMinutes, tag, note, quietNudge });

export const closeMySeat = async () => api.delete('/open-seat');

export const joinFriendSeat = async (friendshipId) =>
  api.post(`/open-seat/join/${encodeURIComponent(friendshipId)}`, {});
