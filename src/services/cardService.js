import { api } from '../lib/api';
import { fetchResource, invalidateResource, peekResource } from '../lib/resourceCache';
import { RESOURCE_KEYS } from './bootstrapService';

const CARDS_KEY = 'cards-collection';
const PLAY_HUB_KEY = 'cards-play-hub';

export const peekCardCollection = () => peekResource(CARDS_KEY);
export const peekPlayHub = () => peekResource(PLAY_HUB_KEY);

export const getCardCollection = ({ force = false } = {}) => fetchResource(
  CARDS_KEY,
  () => api.get('/cards'),
  { ttl: 20000, force }
);

const changed = (result) => {
  [
    RESOURCE_KEYS.bootstrap,
    RESOURCE_KEYS.notifications,
    RESOURCE_KEYS.aura,
    RESOURCE_KEYS.you,
    CARDS_KEY,
    PLAY_HUB_KEY,
  ].forEach(invalidateResource);
  window.dispatchEvent(new Event('hakoware-notifications-read'));
  return result;
};

export const purchaseCollectionCard = async (cardId, clientId) =>
  changed(await api.post('/aura/buy-card', { cardId, clientId }));
export const createCardOffer = async (body) =>
  changed(await api.post('/cards/trades', body));
export const respondToCardOffer = async (id, action) =>
  changed(await api.post(`/cards/trades/${id}/respond`, { action }));
export const activateCollectionCard = async (cardId, targetFriendshipId) =>
  changed(await api.post('/aura/use-card', { cardId, targetFriendshipId }));
export const getPlayHub = ({ force = false } = {}) => fetchResource(
  PLAY_HUB_KEY,
  () => api.get('/cards/play-hub'),
  { ttl: 20000, force }
);
export const equipCollectibleCharm = async (cardId) =>
  changed(await api.post('/cards/charm', { cardId }));
export const flipDailyCoaster = async (slot) =>
  changed(await api.post('/cards/coaster/flip', { slot }));
