import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowDown, ArrowLeft, Bell, BellOff, Bookmark, Cake, Check, CheckCheck, ChevronDown, ChevronUp, Coffee, Copy, Gamepad2, Gift, HandCoins, Heart, HeartHandshake, ImagePlus, LoaderCircle, Lock, Mail, MapPin, MessageCircle, Mic, Moon, MoreHorizontal, MoreVertical, Palette, Pencil, Plus, Reply, ScrollText, Search, Send, ShieldCheck, SmilePlus, Sparkles, Trash2, X } from 'lucide-react';
import { applyComposerFormatShortcut } from '../../../lib/chatFormat';
import { isRealtimeConnected, subscribeRealtime } from '../../../lib/realtimeClient';
import { useAuth } from '../../../contexts/AuthContext';
import { acceptPeaceOffering, activateDuoPause, coverPartnerTab, deleteContractMessage, editContractMessage, getContractTimeline, getDuoStory, leaveCoffeeOnTable, markContractTimelineRead, peekContractTimeline, pingDuoPresence, reactToContractMessage, resumeDuoPause, saveDuoKeepsake, seedContractTimeline, sendContractMessage, sendPeaceOffering, setDuoMood, toggleDuoMute } from '../../../services/friendshipService';
import { decryptEnvelope, encryptForPeer, getDuoSafetyNumber, getE2eeSnapshot, getPeerE2eeKey, unlockE2eeWithSecret } from '../../../services/e2eeService';
import { formatPresenceStatus } from '../../../lib/chatPresence';
import { QUICK_REACTION_EMOJIS } from '../../../lib/customEmoji';
import { UserAvatar } from '../../../shared/components/UserAvatar';
import { ChatMessageText } from '../../../shared/components/ChatMessageText';
import { ChatPhoto } from '../../../shared/components/ChatPhoto';
import { CustomEmojiPicker } from '../../../shared/components/CustomEmojiPicker';
import { prepareChatPhoto, uploadChatPhoto } from '../../../lib/chatPhoto';
import { DuoCover } from '../../../shared/components/DuoIdentity';
import { ContractDetails } from './ContractDetails';
import { DuoStoryDrawer } from './DuoStoryDrawer';
import { DuoPlansPanel } from './DuoPlansPanel';
import { CarePostcardSheet } from './CarePostcardSheet';
import { DuoGiftSheet } from './DuoGiftSheet';
import { DuoMiniGameCard } from './DuoMiniGameCard';
import { canCheckin, friendSummary, getContractSides } from '../contractState';
import { VoiceMessage, VoiceMessageComposer } from './VoiceMessage';
import './FriendSpace.css';
import './DuoCare.css';
import { duoStyle } from '../../../lib/duoIdentity';
import { showGameMoment } from '../../../lib/gameMoments';
import { playGameSound } from '../../../lib/gameSounds';
import { useLanguage } from '../../../i18n/LanguageContext';

const mergeItems = (old, next) => [...new Map([...old, ...next].map((item) => [item.id, item])).values()]
  .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt) || String(a.id).localeCompare(String(b.id)));
const dateLabel = (value, lang, t) => {
  const date = new Date(value); const today = new Date(); const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return t('Today');
  if (date.toDateString() === yesterday.toDateString()) return t('Yesterday');
  return date.toLocaleDateString(lang === 'zh' ? 'zh-CN' : undefined, { month: 'short', day: 'numeric', year: date.getFullYear() !== today.getFullYear() ? 'numeric' : undefined });
};
const messageTypes = new Set(['MESSAGE', 'CHECKIN_REPLY']);
const routineTypes = new Set(['CHECKIN', 'CHECKIN_REACTION', 'POKE', 'DUO_IDENTITY_CHANGED', 'BANKRUPTCY_RECOVERY_STARTED', 'BANKRUPTCY_RECOVERED', 'CONTRACT_CREATED', 'CONTRACT_ACCEPTED', 'SEASON_STARTED', 'KEEPSAKE_SAVED', 'CAPSULE_SEALED', 'WEEKLY_REFLECTION_UNLOCKED', 'COFFEE_LEFT', 'LOW_BATTERY_PAUSED', 'LOW_BATTERY_RESUMED', 'BREATHER_STARTED', 'TAB_COVERED', 'MINIGAME_COMPLETED', 'HANGOUT_CONFIRMED']);
const messagesTogether = (first, second) => {
  if (!first || !second || !messageTypes.has(first.type) || !messageTypes.has(second.type) || first.mine !== second.mine) return false;
  const earlier = new Date(first.createdAt), later = new Date(second.createdAt);
  const gap = later - earlier;
  return gap >= 0 && gap < 5 * 60 * 1000 && earlier.toDateString() === later.toDateString();
};
const EMPTY_ROOM = { items: [], nextCursor: null, hasMore: false, focusItem: null, checkin: null, moods: { mine: null, partner: null }, miniGame: null, plans: null };
const EDIT_WINDOW_MS = 15 * 60 * 1000;
const canEditItem = (item) => Boolean(
  item?.mine
  && !item.deleted
  && !item.e2eeLocked
  && !item.e2eePending
  && item.type === 'MESSAGE'
  && item.text
  && !item.voice
  && Date.now() - new Date(item.createdAt).getTime() <= EDIT_WINDOW_MS
);
const e2eeEnvelopeKey = (itemId, env, prefix = 'msg') => (
  env?.iv && env?.ct ? `${prefix}:${itemId}:${env.iv}:${env.ct}` : null
);
const computeUnreadAnchor = (social) => {
  const unseenMsgs = (social?.unseenActivity || []).filter((entry) => entry.type === 'MESSAGE' || entry.type === 'CARE_POSTCARD');
  if (!unseenMsgs.length) return null;
  const oldest = unseenMsgs.slice().sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))[0];
  return oldest?.id || null;
};
const WARM_REACTIONS = QUICK_REACTION_EMOJIS;
const MOOD_COASTERS = [
  { id: 'COZY', label: 'Cozy', emoji: '☕', tone: 'tangerine' },
  { id: 'HEADS_DOWN', label: 'Heads down', emoji: '🎧', tone: 'sky' },
  { id: 'NEED_LAUGH', label: 'Need a laugh', emoji: '✨', tone: 'berry' },
  { id: 'LOW_BATTERY', label: 'Low battery', emoji: '🌙', tone: 'honey' },
  { id: 'UP_FOR_COFFEE', label: 'Up to chat', emoji: '🌿', tone: 'matcha' }
];
const LOW_BATTERY_SIGNALS = [
  'Recharging, not mad at you',
  'Heads down for a couple days, back soon',
  'Low social battery, still care about you'
];
const PEACE_OFFERING_STARTERS = [
  'I’ve been off lately, can we reset?',
  'Didn’t mean for things to feel weird between us.',
  'Missed you. Want to start fresh this week?'
];
const CONVERSATION_SPARKS = [
  'What’s been taking up most of your headspace this week?',
  'Best thing you’ve eaten or drank lately?',
  'What’s one small win you didn’t celebrate yet?',
  'Send me a song that fits today’s exact mood.',
  'What’s something you’re quietly looking forward to?',
  'If we had a free hour at a cafe right now, what are we talking about?',
  'What made you genuinely laugh recently?',
  'How are you actually doing, not the quick version?'
];
const readDraft = (key) => { try { return localStorage.getItem(key) || ''; } catch { return ''; } };

export const FriendSpace = ({ friendship, currentUserId, socialState, focusEventId, initialContract = false, onBack, onAction, onRefresh, onActivitySeen }) => {
  const { user: authUser } = useAuth();
  const { lang, t } = useLanguage();
  const id = friendship._id || friendship.id;
  const { partner } = getContractSides(friendship, currentUserId);
  const partnerId = String(partner?._id || partner?.id || partner?.uid || '');
  const summary = friendSummary(friendship, currentUserId, t);
  const [panel, setPanel] = useState(initialContract ? 'contract' : 'chat');
  const contractOpen = panel === 'contract';
  const storyOpen = panel === 'story';
  const plansOpen = panel === 'plans';
  const overlayOpen = panel !== 'chat';
  const overlayOpenRef = useRef(overlayOpen);
  overlayOpenRef.current = overlayOpen;
  const [e2eeState, setE2eeState] = useState(() => getE2eeSnapshot());
  const [e2eeActive, setE2eeActive] = useState(false);
  const [safetyNumber, setSafetyNumber] = useState(null);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [decryptedMap, setDecryptedMap] = useState(() => ({}));
  const decryptedMapRef = useRef(decryptedMap);
  decryptedMapRef.current = decryptedMap;
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [unlockKind, setUnlockKind] = useState('password');
  const [unlockSecret, setUnlockSecret] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCursor, setSearchCursor] = useState(0);
  const searchInputRef = useRef(null);
  const [unreadAnchorId, setUnreadAnchorId] = useState(() => computeUnreadAnchor(socialState));
  const [muted, setMuted] = useState(() => Boolean(peekContractTimeline(id)?.muted));
  const [muteBusy, setMuteBusy] = useState(false);
  const [postcardOpen, setPostcardOpen] = useState(false);
  const [giftOpen, setGiftOpen] = useState(false);
  const [coffeeBusy, setCoffeeBusy] = useState(false);
  const [coffeeSent, setCoffeeSent] = useState(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [keepingId, setKeepingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [actionMenu, setActionMenu] = useState(null);
  const [customEmojiOpen, setCustomEmojiOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [replyTo, setReplyTo] = useState(null);
  const [editingItem, setEditingItem] = useState(null);
  const [editBusy, setEditBusy] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [swipeState, setSwipeState] = useState({ id: null, dx: 0 });
  const swipeTouchRef = useRef(null);
  const [jumpHighlightId, setJumpHighlightId] = useState(null);
  const initialCachedRoom = peekContractTimeline(id);
  const [presence, setPresence] = useState(() => initialCachedRoom?.presence || null);
  const [moodPickerOpen, setMoodPickerOpen] = useState(false);
  const [moodBusy, setMoodBusy] = useState(false);
  const [pauseTrayOpen, setPauseTrayOpen] = useState(false);
  const [pauseSignal, setPauseSignal] = useState(LOW_BATTERY_SIGNALS[0]);
  const [pauseBusy, setPauseBusy] = useState(false);
  const [peaceTrayOpen, setPeaceTrayOpen] = useState(false);
  const [peaceText, setPeaceText] = useState(PEACE_OFFERING_STARTERS[0]);
  const [peaceBusy, setPeaceBusy] = useState(false);
  const [acceptingPeaceId, setAcceptingPeaceId] = useState(null);
  const [tabTrayOpen, setTabTrayOpen] = useState(false);
  const [tabBusy, setTabBusy] = useState(false);
  const [miniGameOpen, setMiniGameOpen] = useState(false);
  const [room, setRoom] = useState(() => initialCachedRoom || EMPTY_ROOM);
  const [loading, setLoading] = useState(() => !initialCachedRoom);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState(false);
  const draftKey = `hakoware:message-draft:${currentUserId}:${id}`;
  const [draft, setDraft] = useState(() => readDraft(draftKey).slice(0, 1000));
  const [attachedPhoto, setAttachedPhoto] = useState(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [pendingMessages, setPendingMessages] = useState([]);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [newUpdates, setNewUpdates] = useState(false);
  const listRef = useRef(null);
  const listHeightRef = useRef(null);
  const composerRef = useRef(null);
  const photoInputRef = useRef(null);
  const backRef = useRef(null);
  const callbacks = useRef({ onAction, onRefresh, onActivitySeen });
  callbacks.current = { onAction, onRefresh, onActivitySeen };
  const aliveRef = useRef(true);
  const requestRef = useRef(0);
  const initialRef = useRef(true);
  const nearBottomRef = useRef(true);
  const followPreview = useCallback(() => {
    if (nearBottomRef.current && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, []);
  const scrollRef = useRef(null);
  const acknowledged = useRef(new Set());
  const pendingReads = useRef(new Set());
  const readBusy = useRef(false);
  const sendQueueRef = useRef([]);
  const drainingRef = useRef(false);
  const roomRef = useRef(room);
  const milestoneHistory = useRef(null);
  const typingActiveRef = useRef(false);
  const lastTypingPingRef = useRef(0);
  const typingStopTimerRef = useRef(null);
  const prevPartnerTypingRef = useRef(false);
  const jumpTimerRef = useRef(null);
  useEffect(() => { milestoneHistory.current = null; }, [id, currentUserId]);
  useEffect(() => () => {
    if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
  }, []);
  const closeActionMenu = useCallback(() => {
    setActionMenu(null);
    setCustomEmojiOpen(false);
    setConfirmDeleteId(null);
  }, []);
  useEffect(() => {
    if (!actionMenu) return undefined;
    const onPointerDown = (event) => {
      if (event.target.closest('[data-action-menu], [data-action-trigger]')) return;
      closeActionMenu();
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') closeActionMenu();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [actionMenu, closeActionMenu]);
  useEffect(() => {
    if (!headerMenuOpen) return undefined;
    const onPointerDown = (event) => {
      if (event.target.closest('[data-header-menu], [data-header-menu-trigger]')) return;
      setHeaderMenuOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setHeaderMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [headerMenuOpen]);
  useEffect(() => {
    if (loading) return;
    const previous = milestoneHistory.current;
    milestoneHistory.current = new Set(room.items.map(item => item.id));
    if (!previous) return;
    const newest = room.items.filter(item => item.milestone && !previous.has(item.id) && Date.now() - new Date(item.createdAt).getTime() < 60000).at(-1);
    if (newest) showGameMoment({ userId: currentUserId, contractId: id, eventId: newest.id, type: newest.type, milestone: newest.milestone, automatic: true });
  }, [room.items, loading, currentUserId, id]);
  roomRef.current = room;
  const conversationTop = useRef(0);
  useEffect(() => {
    try { if (draft) localStorage.setItem(draftKey, draft); else localStorage.removeItem(draftKey); } catch { /* Sending remains available when storage is unavailable. */ }
  }, [draft, draftKey]);
  useLayoutEffect(() => {
    if (nearBottomRef.current && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [draft, voiceOpen, panel, pendingMessages, presence?.typing, replyTo]);
  useEffect(() => {
    const list = listRef.current;
    if (!list || overlayOpen || !window.ResizeObserver) return undefined;
    const observer = new ResizeObserver(() => {
      listHeightRef.current = list.clientHeight;
      if (nearBottomRef.current) list.scrollTop = list.scrollHeight;
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [overlayOpen]);
  const openPanel = (next) => {
    if (panel === 'chat' && next !== 'chat') conversationTop.current = listRef.current?.scrollTop || 0;
    if (panel !== 'chat' && next === 'chat') scrollRef.current = nearBottomRef.current ? { bottom: true } : { restore: conversationTop.current };
    setPanel(next);
  };
  const openContract = (open) => openPanel(open ? 'contract' : 'chat');

  const acknowledge = useCallback((items, visibleMessages = false) => {
    const unseen = items.filter((item) => (item.type !== 'MESSAGE' || visibleMessages) && !acknowledged.current.has(item.id));
    if (!unseen.length) return;
    unseen.forEach((item) => acknowledged.current.add(item.id));
    callbacks.current.onActivitySeen?.(unseen);
    unseen.filter((item) => item.type === 'MESSAGE' && !item.mine).forEach((item) => pendingReads.current.add(item.id));
  }, []);
  const syncReads = useCallback(() => {
    const ids = [...pendingReads.current].slice(0, 50);
    if (!ids.length || readBusy.current) return;
    readBusy.current = true;
    void markContractTimelineRead(id, ids).then(() => ids.forEach((eventId) => pendingReads.current.delete(eventId))).catch(() => {}).finally(() => { readBusy.current = false; });
  }, [id]);
  const load = useCallback(async () => {
    const request = ++requestRef.current;
    try {
      const data = await getContractTimeline(id, { focus: focusEventId });
      if (!aliveRef.current || request !== requestRef.current) return;
      if (initialRef.current) {
        scrollRef.current = { initial: true };
        initialRef.current = false;
      } else if (nearBottomRef.current) scrollRef.current = { bottom: true };
      setRoom((previous) => ({ ...data, items: mergeItems(previous.items, data.items), nextCursor: previous.hasMore ? previous.nextCursor : data.nextCursor, hasMore: previous.hasMore || data.hasMore }));
      if (typeof data.muted === 'boolean') setMuted(data.muted);
      if (data.presence) {
        prevPartnerTypingRef.current = Boolean(data.presence.typing);
        setPresence(data.presence);
      }
      if (!nearBottomRef.current && data.items.some((item) => !roomRef.current.items.some((old) => old.id === item.id))) setNewUpdates(true);
      if (nearBottomRef.current && !overlayOpenRef.current) acknowledge([...data.items, ...(data.focusItem ? [data.focusItem] : [])]);
      syncReads();
      setError('');
    } catch (err) { if (aliveRef.current && request === requestRef.current) { setError(err.message || 'Could not load your conversation'); if (err.status === 404 || err.status === 403) setUnavailable(true); } }
    finally { if (aliveRef.current && request === requestRef.current) setLoading(false); }
  }, [id, focusEventId, acknowledge, syncReads]);
  useEffect(() => {
    const syncE2ee = (event) => setE2eeState(event?.detail || getE2eeSnapshot());
    window.addEventListener('hakoware-e2ee-change', syncE2ee);
    return () => window.removeEventListener('hakoware-e2ee-change', syncE2ee);
  }, []);
  useEffect(() => {
    setUnreadAnchorId(computeUnreadAnchor(socialState));
    setSearchOpen(false);
    setSearchQuery('');
    setSafetyOpen(false);
    setUnlockOpen(false);
    setUnlockError('');
    setUnlockSecret('');
    setPauseTrayOpen(false);
    setPauseSignal(LOW_BATTERY_SIGNALS[0]);
    setPeaceTrayOpen(false);
    setPeaceText(PEACE_OFFERING_STARTERS[0]);
    setTabTrayOpen(false);
    setMuted(Boolean(peekContractTimeline(id)?.muted));
  }, [id]);
  useEffect(() => {
    if (!partnerId) {
      setE2eeActive(false);
      setSafetyNumber(null);
      return undefined;
    }
    let active = true;
    void (async () => {
      const peer = await getPeerE2eeKey(partnerId);
      if (!active) return;
      const ready = Boolean(e2eeState.status === 'ready' && peer?.publicKey);
      setE2eeActive(ready);
      if (ready) {
        const num = await getDuoSafetyNumber(partnerId);
        if (active) setSafetyNumber(num);
      } else {
        setSafetyNumber(null);
      }
    })();
    return () => { active = false; };
  }, [partnerId, e2eeState.status, e2eeState.publicKey]);
  useEffect(() => {
    const targets = [...room.items, ...(room.focusItem ? [room.focusItem] : [])];
    const jobs = [];
    for (const entry of targets) {
      if (!entry || entry.deleted) continue;
      if (entry.e2ee) {
        const cacheKey = e2eeEnvelopeKey(entry.id, entry.e2ee, 'msg');
        const existing = cacheKey ? decryptedMapRef.current[cacheKey] : null;
        if (cacheKey && !existing?.ok) {
          jobs.push({
            cacheKey,
            envelope: entry.e2ee,
            senderId: entry.mine ? String(currentUserId) : partnerId
          });
        }
      }
      if (entry.replyTo?.e2ee && !entry.replyTo.deleted) {
        const replyKey = e2eeEnvelopeKey(entry.id, entry.replyTo.e2ee, 'reply');
        const existing = replyKey ? decryptedMapRef.current[replyKey] : null;
        if (replyKey && !existing?.ok) {
          jobs.push({
            cacheKey: replyKey,
            envelope: entry.replyTo.e2ee,
            senderId: entry.replyTo.mine ? String(currentUserId) : partnerId
          });
        }
      }
    }
    if (!jobs.length) return undefined;
    let active = true;
    void (async () => {
      const updates = {};
      for (const job of jobs) {
        const res = await decryptEnvelope({
          userId: currentUserId,
          scopeId: id,
          senderId: job.senderId,
          envelope: job.envelope
        });
        if (!active) return;
        updates[job.cacheKey] = res;
      }
      if (active && Object.keys(updates).length) {
        setDecryptedMap((prev) => ({ ...prev, ...updates }));
      }
    })();
    return () => { active = false; };
  }, [room.items, room.focusItem, id, currentUserId, partnerId, e2eeState.status, e2eeState.publicKey]);
  const resolveItem = useCallback((raw) => {
    if (!raw) return raw;
    let resolvedText = raw.text;
    let e2eeLocked = false;
    let e2eePending = false;
    if (raw.e2ee && !raw.deleted) {
      const key = e2eeEnvelopeKey(raw.id, raw.e2ee, 'msg');
      const entry = key ? decryptedMap[key] : null;
      if (entry?.ok) {
        resolvedText = entry.text;
      } else if (entry?.locked || e2eeState.status === 'locked' || e2eeState.status === 'unsupported') {
        resolvedText = '';
        e2eeLocked = true;
      } else {
        resolvedText = '';
        e2eePending = true;
      }
    }
    let resolvedReplyTo = raw.replyTo;
    if (raw.replyTo?.e2ee && !raw.replyTo.deleted) {
      const rKey = e2eeEnvelopeKey(raw.id, raw.replyTo.e2ee, 'reply');
      const rEntry = rKey ? decryptedMap[rKey] : null;
      resolvedReplyTo = {
        ...raw.replyTo,
        text: rEntry?.ok ? rEntry.text : t('Encrypted message')
      };
    }
    if (resolvedText === raw.text && resolvedReplyTo === raw.replyTo && !e2eeLocked && !e2eePending && !raw.e2ee) {
      return raw;
    }
    return {
      ...raw,
      text: resolvedText,
      replyTo: resolvedReplyTo,
      e2eeLocked,
      e2eePending,
      e2eeEncrypted: Boolean(raw.e2ee)
    };
  }, [decryptedMap, e2eeState.status, t]);
  const resolvedItems = useMemo(() => room.items.map(resolveItem), [room.items, resolveItem]);
  const resolvedFocusItem = useMemo(() => (room.focusItem ? resolveItem(room.focusItem) : null), [room.focusItem, resolveItem]);
  const hasLockedMessages = useMemo(
    () => resolvedItems.some((item) => item.e2eeLocked) || Boolean(resolvedFocusItem?.e2eeLocked),
    [resolvedItems, resolvedFocusItem]
  );
  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!searchOpen || !q) return [];
    return resolvedItems
      .filter((item) => !item.deleted && !item.e2eeLocked && messageTypes.has(item.type) && String(item.text || '').toLowerCase().includes(q))
      .map((item) => item.id);
  }, [searchOpen, searchQuery, resolvedItems]);
  const handleUnlockE2ee = async (event) => {
    event.preventDefault();
    if (unlockBusy || !unlockSecret.trim()) return;
    setUnlockBusy(true);
    setUnlockError('');
    try {
      await unlockE2eeWithSecret(currentUserId, unlockSecret.trim(), unlockKind);
      if (!aliveRef.current) return;
      setUnlockSecret('');
      setUnlockOpen(false);
      setDecryptedMap({});
    } catch (err) {
      if (aliveRef.current) setUnlockError(err.message || t('Could not unlock your messages.'));
    } finally {
      if (aliveRef.current) setUnlockBusy(false);
    }
  };
  const handleToggleMute = async () => {
    if (muteBusy) return;
    setMuteBusy(true);
    try {
      const result = await toggleDuoMute(id);
      if (!aliveRef.current) return;
      const nextMuted = Boolean(result?.muted);
      setMuted(nextMuted);
      setRoom((previous) => {
        const next = { ...previous, muted: nextMuted };
        seedContractTimeline(id, next);
        return next;
      });
    } catch (err) {
      if (aliveRef.current) setError(err.message || t('Could not update alert settings.'));
    } finally {
      if (aliveRef.current) setMuteBusy(false);
    }
  };
  useEffect(() => {
    initialRef.current = true;
    nearBottomRef.current = true;
    setPanel(initialContract ? 'contract' : 'chat');
  }, [focusEventId, initialContract]);
  useEffect(() => {
    aliveRef.current = true; backRef.current?.focus({ preventScroll: true });
    const cached = peekContractTimeline(id);
    if (cached) {
      setRoom(cached);
      if (cached.presence) setPresence(cached.presence);
      setLoading(false);
      scrollRef.current = { initial: true };
    }
    setReplyTo(null);
    setEditingItem(null);
    closeActionMenu();
    void load();
    void getDuoStory(id).catch(() => {});
    const refresh = () => { if (document.visibilityState === 'visible') void load(); };
    const onIncoming = (event) => {
      if (event.detail?.contractKey && event.detail.contractKey === friendship.contractKey) void load();
    };
    let timer = null;
    const schedulePoll = () => {
      if (timer) clearInterval(timer);
      const pollMs = isRealtimeConnected() ? 15000 : (miniGameOpen && !overlayOpen ? 3500 : 4500);
      timer = setInterval(refresh, pollMs);
    };
    const unsubscribeStream = subscribeRealtime(({ type, data }) => {
      if (!aliveRef.current) return;
      if (type === 'stream:ready') {
        schedulePoll();
        if (data?.reconnected) void load();
        return;
      }
      if (type === 'stream:closed') {
        schedulePoll();
        return;
      }
      if (String(data?.friendshipId || '') !== String(id)) return;
      if (type === 'duo:presence' && data?.presence) {
        const wasTyping = prevPartnerTypingRef.current;
        prevPartnerTypingRef.current = Boolean(data.presence.typing);
        setPresence(data.presence);
        if (wasTyping && !data.presence.typing) void load();
        return;
      }
      if (type === 'duo:read' && Array.isArray(data?.eventIds)) {
        const readSet = new Set(data.eventIds.map(String));
        setRoom((previous) => ({
          ...previous,
          items: previous.items.map((entry) => (
            entry.mine && readSet.has(String(entry.id))
              ? { ...entry, receipt: { status: 'READ', readAt: new Date().toISOString() } }
              : entry
          ))
        }));
        return;
      }
      if (['duo:message', 'duo:edit', 'duo:delete', 'duo:react', 'duo:game', 'duo:mood', 'duo:update'].includes(type)) {
        void load();
        if (type === 'duo:update' && data?.kind === 'story') {
          void getDuoStory(id, { force: true }).catch(() => {});
        }
      }
    });
    schedulePoll();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('hakoware-incoming-message', onIncoming);
    return () => { aliveRef.current = false; requestRef.current += 1; unsubscribeStream(); if (timer) clearInterval(timer); document.removeEventListener('visibilitychange', refresh); window.removeEventListener('focus', refresh); window.removeEventListener('online', refresh); window.removeEventListener('hakoware-incoming-message', onIncoming); };
  }, [id, load, miniGameOpen, overlayOpen, friendship.contractKey, closeActionMenu]);
  const sendPresencePing = useCallback((isTyping) => {
    if (!aliveRef.current || unavailable) return;
    void pingDuoPresence(id, isTyping).then((res) => {
      if (!aliveRef.current || !res?.presence) return;
      const wasTyping = prevPartnerTypingRef.current;
      prevPartnerTypingRef.current = Boolean(res.presence.typing);
      setPresence(res.presence);
      if (wasTyping && !res.presence.typing) void load();
    }).catch(() => {});
  }, [id, unavailable, load]);
  const stopTypingNow = useCallback(() => {
    if (typingStopTimerRef.current) {
      clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    if (typingActiveRef.current) {
      typingActiveRef.current = false;
      sendPresencePing(false);
    }
  }, [sendPresencePing]);
  const signalTyping = useCallback((nextValue) => {
    if (nextValue.trim().length > 0) {
      if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = setTimeout(() => {
        typingStopTimerRef.current = null;
        if (typingActiveRef.current) {
          typingActiveRef.current = false;
          sendPresencePing(false);
        }
      }, 3200);
      const now = Date.now();
      if (!typingActiveRef.current || now - lastTypingPingRef.current > 2200) {
        typingActiveRef.current = true;
        lastTypingPingRef.current = now;
        sendPresencePing(true);
      }
    } else {
      stopTypingNow();
    }
  }, [sendPresencePing, stopTypingNow]);
  useEffect(() => {
    if (unavailable || overlayOpen) return undefined;
    const tick = () => {
      if (document.visibilityState === 'visible') sendPresencePing(typingActiveRef.current);
    };
    const timer = setInterval(tick, 3000);
    return () => {
      clearInterval(timer);
      if (typingStopTimerRef.current) {
        clearTimeout(typingStopTimerRef.current);
        typingStopTimerRef.current = null;
      }
      if (typingActiveRef.current) {
        typingActiveRef.current = false;
        void pingDuoPresence(id, false).catch(() => {});
      }
    };
  }, [id, unavailable, overlayOpen, sendPresencePing]);
  useEffect(() => { if (!initialRef.current) void load(); }, [friendship.duoXP, friendship.user1Perspective?.lastInteraction, friendship.user2Perspective?.lastInteraction, load]);
  useLayoutEffect(() => {
    const list = listRef.current; const pending = scrollRef.current;
    if (!list || !pending || overlayOpen) return;
    if (pending.prepend) list.scrollTop = pending.top + list.scrollHeight - pending.height;
    else if (pending.restore !== undefined) list.scrollTop = pending.restore;
    else list.scrollTop = list.scrollHeight;
    scrollRef.current = null;
    if (pending.initial && focusEventId) {
      const target = Array.from(list.querySelectorAll('[data-friend-event]')).find((element) => element.dataset.friendEvent === focusEventId);
      if (target) { target.scrollIntoView({ block: 'center', behavior: 'instant' }); target.focus({ preventScroll: true }); }
    }
  }, [room.items, room.focusItem, overlayOpen, focusEventId]);
  const older = async () => {
    if (!room.nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const data = await getContractTimeline(id, { before: room.nextCursor });
      if (!aliveRef.current) return;
      const list = listRef.current;
      if (list) scrollRef.current = { prepend: true, top: list.scrollTop, height: list.scrollHeight };
      setRoom((previous) => ({ ...previous, items: mergeItems(data.items, previous.items), hasMore: data.hasMore, nextCursor: data.nextCursor }));
      acknowledge(data.items);
      setError('');
    } catch (err) { if (aliveRef.current) setError(err.message || 'Could not load older messages'); }
    finally { if (aliveRef.current) setLoadingOlder(false); }
  };
  useEffect(() => {
    if (!overlayOpen && !loading) { acknowledge(roomRef.current.items); syncReads(); }
  }, [overlayOpen, loading, acknowledge, syncReads]);
  useEffect(() => {
    const list = listRef.current;
    if (!list || overlayOpen || loading) return undefined;
    const items = [...room.items, ...(room.focusItem ? [room.focusItem] : [])];
    const observer = new IntersectionObserver((entries) => {
      if (document.visibilityState !== 'visible' || list.closest('[inert]')) return;
      const visible = entries.filter((entry) => entry.isIntersecting && entry.intersectionRect.height >= Math.min(entry.boundingClientRect.height, entry.rootBounds?.height || entry.boundingClientRect.height) * .5)
        .map((entry) => items.find((item) => item.id === entry.target.dataset.friendEvent)).filter(Boolean);
      acknowledge(visible, true);
      syncReads();
    }, { root: list, threshold: [0, .1, .25, .5, .6, 1] });
    list.querySelectorAll('[data-friend-event]').forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [room.items, room.focusItem, overlayOpen, loading, acknowledge, syncReads]);
  const send = async (payload) => {
    let result;
    try { result = await sendContractMessage(id, payload); }
    catch (err) { if (aliveRef.current && (err.status === 404 || err.status === 403)) setUnavailable(true); throw err; }
    if (!aliveRef.current) return;
    if (result.item?.checkin?.status === 'CHECKED_IN') playGameSound('checkin', currentUserId, result.item.id);
    scrollRef.current = { bottom: true }; nearBottomRef.current = true;
    setRoom((previous) => ({ ...previous, items: mergeItems(previous.items, [result.item]) }));
    setNewUpdates(false);
    void load(); void callbacks.current.onRefresh?.();
  };
  const drainSendQueue = useCallback(async () => {
    if (drainingRef.current) return;
    drainingRef.current = true;
    let anySucceeded = false;
    try {
      while (sendQueueRef.current.length > 0 && aliveRef.current) {
        const job = sendQueueRef.current.shift();
        try {
          if (job.photo && !job.uploadedImageId) {
            const uploaded = await uploadChatPhoto({
              file: job.photo.file,
              width: job.photo.width,
              height: job.photo.height,
              friendshipId: id,
              userId: currentUserId,
              peerId: partnerId
            });
            job.uploadedImageId = uploaded.id || uploaded._id;
          }
          let encryptedPayload = null;
          if (job.text && partnerId) {
            const enc = await encryptForPeer({
              userId: currentUserId,
              peerId: partnerId,
              scopeId: id,
              plaintext: job.text
            });
            if (enc.encrypted && enc.e2ee) encryptedPayload = enc.e2ee;
          }
          const payload = {
            clientId: job.clientId,
            ...(encryptedPayload ? { e2ee: encryptedPayload } : (job.text ? { text: job.text } : {})),
            ...(job.uploadedImageId ? { imageId: job.uploadedImageId } : {}),
            ...(job.replyToId ? { replyToId: job.replyToId } : {})
          };
          const result = await sendContractMessage(id, payload);
          if (!aliveRef.current) break;
          anySucceeded = true;
          if (result.item?.e2ee && job.text) {
            const cacheKey = e2eeEnvelopeKey(result.item.id, result.item.e2ee, 'msg');
            if (cacheKey) {
              setDecryptedMap((prev) => ({ ...prev, [cacheKey]: { ok: true, locked: false, text: job.text } }));
            }
          }
          if (result.item?.checkin?.status === 'CHECKED_IN') playGameSound('checkin', currentUserId, result.item.id);
          if (nearBottomRef.current) scrollRef.current = { bottom: true };
          setRoom((previous) => ({ ...previous, items: mergeItems(previous.items, [result.item]) }));
          setPendingMessages((prev) => prev.filter((item) => item.id !== job.clientId));
          if (job.photo?.previewUrl) URL.revokeObjectURL(job.photo.previewUrl);
          setNewUpdates(false);
        } catch (err) {
          if (!aliveRef.current) break;
          if (err.status === 404 || err.status === 403) {
            setUnavailable(true);
            sendQueueRef.current = [];
            setPendingMessages([]);
            break;
          }
          const failureMsg = err.message || t('Couldn’t confirm delivery. Retry to send it once.');
          setPendingMessages((prev) => prev.map((item) => (
            item.id === job.clientId ? { ...item, status: 'FAILED', error: failureMsg } : item
          )));
        }
      }
    } finally {
      drainingRef.current = false;
      if (anySucceeded && aliveRef.current && sendQueueRef.current.length === 0) {
        void load();
        void callbacks.current.onRefresh?.();
      }
    }
  }, [id, currentUserId, partnerId, load, t]);
  const clearAttachedPhoto = useCallback(() => {
    setAttachedPhoto((current) => {
      if (current?.previewUrl) URL.revokeObjectURL(current.previewUrl);
      return null;
    });
  }, []);
  useEffect(() => { clearAttachedPhoto(); }, [id, clearAttachedPhoto]);
  const handlePhotoSelected = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || photoBusy) return;
    setPhotoBusy(true);
    setPlusMenuOpen(false);
    setError('');
    try {
      const prepared = await prepareChatPhoto(file);
      if (!aliveRef.current) {
        URL.revokeObjectURL(prepared.previewUrl);
        return;
      }
      setAttachedPhoto((current) => {
        if (current?.previewUrl) URL.revokeObjectURL(current.previewUrl);
        return prepared;
      });
      requestAnimationFrame(() => composerRef.current?.focus({ preventScroll: true }));
    } catch (err) {
      if (aliveRef.current) setError(err.message || t('Could not read that photo.'));
    } finally {
      if (aliveRef.current) setPhotoBusy(false);
    }
  };
  const saveEditedMessage = async () => {
    if (!editingItem || editBusy) return;
    const nextText = draft.trim();
    if (!nextText) return;
    if (nextText === String(editingItem.text || '').trim()) {
      setEditingItem(null);
      setDraft('');
      return;
    }
    setEditBusy(true);
    setError('');
    try {
      let editPayload = nextText;
      if ((e2eeActive || editingItem.e2eeEncrypted) && partnerId) {
        const enc = await encryptForPeer({
          userId: currentUserId,
          peerId: partnerId,
          scopeId: id,
          plaintext: nextText
        });
        if (enc.encrypted && enc.e2ee) editPayload = { e2ee: enc.e2ee };
      }
      const result = await editContractMessage(id, editingItem.id, editPayload);
      if (!aliveRef.current) return;
      if (result?.item?.e2ee) {
        const cacheKey = e2eeEnvelopeKey(result.item.id, result.item.e2ee, 'msg');
        if (cacheKey) {
          setDecryptedMap((prev) => ({ ...prev, [cacheKey]: { ok: true, locked: false, text: nextText } }));
        }
      }
      if (result?.item) {
        setRoom((previous) => {
          const next = {
            ...previous,
            items: previous.items.map((entry) => (entry.id === editingItem.id ? result.item : entry))
          };
          seedContractTimeline(id, next);
          return next;
        });
      }
      setEditingItem(null);
      setDraft('');
      requestAnimationFrame(() => composerRef.current?.focus({ preventScroll: true }));
    } catch (err) {
      if (aliveRef.current) setError(err.message || t('Could not edit this message.'));
    } finally {
      if (aliveRef.current) setEditBusy(false);
    }
  };
  const sendText = (event) => {
    event?.preventDefault();
    if (editingItem) {
      void saveEditedMessage();
      return;
    }
    const text = draft.trim();
    const photo = attachedPhoto;
    if (!text && !photo) return;
    stopTypingNow();
    const clientId = crypto.randomUUID();
    const activeReply = replyTo;
    const optimistic = {
      id: clientId,
      type: 'MESSAGE',
      mine: true,
      text,
      image: photo ? { previewUrl: photo.previewUrl, width: photo.width, height: photo.height } : null,
      photo,
      replyTo: activeReply || null,
      createdAt: new Date().toISOString(),
      status: 'SENDING',
      error: ''
    };
    setDraft('');
    setAttachedPhoto(null);
    setReplyTo(null);
    setUnreadAnchorId(null);
    setPlusMenuOpen(false);
    setActionMenu(null);
    nearBottomRef.current = true;
    scrollRef.current = { bottom: true };
    setPendingMessages((prev) => [...prev, optimistic]);
    sendQueueRef.current.push({
      clientId,
      text,
      photo: photo || null,
      uploadedImageId: null,
      replyToId: activeReply?.id || null,
      replyTo: activeReply || null
    });
    void drainSendQueue();
    requestAnimationFrame(() => composerRef.current?.focus({ preventScroll: true }));
  };
  const retryPendingMessage = (entry) => {
    if (!entry?.id || entry.status === 'SENDING') return;
    setPendingMessages((prev) => prev.map((item) => (
      item.id === entry.id ? { ...item, status: 'SENDING', error: '' } : item
    )));
    sendQueueRef.current.push({
      clientId: entry.id,
      text: entry.text,
      photo: entry.photo || null,
      uploadedImageId: entry.uploadedImageId || null,
      replyToId: entry.replyTo?.id || null,
      replyTo: entry.replyTo || null
    });
    void drainSendQueue();
  };
  const dismissPendingMessage = (clientId) => {
    setPendingMessages((prev) => {
      const target = prev.find((item) => item.id === clientId);
      if (target?.photo?.previewUrl) URL.revokeObjectURL(target.photo.previewUrl);
      return prev.filter((item) => item.id !== clientId);
    });
  };
  const handleKeep = async (item) => {
    if (!item?.id || item.kept || item.e2eeLocked || keepingId) return;
    setActionMenu(null);
    setKeepingId(item.id);
    try {
      await saveDuoKeepsake(id, {
        eventId: item.id,
        ...(item.e2eeEncrypted && item.text ? { text: item.text } : {})
      });
      if (!aliveRef.current) return;
      setRoom((previous) => ({
        ...previous,
        items: previous.items.map((entry) => (entry.id === item.id ? { ...entry, kept: true } : entry))
      }));
      void callbacks.current.onRefresh?.();
    } catch (err) {
      if (aliveRef.current) setError(err.message || 'Could not save this keepsake.');
    } finally {
      if (aliveRef.current) setKeepingId(null);
    }
  };
  const handleReact = async (item, emoji) => {
    if (!item?.id || item.deleted) return;
    closeActionMenu();
    try {
      const result = await reactToContractMessage(id, item.id, emoji);
      if (!aliveRef.current) return;
      setRoom((previous) => {
        const next = {
          ...previous,
          items: previous.items.map((entry) => (entry.id === item.id ? { ...entry, reactions: result.reactions } : entry))
        };
        seedContractTimeline(id, next);
        return next;
      });
    } catch (err) {
      if (aliveRef.current) setError(err.message || 'Could not update reaction.');
    }
  };
  const handleDeleteMessage = async (item) => {
    if (!item?.id || !item.mine || item.deleted || deletingId) return;
    closeActionMenu();
    setDeletingId(item.id);
    const snapshot = roomRef.current.items;
    if (replyTo?.id === item.id) setReplyTo(null);
    setRoom((previous) => {
      const next = {
        ...previous,
        items: previous.items.map((entry) => (
          entry.id === item.id
            ? {
                ...entry,
                type: entry.type === 'CARE_POSTCARD' ? 'MESSAGE' : entry.type,
                deleted: true,
                text: '',
                reactions: [],
                voice: null,
                voiceUnavailable: false,
                image: null,
                imageUnavailable: false,
                replyTo: null,
                postcard: null,
                kept: false
              }
            : entry.replyTo?.id === item.id
              ? { ...entry, replyTo: { ...entry.replyTo, text: t('Message deleted'), deleted: true } }
              : entry
        ))
      };
      seedContractTimeline(id, next);
      return next;
    });
    try {
      const result = await deleteContractMessage(id, item.id);
      if (!aliveRef.current) return;
      if (result?.item) {
        setRoom((previous) => {
          const next = {
            ...previous,
            items: previous.items.map((entry) => (entry.id === item.id ? result.item : entry))
          };
          seedContractTimeline(id, next);
          return next;
        });
      }
      void callbacks.current.onRefresh?.();
    } catch (err) {
      if (aliveRef.current) {
        setRoom((previous) => ({ ...previous, items: snapshot }));
        setError(err.message || t('Could not delete this message.'));
      }
    } finally {
      if (aliveRef.current) setDeletingId(null);
    }
  };
  const toggleActionMenu = (itemId, targetEl) => {
    setCustomEmojiOpen(false);
    setConfirmDeleteId(null);
    setActionMenu((current) => {
      if (current?.id === itemId) return null;
      const rect = targetEl?.getBoundingClientRect?.();
      const listRect = listRef.current?.getBoundingClientRect?.();
      const spaceAbove = rect && listRect ? rect.top - listRect.top : 240;
      const spaceBelow = rect && listRect ? listRect.bottom - rect.bottom : 240;
      return { id: itemId, below: spaceAbove < 92 && spaceBelow > spaceAbove, spaceAbove, spaceBelow };
    });
  };
  const handleBubbleTap = (event, itemId) => {
    if (window.getSelection?.()?.toString?.()) return;
    if (event.target.closest('a, button, audio, input')) return;
    toggleActionMenu(itemId, event.currentTarget);
  };
  const startEdit = (item) => {
    closeActionMenu();
    setReplyTo(null);
    clearAttachedPhoto();
    setPlusMenuOpen(false);
    setEditingItem({ id: item.id, text: item.text, e2eeEncrypted: Boolean(item.e2eeEncrypted) });
    setDraft(item.text || '');
    requestAnimationFrame(() => composerRef.current?.focus({ preventScroll: true }));
  };
  const cancelEdit = () => {
    setEditingItem(null);
    setDraft('');
  };
  const copyMessageText = async (item) => {
    if (!item?.text) return;
    closeActionMenu();
    try {
      await navigator.clipboard.writeText(item.text);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((curr) => (curr === item.id ? null : curr)), 1500);
    } catch {
      /* Clipboard may be unavailable in restricted contexts. */
    }
  };
  useEffect(() => {
    const el = listRef.current;
    if (!el) return undefined;
    const handleNativeTouchMove = (event) => {
      const state = swipeTouchRef.current;
      if (!state || event.touches.length !== 1) return;
      const touch = event.touches[0];
      const dx = touch.clientX - state.x;
      const dy = touch.clientY - state.y;
      if (!state.locked) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
          state.locked = 'v';
          return;
        }
        if (dx > 10 && dx > Math.abs(dy) * 1.35) {
          state.locked = 'h';
        }
      }
      if (state.locked === 'h' && event.cancelable) {
        event.preventDefault();
      }
    };
    el.addEventListener('touchmove', handleNativeTouchMove, { passive: false });
    return () => el.removeEventListener('touchmove', handleNativeTouchMove);
  }, [panel]);

  const onBubbleTouchStart = (event, item) => {
    if (item.deleted || event.touches.length !== 1) return;
    const touch = event.touches[0];
    if (touch.clientX < 28) return;
    swipeTouchRef.current = { id: item.id, x: touch.clientX, y: touch.clientY, locked: null, dx: 0 };
  };
  const onBubbleTouchMove = (event, item) => {
    const state = swipeTouchRef.current;
    if (!state || state.id !== item.id || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const dx = touch.clientX - state.x;
    const dy = touch.clientY - state.y;
    if (!state.locked) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        state.locked = 'v';
        return;
      }
      if (dx > 10 && dx > Math.abs(dy) * 1.35) {
        state.locked = 'h';
      } else {
        return;
      }
    }
    if (state.locked === 'h') {
      const clamped = Math.max(0, Math.min(54, Math.round(dx * 0.72)));
      state.dx = clamped;
      setSwipeState({ id: item.id, dx: clamped });
    }
  };
  const onBubbleTouchEnd = (item) => {
    const state = swipeTouchRef.current;
    swipeTouchRef.current = null;
    if (state && state.id === item.id && state.locked === 'h' && state.dx >= 38) {
      try { navigator.vibrate?.(12); } catch { /* Optional haptics. */ }
      startReply(item);
    }
    if (swipeState.id) setSwipeState({ id: null, dx: 0 });
  };
  const startReply = (item) => {
    setActionMenu(null);
    setEditingItem(null);
    setPlusMenuOpen(false);
    setReplyTo({
      id: item.id,
      mine: Boolean(item.mine),
      actorName: item.mine ? t('You') : (partner?.displayName || item.actorName || t('Your friend')),
      kind: item.type === 'CARE_POSTCARD' ? 'POSTCARD' : (item.voice ? 'VOICE' : item.image ? 'IMAGE' : 'TEXT'),
      text: item.voice
        ? t('Voice message')
        : item.e2eeLocked
          ? t('Encrypted message')
          : String(item.text || '').replace(/\s+/g, ' ').trim().slice(0, 140) || (item.image ? t('Photo') : '')
    });
    requestAnimationFrame(() => composerRef.current?.focus({ preventScroll: true }));
  };
  const jumpToMessage = useCallback((targetId) => {
    if (!targetId || !listRef.current) return;
    const node = Array.from(listRef.current.querySelectorAll('[data-friend-event]')).find((element) => element.dataset.friendEvent === targetId);
    if (!node) return;
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setJumpHighlightId(targetId);
    if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
    jumpTimerRef.current = setTimeout(() => setJumpHighlightId(null), 1400);
  }, []);
  useEffect(() => {
    if (!searchOpen) return;
    if (!searchMatches.length) {
      setSearchCursor(0);
      return;
    }
    const latestIdx = searchMatches.length - 1;
    setSearchCursor(latestIdx);
    jumpToMessage(searchMatches[latestIdx]);
  }, [searchOpen, searchQuery, searchMatches, jumpToMessage]);
  const stepSearch = (delta) => {
    if (!searchMatches.length) return;
    const nextIdx = (searchCursor + delta + searchMatches.length) % searchMatches.length;
    setSearchCursor(nextIdx);
    jumpToMessage(searchMatches[nextIdx]);
  };
  const handleQuickCoffee = async () => {
    if (coffeeBusy || coffeeSent) return;
    setCoffeeBusy(true);
    try {
      const result = await leaveCoffeeOnTable(id);
      if (aliveRef.current && result?.item) {
        scrollRef.current = { bottom: true };
        nearBottomRef.current = true;
        setRoom((previous) => ({ ...previous, items: mergeItems(previous.items, [result.item]) }));
        setCoffeeSent(true);
      }
      void load();
    } catch (err) {
      if (aliveRef.current) setError(err.message || 'Could not send a warm coffee right now.');
    } finally {
      if (aliveRef.current) setCoffeeBusy(false);
    }
  };
  const handleSelectMood = async (moodId) => {
    if (moodBusy) return;
    if (moodId === 'LOW_BATTERY') {
      setMoodPickerOpen(false);
      setMiniGameOpen(false);
      setPauseTrayOpen(true);
      return;
    }
    setMoodBusy(true);
    setMoodPickerOpen(false);
    try {
      const result = await setDuoMood(id, moodId);
      if (aliveRef.current && result?.moods) {
        setRoom((previous) => ({ ...previous, moods: result.moods }));
      }
    } catch (err) {
      if (aliveRef.current) setError(err.message || 'Could not update mood coaster.');
    } finally {
      if (aliveRef.current) setMoodBusy(false);
    }
  };
  const handleActivatePause = async () => {
    if (pauseBusy) return;
    setPauseBusy(true);
    setError('');
    try {
      const result = await activateDuoPause(id, pauseSignal);
      if (!aliveRef.current) return;
      setPauseTrayOpen(false);
      setRoom((previous) => ({
        ...previous,
        ...(result?.pause ? { pause: result.pause } : {}),
        ...(result?.moods ? { moods: result.moods } : {}),
        ...(result?.item ? { items: mergeItems(previous.items, [result.item]) } : {})
      }));
      void load();
      void callbacks.current.onRefresh?.();
    } catch (err) {
      if (aliveRef.current) setError(err.message || t('Could not pause this Duo right now.'));
    } finally {
      if (aliveRef.current) setPauseBusy(false);
    }
  };
  const handleResumePause = async () => {
    if (pauseBusy) return;
    setPauseBusy(true);
    setError('');
    try {
      const result = await resumeDuoPause(id);
      if (!aliveRef.current) return;
      setPauseTrayOpen(false);
      setRoom((previous) => ({
        ...previous,
        ...(result?.pause ? { pause: result.pause } : {}),
        ...(result?.moods ? { moods: result.moods } : {})
      }));
      void load();
      void callbacks.current.onRefresh?.();
    } catch (err) {
      if (aliveRef.current) setError(err.message || t('Could not resume this Duo right now.'));
    } finally {
      if (aliveRef.current) setPauseBusy(false);
    }
  };
  const handleSendPeaceOffering = async (event) => {
    event?.preventDefault();
    if (peaceBusy) return;
    setPeaceBusy(true);
    setError('');
    try {
      const result = await sendPeaceOffering(id, {
        clientId: crypto.randomUUID(),
        text: peaceText.trim() || PEACE_OFFERING_STARTERS[0]
      });
      if (!aliveRef.current) return;
      setPeaceTrayOpen(false);
      if (result?.item) {
        scrollRef.current = { bottom: true };
        nearBottomRef.current = true;
        setRoom((previous) => ({ ...previous, items: mergeItems(previous.items, [result.item]) }));
      }
      void load();
    } catch (err) {
      if (aliveRef.current) setError(err.message || t('Could not send your Peace Offering right now.'));
    } finally {
      if (aliveRef.current) setPeaceBusy(false);
    }
  };
  const handleAcceptPeaceOffering = async (itemId) => {
    if (acceptingPeaceId) return;
    setAcceptingPeaceId(itemId);
    setError('');
    try {
      const result = await acceptPeaceOffering(id, itemId);
      if (!aliveRef.current) return;
      if (result?.item) {
        setRoom((previous) => ({
          ...previous,
          items: previous.items.map((entry) => (entry.id === itemId ? result.item : entry))
        }));
      }
      void load();
      void callbacks.current.onRefresh?.();
    } catch (err) {
      if (aliveRef.current) setError(err.message || t('Could not accept this Peace Offering.'));
    } finally {
      if (aliveRef.current) setAcceptingPeaceId(null);
    }
  };
  const handleCoverPartnerTab = async () => {
    if (tabBusy) return;
    setTabBusy(true);
    setError('');
    try {
      const result = await coverPartnerTab(id);
      if (!aliveRef.current) return;
      setTabTrayOpen(false);
      if (result?.item) {
        scrollRef.current = { bottom: true };
        nearBottomRef.current = true;
        setRoom((previous) => ({ ...previous, items: mergeItems(previous.items, [result.item]) }));
      }
      void load();
      void callbacks.current.onRefresh?.();
    } catch (err) {
      if (aliveRef.current) setError(err.message || t('Could not cover your friend’s tab right now.'));
    } finally {
      if (aliveRef.current) setTabBusy(false);
    }
  };
  const renderReactions = (item) => {
    const reactions = item.reactions || [];
    if (!reactions.length) return null;
    return (
      <div className="friend-reactions-row" role="group" aria-label="Message reactions">
        {reactions.map((entry) => (
          <button
            type="button"
            key={entry.emoji}
            className={`friend-reaction-pill ${entry.mine ? 'is-mine' : ''}`}
            aria-pressed={entry.mine}
            onClick={() => void handleReact(item, entry.emoji)}
          >
            <span>{entry.emoji}</span>
            {entry.count > 1 && <small>{entry.count}</small>}
          </button>
        ))}
      </div>
    );
  };
  const renderActionTray = (item, canKeep) => {
    if (actionMenu?.id !== item.id || item.deleted) return null;
    const myEmojis = new Set((item.reactions || []).filter((r) => r.mine).map((r) => r.emoji));
    const confirmingDelete = confirmDeleteId === item.id;
    return (
      <div
        className={`friend-action-tray ${actionMenu.below ? 'is-below' : ''}`}
        data-action-menu="true"
        role="toolbar"
        aria-label={t('Message actions')}
      >
        <div className="friend-action-tray-bar">
          {WARM_REACTIONS.map((emoji) => (
            <button
              type="button"
              key={emoji}
              className={`friend-action-tray-emoji ${myEmojis.has(emoji) ? 'is-active' : ''}`}
              aria-label={`${t('React')} ${emoji}`}
              aria-pressed={myEmojis.has(emoji)}
              onClick={() => void handleReact(item, emoji)}
            >
              {emoji}
            </button>
          ))}
          <button
            type="button"
            className={`friend-action-tray-btn ${customEmojiOpen ? 'is-open-picker' : ''}`}
            aria-label={t('More reactions')}
            aria-expanded={customEmojiOpen}
            title={t('More reactions')}
            onClick={() => {
              setConfirmDeleteId(null);
              setCustomEmojiOpen((open) => {
                const next = !open;
                if (next && actionMenu && !actionMenu.below && actionMenu.spaceAbove < 280 && actionMenu.spaceBelow > actionMenu.spaceAbove) {
                  setActionMenu((curr) => (curr ? { ...curr, below: true } : curr));
                }
                return next;
              });
            }}
          >
            <SmilePlus size={15} />
          </button>
          <span className="friend-action-tray-sep" aria-hidden="true" />
          <button
            type="button"
            className="friend-action-tray-btn"
            aria-label={t('Reply to message')}
            title={t('Reply')}
            onClick={() => startReply(item)}
          >
            <Reply size={15} />
          </button>
          {item.text && (
            <button
              type="button"
              className="friend-action-tray-btn"
              aria-label={t('Copy text')}
              title={copiedId === item.id ? t('Copied') : t('Copy text')}
              onClick={() => void copyMessageText(item)}
            >
              {copiedId === item.id ? <Check size={14} /> : <Copy size={14} />}
            </button>
          )}
          {canEditItem(item) && (
            <button
              type="button"
              className="friend-action-tray-btn"
              aria-label={t('Edit message')}
              title={t('Edit')}
              onClick={() => startEdit(item)}
            >
              <Pencil size={14} />
            </button>
          )}
          {canKeep && (
            <button
              type="button"
              className={`friend-action-tray-btn is-save ${item.kept ? 'is-kept' : ''}`}
              disabled={item.kept || keepingId === item.id}
              aria-label={item.kept ? t('Saved to keepsake shelf') : t('Save to keepsake shelf')}
              title={item.kept ? t('Saved to keepsake shelf') : t('Save to keepsake shelf')}
              onClick={() => void handleKeep(item)}
            >
              <Bookmark size={14} fill={item.kept ? 'currentColor' : 'none'} />
            </button>
          )}
          {item.mine && (
            confirmingDelete ? (
              <button
                type="button"
                className="friend-action-tray-confirm-del"
                disabled={deletingId === item.id}
                aria-label={t('Confirm delete')}
                onClick={() => void handleDeleteMessage(item)}
              >
                {t('Delete?')}
              </button>
            ) : (
              <button
                type="button"
                className="friend-action-tray-btn is-danger"
                aria-label={t('Delete message')}
                title={t('Delete')}
                onClick={() => { setCustomEmojiOpen(false); setConfirmDeleteId(item.id); }}
              >
                <Trash2 size={14} />
              </button>
            )
          )}
        </div>
        {customEmojiOpen && (
          <CustomEmojiPicker
            activeEmojis={myEmojis}
            onPick={(emoji) => void handleReact(item, emoji)}
          />
        )}
      </div>
    );
  };
  const renderActionTrigger = (item) => (
    <button
      type="button"
      data-action-trigger="true"
      className={`friend-action-trigger ${actionMenu?.id === item.id ? 'is-open' : ''}`}
      aria-label={t('Message actions')}
      aria-expanded={actionMenu?.id === item.id}
      onClick={(event) => toggleActionMenu(item.id, event.currentTarget)}
    >
      <MoreHorizontal size={15} />
    </button>
  );
  const renderReplyQuote = (quote) => {
    if (!quote?.id) return null;
    const author = quote.mine ? t('You') : (quote.actorName || partner?.displayName || t('Your friend'));
    const preview = quote.kind === 'VOICE' ? t('Voice message') : (quote.kind === 'IMAGE' && !quote.text ? t('Photo') : quote.text);
    return (
      <button
        type="button"
        className="friend-reply-quote"
        aria-label={`${t('Jump to replied message')}: ${author}`}
        onClick={(event) => { event.stopPropagation(); jumpToMessage(quote.id); }}
      >
        <strong>{author}</strong>
        <span>{preview}</span>
      </button>
    );
  };
  const shared = socialState?.firstMutualCheckin;
  const moment = socialState?.moment;
  const checkinAvailable = canCheckin(friendship, currentUserId);
  const readyCapsules = friendship.story?.readyCapsuleCount || 0;
  const daysTogether = friendship.story?.daysTogether || 0;
  const { ownDebt, partnerDebt } = getContractSides(friendship, currentUserId);
  const myPause = room.pause?.mine?.active
    ? room.pause.mine
    : ownDebt?.isPaused
      ? { active: true, remainingMs: ownDebt.pauseRemainingMs, note: ownDebt.pauseNote }
      : { active: false, remainingMs: 0, note: '' };
  const partnerPause = room.pause?.partner?.active
    ? room.pause.partner
    : partnerDebt?.isPaused
      ? { active: true, remainingMs: partnerDebt.pauseRemainingMs, note: partnerDebt.pauseNote }
      : { active: false, remainingMs: 0, note: '' };
  const showHealth = !overlayOpen && !myPause.active && (summary.needsAction || checkinAvailable || friendship.season?.status === 'COMPLETE');
  const firstPendingItem = pendingMessages[0] || null;
  const roomStyle = {
    ...duoStyle(friendship),
    ...(friendship.identity?.palette ? {} : { '--duo-accent': 'var(--accent)', '--duo-ink': 'var(--accent-ink)' })
  };
  const renderItem = (item, previous = null, next = null) => {
    const postcard = item.type === 'CARE_POSTCARD';
    const peaceOffering = item.type === 'PEACE_OFFERING';
    const conversation = messageTypes.has(item.type);
    const isFocus = item.id === focusEventId;
    const isJump = item.id === jumpHighlightId;
    const routine = routineTypes.has(item.type) && !item.milestone && !item.voice && !item.voiceUnavailable && !item.moment;
    const groupedBefore = messagesTogether(previous, item);
    const groupedAfter = messagesTogether(item, next);
    const showPartnerAvatar = !item.mine && !groupedAfter;
    if (peaceOffering) {
      const accepted = Boolean(item.peaceOffering?.accepted);
      return <article key={item.id} data-friend-event={item.id} tabIndex={-1} className={`friend-event conversation has-postcard ${item.mine ? 'mine' : 'theirs'} ${isFocus ? 'is-focused' : ''} ${isJump ? 'is-jump-highlight' : ''}`}>
        <div className="friend-bubble-row">
          {!item.mine && <span className="friend-msg-avatar"><UserAvatar person={partner} size="sm" decorative /></span>}
          <div className="friend-bubble-stage">
            <div className={`friend-postcard friend-peace-card tone-matcha ${accepted ? 'is-accepted' : ''}`}>
              <div className="friend-postcard-top">
                <span className="friend-postcard-stamp"><HeartHandshake size={12} aria-hidden="true" /> {t('Peace offering')}</span>
                <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleTimeString(lang === 'zh' ? 'zh-CN' : undefined, { hour: 'numeric', minute: '2-digit' })}</time>
              </div>
              <p className="friend-postcard-body">{item.text}</p>
              <div className="friend-peace-foot">
                {accepted ? (
                  <span className="friend-peace-cleared">
                    <Check size={13} aria-hidden="true" />
                    <span>{t('Air cleared together')}</span>
                  </span>
                ) : item.mine ? (
                  <span className="friend-peace-waiting">{t('Slid across the table to {name}', { name: partner?.displayName || t('Your friend') })}</span>
                ) : (
                  <button
                    type="button"
                    className="friend-peace-accept-btn"
                    disabled={acceptingPeaceId === item.id}
                    onClick={() => void handleAcceptPeaceOffering(item.id)}
                  >
                    <HeartHandshake size={14} aria-hidden="true" />
                    <span>{acceptingPeaceId === item.id ? t('Clearing…') : t('Meet halfway')}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </article>;
    }
    if (postcard) {
      return <article key={item.id} data-friend-event={item.id} tabIndex={-1} className={`friend-event conversation has-postcard ${item.mine ? 'mine' : 'theirs'} ${isFocus ? 'is-focused' : ''} ${isJump ? 'is-jump-highlight' : ''}`}>
        <div className="friend-bubble-row">
          {!item.mine && <span className="friend-msg-avatar"><UserAvatar person={partner} size="sm" decorative /></span>}
          <div className="friend-bubble-stage">
            {renderActionTray(item, true)}
            <div className={`friend-postcard tone-${item.postcard?.tone || 'tangerine'}`} onClick={(event) => handleBubbleTap(event, item.id)}>
              <div className="friend-postcard-top">
                <span className="friend-postcard-stamp"><Heart size={12} aria-hidden="true" /> {t(item.postcard?.stamp || 'Care postcard')}</span>
                <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleTimeString(lang === 'zh' ? 'zh-CN' : undefined, { hour: 'numeric', minute: '2-digit' })}</time>
              </div>
              <p className="friend-postcard-body">{item.text}</p>
              <div className="friend-postcard-foot">
                <span>{t(item.postcard?.label || 'Care postcard')}</span>
                <span>{item.mine ? t('To {name}', { name: partner?.displayName || t('Your friend') }) : t('From {name}', { name: item.actorName })}</span>
              </div>
            </div>
            {renderReactions(item)}
          </div>
          {renderActionTrigger(item)}
        </div>
        {item.checkin?.status === 'CHECKED_IN' && <span className="friend-message-checkin"><Check size={13} />{t('Checked in, +{xp} Duo XP', { xp: item.checkin.xp })}</span>}
      </article>;
    }
    const canKeepMessage = !item.deleted && !item.e2eeLocked && !item.e2eePending && Boolean(item.text) && !item.voice;
    const timeFormatted = new Date(item.createdAt).toLocaleTimeString(lang === 'zh' ? 'zh-CN' : undefined, { hour: 'numeric', minute: '2-digit' });
    const messageMeta = (
      <span className="friend-message-meta">
        {item.editedAt && <span className="friend-message-edited">{t('edited')}</span>}
        {item.kept && <span className="friend-message-kept-mark" title={t('Saved to keepsake shelf')} aria-label={t('Saved to keepsake shelf')}><Bookmark size={11} fill="currentColor" /></span>}
        <time dateTime={item.createdAt}>{timeFormatted}</time>
        {item.receipt && <span className={`friend-message-receipt ${item.receipt.status === 'READ' ? 'is-read' : ''}`} role="img" aria-label={item.receipt.status === 'READ' ? t('Read by your friend') : t('Sent')} title={item.receipt.status === 'READ' ? t('Read by your friend') : t('Sent')}>{item.receipt.status === 'READ' ? <CheckCheck size={15} /> : <Check size={15} />}</span>}
      </span>
    );
    const hasInlineTextFlow = Boolean(item.text) && !item.e2eeLocked && !item.e2eePending && !item.voice && !item.voiceUnavailable && !item.imageUnavailable;
    const activeSwipeDx = swipeState.id === item.id ? swipeState.dx : 0;
    return <article key={item.id} data-friend-event={item.id} tabIndex={-1} className={`friend-event ${conversation ? 'conversation' : 'shared-event'} ${routine ? 'is-routine' : ''} ${item.mine ? 'mine' : 'theirs'} ${groupedBefore ? 'is-grouped-before' : ''} ${groupedAfter ? 'is-grouped-after' : ''} ${isFocus ? 'is-focused' : ''} ${isJump ? 'is-jump-highlight' : ''}`}>
      {conversation ? <>
        {activeSwipeDx > 8 && (
          <span
            className={`friend-swipe-reply-hint ${activeSwipeDx >= 38 ? 'is-armed' : ''}`}
            style={{ opacity: Math.min(1, activeSwipeDx / 32) }}
            aria-hidden="true"
          >
            <Reply size={15} />
          </span>
        )}
        <div
          className={`friend-bubble-row ${activeSwipeDx > 0 ? 'is-swiping' : ''}`}
          style={activeSwipeDx > 0 ? { transform: `translateX(${activeSwipeDx}px)` } : undefined}
          onTouchStart={(event) => onBubbleTouchStart(event, item)}
          onTouchMove={(event) => onBubbleTouchMove(event, item)}
          onTouchEnd={() => onBubbleTouchEnd(item)}
          onTouchCancel={() => { swipeTouchRef.current = null; if (swipeState.id) setSwipeState({ id: null, dx: 0 }); }}
        >
          {!item.mine && (
            <span className={`friend-msg-avatar ${showPartnerAvatar ? '' : 'is-spacer'}`} aria-hidden="true">
              {showPartnerAvatar && <UserAvatar person={partner} size="sm" decorative />}
            </span>
          )}
          <div className="friend-bubble-stage">
            {renderActionTray(item, canKeepMessage)}
            <div className={`friend-message-bubble ${item.voice || item.voiceUnavailable ? 'has-voice' : ''} ${item.image || item.imageUnavailable ? 'has-photo' : ''} ${item.deleted ? 'is-deleted' : ''}`} onClick={(event) => { if (!item.deleted) handleBubbleTap(event, item.id); }}>
              {!item.mine && <span className="friend-message-author friend-space-sr-only">{item.actorName}</span>}
              {item.deleted ? (
                <div className="friend-message-body">
                  <p className="friend-message-deleted-copy">{t('Message deleted')}</p>
                  <span className="friend-message-meta">
                    <time dateTime={item.createdAt}>{timeFormatted}</time>
                  </span>
                </div>
              ) : (
                <>
                  {renderReplyQuote(item.replyTo)}
                  {item.image && (
                    <ChatPhoto
                      image={item.image}
                      alt={`${item.actorName} ${t('Photo')}`}
                      onLoaded={followPreview}
                      e2eeScopeId={id}
                      e2eeSenderId={item.mine ? String(currentUserId) : partnerId}
                      currentUserId={String(currentUserId)}
                      onUnlockRequest={() => setUnlockOpen(true)}
                    />
                  )}
                  <div className={`friend-message-body ${hasInlineTextFlow ? 'is-text-flow' : ''} ${item.voice || item.voiceUnavailable ? 'is-voice' : ''} ${item.image && !item.text && !item.e2eeLocked ? 'is-photo-only' : ''}`}>
                    {item.voice ? (
                      <VoiceMessage
                        voice={item.voice}
                        scopeId={id}
                        senderId={item.mine ? String(currentUserId) : partnerId}
                        currentUserId={String(currentUserId)}
                      />
                    ) : item.e2eeLocked ? (
                      <button
                        type="button"
                        className="friend-message-locked-copy"
                        onClick={(event) => { event.stopPropagation(); setUnlockOpen(true); }}
                      >
                        <Lock size={12} aria-hidden="true" />
                        <span>{t('Encrypted message · Unlock to read')}</span>
                      </button>
                    ) : item.e2eePending ? (
                      <p className="friend-message-deleted-copy">{t('Decrypting…')}</p>
                    ) : hasInlineTextFlow ? (
                      <ChatMessageText text={item.text} kind="duo" messageId={item.id} onLayout={followPreview} meta={messageMeta} />
                    ) : item.text ? (
                      <ChatMessageText text={item.text} kind="duo" messageId={item.id} onLayout={followPreview} />
                    ) : null}
                    {item.voiceUnavailable && <small>{t('Audio is no longer available.')}</small>}
                    {item.imageUnavailable && <small>{t('Photo is no longer available.')}</small>}
                    {!hasInlineTextFlow && messageMeta}
                  </div>
                  {item.mine && item.checkin?.status === 'NEEDS_ACTION' && <span className="friend-message-checkin-note">{item.checkin.reason}</span>}
                </>
              )}
            </div>
            {!item.deleted && renderReactions(item)}
          </div>
          {!item.deleted && renderActionTrigger(item)}
        </div>
        {item.checkin?.status === 'CHECKED_IN' && <span className="friend-message-checkin"><Check size={13} />{t('Checked in, +{xp} Duo XP', { xp: item.checkin.xp })}</span>}
      </> : <div className="friend-shared-event"><span className="friend-event-label">{item.text}{item.xp > 0 && <small>+{item.xp} {t('Duo XP')}</small>}</span>
        {item.milestone && <button type="button" className="friend-milestone-replay" onClick={() => showGameMoment({ userId: currentUserId, contractId: id, eventId: item.id, type: item.type, milestone: item.milestone })}>{item.type === 'SEASON_COMPLETED' ? t('Relive the season') : t('A shared win. Take a look.')}</button>}
        {item.voice && (
          <VoiceMessage
            voice={item.voice}
            scopeId={id}
            senderId={item.mine ? String(currentUserId) : partnerId}
            currentUserId={String(currentUserId)}
          />
        )}
        {item.voiceUnavailable && <small>{t('Older voice check-in, audio isn’t linked here.')}</small>}
        {item.moment && <div className="friend-moment-reveal"><p>{item.moment.prompt}</p>{item.moment.answers.map((answer, index) => <span key={index}><strong>{answer.name}</strong>{answer.value}</span>)}</div>}
        <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleTimeString(lang === 'zh' ? 'zh-CN' : undefined, { hour: 'numeric', minute: '2-digit' })}</time>
        {item.type === 'CAPSULE_SEALED' && <div className="friend-event-actions"><button type="button" className="friend-capsule-link" onClick={() => openPanel('story')}>{t('Open shelf')}</button></div>}
      </div>}
    </article>;
  };
  const focusOutsidePage = resolvedFocusItem && !resolvedItems.some((item) => item.id === resolvedFocusItem.id);
  const presenceStatus = formatPresenceStatus(presence, t);
  const partnerFirst = (partner?.displayName || t('Your friend')).trim().split(/\s+/)[0];
  const hasPlanAlert = Boolean((room.plans?.pendingHangout && !room.plans.pendingHangout.initiatedByMe) || room.plans?.items?.some((p) => p.partnerConfirmed && !p.myConfirmed));
  const hasMenuAlert = hasPlanAlert || readyCapsules > 0;
  const activePanelLabel = plansOpen ? t('Plans') : storyOpen ? t('Shelf') : contractOpen ? t('Pact') : null;
  const runHeaderAction = (fn) => {
    setHeaderMenuOpen(false);
    setPlusMenuOpen(false);
    fn();
  };
  return <section className="friend-space" style={roomStyle} aria-label={partner?.displayName || t('Your friend')}>
    <header className="friend-space-header">
      <DuoCover cover={friendship.identity?.cover} className="friend-space-header-cover" />
      <button
        ref={backRef}
        className="friend-space-back"
        onClick={() => (overlayOpen ? openPanel('chat') : onBack())}
        aria-label={overlayOpen ? t('Back to conversation') : t('Back to your circle')}
      >
        <ArrowLeft size={19} />
      </button>
      <div className="friend-header-avatar-ring">
        <UserAvatar person={partner} size="sm" decorative />
      </div>
      <div className="friend-space-identity">
        <h1>
          <span>{friendship.identity?.name || partner?.displayName || t('Your friend')}</span>
          {muted && <BellOff size={13} className="friend-header-muted-icon" aria-label={t('Notifications muted')} title={t('Notifications muted')} />}
          {activePanelLabel && <em className="friend-header-view-crumb">· {activePanelLabel}</em>}
        </h1>
        <div className="friend-identity-chips">
          {presenceStatus ? (
            <span className={`chat-presence-label is-${presenceStatus.state}`}>
              {(presenceStatus.state === 'online' || presenceStatus.state === 'typing') && <i className="chat-presence-dot" aria-hidden="true" />}
              {presenceStatus.label}
            </span>
          ) : (
            <span>{friendship.identity?.name ? t('With {name}', { name: partner?.displayName || t('Your friend') }) : partner?.username ? `@${partner.username}` : t('Your shared space')}</span>
          )}
          {daysTogether > 1 && <span className="friend-identity-pill">{t('Day {count}', { count: daysTogether })}</span>}
          <span className="friend-identity-pill">{t('Lv. {level}', { level: friendship.duoLevel || 1 })}</span>
        </div>
      </div>
      <div className="friend-header-menu-wrap">
        <button
          type="button"
          data-header-menu-trigger="true"
          className={`friend-header-menu-btn ${headerMenuOpen ? 'is-open' : ''}`}
          aria-label={t('Duo menu')}
          aria-expanded={headerMenuOpen}
          aria-haspopup="menu"
          onClick={() => setHeaderMenuOpen((open) => !open)}
        >
          <MoreVertical size={19} />
          {hasMenuAlert && <span className="friend-header-menu-dot" aria-hidden="true" />}
        </button>
        {headerMenuOpen && (
          <div className="friend-header-menu" data-header-menu="true" role="menu" aria-label={t('Duo menu')}>
            <div className="friend-header-menu-group">
              <button
                type="button"
                role="menuitemradio"
                aria-checked={panel === 'chat'}
                className={`friend-header-menu-item ${panel === 'chat' ? 'is-active' : ''}`}
                onClick={() => runHeaderAction(() => openPanel('chat'))}
              >
                <MessageCircle size={16} aria-hidden="true" />
                <span className="friend-header-menu-copy">
                  <strong>{t('Chat')}</strong>
                  <small>{t('Conversation & voice notes')}</small>
                </span>
                {panel === 'chat' && <Check size={15} className="friend-header-menu-check" aria-hidden="true" />}
              </button>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={plansOpen}
                className={`friend-header-menu-item ${plansOpen ? 'is-active' : ''}`}
                onClick={() => runHeaderAction(() => openPanel('plans'))}
              >
                <MapPin size={16} aria-hidden="true" />
                <span className="friend-header-menu-copy">
                  <strong>{t('Plans')}</strong>
                  <small>{room.plans?.pinned ? room.plans.pinned.title : t('Real hangouts & special dates')}</small>
                </span>
                {hasPlanAlert ? <span className="friend-header-menu-badge is-alert" aria-hidden="true" /> : plansOpen ? <Check size={15} className="friend-header-menu-check" aria-hidden="true" /> : null}
              </button>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={storyOpen}
                className={`friend-header-menu-item ${storyOpen ? 'is-active' : ''}`}
                onClick={() => runHeaderAction(() => openPanel('story'))}
              >
                <Bookmark size={16} aria-hidden="true" />
                <span className="friend-header-menu-copy">
                  <strong>{t('Shelf')}</strong>
                  <small>{t('Keepsakes & sealed notes')}</small>
                </span>
                {readyCapsules > 0 ? <span className="friend-header-menu-count">{readyCapsules}</span> : storyOpen ? <Check size={15} className="friend-header-menu-check" aria-hidden="true" /> : null}
              </button>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={contractOpen}
                className={`friend-header-menu-item ${contractOpen ? 'is-active' : ''}`}
                onClick={() => runHeaderAction(() => openPanel('contract'))}
              >
                <ScrollText size={16} aria-hidden="true" />
                <span className="friend-header-menu-copy">
                  <strong>{t('Pact')}</strong>
                  <small>{t('Check-in rhythm & stats')}</small>
                </span>
                {contractOpen && <Check size={15} className="friend-header-menu-check" aria-hidden="true" />}
              </button>
            </div>
            <div className="friend-header-menu-sep" role="separator" />
            <div className="friend-header-menu-group">
              <button
                type="button"
                role="menuitem"
                className="friend-header-menu-item"
                onClick={() => runHeaderAction(() => { openPanel('chat'); setMoodPickerOpen(false); setMiniGameOpen(true); })}
              >
                <Gamepad2 size={16} aria-hidden="true" />
                <span className="friend-header-menu-copy">
                  <strong>{room.miniGame?.myTurn ? t('Your turn · {label}', { label: t(room.miniGame.label) }) : t('Play a quick game')}</strong>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="friend-header-menu-item"
                onClick={() => runHeaderAction(() => { openPanel('chat'); setMoodPickerOpen(false); setMiniGameOpen(false); setPeaceTrayOpen(false); setTabTrayOpen(false); setPauseTrayOpen(true); })}
              >
                <Moon size={16} aria-hidden="true" />
                <span className="friend-header-menu-copy">
                  <strong>{myPause.active ? t('Recharging · 48h pause') : t('Low battery · 48h pause')}</strong>
                  <small>{myPause.active ? t('Update note or resume clock') : t('Freeze contract clock with zero guilt')}</small>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="friend-header-menu-item"
                onClick={() => runHeaderAction(() => { openPanel('chat'); setMoodPickerOpen(false); setMiniGameOpen(false); setPauseTrayOpen(false); setTabTrayOpen(false); setPeaceTrayOpen(true); })}
              >
                <HeartHandshake size={16} aria-hidden="true" />
                <span className="friend-header-menu-copy">
                  <strong>{t('Clear the air')}</strong>
                  <small>{t('Slide a low-ego Peace Offering card')}</small>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="friend-header-menu-item"
                onClick={() => runHeaderAction(() => { openPanel('chat'); setMoodPickerOpen(false); setMiniGameOpen(false); setPauseTrayOpen(false); setPeaceTrayOpen(false); setTabTrayOpen(true); })}
              >
                <HandCoins size={16} aria-hidden="true" />
                <span className="friend-header-menu-copy">
                  <strong>{t('Cover {name}’s tab · 15 Aura', { name: partnerFirst })}</strong>
                  <small>
                    {partnerDebt?.totalDebt > 0 || partnerDebt?.isBankrupt || partnerDebt?.isRecovering
                      ? t('Quietly wipe their debt')
                      : t('Gift +48h of extra grace time')}
                  </small>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="friend-header-menu-item"
                onClick={() => runHeaderAction(() => setPostcardOpen(true))}
              >
                <Mail size={16} aria-hidden="true" />
                <span className="friend-header-menu-copy"><strong>{t('Postcard')}</strong></span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="friend-header-menu-item"
                onClick={() => runHeaderAction(() => setGiftOpen(true))}
              >
                <Gift size={16} aria-hidden="true" />
                <span className="friend-header-menu-copy"><strong>{t('Treat Duo')}</strong></span>
              </button>
            </div>
            <div className="friend-header-menu-sep" role="separator" />
            <div className="friend-header-menu-group">
              <button
                type="button"
                role="menuitem"
                className="friend-header-menu-item"
                onClick={() => runHeaderAction(() => {
                  openPanel('chat');
                  setSearchOpen(true);
                  requestAnimationFrame(() => searchInputRef.current?.focus({ preventScroll: true }));
                })}
              >
                <Search size={16} aria-hidden="true" />
                <span className="friend-header-menu-copy"><strong>{t('Search chat')}</strong></span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="friend-header-menu-item"
                disabled={muteBusy}
                onClick={() => runHeaderAction(() => void handleToggleMute())}
              >
                {muted ? <Bell size={16} aria-hidden="true" /> : <BellOff size={16} aria-hidden="true" />}
                <span className="friend-header-menu-copy">
                  <strong>{muted ? t('Unmute notifications') : t('Mute notifications')}</strong>
                  <small>{muted ? t('Push alerts are paused for this Duo') : t('Pause push alerts for this Duo')}</small>
                </span>
              </button>
              {e2eeActive && safetyNumber && (
                <button
                  type="button"
                  role="menuitem"
                  className="friend-header-menu-item"
                  onClick={() => runHeaderAction(() => { openPanel('chat'); setSafetyOpen((v) => !v); })}
                >
                  <ShieldCheck size={16} aria-hidden="true" />
                  <span className="friend-header-menu-copy">
                    <strong>{t('End-to-end encrypted')}</strong>
                    <small>{t('Verify safety number')}</small>
                  </span>
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className="friend-header-menu-item"
                onClick={() => runHeaderAction(() => onAction('STYLE_DUO', friendship))}
              >
                <Palette size={16} aria-hidden="true" />
                <span className="friend-header-menu-copy"><strong>{t('Style your Duo')}</strong></span>
              </button>
            </div>
          </div>
        )}
      </div>
    </header>
    {!overlayOpen && searchOpen && (
      <div className="friend-inline-strip friend-search-strip" role="search" aria-label={t('Search chat')}>
        <Search size={15} className="friend-inline-strip-icon" aria-hidden="true" />
        <input
          ref={searchInputRef}
          type="search"
          className="friend-search-input"
          placeholder={t('Search messages in this chat…')}
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') { setSearchOpen(false); setSearchQuery(''); }
            if (event.key === 'Enter' && searchMatches.length) {
              event.preventDefault();
              stepSearch(event.shiftKey ? 1 : -1);
            }
          }}
        />
        {searchQuery.trim() && (
          <span className="friend-search-count" role="status">
            {searchMatches.length ? `${searchCursor + 1} / ${searchMatches.length}` : t('No matches')}
          </span>
        )}
        <div className="friend-search-nav">
          <button type="button" disabled={!searchMatches.length} aria-label={t('Previous match')} onClick={() => stepSearch(-1)}>
            <ChevronUp size={16} />
          </button>
          <button type="button" disabled={!searchMatches.length} aria-label={t('Next match')} onClick={() => stepSearch(1)}>
            <ChevronDown size={16} />
          </button>
          <button type="button" aria-label={t('Close search')} onClick={() => { setSearchOpen(false); setSearchQuery(''); }}>
            <X size={16} />
          </button>
        </div>
      </div>
    )}
    {!overlayOpen && safetyOpen && safetyNumber && (
      <div className="friend-inline-strip friend-safety-strip" role="region" aria-label={t('Safety number')}>
        <ShieldCheck size={16} className="friend-inline-strip-icon is-ok" aria-hidden="true" />
        <div className="friend-safety-copy">
          <strong>{t('Messages are end-to-end encrypted')}</strong>
          <small>{t('Compare this safety number with {name} to verify your encryption keys:', { name: partnerFirst })}</small>
          <code className="friend-safety-code">{safetyNumber}</code>
        </div>
        <button type="button" className="friend-strip-close" aria-label={t('Close')} onClick={() => setSafetyOpen(false)}>
          <X size={15} />
        </button>
      </div>
    )}
    {!overlayOpen && (e2eeState.status === 'locked' || hasLockedMessages) && (
      <div className="friend-inline-strip friend-unlock-strip" role="region" aria-label={t('Encrypted messages')}>
        <div className="friend-unlock-head">
          <Lock size={15} className="friend-inline-strip-icon" aria-hidden="true" />
          <div className="friend-unlock-copy">
            <strong>{t('Encrypted messages are locked on this device')}</strong>
            <small>{t('Enter your account password or recovery key to read encrypted chat history.')}</small>
          </div>
          {!unlockOpen && (
            <button type="button" className="friend-unlock-trigger" onClick={() => setUnlockOpen(true)}>
              {t('Unlock')}
            </button>
          )}
        </div>
        {unlockOpen && (
          <form className="friend-unlock-form" onSubmit={handleUnlockE2ee}>
            <div className="friend-unlock-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={unlockKind === 'password'} className={unlockKind === 'password' ? 'is-active' : ''} onClick={() => { setUnlockKind('password'); setUnlockError(''); }}>
                {t('Password')}
              </button>
              <button type="button" role="tab" aria-selected={unlockKind === 'recovery'} className={unlockKind === 'recovery' ? 'is-active' : ''} onClick={() => { setUnlockKind('recovery'); setUnlockError(''); }}>
                {t('Recovery key')}
              </button>
            </div>
            <div className="friend-unlock-row">
              <input
                type={unlockKind === 'password' ? 'password' : 'text'}
                autoComplete={unlockKind === 'password' ? 'current-password' : 'off'}
                placeholder={unlockKind === 'password' ? t('Account password') : 'HKW-XXXX-XXXX-XXXX-XXXX-XXXX'}
                value={unlockSecret}
                onChange={(event) => setUnlockSecret(event.target.value)}
                required
              />
              <button type="submit" className="friend-unlock-submit" disabled={unlockBusy || !unlockSecret.trim()}>
                {unlockBusy ? t('Unlocking…') : t('Unlock')}
              </button>
              <button type="button" className="friend-strip-close" aria-label={t('Close')} onClick={() => setUnlockOpen(false)}>
                <X size={15} />
              </button>
            </div>
            {unlockError && <p className="friend-unlock-error" role="alert">{unlockError}</p>}
          </form>
        )}
      </div>
    )}
    {showHealth && <div className={`friend-space-health ${summary.tone}`}><span><i aria-hidden="true" />{summary.label}</span><button type="button" className="friend-health-cta" onClick={() => onAction(friendship.season?.status === 'COMPLETE' ? 'RECAP' : 'CHECKIN', friendship)} disabled={friendship.season?.status !== 'COMPLETE' && !checkinAvailable}>{friendship.season?.status === 'COMPLETE' ? t('See recap') : checkinAvailable ? t('Check in') : t('Checked in')}<Check size={13} /></button></div>}
    {!overlayOpen && myPause.active && (
      <div className="friend-pause-banner is-mine" role="status">
        <Moon size={15} aria-hidden="true" />
        <div className="friend-pause-banner-copy">
          <strong>{t('Recharging · Clock paused ({hours}h left)', { hours: Math.max(1, Math.ceil((myPause.remainingMs || 0) / 3600000)) })}</strong>
          {myPause.note && <small>“{t(myPause.note)}”</small>}
        </div>
        <button type="button" className="friend-pause-resume-btn" disabled={pauseBusy} onClick={() => void handleResumePause()}>
          {pauseBusy ? t('Resuming…') : t('I’m back')}
        </button>
      </div>
    )}
    {!overlayOpen && partnerPause.active && (
      <div className="friend-pause-banner is-partner" role="status">
        <Moon size={15} aria-hidden="true" />
        <div className="friend-pause-banner-copy">
          <strong>{t('{name} is recharging ({hours}h left)', { name: partnerFirst, hours: Math.max(1, Math.ceil((partnerPause.remainingMs || 0) / 3600000)) })}</strong>
          {partnerPause.note && <small>“{t(partnerPause.note)}”</small>}
        </div>
      </div>
    )}
    {!overlayOpen && readyCapsules > 0 && (
      <button type="button" className="friend-space-capsule-banner" onClick={() => openPanel('story')}>
        <span className="friend-capsule-banner-badge"><Sparkles size={14} aria-hidden="true" /></span>
        <span><strong>{readyCapsules === 1 ? t('A sealed note is ready to open.') : t('{count} sealed notes are ready to open.', { count: readyCapsules })}</strong> {t('Tap to break the seal on your shelf.')}</span>
      </button>
    )}
    {!overlayOpen && (() => {
      const soon = (room.plans?.specialDates || []).find((item) => item.daysUntil <= 1);
      if (!soon) return null;
      return (
        <div className="friend-special-date-whisper" role="status">
          <Cake size={15} aria-hidden="true" />
          <span>
            <strong>{t('{day}: {title}', { day: soon.daysUntil === 0 ? t('Today') : t('Tomorrow'), title: soon.title })}</strong>
            <small>{t('Just a quiet reminder for you. Send a voice note, postcard, or give them a call.')}</small>
          </span>
        </div>
      );
    })()}
    {!overlayOpen && (
      <div className="friend-ritual-strip">
        <div className="friend-ritual-row">
          <div className="friend-mood-group">
            {room.moods?.partner && (
              <span className={`friend-mood-chip is-partner tone-${room.moods.partner.tone}`}>
                <span aria-hidden="true">{room.moods.partner.emoji}</span>
                <span>{(partner?.displayName || t('Friend')).trim().split(/\s+/)[0]}: {t(room.moods.partner.label)}</span>
              </span>
            )}
            <button
              type="button"
              className={`friend-mood-chip is-mine ${room.moods?.mine ? `tone-${room.moods.mine.tone}` : ''}`}
              aria-expanded={moodPickerOpen}
              disabled={moodBusy}
              onClick={() => { setMiniGameOpen(false); setPauseTrayOpen(false); setMoodPickerOpen((v) => !v); }}
            >
              <span aria-hidden="true">{room.moods?.mine ? room.moods.mine.emoji : '☕'}</span>
              <span>{room.moods?.mine ? t('You: {label}', { label: t(room.moods.mine.label) }) : t('Mood')}</span>
            </button>
            <button
              type="button"
              className={`friend-coffee-chip ${coffeeSent ? 'is-sent' : ''}`}
              disabled={coffeeBusy || coffeeSent}
              onClick={() => void handleQuickCoffee()}
              title={t('Send a gentle thinking-of-you coffee (no reply needed)')}
            >
              <Coffee size={13} aria-hidden="true" />
              <span>{coffeeSent ? t('Thinking of you sent') : coffeeBusy ? t('Sending…') : t('Thinking of you')}</span>
            </button>
            {room.plans?.pendingHangout && !room.plans.pendingHangout.initiatedByMe ? (
              <button type="button" className="friend-plan-chip is-confirm" onClick={() => openPanel('plans')}>
                <Check size={13} aria-hidden="true" />
                <span>{t('Confirm we hung out')}</span>
              </button>
            ) : room.plans?.pinned ? (
              <button type="button" className="friend-plan-chip" onClick={() => openPanel('plans')}>
                <MapPin size={12} aria-hidden="true" />
                <span>{t('Next: {title}', { title: room.plans.pinned.title })}{room.plans.pinned.when ? ` · ${room.plans.pinned.when}` : ''}</span>
              </button>
            ) : null}
          </div>
          <div className="friend-mood-group">
            <button
              type="button"
              className={`friend-reflection-toggle ${room.miniGame?.finished ? 'is-unlocked' : room.miniGame?.myTurn ? 'is-waiting-you' : ''}`}
              aria-expanded={miniGameOpen}
              onClick={() => { setMoodPickerOpen(false); setPauseTrayOpen(false); setMiniGameOpen((v) => !v); }}
            >
              <Gamepad2 size={13} aria-hidden="true" />
              <span>
                {room.miniGame?.finished
                  ? room.miniGame.winner === 'YOU' ? t('You won · Rematch') : t('Rematch')
                  : room.miniGame?.myTurn
                    ? t('Your turn · {label}', { label: t(room.miniGame.label) })
                    : room.miniGame
                      ? t(room.miniGame.label)
                      : t('Play')}
              </span>
            </button>
          </div>
        </div>
        {moodPickerOpen && (
          <div className="friend-mood-picker" role="group" aria-label={t('Mood')}>
            {MOOD_COASTERS.map((option) => (
              <button
                type="button"
                key={option.id}
                className={`friend-mood-option tone-${option.tone} ${room.moods?.mine?.id === option.id ? 'is-selected' : ''}`}
                disabled={moodBusy}
                onClick={() => void handleSelectMood(option.id)}
              >
                <span aria-hidden="true">{option.emoji}</span>
                <span>{option.id === 'LOW_BATTERY' ? t('Low battery · 48h') : t(option.label)}</span>
              </button>
            ))}
            {room.moods?.mine && (
              <button type="button" className="friend-mood-clear" disabled={moodBusy} onClick={() => void handleSelectMood(null)}>
                {t('Clear')}
              </button>
            )}
          </div>
        )}
        {pauseTrayOpen && (
          <div className="friend-pause-tray" role="region" aria-label={t('Low battery pause')}>
            <div className="friend-pause-tray-head">
              <div>
                <strong>{myPause.active ? t('Your clock is paused') : t('Step away without ghosting')}</strong>
                <p>{t('Freezes your contract clock for 48 hours and sends {name} a warm heads-up. Zero debt, zero guilt.', { name: partnerFirst })}</p>
              </div>
              <button type="button" className="friend-strip-close" aria-label={t('Close')} onClick={() => setPauseTrayOpen(false)}>
                <X size={15} />
              </button>
            </div>
            <div className="friend-pause-signals" role="radiogroup" aria-label={t('Warm signal')}>
              {LOW_BATTERY_SIGNALS.map((signal) => (
                <button
                  key={signal}
                  type="button"
                  role="radio"
                  aria-checked={pauseSignal === signal}
                  className={`friend-pause-signal-chip ${pauseSignal === signal ? 'is-selected' : ''}`}
                  onClick={() => setPauseSignal(signal)}
                >
                  {t(signal)}
                </button>
              ))}
            </div>
            <div className="friend-pause-tray-actions">
              {myPause.active && (
                <button type="button" className="friend-pause-secondary" disabled={pauseBusy} onClick={() => void handleResumePause()}>
                  {t('End pause now')}
                </button>
              )}
              <button type="button" className="friend-pause-primary" disabled={pauseBusy} onClick={() => void handleActivatePause()}>
                <Moon size={14} aria-hidden="true" />
                <span>{pauseBusy ? t('Pausing…') : myPause.active ? t('Update note') : t('Pause clock for 48h')}</span>
              </button>
            </div>
          </div>
        )}
        {peaceTrayOpen && (
          <form className="friend-pause-tray" onSubmit={handleSendPeaceOffering} aria-label={t('Peace offering')}>
            <div className="friend-pause-tray-head">
              <div>
                <strong>{t('Slide a Peace Offering across the table')}</strong>
                <p>{t('Reset fixable awkwardness without having to write a heavy paragraph.')}</p>
              </div>
              <button type="button" className="friend-strip-close" aria-label={t('Close')} onClick={() => setPeaceTrayOpen(false)}>
                <X size={15} />
              </button>
            </div>
            <div className="friend-pause-signals" role="group" aria-label={t('Peace offering prompts')}>
              {PEACE_OFFERING_STARTERS.map((line) => (
                <button
                  key={line}
                  type="button"
                  className={`friend-pause-signal-chip ${peaceText.trim() === t(line) || peaceText.trim() === line ? 'is-selected' : ''}`}
                  onClick={() => setPeaceText(t(line))}
                >
                  {t(line)}
                </button>
              ))}
            </div>
            <input
              type="text"
              className="friend-peace-input"
              maxLength={240}
              value={peaceText}
              onChange={(event) => setPeaceText(event.target.value)}
              placeholder={t('Or write a short honest line…')}
              aria-label={t('Peace offering message')}
            />
            <div className="friend-pause-tray-actions">
              <button type="button" className="friend-pause-secondary" disabled={peaceBusy} onClick={() => setPeaceTrayOpen(false)}>
                {t('Cancel')}
              </button>
              <button type="submit" className="friend-pause-primary" disabled={peaceBusy || !peaceText.trim()}>
                <HeartHandshake size={14} aria-hidden="true" />
                <span>{peaceBusy ? t('Sliding across…') : t('Slide across the table')}</span>
              </button>
            </div>
          </form>
        )}
        {tabTrayOpen && (
          <div className="friend-pause-tray" role="region" aria-label={t('Cover their tab')}>
            <div className="friend-pause-tray-head">
              <div>
                <strong>{t('Cover {name}’s tab · 15 Aura', { name: partnerFirst })}</strong>
                <p>
                  {partnerDebt?.totalDebt > 0 || partnerDebt?.isBankrupt || partnerDebt?.isRecovering
                    ? t('Quietly wipes {name}’s debt and resets their clock, plus +10 Duo XP together.', { name: partnerFirst })
                    : t('Gifts {name} +48 hours of extra grace time on their clock, plus +10 Duo XP together.', { name: partnerFirst })}
                </p>
              </div>
              <button type="button" className="friend-strip-close" aria-label={t('Close')} onClick={() => setTabTrayOpen(false)}>
                <X size={15} />
              </button>
            </div>
            <div className="friend-pause-tray-actions">
              <button type="button" className="friend-pause-secondary" disabled={tabBusy} onClick={() => setTabTrayOpen(false)}>
                {t('Cancel')}
              </button>
              <button type="button" className="friend-pause-primary" disabled={tabBusy} onClick={() => void handleCoverPartnerTab()}>
                <HandCoins size={14} aria-hidden="true" />
                <span>{tabBusy ? t('Covering tab…') : t('Cover tab · 15 Aura')}</span>
              </button>
            </div>
          </div>
        )}
        {miniGameOpen && (
          <DuoMiniGameCard
            friendshipId={id}
            partnerName={partner?.displayName || t('Your friend')}
            miniGame={room.miniGame}
            onClose={() => setMiniGameOpen(false)}
            onUpdated={(nextGame, rewards) => {
              setRoom((previous) => ({ ...previous, miniGame: nextGame }));
              if (rewards) {
                void load();
                void callbacks.current.onRefresh?.();
              }
            }}
          />
        )}
      </div>
    )}
    {summary.needsAction && !overlayOpen && <button className="friend-space-attention" onClick={() => openContract(true)}><span>{summary.detail}</span></button>}
    {contractOpen ? <div className="friend-space-contract"><ContractDetails friendship={friendship} currentUserId={currentUserId} onAction={onAction} socialState={socialState} onActivitySeen={onActivitySeen} onOpenConversation={() => openPanel('chat')} /><button className="friend-contract-return" onClick={() => openPanel('chat')}>{t('Back to conversation')} <MessageCircle size={16} /></button></div> : plansOpen ? <div className="friend-space-contract"><DuoPlansPanel friendshipId={id} partnerName={partner?.displayName || t('Your friend')} plans={room.plans} onOpenPact={() => openPanel('contract')} onUpdated={(nextPlans, rewards) => { setRoom((previous) => ({ ...previous, plans: nextPlans })); if (rewards) { void load(); void callbacks.current.onRefresh?.(); } }} /></div> : storyOpen ? <div className="friend-space-contract"><DuoStoryDrawer friendship={friendship} partnerName={partner?.displayName || t('Your friend')} partnerId={partnerId} currentUserId={currentUserId} onOpenConversation={() => openPanel('chat')} onJumpToEvent={(eventId) => { openPanel('chat'); setTimeout(() => jumpToMessage(eventId), 120); }} onChanged={() => { void load(); void callbacks.current.onRefresh?.(); }} /></div> : <>
      {moment?.status === 'OPEN' && <button className="friend-space-moment" onClick={() => openContract(true)}><span>{moment.type === 'SPLIT_DECISION' ? t('Split Decision') : moment.type === 'DOUBLE_DARE' ? t('Double Dare') : t('Hot Seat')} · {moment.answered ? t('Waiting on them') : t('Your turn')}</span></button>}
      <div className="friend-space-timeline" ref={listRef} onScroll={() => {
        const list = listRef.current;
        // A keyboard resize can emit scroll before ResizeObserver runs. It
        // should not turn following the latest message into reading history.
        if (window.ResizeObserver && listHeightRef.current !== list.clientHeight) return;
        nearBottomRef.current = list.scrollHeight - list.scrollTop - list.clientHeight < 100;
        if (nearBottomRef.current) { setNewUpdates(false); acknowledge(room.items); syncReads(); }
      }}>
        {error && <div className="friend-space-error" role="status"><span>{error}</span><button onClick={() => void load()}>{t('Retry')}</button></div>}
        {loading && !room.items.length ? <div className="friend-space-empty" role="status">{t('Opening your space…')}</div> : <>
          {room.hasMore && <button className="friend-load-older" disabled={loadingOlder} onClick={() => void older()}>{loadingOlder ? t('Loading…') : t('Earlier messages')}</button>}
          {shared && <div className="friend-first-shared"><span>{t('First check-in together')}</span><strong>{t('Both showed up.')}</strong><p>{t('You + {name} earned {xp} Duo XP together.', { name: partner?.displayName, xp: shared.xp })}</p><button onClick={() => onActivitySeen?.([shared])} aria-label={t('Close')}><X size={16} /></button></div>}
          {focusOutsidePage && <section className="friend-opened-update" aria-label={t('Opened from Activity')}><span>{t('Opened from Activity')}</span>{renderItem(resolvedFocusItem)}</section>}
          {!resolvedItems.length && !error && <div className="friend-space-empty"><div className="friend-empty-badge"><MessageCircle size={26} strokeWidth={1.7} /></div><strong>{t('Pull up a chair with {name}.', { name: partner?.displayName })}</strong><p>{t('Drop a message, send a warm postcard, or leave a voice note. Everything you keep stays on your shelf.')}</p><button type="button" className="btn btn-aura btn-sm" onClick={() => setPostcardOpen(true)}><Mail size={15} />{t('Send first postcard')}</button></div>}
          {resolvedItems.map((item, index) => <React.Fragment key={item.id}>{(index === 0 || dateLabel(resolvedItems[index - 1].createdAt, lang, t) !== dateLabel(item.createdAt, lang, t)) && <div className="friend-timeline-date"><span>{dateLabel(item.createdAt, lang, t)}</span></div>}{unreadAnchorId === item.id && !item.mine && <div className="friend-unread-divider" role="separator"><span>{t('New messages')}</span></div>}{renderItem(item, resolvedItems[index - 1], resolvedItems[index + 1] || firstPendingItem)}</React.Fragment>)}
          {pendingMessages.map((pending, idx) => {
            const prevItem = idx === 0 ? room.items.at(-1) : pendingMessages[idx - 1];
            const nextItem = pendingMessages[idx + 1] || null;
            return (
              <article key={pending.id} className={`friend-event conversation mine friend-pending-message ${messagesTogether(prevItem, pending) ? 'is-grouped-before' : ''} ${messagesTogether(pending, nextItem) ? 'is-grouped-after' : ''} ${pending.status === 'FAILED' ? 'has-failed' : ''}`}>
                <div className="friend-bubble-row">
                  <div className="friend-bubble-stage">
                    <div className={`friend-message-bubble ${pending.image ? 'has-photo' : ''}`}>
                      {renderReplyQuote(pending.replyTo)}
                      {pending.image && <ChatPhoto image={pending.image} alt={t('Photo')} onLoaded={followPreview} />}
                      {(() => {
                        const pendingMeta = (
                          <span className="friend-message-meta" role="status">
                            {pending.status === 'SENDING'
                              ? <><LoaderCircle size={13} className="friend-sending-icon" />{t('Sending')}</>
                              : <><AlertCircle size={13} />{t('Delivery unconfirmed')}</>}
                          </span>
                        );
                        return (
                          <div className={`friend-message-body ${pending.text ? 'is-text-flow' : ''} ${pending.image && !pending.text ? 'is-photo-only' : ''}`}>
                            {pending.text ? <ChatMessageText text={pending.text} meta={pendingMeta} /> : pendingMeta}
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                </div>
                {pending.status === 'FAILED' && (
                  <div className="friend-pending-actions">
                    <button className="friend-message-retry" type="button" onClick={() => retryPendingMessage(pending)}>{t('Retry message')}</button>
                    <button className="friend-message-dismiss" type="button" onClick={() => dismissPendingMessage(pending.id)}>{t('Dismiss')}</button>
                  </div>
                )}
              </article>
            );
          })}
          {presence?.typing && (
            <div className="friend-typing-row" role="status" aria-live="polite">
              <span className="friend-msg-avatar" aria-hidden="true"><UserAvatar person={partner} size="sm" decorative /></span>
              <div className="friend-typing-bubble">
                <span className="chat-typing-dots" aria-hidden="true"><i /><i /><i /></span>
                <span className="friend-space-sr-only">{t('{name} is typing…', { name: partnerFirst })}</span>
              </div>
            </div>
          )}
        </>}
      </div>
      {newUpdates && <button className="friend-new-updates" onClick={() => { listRef.current.scrollTop = listRef.current.scrollHeight; nearBottomRef.current = true; setNewUpdates(false); acknowledge(room.items); syncReads(); }}>{t('New updates')} <ArrowDown size={15} /></button>}
      <div className="friend-composer-dock">
        {unavailable ? <div className="friend-space-ended" role="status"><p>{t('This space is no longer available.')}</p><button onClick={onBack}>{t('Back to your table')}</button></div> : <>
        {plusMenuOpen && !voiceOpen && (
          <div className="friend-plus-tray" role="group" aria-label={t('More options')}>
            <div className="friend-plus-grid">
              <button type="button" className="friend-plus-item" onClick={() => { setPlusMenuOpen(false); photoInputRef.current?.click(); }}><ImagePlus size={17} aria-hidden="true" /><span>{t('Photo')}</span></button>
              <button type="button" className="friend-plus-item" onClick={() => { setPlusMenuOpen(false); setVoiceOpen(true); }}><Mic size={17} aria-hidden="true" /><span>{t('Voice note')}</span></button>
            </div>
            <p className="friend-format-hint">
              {t('Format')}: <code>**bold**</code> · <code>_italic_</code> · <code>~~strike~~</code> · <code>`code`</code> · <code>&gt; quote</code>
            </p>
          </div>
        )}
        <input
          ref={photoInputRef}
          className="friend-space-sr-only"
          type="file"
          accept="image/*"
          tabIndex={-1}
          onChange={(event) => void handlePhotoSelected(event)}
        />
        {attachedPhoto && !voiceOpen && (
          <div className="chat-attach-banner" role="region" aria-label={t('Photo ready')}>
            <img className="chat-attach-thumb" src={attachedPhoto.previewUrl} alt="" />
            <div className="chat-attach-copy">
              <strong>{t('Photo ready')}</strong>
              <span>{t('Add a caption or tap Send')}</span>
            </div>
            <button type="button" className="chat-attach-remove" aria-label={t('Remove photo')} onClick={clearAttachedPhoto}>
              <X size={16} />
            </button>
          </div>
        )}
        {editingItem && (
          <div className="friend-reply-banner is-editing" role="region" aria-label={t('Editing message')}>
            <div className="friend-reply-banner-copy">
              <strong>{t('Editing message')}</strong>
              <span>{editingItem.text}</span>
            </div>
            <button type="button" className="friend-reply-banner-close" aria-label={t('Cancel edit')} onClick={cancelEdit}>
              <X size={15} />
            </button>
          </div>
        )}
        {replyTo && !editingItem && (
          <div className="friend-reply-banner" role="region" aria-label={t('Replying to {name}', { name: replyTo.actorName })}>
            <div className="friend-reply-banner-copy">
              <strong>{t('Replying to {name}', { name: replyTo.actorName })}</strong>
              <span>{replyTo.text}</span>
            </div>
            <button type="button" className="friend-reply-banner-close" aria-label={t('Cancel reply')} onClick={() => setReplyTo(null)}>
              <X size={15} />
            </button>
          </div>
        )}
        {voiceOpen ? <VoiceMessageComposer friendshipId={id} partnerId={partnerId} currentUserId={String(currentUserId)} onCancel={() => { setVoiceOpen(false); composerRef.current?.focus({ preventScroll: true }); }} onSend={async (payload) => { const activeReplyId = replyTo?.id; await send(activeReplyId ? { ...payload, replyToId: activeReplyId } : payload); if (aliveRef.current) { setVoiceOpen(false); setReplyTo(null); } }} /> : <form className={`friend-composer ${(draft.trim() || attachedPhoto) ? 'has-draft' : ''}`} onSubmit={sendText}>
          <button
            type="button"
            className={`friend-compose-circle tool-plus ${plusMenuOpen ? 'is-open' : ''}`}
            onClick={() => setPlusMenuOpen((v) => !v)}
            aria-label={t('More options')}
            aria-expanded={plusMenuOpen}
            title={t('More')}
          >
            <Plus size={20} strokeWidth={1.9} />
          </button>
          <div className="friend-compose-pill">
            <div className="friend-compose-field" data-draft={draft}>
              <textarea
                ref={composerRef}
                aria-label={t('Write to {name}…', { name: partner?.displayName || t('Your friend') })}
                placeholder={t('Write to {name}…', { name: partnerFirst })}
                value={draft}
                maxLength={1000}
                rows={1}
                onChange={(event) => { const nextVal = event.target.value; setDraft(nextVal); signalTyping(nextVal); }}
                onBlur={stopTypingNow}
                onKeyDown={(event) => {
                  if (applyComposerFormatShortcut(event, draft, (nextVal) => { setDraft(nextVal); signalTyping(nextVal); })) return;
                  if (event.key === 'Escape') { setPlusMenuOpen(false); setHeaderMenuOpen(false); setReplyTo(null); if (editingItem) cancelEdit(); }
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent?.isComposing && event.keyCode !== 229 && window.matchMedia('(pointer:fine)').matches) { event.preventDefault(); sendText(); }
                }}
              />
            </div>
            <button
              type="button"
              className="friend-compose-inline-btn"
              disabled={photoBusy}
              onClick={() => photoInputRef.current?.click()}
              aria-label={t('Send a photo')}
              title={t('Send a photo')}
            >
              {photoBusy ? <LoaderCircle size={18} className="friend-sending-icon" /> : <ImagePlus size={19} strokeWidth={1.85} />}
            </button>
          </div>
          {(draft.trim() || attachedPhoto) ? (
            <button className="friend-compose-circle friend-compose-send" type="submit" disabled={editBusy} aria-label={editingItem ? t('Save edit') : t('Send message')} title={editingItem ? t('Save edit') : t('Send message')}>
              {editingItem ? <Check size={19} strokeWidth={2.2} /> : <Send size={18} strokeWidth={2} />}
            </button>
          ) : (
            <button
              type="button"
              className="friend-compose-circle friend-compose-voice"
              onClick={() => { setPlusMenuOpen(false); setVoiceOpen(true); }}
              aria-label={t('Record a voice message')}
              title={t('Voice message')}
            >
              <Mic size={20} strokeWidth={1.9} />
            </button>
          )}
        </form>}
        {draft.length >= 850 && <div className="friend-composer-context"><small className="friend-message-count">{draft.length}/1000</small></div>}
      </>}
      </div>
    </>}
    {giftOpen && (
      <DuoGiftSheet
        friendshipId={id}
        partnerName={partner?.displayName || 'your friend'}
        auraBalance={authUser?.auraBalance || 0}
        onClose={() => setGiftOpen(false)}
        onSent={(item) => {
          if (item) {
            scrollRef.current = { bottom: true };
            nearBottomRef.current = true;
            setRoom((previous) => ({ ...previous, items: mergeItems(previous.items, [item]) }));
          }
          void load();
          void callbacks.current.onRefresh?.();
        }}
      />
    )}
    {postcardOpen && (
      <CarePostcardSheet
        friendshipId={id}
        partnerName={partner?.displayName || 'your friend'}
        onClose={() => setPostcardOpen(false)}
        onSent={(item) => {
          if (item?.checkin?.status === 'CHECKED_IN') playGameSound('checkin', currentUserId, item.id);
          if (item) {
            scrollRef.current = { bottom: true };
            nearBottomRef.current = true;
            setRoom((previous) => ({ ...previous, items: mergeItems(previous.items, [item]) }));
          }
          void load();
          void callbacks.current.onRefresh?.();
        }}
      />
    )}
  </section>;
};
