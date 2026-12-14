const { createHash } = require('node:crypto');

const DAY_MS = 86400000;

const REACTION_EMOJIS = Object.freeze(['❤️', '🥹', '😂', '☕']);
const graphemeSegmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
const EMOJI_GRAPHEME_RE = /\p{Extended_Pictographic}|^[\u{1F1E6}-\u{1F1FF}]{2}$|^[#*0-9]\uFE0F?\u20E3$/u;
const DISALLOWED_EMOJI_CHARS_RE = /[\s\p{Cc}]/u;

const normalizeReactionEmoji = (raw) => {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 24 || DISALLOWED_EMOJI_CHARS_RE.test(trimmed)) return null;
  const segments = Array.from(graphemeSegmenter.segment(trimmed), (part) => part.segment);
  if (segments.length !== 1) return null;
  const grapheme = segments[0];
  if (!EMOJI_GRAPHEME_RE.test(grapheme)) return null;
  return grapheme;
};

const MOOD_OPTIONS = Object.freeze([
  { id: 'COZY', label: 'Cozy', emoji: '☕', tone: 'tangerine' },
  { id: 'HEADS_DOWN', label: 'Heads down', emoji: '🎧', tone: 'sky' },
  { id: 'NEED_LAUGH', label: 'Need a laugh', emoji: '✨', tone: 'berry' },
  { id: 'LOW_BATTERY', label: 'Low battery', emoji: '🌙', tone: 'honey' },
  { id: 'UP_FOR_COFFEE', label: 'Up to chat', emoji: '🌿', tone: 'matcha' }
]);

const DUO_GIFTS = Object.freeze([
  { id: 'MATCHA_DROP', label: 'Matcha & Pastry Drop', description: 'Drop a warm cafe treat straight into your chat.', cost: 25, xp: 15, tone: 'matcha' },
  { id: 'GOLD_WAX_SEAL', label: 'Gold Wax Seal', description: 'Stamp a collector seal onto your shared shelf.', cost: 35, xp: 20, tone: 'honey' },
  { id: 'POLAROID_PACK', label: 'Polaroid Stamp Pack', description: 'Celebrate your friendship story together.', cost: 40, xp: 25, tone: 'berry' },
  { id: 'ESPRESSO_BOOTH', label: 'Candlelit Booth Treat', description: 'Treat your Duo to an evening booth moment.', cost: 50, xp: 30, tone: 'tangerine' }
]);

const WEEKLY_PROMPTS = Object.freeze([
  'Highlight of your week in one line?',
  'What’s one small thing you’re quietly grateful for right now?',
  'What song, show, or meal carried you this week?',
  'If we had a free Sunday afternoon together, what are we doing?',
  'What’s something that surprised you in a good way lately?',
  'One tiny win from this week you didn’t celebrate yet?',
  'What’s been taking up the most space in your head lately?',
  'Something ordinary that made you smile this week?',
  'What are you looking forward to next week?',
  'If you could pause one moment from the past few days, which one?',
  'What kind of energy are you bringing into the weekend?',
  'One thing you wish more people noticed about how you’ve been showing up?'
]);

const id = (value) => String(value?._id || value || '');

const isoWeekKey = (date = new Date()) => {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((target - yearStart) / DAY_MS) + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
};

const weeklyPromptFor = (friendshipId, weekKey) => {
  const hash = createHash('sha256').update(`hakoware:weekly:${id(friendshipId)}:${weekKey}`).digest();
  return WEEKLY_PROMPTS[hash[0] % WEEKLY_PROMPTS.length];
};

const serializeReactions = (raw, viewerId) => {
  if (!raw || typeof raw !== 'object') return [];
  const counts = new Map();
  const viewerKey = id(viewerId);
  for (const [userId, emoji] of Object.entries(raw)) {
    const valid = normalizeReactionEmoji(emoji);
    if (!valid) continue;
    const entry = counts.get(valid) || { emoji: valid, count: 0, mine: false };
    entry.count += 1;
    if (String(userId) === viewerKey) entry.mine = true;
    counts.set(valid, entry);
  }
  const ordered = [];
  for (const emoji of REACTION_EMOJIS) {
    if (counts.has(emoji)) {
      ordered.push(counts.get(emoji));
      counts.delete(emoji);
    }
  }
  const custom = [...counts.values()].sort((a, b) => b.count - a.count);
  return [...ordered, ...custom];
};

const activeMoodSlot = (slot, now = new Date()) => {
  if (!slot?.mood || !slot?.updatedAt) return null;
  if (now.getTime() - new Date(slot.updatedAt).getTime() > DAY_MS) return null;
  const info = MOOD_OPTIONS.find((item) => item.id === slot.mood);
  if (!info) return null;
  return { ...info, updatedAt: slot.updatedAt };
};

const serializeMoods = (friendship, viewerId, now = new Date()) => {
  const isUser1 = id(friendship.user1) === id(viewerId);
  const mineSlot = isUser1 ? friendship.moods?.user1 : friendship.moods?.user2;
  const partnerSlot = isUser1 ? friendship.moods?.user2 : friendship.moods?.user1;
  return {
    mine: activeMoodSlot(mineSlot, now),
    partner: activeMoodSlot(partnerSlot, now)
  };
};

const serializeWeeklyReflection = (friendship, viewerId, now = new Date()) => {
  const weekKey = isoWeekKey(now);
  const stored = friendship.weeklyReflection;
  const isCurrent = stored && stored.weekKey === weekKey;
  const prompt = (isCurrent && stored.prompt) ? stored.prompt : weeklyPromptFor(friendship._id, weekKey);
  const isUser1 = id(friendship.user1) === id(viewerId);
  const myRaw = isCurrent ? (isUser1 ? stored.user1Answer : stored.user2Answer) : '';
  const partnerRaw = isCurrent ? (isUser1 ? stored.user2Answer : stored.user1Answer) : '';
  const myAnswer = myRaw ? String(myRaw).trim() : null;
  const partnerAnswered = Boolean(partnerRaw && String(partnerRaw).trim());
  const unlocked = Boolean(myAnswer && partnerAnswered);
  return {
    weekKey,
    prompt,
    myAnswer,
    partnerAnswered,
    partnerAnswer: unlocked ? String(partnerRaw).trim() : null,
    unlocked,
    pinned: Boolean(isCurrent && stored.pinned)
  };
};

module.exports = {
  REACTION_EMOJIS,
  normalizeReactionEmoji,
  MOOD_OPTIONS,
  DUO_GIFTS,
  WEEKLY_PROMPTS,
  isoWeekKey,
  weeklyPromptFor,
  serializeReactions,
  serializeMoods,
  serializeWeeklyReflection
};
