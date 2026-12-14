const STORAGE_KEY = 'hakoware_chat_size';

export const CHAT_SIZE_OPTIONS = [
  { id: 'compact', label: 'Compact', short: 'S' },
  { id: 'default', label: 'Default', short: 'M' },
  { id: 'large', label: 'Large', short: 'L' },
  { id: 'xl', label: 'XL', short: 'XL' }
];

const VALID_SIZES = new Set(CHAT_SIZE_OPTIONS.map((item) => item.id));

export const normalizeChatSize = (value) => (
  VALID_SIZES.has(value) ? value : 'default'
);

export const getChatSize = () => {
  try {
    return normalizeChatSize(localStorage.getItem(STORAGE_KEY));
  } catch {
    return 'default';
  }
};

export const applyChatSize = (value) => {
  const next = normalizeChatSize(value);
  if (typeof document !== 'undefined') {
    if (next === 'default') {
      document.documentElement.removeAttribute('data-chat-size');
    } else {
      document.documentElement.setAttribute('data-chat-size', next);
    }
  }
  return next;
};

export const setChatSize = (value) => {
  const next = applyChatSize(value);
  try {
    if (next === 'default') {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, next);
    }
  } catch {
    /* Optional storage persistence. */
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('hakoware-chat-size', { detail: next }));
  }
  return next;
};

export const initChatSize = () => applyChatSize(getChatSize());
