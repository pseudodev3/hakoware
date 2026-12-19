import { fetchResource, invalidateResource, peekResource, seedResource } from '../lib/resourceCache';
import { RESOURCE_KEYS } from './bootstrapService';
import { api } from '../lib/api';
import { invalidateContractBounty } from './bountyService';

export const sendFriendInvitation = async (friendIdentifier, limit, templateId = 'DONT_GHOST', source = 'DIRECT') => {
  try {
    const response = await api.post('/friendships', { friendIdentifier, limit, templateId, source });
    if (response?.inviteReady || response?.requiresSignup) {
      return {
        success: true,
        inviteReady: true,
        inviteUrl: response.inviteUrl,
        recipientEmail: response.recipientEmail || null,
        recipientUsername: response.recipientUsername || null,
        recipientLabel: response.recipientLabel || response.recipientEmail || null,
        requiresSignup: Boolean(response.requiresSignup),
        templateId: response.templateId,
        expiresAt: response.expiresAt
      };
    }
    return { success: true, friendship: response };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const getUserFriendships = async () => api.get('/friendships');
export const getContractMeta = async () => api.get('/friendships/meta');
export const getContractRecap = async (friendshipId) => api.get(`/friendships/${friendshipId}/recap`);
export const runContractBack = async (friendshipId) => api.post(`/friendships/${friendshipId}/run-it-back`);

export const performCheckin = async (friendshipId, source = 'TEXT', bountyCreditId = null, bountyDecision = null, voiceNoteId = null, social = {}) => {
  try {
    const response = await api.post(`/friendships/${friendshipId}/checkin`, {
      source,
      bountyCreditId,
      bountyDecision,
      voiceNoteId,
      checkinStatus: social.checkinStatus || null,
      note: social.note || null
    });
    invalidateContractBounty(friendshipId);
    return {
      success: true,
      game: response.game || null,
      bounty: response.bounty || null,
      recovery: response.recovery || null
    };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const respondToInvitation = async (friendshipId, action) => {
  try {
    await api.put(`/friendships/${friendshipId}/respond`, { action: action.toUpperCase() });
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
};


export const getSocialPresence = async (since) => {
  const query = since ? `?since=${encodeURIComponent(since)}` : '';
  return api.get(`/friendships/social${query}`);
};

export const reactToLatestCheckin = async (friendshipId, reaction) => {
  try {
    const response = await api.post(`/friendships/${friendshipId}/react-checkin`, { reaction });
    return { success: true, ...response };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const replyToLatestCheckin = async (friendshipId, text) => {
  try {
    const response = await api.post(`/friendships/${friendshipId}/reply-checkin`, { text });
    return { success: true, ...response };
  } catch (error) {
    return { success: false, error: error.message };
  }
};


export const respondToContractMoment = async (friendshipId, momentId, value) => {
  try {
    const response = await api.post(`/friendships/${friendshipId}/moments/${momentId}/respond`, { value });
    return { success: true, ...response };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

const timelineCacheKey = (friendshipId) => `timeline:${friendshipId}`;
const storyCacheKey = (friendshipId) => `duo-story:${friendshipId}`;

export const peekContractTimeline = (friendshipId) => (friendshipId ? peekResource(timelineCacheKey(friendshipId)) : null);
export const seedContractTimeline = (friendshipId, data) => {
  if (friendshipId && data) seedResource(timelineCacheKey(friendshipId), data);
};
export const prefetchContractTimeline = (friendshipId) => {
  if (!friendshipId) return Promise.resolve(null);
  return fetchResource(
    timelineCacheKey(friendshipId),
    () => api.get(`/friendships/${friendshipId}/timeline`),
    { ttl: 15000 }
  );
};
export const getContractTimeline = async (friendshipId, { before = null, focus = null } = {}) => {
  const query = new URLSearchParams();
  if (before) query.set('before', before);
  if (focus) query.set('focus', focus);
  const data = await api.get(`/friendships/${friendshipId}/timeline${query.size ? '?' + query : ''}`);
  if (!before && !focus && data) seedResource(timelineCacheKey(friendshipId), data);
  return data;
};
export const sendContractMessage = async (friendshipId, payload) => {
  const result = await api.post(`/friendships/${friendshipId}/messages`, payload);
  invalidateContractBounty(friendshipId);
  invalidateResource(timelineCacheKey(friendshipId));
  return result;
};
export const editContractMessage = async (friendshipId, eventId, payload) => {
  const body = typeof payload === 'string' ? { text: payload } : payload;
  const result = await api.patch(`/friendships/${friendshipId}/messages/${eventId}`, body);
  invalidateResource(timelineCacheKey(friendshipId));
  return result;
};
export const toggleDuoMute = async (friendshipId) => {
  const result = await api.post(`/friendships/${friendshipId}/mute`, {});
  invalidateResource(timelineCacheKey(friendshipId));
  return result;
};
export const deleteContractMessage = async (friendshipId, eventId) => {
  const result = await api.delete(`/friendships/${friendshipId}/messages/${eventId}`);
  invalidateResource(timelineCacheKey(friendshipId));
  invalidateResource(storyCacheKey(friendshipId));
  return result;
};
export const claimPersonalInvite = async (token) => {
  const result = await api.post('/friendships/claim-invite', { token });
  invalidateResource(RESOURCE_KEYS.bootstrap);
  invalidateResource(RESOURCE_KEYS.friendships);
  return result;
};

export const pingDuoPresence = (friendshipId, typing = false) => (
  api.post(`/friendships/${friendshipId}/presence`, { typing: Boolean(typing) })
);

export const markContractTimelineRead = async (friendshipId, eventIds) => {
  await api.post(`/friendships/${friendshipId}/timeline/read`, { eventIds });
  invalidateResource(RESOURCE_KEYS.notifications);
  invalidateResource(RESOURCE_KEYS.bootstrap);
  window.dispatchEvent(new Event('hakoware-notifications-read'));
};

export const peekDuoStory = (friendshipId) => (friendshipId ? peekResource(storyCacheKey(friendshipId)) : null);
export const getDuoStory = (friendshipId, { force = false } = {}) => fetchResource(
  storyCacheKey(friendshipId),
  () => api.get(`/friendships/${friendshipId}/story`),
  { ttl: 20000, force }
);

export const saveDuoKeepsake = async (friendshipId, payload) => {
  const result = await api.post(`/friendships/${friendshipId}/keepsakes`, payload);
  invalidateResource(storyCacheKey(friendshipId));
  invalidateResource(RESOURCE_KEYS.bootstrap);
  return result;
};

export const removeDuoKeepsake = async (friendshipId, keepsakeId) => {
  const result = await api.delete(`/friendships/${friendshipId}/keepsakes/${keepsakeId}`);
  invalidateResource(storyCacheKey(friendshipId));
  invalidateResource(RESOURCE_KEYS.bootstrap);
  return result;
};

export const sealDuoCapsule = async (friendshipId, payload) => {
  const result = await api.post(`/friendships/${friendshipId}/capsules`, payload);
  invalidateResource(storyCacheKey(friendshipId));
  invalidateResource(RESOURCE_KEYS.bootstrap);
  if (payload?.twoKey) invalidateResource(RESOURCE_KEYS.aura);
  return result;
};

export const openDuoCapsule = async (friendshipId, capsuleId) => {
  const result = await api.post(`/friendships/${friendshipId}/capsules/${capsuleId}/open`, {});
  invalidateResource(storyCacheKey(friendshipId));
  invalidateResource(RESOURCE_KEYS.bootstrap);
  return result;
};

export const sendCarePostcard = async (friendshipId, payload) => {
  const result = await api.post(`/friendships/${friendshipId}/postcards`, payload);
  invalidateContractBounty(friendshipId);
  invalidateResource(timelineCacheKey(friendshipId));
  invalidateResource(storyCacheKey(friendshipId));
  invalidateResource(RESOURCE_KEYS.bootstrap);
  return result;
};

export const reactToContractMessage = (friendshipId, eventId, emoji) => (
  api.post(`/friendships/${friendshipId}/messages/${eventId}/react`, { emoji })
);

export const setDuoMood = (friendshipId, mood) => (
  api.post(`/friendships/${friendshipId}/mood`, { mood })
);

export const answerWeeklyReflection = async (friendshipId, text) => {
  const result = await api.post(`/friendships/${friendshipId}/reflection`, { text });
  invalidateResource(RESOURCE_KEYS.bootstrap);
  return result;
};

export const pinWeeklyReflection = async (friendshipId) => {
  const result = await api.post(`/friendships/${friendshipId}/reflection/pin`, {});
  invalidateResource(RESOURCE_KEYS.bootstrap);
  return result;
};

export const sendDuoGift = async (friendshipId, payload) => {
  const result = await api.post(`/friendships/${friendshipId}/gifts`, payload);
  invalidateResource(RESOURCE_KEYS.bootstrap);
  invalidateResource(RESOURCE_KEYS.aura);
  return result;
};

export const leaveCoffeeOnTable = async (friendshipId) => {
  const result = await api.post(`/friendships/${friendshipId}/coffee`, {});
  return result;
};

export const activateDuoPause = async (friendshipId, note = '') => {
  const result = await api.post(`/friendships/${friendshipId}/pause`, { note });
  invalidateResource(timelineCacheKey(friendshipId));
  invalidateResource(RESOURCE_KEYS.bootstrap);
  return result;
};

export const resumeDuoPause = async (friendshipId) => {
  const result = await api.delete(`/friendships/${friendshipId}/pause`);
  invalidateResource(timelineCacheKey(friendshipId));
  invalidateResource(RESOURCE_KEYS.bootstrap);
  return result;
};

export const startDuoBreather = async (friendshipId) => {
  const result = await api.post(`/friendships/${friendshipId}/breather`, {});
  invalidateResource(timelineCacheKey(friendshipId));
  invalidateResource(RESOURCE_KEYS.bootstrap);
  return result;
};

export const sendPeaceOffering = async (friendshipId, payload) => {
  const result = await api.post(`/friendships/${friendshipId}/peace-offering`, payload);
  invalidateResource(timelineCacheKey(friendshipId));
  return result;
};

export const acceptPeaceOffering = async (friendshipId, eventId) => {
  const result = await api.post(`/friendships/${friendshipId}/peace-offering/${eventId}/accept`, {});
  invalidateResource(timelineCacheKey(friendshipId));
  invalidateResource(RESOURCE_KEYS.bootstrap);
  return result;
};

export const coverPartnerTab = async (friendshipId) => {
  const result = await api.post(`/friendships/${friendshipId}/cover-tab`, {});
  invalidateResource(timelineCacheKey(friendshipId));
  invalidateResource(RESOURCE_KEYS.bootstrap);
  invalidateResource(RESOURCE_KEYS.aura);
  return result;
};

export const startDuoMiniGame = async (friendshipId, kind, variant = null) => (
  api.post(`/friendships/${friendshipId}/minigame/start`, variant ? { kind, variant } : { kind })
);

export const submitDuoMiniGame = async (friendshipId, payload) => {
  const result = await api.post(`/friendships/${friendshipId}/minigame/submit`, payload);
  invalidateResource(RESOURCE_KEYS.bootstrap);
  invalidateResource(RESOURCE_KEYS.aura);
  return result;
};

export const addDuoPlan = (friendshipId, payload) => (
  api.post(`/friendships/${friendshipId}/plans`, payload)
);

export const togglePinDuoPlan = (friendshipId, planId) => (
  api.patch(`/friendships/${friendshipId}/plans/${planId}/pin`, {})
);

export const removeDuoPlan = (friendshipId, planId) => (
  api.delete(`/friendships/${friendshipId}/plans/${planId}`)
);

export const confirmDuoPlan = async (friendshipId, planId) => {
  const result = await api.post(`/friendships/${friendshipId}/plans/${planId}/complete`, {});
  if (result?.completed) {
    invalidateResource(RESOURCE_KEYS.bootstrap);
    invalidateResource(RESOURCE_KEYS.aura);
  }
  return result;
};

export const confirmStandaloneHangout = async (friendshipId, label = '') => {
  const result = await api.post(`/friendships/${friendshipId}/hangout`, { label });
  if (result?.completed) {
    invalidateResource(RESOURCE_KEYS.bootstrap);
    invalidateResource(RESOURCE_KEYS.aura);
  }
  return result;
};

export const addDuoSpecialDate = async (friendshipId, payload) => {
  const result = await api.post(`/friendships/${friendshipId}/special-dates`, payload);
  invalidateResource(RESOURCE_KEYS.bootstrap);
  return result;
};

export const removeDuoSpecialDate = async (friendshipId, dateId) => {
  const result = await api.delete(`/friendships/${friendshipId}/special-dates/${dateId}`);
  invalidateResource(RESOURCE_KEYS.bootstrap);
  return result;
};
