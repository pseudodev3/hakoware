import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowDown, ArrowLeft, Bookmark, Check, CheckCheck, ChevronDown, Coffee, Gamepad2, Gift, Heart, LoaderCircle, Lock, LockOpen, Mail, MessageCircle, Mic, Palette, RefreshCw, ScrollText, Send, Smile, SmilePlus, Sparkles, Swords, X } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { answerWeeklyReflection, getContractTimeline, leaveCoffeeOnTable, markContractTimelineRead, pinWeeklyReflection, reactToContractMessage, saveDuoKeepsake, sendContractMessage, setDuoMood } from '../../../services/friendshipService';
import { UserAvatar } from '../../../shared/components/UserAvatar';
import { ChatMessageText } from '../../../shared/components/ChatMessageText';
import { DuoCover } from '../../../shared/components/DuoIdentity';
import { ContractDetails } from './ContractDetails';
import { DuoStoryDrawer } from './DuoStoryDrawer';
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

const mergeItems = (old, next) => [...new Map([...old, ...next].map((item) => [item.id, item])).values()]
  .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt) || String(a.id).localeCompare(String(b.id)));
const dateLabel = (value) => {
  const date = new Date(value); const today = new Date(); const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: date.getFullYear() !== today.getFullYear() ? 'numeric' : undefined });
};
const messageTypes = new Set(['MESSAGE', 'CHECKIN_REPLY']);
const routineTypes = new Set(['CHECKIN', 'CHECKIN_REACTION', 'POKE', 'DUO_IDENTITY_CHANGED', 'BANKRUPTCY_RECOVERY_STARTED', 'BANKRUPTCY_RECOVERED', 'CONTRACT_CREATED', 'CONTRACT_ACCEPTED', 'SEASON_STARTED', 'KEEPSAKE_SAVED', 'CAPSULE_SEALED', 'WEEKLY_REFLECTION_UNLOCKED', 'COFFEE_LEFT', 'MINIGAME_COMPLETED']);
const messagesTogether = (first, second) => {
  if (!first || !second || !messageTypes.has(first.type) || !messageTypes.has(second.type) || first.mine !== second.mine) return false;
  const earlier = new Date(first.createdAt), later = new Date(second.createdAt);
  const gap = later - earlier;
  return gap >= 0 && gap < 5 * 60 * 1000 && earlier.toDateString() === later.toDateString();
};
const EMOJIS = ['❤️', '😂', '🤝', '👀', '✨', '🥹'];
const WARM_REACTIONS = ['❤️', '🥹', '😂', '☕'];
const MOOD_COASTERS = [
  { id: 'COZY', label: 'Cozy', emoji: '☕', tone: 'tangerine' },
  { id: 'HEADS_DOWN', label: 'Heads down', emoji: '🎧', tone: 'sky' },
  { id: 'NEED_LAUGH', label: 'Need a laugh', emoji: '✨', tone: 'berry' },
  { id: 'LOW_BATTERY', label: 'Low battery', emoji: '🌙', tone: 'honey' },
  { id: 'UP_FOR_COFFEE', label: 'Up to chat', emoji: '🌿', tone: 'matcha' }
];
const CONVERSATION_SPARKS = [
  'What’s been taking up most of your headspace this week?',
  'Best thing you’ve eaten or drank lately?',
  'What’s one small win you didn’t celebrate yet?',
  'Send me a song that fits today’s exact mood.',
  'What’s something you’re quietly looking forward to?',
  'If we had a free hour at a cafe right now, what are we talking about?',
  'What made you genuinely laugh recently?',
  'How are you actually doing — not the quick version?'
];
const readDraft = (key) => { try { return localStorage.getItem(key) || ''; } catch { return ''; } };
const readRetry = (key) => { try { const value = JSON.parse(localStorage.getItem(key)); return /^[a-zA-Z0-9_-]{16,80}$/.test(value?.clientId || '') && typeof value.text === 'string' ? value : null; } catch { return null; } };

export const FriendSpace = ({ friendship, currentUserId, socialState, focusEventId, initialContract = false, onBack, onAction, onRefresh, onActivitySeen }) => {
  const { user: authUser } = useAuth();
  const id = friendship._id || friendship.id;
  const { partner } = getContractSides(friendship, currentUserId);
  const summary = friendSummary(friendship, currentUserId);
  const [panel, setPanel] = useState(initialContract ? 'contract' : 'chat');
  const contractOpen = panel === 'contract';
  const storyOpen = panel === 'story';
  const overlayOpen = panel !== 'chat';
  const overlayOpenRef = useRef(overlayOpen);
  overlayOpenRef.current = overlayOpen;
  const [postcardOpen, setPostcardOpen] = useState(false);
  const [giftOpen, setGiftOpen] = useState(false);
  const [coffeeBusy, setCoffeeBusy] = useState(false);
  const [sparksOpen, setSparksOpen] = useState(false);
  const [sparkPage, setSparkPage] = useState(0);
  const [keepingId, setKeepingId] = useState(null);
  const [reactPickerId, setReactPickerId] = useState(null);
  const [moodPickerOpen, setMoodPickerOpen] = useState(false);
  const [moodBusy, setMoodBusy] = useState(false);
  const [reflectionOpen, setReflectionOpen] = useState(false);
  const [miniGameOpen, setMiniGameOpen] = useState(false);
  const [reflectionDraft, setReflectionDraft] = useState('');
  const [reflectionBusy, setReflectionBusy] = useState(false);
  const [room, setRoom] = useState({ items: [], nextCursor: null, hasMore: false, focusItem: null, checkin: null, moods: { mine: null, partner: null }, weeklyReflection: null, miniGame: null });
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState(false);
  const draftKey = `hakoware:message-draft:${currentUserId}:${id}`;
  const [draft, setDraft] = useState(() => readDraft(draftKey).slice(0, 1000));
  const [pendingMessage, setPendingMessage] = useState(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [newUpdates, setNewUpdates] = useState(false);
  const listRef = useRef(null);
  const listHeightRef = useRef(null);
  const composerRef = useRef(null);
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
  const failedSend = useRef(readRetry(`${draftKey}:retry`));
  const pendingReads = useRef(new Set());
  const readBusy = useRef(false);
  const sendBusy = useRef(false);
  const roomRef = useRef(room);
  const milestoneHistory = useRef(null);
  useEffect(() => { milestoneHistory.current = null; }, [id, currentUserId]);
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
  }, [draft, voiceOpen, panel, pendingMessage]);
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
      if (!nearBottomRef.current && data.items.some((item) => !roomRef.current.items.some((old) => old.id === item.id))) setNewUpdates(true);
      if (nearBottomRef.current && !overlayOpenRef.current) acknowledge([...data.items, ...(data.focusItem ? [data.focusItem] : [])]);
      syncReads();
      setError('');
    } catch (err) { if (aliveRef.current && request === requestRef.current) { setError(err.message || 'Could not load your conversation'); if (err.status === 404 || err.status === 403) setUnavailable(true); } }
    finally { if (aliveRef.current && request === requestRef.current) setLoading(false); }
  }, [id, focusEventId, acknowledge, syncReads]);
  useEffect(() => {
    initialRef.current = true;
    nearBottomRef.current = true;
    setPanel(initialContract ? 'contract' : 'chat');
  }, [focusEventId, initialContract]);
  useEffect(() => {
    aliveRef.current = true; backRef.current?.focus({ preventScroll: true });
    void load();
    const refresh = () => { if (document.visibilityState === 'visible') void load(); };
    const timer = setInterval(refresh, 15000);
    document.addEventListener('visibilitychange', refresh);
    return () => { aliveRef.current = false; requestRef.current += 1; clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [load]);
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
    setSendError(''); setNewUpdates(false);
    void load(); void callbacks.current.onRefresh?.();
  };
  const sendText = async (event, retryText) => {
    event?.preventDefault();
    const text = (retryText ?? draft).trim();
    if (!text || sendBusy.current) return;
    const payload = failedSend.current?.text === text ? failedSend.current : { clientId: crypto.randomUUID(), text };
    failedSend.current = payload; sendBusy.current = true; setSending(true); setSendError('');
    try { localStorage.setItem(`${draftKey}:retry`, JSON.stringify(payload)); } catch { /* The in-memory retry key still prevents duplicate sends. */ }
    setPendingMessage({ id: payload.clientId, text, createdAt: new Date().toISOString(), status: 'SENDING' });
    setEmojiOpen(false);
    setSparksOpen(false);
    try {
      await send(payload);
      if (aliveRef.current) { failedSend.current = null; try { localStorage.removeItem(`${draftKey}:retry`); } catch { /* Optional local storage. */ } setPendingMessage(null); setDraft((value) => value.trim() === text ? '' : value); composerRef.current?.focus({ preventScroll: true }); }
    } catch (err) { if (aliveRef.current) { setSendError(err.message || 'Couldn’t confirm delivery. Retry to send it once.'); setPendingMessage((value) => ({ ...value, status: 'FAILED' })); } }
    finally { sendBusy.current = false; if (aliveRef.current) setSending(false); }
  };
  const insertEmoji = (emoji) => {
    const input = composerRef.current;
    const start = input?.selectionStart ?? draft.length;
    const end = input?.selectionEnd ?? start;
    if (draft.length - (end - start) + emoji.length > 1000) return;
    setDraft(draft.slice(0, start) + emoji + draft.slice(end));
    setEmojiOpen(false);
    requestAnimationFrame(() => { input?.focus({ preventScroll: true }); input?.setSelectionRange(start + emoji.length, start + emoji.length); });
  };
  const applySpark = (spark) => {
    setDraft(spark);
    setSparksOpen(false);
    setEmojiOpen(false);
    requestAnimationFrame(() => {
      const input = composerRef.current;
      input?.focus({ preventScroll: true });
      input?.setSelectionRange(spark.length, spark.length);
    });
  };
  const visibleSparks = Array.from({ length: 4 }, (_, index) => CONVERSATION_SPARKS[(sparkPage * 4 + index) % CONVERSATION_SPARKS.length]);
  const handleKeep = async (item) => {
    if (!item?.id || item.kept || keepingId) return;
    setKeepingId(item.id);
    try {
      await saveDuoKeepsake(id, { eventId: item.id });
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
    if (!item?.id) return;
    setReactPickerId(null);
    try {
      const result = await reactToContractMessage(id, item.id, emoji);
      if (!aliveRef.current) return;
      setRoom((previous) => ({
        ...previous,
        items: previous.items.map((entry) => (entry.id === item.id ? { ...entry, reactions: result.reactions } : entry))
      }));
    } catch (err) {
      if (aliveRef.current) setError(err.message || 'Could not update reaction.');
    }
  };
  const handleQuickCoffee = async () => {
    if (coffeeBusy) return;
    setCoffeeBusy(true);
    try {
      const result = await leaveCoffeeOnTable(id);
      if (aliveRef.current && result?.item) {
        scrollRef.current = { bottom: true };
        nearBottomRef.current = true;
        setRoom((previous) => ({ ...previous, items: mergeItems(previous.items, [result.item]) }));
      }
      void load();
    } catch (err) {
      if (aliveRef.current) setError(err.message || 'Could not leave a coffee right now.');
    } finally {
      if (aliveRef.current) setCoffeeBusy(false);
    }
  };
  const handleSelectMood = async (moodId) => {
    if (moodBusy) return;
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
  const handleSubmitReflection = async (event) => {
    event.preventDefault();
    if (!reflectionDraft.trim() || reflectionBusy) return;
    setReflectionBusy(true);
    try {
      const result = await answerWeeklyReflection(id, reflectionDraft.trim());
      if (aliveRef.current && result?.weeklyReflection) {
        setRoom((previous) => ({ ...previous, weeklyReflection: result.weeklyReflection }));
        setReflectionDraft('');
        void load();
      }
    } catch (err) {
      if (aliveRef.current) setError(err.message || 'Could not save your reflection.');
    } finally {
      if (aliveRef.current) setReflectionBusy(false);
    }
  };
  const handlePinReflection = async () => {
    if (reflectionBusy) return;
    setReflectionBusy(true);
    try {
      const result = await pinWeeklyReflection(id);
      if (aliveRef.current && result?.weeklyReflection) {
        setRoom((previous) => ({ ...previous, weeklyReflection: result.weeklyReflection }));
        void callbacks.current.onRefresh?.();
      }
    } catch (err) {
      if (aliveRef.current) setError(err.message || 'Could not pin this reflection.');
    } finally {
      if (aliveRef.current) setReflectionBusy(false);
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
  const renderReactControl = (item) => (
    <div className="friend-react-wrap">
      <button
        type="button"
        className={`friend-keep-btn friend-react-btn ${reactPickerId === item.id ? 'is-open' : ''}`}
        aria-label="React to message"
        aria-expanded={reactPickerId === item.id}
        onClick={() => setReactPickerId((current) => (current === item.id ? null : item.id))}
      >
        <SmilePlus size={15} />
      </button>
      {reactPickerId === item.id && (
        <div className="friend-react-popover" role="group" aria-label="Warm reactions">
          {WARM_REACTIONS.map((emoji) => (
            <button type="button" key={emoji} aria-label={`React with ${emoji}`} onClick={() => void handleReact(item, emoji)}>
              {emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
  const shared = socialState?.firstMutualCheckin;
  const moment = socialState?.moment;
  const checkinAvailable = canCheckin(friendship, currentUserId);
  const readyCapsules = friendship.story?.readyCapsuleCount || 0;
  const daysTogether = friendship.story?.daysTogether || 0;
  const showHealth = !overlayOpen && (summary.needsAction || checkinAvailable || friendship.season?.status === 'COMPLETE');
  const pendingTimelineItem = pendingMessage && { ...pendingMessage, type: 'MESSAGE', mine: true };
  const roomStyle = {
    ...duoStyle(friendship),
    ...(friendship.identity?.palette ? {} : { '--duo-accent': 'var(--accent)', '--duo-ink': 'var(--accent-ink)' })
  };
  const renderItem = (item, previous = null, next = null) => {
    const postcard = item.type === 'CARE_POSTCARD';
    const conversation = messageTypes.has(item.type);
    const isFocus = item.id === focusEventId;
    const routine = routineTypes.has(item.type) && !item.milestone && !item.voice && !item.voiceUnavailable && !item.moment;
    const groupedBefore = messagesTogether(previous, item);
    const groupedAfter = messagesTogether(item, next);
    const showPartnerAvatar = !item.mine && !groupedAfter;
    if (postcard) {
      return <article key={item.id} data-friend-event={item.id} tabIndex={-1} className={`friend-event conversation has-postcard ${item.mine ? 'mine' : 'theirs'} ${isFocus ? 'is-focused' : ''}`}>
        <div className="friend-bubble-row">
          {!item.mine && <span className="friend-msg-avatar"><UserAvatar person={partner} size="sm" decorative /></span>}
          <div className={`friend-postcard tone-${item.postcard?.tone || 'tangerine'}`}>
            <div className="friend-postcard-top">
              <span className="friend-postcard-stamp"><Heart size={12} aria-hidden="true" /> {item.postcard?.stamp || 'Care postcard'}</span>
              <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</time>
            </div>
            <p className="friend-postcard-body">{item.text}</p>
            <div className="friend-postcard-foot">
              <span>{item.postcard?.label || 'Care postcard'}</span>
              <span>{item.mine ? `To ${partner?.displayName || 'your friend'}` : `From ${item.actorName}`}</span>
            </div>
          </div>
          <div className="friend-bubble-actions">
            {renderReactControl(item)}
            <button
              type="button"
              className={`friend-keep-btn ${item.kept ? 'is-kept' : ''}`}
              disabled={item.kept || keepingId === item.id}
              aria-label={item.kept ? 'Saved to keepsake shelf' : 'Save postcard to keepsake shelf'}
              title={item.kept ? 'Saved to keepsake shelf' : 'Save to keepsake shelf'}
              onClick={() => void handleKeep(item)}
            >
              <Bookmark size={16} fill={item.kept ? 'currentColor' : 'none'} />
            </button>
          </div>
        </div>
        {renderReactions(item)}
        {item.checkin?.status === 'CHECKED_IN' && <span className="friend-message-checkin"><Check size={13} />Checked in, +{item.checkin.xp} Duo XP</span>}
      </article>;
    }
    return <article key={item.id} data-friend-event={item.id} tabIndex={-1} className={`friend-event ${conversation ? 'conversation' : 'shared-event'} ${routine ? 'is-routine' : ''} ${item.mine ? 'mine' : 'theirs'} ${groupedBefore ? 'is-grouped-before' : ''} ${groupedAfter ? 'is-grouped-after' : ''} ${isFocus ? 'is-focused' : ''}`}>
      {conversation ? <>
        <div className="friend-bubble-row">
          {!item.mine && (
            <span className={`friend-msg-avatar ${showPartnerAvatar ? '' : 'is-spacer'}`} aria-hidden="true">
              {showPartnerAvatar && <UserAvatar person={partner} size="sm" decorative />}
            </span>
          )}
          <div className={`friend-message-bubble ${item.voice || item.voiceUnavailable ? 'has-voice' : ''}`}>
          {!item.mine && <span className="friend-message-author friend-space-sr-only">{item.actorName}</span>}
          {item.voice ? <VoiceMessage voice={item.voice} /> : <ChatMessageText text={item.text} kind="duo" messageId={item.id} onLayout={followPreview} />}
          {item.voiceUnavailable && <small>Audio is no longer available.</small>}
          <span className="friend-message-meta"><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</time>{item.receipt && <span className={`friend-message-receipt ${item.receipt.status === 'READ' ? 'is-read' : ''}`} role="img" aria-label={item.receipt.status === 'READ' ? 'Read by your friend' : 'Sent'} title={item.receipt.status === 'READ' ? 'Read by your friend' : 'Sent'}>{item.receipt.status === 'READ' ? <CheckCheck size={16} /> : <Check size={16} />}</span>}</span>
          {item.mine && item.checkin?.status === 'NEEDS_ACTION' && <span className="friend-message-checkin-note">{item.checkin.reason}</span>}
          </div>
          <div className="friend-bubble-actions">
            {renderReactControl(item)}
            {Boolean(item.text) && !item.voice && (
              <button
                type="button"
                className={`friend-keep-btn ${item.kept ? 'is-kept' : ''}`}
                disabled={item.kept || keepingId === item.id}
                aria-label={item.kept ? 'Saved to keepsake shelf' : 'Save message to keepsake shelf'}
                title={item.kept ? 'Saved to keepsake shelf' : 'Save to keepsake shelf'}
                onClick={() => void handleKeep(item)}
              >
                <Bookmark size={15} fill={item.kept ? 'currentColor' : 'none'} />
              </button>
            )}
          </div>
        </div>
        {renderReactions(item)}
        {item.checkin?.status === 'CHECKED_IN' && <span className="friend-message-checkin"><Check size={13} />Checked in, +{item.checkin.xp} Duo XP</span>}
      </> : <div className="friend-shared-event"><span className="friend-event-label">{item.text}{item.xp > 0 && <small>+{item.xp} Duo XP</small>}</span>
        {item.milestone && <button type="button" className="friend-milestone-replay" onClick={() => showGameMoment({ userId: currentUserId, contractId: id, eventId: item.id, type: item.type, milestone: item.milestone })}>{item.type === 'SEASON_COMPLETED' ? 'Relive the season' : 'A shared win. Take a look.'}</button>}
        {item.voice && <VoiceMessage voice={item.voice} />}
        {item.voiceUnavailable && <small>Older voice check-in, audio isn’t linked here.</small>}
        {item.moment && <div className="friend-moment-reveal"><p>{item.moment.prompt}</p>{item.moment.answers.map((answer, index) => <span key={index}><strong>{answer.name}</strong>{answer.value}</span>)}</div>}
        <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</time>
        {item.type === 'CAPSULE_SEALED' && <div className="friend-event-actions"><button type="button" className="friend-capsule-link" onClick={() => openPanel('story')}>Open shelf</button></div>}
        {!item.mine && ['CHECKIN', 'VOICE_CHECKIN'].includes(item.type) && socialState?.latestPartnerCheckin?.eventId === item.id && <div className="friend-event-actions"><button onClick={() => composerRef.current?.focus({ preventScroll: true })}>Reply <MessageCircle size={13} /></button><button onClick={() => openContract(true)}>React </button></div>}
      </div>}
    </article>;
  };
  const focusOutsidePage = room.focusItem && !room.items.some((item) => item.id === room.focusItem.id);
  return <section className="friend-space" style={roomStyle} aria-label={`Your space with ${partner?.displayName || 'your friend'}`}>
    <header className="friend-space-header">
      <DuoCover cover={friendship.identity?.cover} className="friend-space-header-cover" />
      <button ref={backRef} className="friend-space-back" onClick={onBack} aria-label="Back to your circle"><ArrowLeft size={19} /></button>
      <div className="friend-header-avatar-ring">
        <UserAvatar person={partner} size="sm" decorative />
      </div>
      <div className="friend-space-identity">
        <h1>{friendship.identity?.name || partner?.displayName || 'Your friend'}</h1>
        <div className="friend-identity-chips">
          <span>{friendship.identity?.name ? `With ${partner?.displayName || 'your friend'}` : partner?.username ? `@${partner.username}` : 'Your shared space'}</span>
          {daysTogether > 1 && <span className="friend-identity-pill">Day {daysTogether}</span>}
          <span className="friend-identity-pill">Lv. {friendship.duoLevel || 1}</span>
        </div>
      </div>
      <div className="friend-room-tabs" role="tablist" aria-label="Duo views">
        <button type="button" role="tab" aria-selected={panel === 'chat'} className={panel === 'chat' ? 'is-active' : ''} onClick={() => openPanel('chat')}>
          <MessageCircle size={15} aria-hidden="true" />
          <span>Chat</span>
        </button>
        <button type="button" role="tab" aria-selected={storyOpen} className={`friend-space-story-btn ${storyOpen ? 'is-active' : ''}`} onClick={() => openPanel('story')}>
          <Bookmark size={15} aria-hidden="true" />
          <span>Shelf</span>
          {readyCapsules > 0 && <span className="friend-story-dot" aria-hidden="true" />}
        </button>
        <button type="button" role="tab" aria-selected={contractOpen} className={contractOpen ? 'is-active' : ''} onClick={() => openPanel('contract')}>
          <ScrollText size={15} aria-hidden="true" />
          <span>Pact</span>
        </button>
      </div>
      <button type="button" className="friend-space-style" aria-label="Style your Duo" title="Style your Duo" onClick={() => onAction('SETTINGS', friendship)}><Palette size={18} /></button>
    </header>
    {showHealth && <div className={`friend-space-health ${summary.tone}`}><span><i aria-hidden="true" />{summary.label}</span><button type="button" className="friend-health-cta" onClick={() => onAction(friendship.season?.status === 'COMPLETE' ? 'RECAP' : 'CHECKIN', friendship)} disabled={friendship.season?.status !== 'COMPLETE' && !checkinAvailable}>{friendship.season?.status === 'COMPLETE' ? 'See recap' : checkinAvailable ? 'Check in' : 'Checked in'}<Check size={13} /></button></div>}
    {!overlayOpen && readyCapsules > 0 && (
      <button type="button" className="friend-space-capsule-banner" onClick={() => openPanel('story')}>
        <span className="friend-capsule-banner-badge"><Sparkles size={14} aria-hidden="true" /></span>
        <span><strong>{readyCapsules === 1 ? 'A sealed note is ready to open' : `${readyCapsules} sealed notes are ready to open`}</strong> — tap to break the seal on your shelf</span>
      </button>
    )}
    {!overlayOpen && (
      <div className="friend-ritual-strip">
        <div className="friend-ritual-row">
          <div className="friend-mood-group">
            {room.moods?.partner && (
              <span className={`friend-mood-chip is-partner tone-${room.moods.partner.tone}`}>
                <span aria-hidden="true">{room.moods.partner.emoji}</span>
                <span>{(partner?.displayName || 'Friend').trim().split(/\s+/)[0]}: {room.moods.partner.label}</span>
              </span>
            )}
            {room.moods?.partner?.id === 'LOW_BATTERY' && (
              <button type="button" className="friend-mood-chip tone-tangerine" disabled={coffeeBusy} onClick={() => void handleQuickCoffee()}>
                <Coffee size={13} aria-hidden="true" />
                <span>{coffeeBusy ? 'Leaving…' : 'Leave coffee'}</span>
              </button>
            )}
            <button
              type="button"
              className={`friend-mood-chip is-mine ${room.moods?.mine ? `tone-${room.moods.mine.tone}` : ''}`}
              aria-expanded={moodPickerOpen}
              disabled={moodBusy}
              onClick={() => { setReflectionOpen(false); setMoodPickerOpen((v) => !v); }}
            >
              <span aria-hidden="true">{room.moods?.mine ? room.moods.mine.emoji : '☕'}</span>
              <span>{room.moods?.mine ? `You: ${room.moods.mine.label}` : 'Mood coaster'}</span>
            </button>
          </div>
          <div className="friend-mood-group">
            {room.weeklyReflection && (
              <button
                type="button"
                className={`friend-reflection-toggle ${room.weeklyReflection.unlocked ? 'is-unlocked' : room.weeklyReflection.partnerAnswered && !room.weeklyReflection.myAnswer ? 'is-waiting-you' : ''}`}
                aria-expanded={reflectionOpen}
                onClick={() => { setMoodPickerOpen(false); setMiniGameOpen(false); setReflectionOpen((v) => !v); }}
              >
                {room.weeklyReflection.unlocked ? <LockOpen size={13} aria-hidden="true" /> : <Lock size={13} aria-hidden="true" />}
                <span>
                  {room.weeklyReflection.unlocked
                    ? 'Weekly reflection open'
                    : room.weeklyReflection.myAnswer
                      ? `Waiting on ${(partner?.displayName || 'them').trim().split(/\s+/)[0]}`
                      : room.weeklyReflection.partnerAnswered
                        ? `${(partner?.displayName || 'Friend').trim().split(/\s+/)[0]} answered — unlock`
                        : 'Weekly prompt'}
                </span>
                <ChevronDown size={13} className={reflectionOpen ? 'is-rotated' : ''} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className={`friend-reflection-toggle ${room.miniGame?.unlocked ? 'is-unlocked' : room.miniGame?.partnerDone && !room.miniGame?.myDone ? 'is-waiting-you' : ''}`}
              aria-expanded={miniGameOpen}
              onClick={() => { setMoodPickerOpen(false); setReflectionOpen(false); setMiniGameOpen((v) => !v); }}
            >
              <Gamepad2 size={13} aria-hidden="true" />
              <span>
                {room.miniGame?.unlocked
                  ? `${room.miniGame.score}% sync`
                  : room.miniGame?.partnerDone && !room.miniGame?.myDone
                    ? 'Your turn (1-tap)'
                    : 'Quick game'}
              </span>
            </button>
          </div>
        </div>
        {moodPickerOpen && (
          <div className="friend-mood-picker" role="group" aria-label="Choose your mood coaster">
            {MOOD_COASTERS.map((option) => (
              <button
                type="button"
                key={option.id}
                className={`friend-mood-option tone-${option.tone} ${room.moods?.mine?.id === option.id ? 'is-selected' : ''}`}
                disabled={moodBusy}
                onClick={() => void handleSelectMood(option.id)}
              >
                <span aria-hidden="true">{option.emoji}</span>
                <span>{option.label}</span>
              </button>
            ))}
            {room.moods?.mine && (
              <button type="button" className="friend-mood-clear" disabled={moodBusy} onClick={() => void handleSelectMood(null)}>
                Clear
              </button>
            )}
          </div>
        )}
        {miniGameOpen && (
          <DuoMiniGameCard
            friendshipId={id}
            partnerName={partner?.displayName || 'your friend'}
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
        {reflectionOpen && room.weeklyReflection && (
          <div className="friend-reflection-card">
            <div className="friend-reflection-head">
              <span className="friend-reflection-kicker">Weekly reflection</span>
              <button type="button" className="friend-reflection-close" aria-label="Close reflection" onClick={() => setReflectionOpen(false)}><X size={15} /></button>
            </div>
            <p className="friend-reflection-prompt">{room.weeklyReflection.prompt}</p>
            {room.weeklyReflection.unlocked ? (
              <div className="friend-reflection-unlocked">
                <div className="friend-reflection-pair">
                  <div className="friend-reflection-answer">
                    <small>You</small>
                    <p>{room.weeklyReflection.myAnswer}</p>
                  </div>
                  <div className="friend-reflection-answer is-partner">
                    <small>{partner?.displayName || 'Your friend'}</small>
                    <p>{room.weeklyReflection.partnerAnswer}</p>
                  </div>
                </div>
                <button
                  type="button"
                  className="duo-care-chip-btn"
                  disabled={room.weeklyReflection.pinned || reflectionBusy}
                  onClick={() => void handlePinReflection()}
                >
                  <Bookmark size={14} fill={room.weeklyReflection.pinned ? 'currentColor' : 'none'} />
                  <span>{room.weeklyReflection.pinned ? 'Pinned to keepsake shelf' : 'Pin both to keepsake shelf'}</span>
                </button>
              </div>
            ) : room.weeklyReflection.myAnswer ? (
              <div className="friend-reflection-waiting">
                <div className="friend-reflection-answer">
                  <small>Your answer (locked)</small>
                  <p>{room.weeklyReflection.myAnswer}</p>
                </div>
                <p className="friend-reflection-hint">Both answers reveal together as soon as {partner?.displayName || 'your friend'} replies.</p>
              </div>
            ) : (
              <form className="friend-reflection-form" onSubmit={handleSubmitReflection}>
                <textarea
                  rows={2}
                  maxLength={400}
                  aria-label="Your weekly reflection answer"
                  placeholder={room.weeklyReflection.partnerAnswered ? `${partner?.displayName || 'Your friend'} already locked theirs — write yours to unlock both…` : 'Write your answer — stays hidden until you both reply…'}
                  value={reflectionDraft}
                  onChange={(e) => setReflectionDraft(e.target.value)}
                  required
                />
                <button type="submit" className="btn btn-aura btn-sm" disabled={reflectionBusy || !reflectionDraft.trim()}>
                  <Lock size={14} />
                  <span>{reflectionBusy ? 'Locking…' : room.weeklyReflection.partnerAnswered ? 'Lock & unlock both' : 'Lock my answer'}</span>
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    )}
    {summary.needsAction && !overlayOpen && <button className="friend-space-attention" onClick={() => openContract(true)}><span>{summary.detail}</span></button>}
    {contractOpen ? <div className="friend-space-contract"><ContractDetails friendship={friendship} currentUserId={currentUserId} onAction={onAction} socialState={socialState} onActivitySeen={onActivitySeen} onOpenConversation={() => openPanel('chat')} /><button className="friend-contract-return" onClick={() => openPanel('chat')}>Back to conversation <MessageCircle size={16} /></button></div> : storyOpen ? <div className="friend-space-contract"><DuoStoryDrawer friendship={friendship} partnerName={partner?.displayName || 'your friend'} onOpenConversation={() => openPanel('chat')} onChanged={() => { void load(); void callbacks.current.onRefresh?.(); }} /></div> : <>
      {moment?.status === 'OPEN' && <button className="friend-space-moment" onClick={() => openContract(true)}><span>{moment.type === 'SPLIT_DECISION' ? 'Split Decision' : moment.type === 'DOUBLE_DARE' ? 'Double Dare' : 'Hot Seat'} — {moment.answered ? 'Waiting on them' : 'Your turn'}</span></button>}
      <div className="friend-space-timeline" ref={listRef} onScroll={() => {
        const list = listRef.current;
        // A keyboard resize can emit scroll before ResizeObserver runs. It
        // should not turn following the latest message into reading history.
        if (window.ResizeObserver && listHeightRef.current !== list.clientHeight) return;
        nearBottomRef.current = list.scrollHeight - list.scrollTop - list.clientHeight < 100;
        if (nearBottomRef.current) { setNewUpdates(false); acknowledge(room.items); syncReads(); }
      }}>
        {error && <div className="friend-space-error" role="status"><span>{error}</span><button onClick={() => void load()}>Retry</button></div>}
        {loading && !room.items.length ? <div className="friend-space-empty" role="status">Opening your space…</div> : <>
          {room.hasMore && <button className="friend-load-older" disabled={loadingOlder} onClick={() => void older()}>{loadingOlder ? 'Loading…' : 'Earlier messages'}</button>}
          {shared && <div className="friend-first-shared"><span>First check-in together</span><strong>Both showed up.</strong><p>You + {partner?.displayName} earned {shared.xp} Duo XP together.</p><button onClick={() => onActivitySeen?.([shared])} aria-label="Dismiss first shared check-in"><X size={16} /></button></div>}
          {focusOutsidePage && <section className="friend-opened-update" aria-label="Opened from Activity"><span>Opened from Activity</span>{renderItem(room.focusItem)}</section>}
          {!room.items.length && !error && <div className="friend-space-empty"><div className="friend-empty-badge"><MessageCircle size={26} strokeWidth={1.7} /></div><strong>Pull up a chair with {partner?.displayName}.</strong><p>Drop a message, send a warm postcard, or leave a voice note. Everything you keep stays on your shelf.</p><button type="button" className="btn btn-aura btn-sm" onClick={() => setPostcardOpen(true)}><Mail size={15} />Send first postcard</button></div>}
          {room.items.map((item, index) => <React.Fragment key={item.id}>{(index === 0 || dateLabel(room.items[index - 1].createdAt) !== dateLabel(item.createdAt)) && <div className="friend-timeline-date"><span>{dateLabel(item.createdAt)}</span></div>}{renderItem(item, room.items[index - 1], room.items[index + 1] || pendingTimelineItem)}</React.Fragment>)}
          {pendingMessage && <article className={`friend-event conversation mine friend-pending-message ${messagesTogether(room.items.at(-1), pendingTimelineItem) ? 'is-grouped-before' : ''} ${pendingMessage.status === 'FAILED' ? 'has-failed' : ''}`}><div className="friend-bubble-row"><div className="friend-message-bubble"><p>{pendingMessage.text}</p><span className="friend-message-meta" role="status">{pendingMessage.status === 'SENDING' ? <><LoaderCircle size={14} className="friend-sending-icon" />Sending</> : <><AlertCircle size={14} />Delivery unconfirmed</>}</span></div></div>{pendingMessage.status === 'FAILED' && <button className="friend-message-retry" type="button" onClick={() => void sendText(null, pendingMessage.text)}>Retry message</button>}</article>}
        </>}
      </div>
      {newUpdates && <button className="friend-new-updates" onClick={() => { listRef.current.scrollTop = listRef.current.scrollHeight; nearBottomRef.current = true; setNewUpdates(false); acknowledge(room.items); syncReads(); }}>New updates <ArrowDown size={15} /></button>}
      <div className="friend-composer-dock">
        {unavailable ? <div className="friend-space-ended" role="status"><p>This contract is no longer available.</p><button onClick={onBack}>Back to your circle</button></div> : <>
        {sparksOpen && !voiceOpen && (
          <div className="friend-sparks-tray" role="region" aria-label="Conversation sparks">
            <div className="friend-sparks-head">
              <span><Sparkles size={13} aria-hidden="true" /> Spark a real conversation</span>
              <div>
                <button type="button" onClick={() => setSparkPage((p) => p + 1)} aria-label="Show more conversation sparks"><RefreshCw size={13} /> More</button>
                <button type="button" onClick={() => setSparksOpen(false)} aria-label="Close sparks"><X size={14} /></button>
              </div>
            </div>
            <div className="friend-sparks-grid">
              {visibleSparks.map((spark) => (
                <button type="button" key={spark} onClick={() => applySpark(spark)}>{spark}</button>
              ))}
            </div>
          </div>
        )}
        {voiceOpen ? <VoiceMessageComposer friendshipId={id} onCancel={() => { setVoiceOpen(false); composerRef.current?.focus({ preventScroll: true }); }} onSend={async (payload) => { await send(payload); if (aliveRef.current) setVoiceOpen(false); }} /> : <form className={`friend-composer ${draft.trim() ? 'has-draft' : ''}`} onSubmit={sendText}>
          <div className="friend-compose-tools">
            <button type="button" className="friend-compose-tool tool-voice" onClick={() => { setSparksOpen(false); setEmojiOpen(false); setVoiceOpen(true); }} disabled={sending} aria-label="Record a voice message" title="Voice message"><Mic size={18} /></button>
            <button type="button" className="friend-compose-tool tool-postcard friend-compose-postcard" onClick={() => { setSparksOpen(false); setEmojiOpen(false); setPostcardOpen(true); }} disabled={sending} aria-label="Send a care postcard" title="Send a care postcard"><Mail size={18} /></button>
            <button type="button" className={`friend-compose-tool tool-spark ${sparksOpen ? 'is-open' : ''}`} onClick={() => { setEmojiOpen(false); setSparksOpen((value) => !value); }} disabled={sending} aria-label="Conversation sparks" aria-expanded={sparksOpen} title="Spark a question"><Sparkles size={18} /></button>
          </div>
          <div className="friend-compose-field" data-draft={draft}><textarea ref={composerRef} aria-label={`Message ${partner?.displayName || 'your friend'}`} placeholder={`Write to ${(partner?.displayName || 'your friend').trim().split(/\s+/)[0]}…`} value={draft} maxLength={1000} rows={1} onChange={(event) => { setDraft(event.target.value); if (pendingMessage?.status === 'FAILED' && event.target.value.trim() !== pendingMessage.text) setPendingMessage(null); }} onKeyDown={(event) => { if (event.key === 'Escape') { setEmojiOpen(false); setSparksOpen(false); } if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && window.matchMedia('(pointer:fine)').matches) { event.preventDefault(); void sendText(); } }} /></div>
          <button type="button" className={`friend-compose-emoji ${emojiOpen ? 'is-open' : ''}`} aria-label="Add an emoji" aria-expanded={emojiOpen} onClick={() => { setSparksOpen(false); setEmojiOpen((value) => !value); }}><Smile size={19} /></button>
          <button className="friend-compose-send" type="submit" disabled={!draft.trim() || sending} aria-label={sending ? 'Sending message' : 'Send message'}>{sending ? <LoaderCircle size={18} className="friend-sending-icon" /> : <Send size={17} />}</button>
        </form>}
        {emojiOpen && !voiceOpen && <div className="friend-emoji-tray" role="group" aria-label="Message emojis" onKeyDown={(event) => { if (event.key === 'Escape') { setEmojiOpen(false); composerRef.current?.focus({ preventScroll: true }); } }}>{EMOJIS.map((emoji) => <button type="button" key={emoji} aria-label={`Insert ${emoji}`} onClick={() => insertEmoji(emoji)}>{emoji}</button>)}</div>}
        {sendError && <p className="friend-send-error" role="status">{sendError} Your message is kept here so you can retry.</p>}
        <div className="friend-composer-context">
          <span>{sending ? 'Sending…' : room.checkin?.reason || 'Messages stay in your shared space.'}{draft.length >= 850 && <small className="friend-message-count">{draft.length}/1000</small>}</span>
          <div className="friend-context-pills">
            <button type="button" className="friend-context-pill" onClick={() => setGiftOpen(true)}><Gift size={13} />Treat Duo</button>
            <button type="button" className="friend-context-pill" onClick={() => openPanel('story')}><Lock size={13} />Seal a note</button>
            <button type="button" className="friend-context-pill friend-duel-entry" onClick={() => onAction('DUEL', friendship)}><Swords size={13} />Card duel</button>
          </div>
        </div>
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
