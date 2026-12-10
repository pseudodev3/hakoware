import { api } from '../lib/api';
import { invalidateResource } from '../lib/resourceCache';
import { RESOURCE_KEYS } from './bootstrapService';

export const getStrangerTable = () => api.get('/stranger-table');
export const enterStrangerTable = () => api.post('/stranger-table/enter', {});
export const sendStrangerMessage = (text) => api.post('/stranger-table/message', { text });
export const keepStrangerAtTable = async () => {
  const result = await api.post('/stranger-table/keep', {});
  if (result?.status === 'GRADUATED') invalidateResource(RESOURCE_KEYS.bootstrap);
  return result;
};
export const leaveStrangerTable = () => api.post('/stranger-table/leave', {});
