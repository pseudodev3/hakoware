import { api } from '../lib/api';
import { fetchResource, invalidateResource, peekResource, seedResource } from '../lib/resourceCache';
import { RESOURCE_KEYS } from './bootstrapService';

const STRANGER_KEY = 'stranger-table';

export const peekStrangerTable = () => peekResource(STRANGER_KEY);
export const prefetchStrangerTable = () => fetchResource(STRANGER_KEY, () => api.get('/stranger-table'), { ttl: 15000 });

export const getStrangerTable = async () => {
  const data = await api.get('/stranger-table');
  seedResource(STRANGER_KEY, data);
  return data;
};
export const enterStrangerTable = async () => {
  const data = await api.post('/stranger-table/enter', {});
  seedResource(STRANGER_KEY, data);
  return data;
};
export const sendStrangerMessage = async (text) => {
  const data = await api.post('/stranger-table/message', { text });
  seedResource(STRANGER_KEY, data);
  return data;
};
export const keepStrangerAtTable = async () => {
  const result = await api.post('/stranger-table/keep', {});
  seedResource(STRANGER_KEY, result);
  if (result?.status === 'GRADUATED') invalidateResource(RESOURCE_KEYS.bootstrap);
  return result;
};
export const leaveStrangerTable = async () => {
  const data = await api.post('/stranger-table/leave', {});
  seedResource(STRANGER_KEY, data);
  return data;
};
