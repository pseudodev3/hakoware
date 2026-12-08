const { createHash } = require('node:crypto');
const Friendship = require('../models/Friendship');
const Connection = require('../models/SocialConnection');

const ADJECTIVES = Object.freeze([
  'Quiet', 'Still', 'Soft', 'Warm', 'Clear', 'Pale', 'Calm', 'Faint',
  'Kind', 'Slow', 'True', 'Near', 'Low', 'Light', 'Late', 'Deep',
  'Clean', 'Open', 'Brief', 'Silver', 'Linen', 'Cedar', 'Amber', 'Moss',
  'Slate', 'Ivory', 'Dusk', 'Nordic', 'Muted', 'Hollow', 'Paper', 'Velvet'
]);

const NOUNS = Object.freeze([
  'Rook', 'Vale', 'Reed', 'Glass', 'Signal', 'Harbor', 'Lantern', 'Ember',
  'Frame', 'Pebble', 'Thread', 'Drift', 'Shore', 'Grove', 'Echo', 'Arch',
  'Plume', 'Prism', 'Spire', 'Cove', 'Loom', 'Trace', 'Stone', 'Tide',
  'Bough', 'Field', 'Orbit', 'Spark', 'Kite', 'Finch', 'Note', 'Oath'
]);

const id = (value) => String(value?._id || value || '');

const maskFor = (userOrId) => {
  const raw = id(userOrId);
  if (!raw) {
    return {
      displayName: 'Quiet Guest',
      username: null,
      avatar: null,
      avatarFrame: 'plain',
      masked: true,
      maskSeed: '000000000000'
    };
  }
  const digest = createHash('sha256').update(`hakoware:quiet-mask:v1:${raw}`).digest();
  const adjective = ADJECTIVES[digest[0] % ADJECTIVES.length];
  const noun = NOUNS[digest[1] % NOUNS.length];
  const maskSeed = digest.subarray(2, 8).toString('hex');
  return {
    displayName: `${adjective} ${noun}`,
    username: null,
    avatar: null,
    avatarFrame: 'plain',
    masked: true,
    maskSeed
  };
};

const revealedPerson = (user) => {
  const mask = maskFor(user?._id);
  return {
    displayName: user?.displayName || 'Hakoware player',
    username: user?.username || null,
    avatar: user?.avatar || null,
    avatarFrame: user?.avatarFrame || 'plain',
    masked: false,
    maskName: mask.displayName,
    maskSeed: mask.maskSeed
  };
};

const personFor = (user, { revealed = false } = {}) => (
  revealed ? revealedPerson(user) : maskFor(user)
);

const isActiveFriend = async (userA, userB) => {
  const a = id(userA);
  const b = id(userB);
  if (!a || !b) return false;
  if (a === b) return true;
  return Boolean(await Friendship.exists({
    status: 'ACTIVE',
    $or: [
      { user1: a, user2: b },
      { user1: b, user2: a }
    ]
  }));
};

const knownUserIdsFor = async (viewerId) => {
  const viewer = id(viewerId);
  const known = new Set();
  if (!viewer) return known;
  known.add(viewer);

  const [friendships, connections] = await Promise.all([
    Friendship.find({
      status: 'ACTIVE',
      $or: [{ user1: viewer }, { user2: viewer }]
    }).select('user1 user2').lean(),
    Connection.find({
      participants: viewer,
      status: 'CONNECTED',
      'blockedBy.0': { $exists: false }
    }).select('participants').lean()
  ]);

  for (const friendship of friendships) {
    known.add(id(friendship.user1));
    known.add(id(friendship.user2));
  }
  for (const connection of connections) {
    for (const participant of connection.participants || []) {
      known.add(id(participant));
    }
  }
  return known;
};

module.exports = {
  maskFor,
  revealedPerson,
  personFor,
  isActiveFriend,
  knownUserIdsFor
};
