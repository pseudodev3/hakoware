import { api } from '../lib/api';
import { fetchResource, invalidateResource, peekResource } from '../lib/resourceCache';
import { getBountyMeta, getContractBounty, getHunterProfile } from './bountyService';
import { getMyGrudges, getPublicGrudges, getUserAura } from './auraService';
import { RESOURCE_KEYS } from './bootstrapService';
import { prefetchContractTimeline } from './friendshipService';
import { prefetchStrangerTable } from './strangerTableService';
import { prefetchConnectionChat, prefetchConnections } from './peopleService';
import { prefetchDuels } from './duelService';
import { getCardCollection, getPlayHub } from './cardService';

let modulePreloaders = [];

export const registerTabPreloaders = (loaders = []) => {
  modulePreloaders = loaders;
};

export const getArenaSnapshot = ({ force = false } = {}) => fetchResource(
  RESOURCE_KEYS.arena,
  async () => {
    const [bounties, shame, hunterProfile, meta, grudges] = await Promise.all([
      api.get('/bounties/active'),
      api.get('/users/leaderboard'),
      getHunterProfile(),
      getBountyMeta(),
      getPublicGrudges()
    ]);

    return {
      bounties: bounties || [],
      shame: shame || [],
      hunterProfile: hunterProfile || {},
      meta: meta || { pressureMoves: [], huntWindowHours: 12 },
      grudges: grudges || []
    };
  },
  { ttl: 20000, force }
);

export const peekArenaSnapshot = () => peekResource(RESOURCE_KEYS.arena);
export const invalidateArenaSnapshot = () => invalidateResource(RESOURCE_KEYS.arena);

export const getYouSnapshot = ({ force = false } = {}) => fetchResource(
  RESOURCE_KEYS.you,
  async () => {
    const [aura, grudges] = await Promise.all([
      getUserAura({ force }),
      getMyGrudges()
    ]);

    return {
      aura,
      grudges: grudges || []
    };
  },
  { ttl: 30000, force }
);

export const peekYouSnapshot = () => peekResource(RESOURCE_KEYS.you);
export const invalidateYouSnapshot = () => invalidateResource(RESOURCE_KEYS.you);

export const prefetchCheckinState = (friendships = []) => {
  const activeIds = [...new Set(
    (friendships || [])
      .filter((friendship) => friendship?.status === 'ACTIVE')
      .map((friendship) => friendship?._id || friendship?.id)
      .filter(Boolean)
  )];
  const bountyIds = [...new Set(
    (friendships || [])
      .filter((friendship) => friendship?.status === 'ACTIVE' && friendship?.season?.status !== 'COMPLETE')
      .map((friendship) => friendship?._id || friendship?.id)
      .filter(Boolean)
  )].slice(0, 8);
  const timelineIds = activeIds.slice(0, 8);

  if (!bountyIds.length && !timelineIds.length) return () => {};

  const run = () => {
    void Promise.allSettled([
      ...timelineIds.map((friendshipId) => prefetchContractTimeline(friendshipId)),
      ...bountyIds.map((friendshipId) => getContractBounty(friendshipId))
    ]);
  };

  const id = window.setTimeout(run, 40);
  return () => window.clearTimeout(id);
};

export const prefetchWarmTabs = () => {
  const run = () => {
    void Promise.allSettled([
      ...modulePreloaders.map((loader) => loader()),
      prefetchStrangerTable(),
      getYouSnapshot(),
      prefetchConnections().then((result) => {
        const recentChats = (result?.connections || [])
          .filter((item) => item?.status === 'CONNECTED' && item?.id)
          .slice(0, 4);
        if (recentChats.length) {
          void Promise.allSettled(recentChats.map((item) => prefetchConnectionChat(item.id)));
        }
      }),
      prefetchDuels(),
      getPlayHub(),
      getCardCollection(),
      getArenaSnapshot()
    ]);
  };

  if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
    const id = window.requestIdleCallback(run, { timeout: 700 });
    return () => window.cancelIdleCallback?.(id);
  }

  const id = window.setTimeout(run, 120);
  return () => window.clearTimeout(id);
};
