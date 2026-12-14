export const QUICK_REACTION_EMOJIS = ['❤️', '🥹', '😂', '☕'];

export const CUSTOM_REACTION_PRESETS = [
  '🔥', '😭', '💀', '🫶', '🥰', '🤣',
  '👏', '🙌', '😮', '🤔', '👀', '🫡',
  '✨', '🎉', '💯', '🙏', '🤝', '🫂',
  '😴', '🫠', '😤', '🥳', '🧋', '🍕'
];

const RECENT_STORAGE_KEY = 'hakoware:recent-react-emojis';
const MAX_RECENT_EMOJIS = 6;
const EMOJI_GRAPHEME_RE = /\p{Extended_Pictographic}|^[\u{1F1E6}-\u{1F1FF}]{2}$|^[#*0-9]\uFE0F?\u20E3$/u;
const DISALLOWED_CHARS_RE = /[\s\p{Cc}]/u;

const segmentGraphemes = (text) => {
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
    return Array.from(segmenter.segment(text), (part) => part.segment);
  }
  return Array.from(text);
};

export const extractSingleEmoji = (raw) => {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const segments = segmentGraphemes(trimmed);
  for (const seg of segments) {
    if (!seg || seg.length > 24 || DISALLOWED_CHARS_RE.test(seg)) continue;
    if (EMOJI_GRAPHEME_RE.test(seg)) return seg;
  }
  return null;
};

export const isValidSingleEmoji = (raw) => {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 24 || DISALLOWED_CHARS_RE.test(trimmed)) return false;
  const segments = segmentGraphemes(trimmed);
  return segments.length === 1 && EMOJI_GRAPHEME_RE.test(segments[0]);
};

export const readRecentEmojis = () => {
  if (typeof localStorage === 'undefined') return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_STORAGE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((emoji) => isValidSingleEmoji(emoji)).slice(0, MAX_RECENT_EMOJIS);
  } catch {
    return [];
  }
};

export const rememberRecentEmoji = (emoji) => {
  if (!isValidSingleEmoji(emoji) || QUICK_REACTION_EMOJIS.includes(emoji)) return readRecentEmojis();
  const next = [emoji, ...readRecentEmojis().filter((item) => item !== emoji)].slice(0, MAX_RECENT_EMOJIS);
  try {
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* Storage is optional. */
  }
  return next;
};
