import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Copy, EyeOff, ImagePlus, LoaderCircle, Lock, MessageCircle, MoreHorizontal, Pencil, Reply, Send, SmilePlus, Sparkles, Swords, Trash2, UserCheck, X } from 'lucide-react';
import { isRealtimeConnected, subscribeRealtime } from '../../lib/realtimeClient';
import { useAuth } from '../../contexts/AuthContext';
import { UserAvatar } from '../../shared/components/UserAvatar';
import { people, connectionAction, peekConnectionChat, peekConnections, prefetchConnectionChat, seedConnectionChat, seeConnection } from '../../services/peopleService';
import { decryptEnvelope, encryptForPeer, getE2eeSnapshot, getPeerE2eeKey, unlockE2eeWithSecret } from '../../services/e2eeService';
import { ChatMessageText } from '../../shared/components/ChatMessageText';
import { applyComposerFormatShortcut } from '../../lib/chatFormat';
import { ChatPhoto } from '../../shared/components/ChatPhoto';
import { CustomEmojiPicker } from '../../shared/components/CustomEmojiPicker';
import { prepareChatPhoto, uploadChatPhoto } from '../../lib/chatPhoto';
import { QUICK_REACTION_EMOJIS } from '../../lib/customEmoji';
import { PersonActions } from './PersonActions';
import { formatPresenceStatus } from '../../lib/chatPresence';
import { useLanguage } from '../../i18n/LanguageContext';

const EDIT_WINDOW_MS = 15 * 60 * 1000;
const canEditConnMessage = (msg) => Boolean(
  msg?.fromMe
  && !msg.deleted
  && !msg.e2eeLocked
  && !msg.e2eePending
  && msg.text
  && Date.now() - new Date(msg.createdAt).getTime() <= EDIT_WINDOW_MS
);
const connE2eeKey = (msgId, env, prefix = 'msg') => (
  env?.iv && env?.ct ? `${prefix}:${msgId}:${env.iv}:${env.ct}` : null
);

export const Connections = ({ connectionId, onNavigate, onAddFriend }) => {
  const { user } = useAuth(), userId = String(user._id || user.id || user.uid);
  const { lang, t } = useLanguage();
  const initialCached = connectionId ? peekConnectionChat(connectionId) : peekConnections();
  const [data, setData] = useState(() => initialCached || null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [text, setText] = useState(''), [older, setOlder] = useState(false);
  const [revealedConnection, setRevealedConnection] = useState(null);
  const [presence, setPresence] = useState(() => (connectionId ? initialCached?.presence || null : null));
  const [replyTo, setReplyTo] = useState(null);
  const [editingMessage, setEditingMessage] = useState(null);
  const [editBusy, setEditBusy] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [swipeState, setSwipeState] = useState({ id: null, dx: 0 });
  const swipeTouchRef = useRef(null);
  const [actionMenu, setActionMenu] = useState(null);
  const [customEmojiOpen, setCustomEmojiOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [jumpHighlightId, setJumpHighlightId] = useState(null);
  const [pendingMessages, setPendingMessages] = useState([]);
  const [attachedPhoto, setAttachedPhoto] = useState(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [e2eeState, setE2eeState] = useState(() => getE2eeSnapshot());
  const [e2eeActive, setE2eeActive] = useState(false);
  const [decryptedMap, setDecryptedMap] = useState(() => ({}));
  const decryptedMapRef = useRef(decryptedMap);
  decryptedMapRef.current = decryptedMap;
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [unlockKind, setUnlockKind] = useState('password');
  const [unlockSecret, setUnlockSecret] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const connPartnerId = String(data?.connection?.partner?.id || data?.connection?.partner?._id || data?.connection?.partner?.uid || '');
  const alive = useRef(false), sequence = useRef(0), busyRef = useRef(false), context = useRef(''), messages = useRef(null), acknowledged = useRef('');
  const latestConnectionRef = useRef(connectionId ? initialCached?.connection || null : null), sendQueueRef = useRef([]), drainingRef = useRef(false);
  const composerRef = useRef(null), photoInputRef = useRef(null), typingActiveRef = useRef(false), lastTypingPingRef = useRef(0), typingStopTimerRef = useRef(null), prevPartnerTypingRef = useRef(false), jumpTimerRef = useRef(null);
  const closeActionMenu = useCallback(() => { setActionMenu(null); setCustomEmojiOpen(false); setConfirmDeleteId(null); }, []);
  useEffect(() => () => { if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current); }, []);
  useEffect(() => {
    if (!actionMenu) return undefined;
    const onPointerDown = (event) => {
      if (event.target.closest('[data-action-menu], [data-action-trigger]')) return;
      closeActionMenu();
    };
    const onKeyDown = (event) => { if (event.key === 'Escape') closeActionMenu(); };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('pointerdown', onPointerDown); document.removeEventListener('keydown', onKeyDown); };
  }, [actionMenu, closeActionMenu]);
  const acknowledge = useCallback(connection => {
    const key = `${connection.id}:${connection.revision}`;
    if (acknowledged.current === key) return;
    acknowledged.current = key; void seeConnection(connection).catch(() => { if (acknowledged.current === key) acknowledged.current = ''; });
  }, []);
  const load = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const result = await (connectionId ? people.chat(connectionId) : people.connections());
      if (!alive.current || request !== sequence.current) return;
      if (connectionId) {
        latestConnectionRef.current = result.connection;
        setData(current => ({ ...result, messages: [...(current?.messages || []).filter(value => value.sequence < (result.messages[0]?.sequence || Infinity)), ...result.messages], next: current?.messages?.length > 30 ? current.next : result.next }));
        if (result.presence) {
          prevPartnerTypingRef.current = Boolean(result.presence.typing);
          setPresence(result.presence);
        }
        acknowledge(result.connection);
      } else setData(result);
      setError('');
    } catch (err) { if (alive.current && request === sequence.current) { setError(err.message); if ([403, 404].includes(err.status)) setData(null); } }
  }, [connectionId, acknowledge]);
  useEffect(() => {
    const cached = connectionId ? peekConnectionChat(connectionId) : peekConnections();
    alive.current = true; context.current = `${userId}:${connectionId || 'list'}`; busyRef.current = false; setBusy(false); setData(cached || null); setText(''); setError(''); setPresence(connectionId ? cached?.presence || null : null); setReplyTo(null); setEditingMessage(null); closeActionMenu(); setPendingMessages([]); sendQueueRef.current = []; drainingRef.current = false; latestConnectionRef.current = connectionId ? cached?.connection || null : null; acknowledged.current = ''; void load();
    const visible = () => { if (document.visibilityState === 'visible' && !busyRef.current && !drainingRef.current) void load(); };
    const onIncoming = (event) => { if (connectionId && event.detail?.connectionId === connectionId && !drainingRef.current) void load(); };
    let interval = null;
    const schedulePoll = () => {
      if (interval) clearInterval(interval);
      interval = setInterval(visible, connectionId ? (isRealtimeConnected() ? 15000 : 4500) : 25000);
    };
    const unsubscribeStream = subscribeRealtime(({ type, data: payload }) => {
      if (!alive.current) return;
      if (type === 'stream:ready') {
        schedulePoll();
        if (payload?.reconnected && !drainingRef.current) void load();
        return;
      }
      if (type === 'stream:closed') {
        schedulePoll();
        return;
      }
      if (!connectionId) {
        if (['conn:invite', 'conn:message', 'conn:update'].includes(type) && !busyRef.current) {
          void load();
        }
        return;
      }
      if (String(payload?.connectionId || '') !== String(connectionId)) return;
      if (type === 'conn:presence' && payload?.presence) {
        const wasTyping = prevPartnerTypingRef.current;
        prevPartnerTypingRef.current = Boolean(payload.presence.typing);
        setPresence(payload.presence);
        if (wasTyping && !payload.presence.typing && !busyRef.current) void load();
        return;
      }
      if (['conn:message', 'conn:update', 'conn:invite'].includes(type) && !drainingRef.current) {
        void load();
      }
    });
    schedulePoll();
    window.addEventListener('focus', visible); window.addEventListener('online', visible); document.addEventListener('visibilitychange', visible); window.addEventListener('hakoware-incoming-message', onIncoming);
    return () => { alive.current = false; sequence.current += 1; unsubscribeStream(); if (interval) clearInterval(interval); window.removeEventListener('focus', visible); window.removeEventListener('online', visible); document.removeEventListener('visibilitychange', visible); window.removeEventListener('hakoware-incoming-message', onIncoming); };
  }, [userId, connectionId, load, closeActionMenu]);
  const sendPresencePing = useCallback((isTyping) => {
    if (!alive.current || !connectionId) return;
    void people.presence(connectionId, isTyping).then((res) => {
      if (!alive.current || !res?.presence) return;
      const wasTyping = prevPartnerTypingRef.current;
      prevPartnerTypingRef.current = Boolean(res.presence.typing);
      setPresence(res.presence);
      if (wasTyping && !res.presence.typing && !busyRef.current) void load();
    }).catch(() => {});
  }, [connectionId, load]);
  const stopTypingNow = useCallback(() => {
    if (typingStopTimerRef.current) { clearTimeout(typingStopTimerRef.current); typingStopTimerRef.current = null; }
    if (typingActiveRef.current) { typingActiveRef.current = false; sendPresencePing(false); }
  }, [sendPresencePing]);
  const signalTyping = useCallback((nextValue) => {
    if (!connectionId) return;
    if (nextValue.trim().length > 0) {
      if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = setTimeout(() => {
        typingStopTimerRef.current = null;
        if (typingActiveRef.current) { typingActiveRef.current = false; sendPresencePing(false); }
      }, 3200);
      const now = Date.now();
      if (!typingActiveRef.current || now - lastTypingPingRef.current > 2200) {
        typingActiveRef.current = true;
        lastTypingPingRef.current = now;
        sendPresencePing(true);
      }
    } else stopTypingNow();
  }, [connectionId, sendPresencePing, stopTypingNow]);
  useEffect(() => {
    if (!connectionId || !data?.connection) return undefined;
    const tick = () => { if (document.visibilityState === 'visible') sendPresencePing(typingActiveRef.current); };
    const timer = setInterval(tick, 3000);
    return () => {
      clearInterval(timer);
      if (typingStopTimerRef.current) { clearTimeout(typingStopTimerRef.current); typingStopTimerRef.current = null; }
      if (typingActiveRef.current) { typingActiveRef.current = false; void people.presence(connectionId, false).catch(() => {}); }
    };
  }, [connectionId, data?.connection, sendPresencePing]);
  const nearBottom = useRef(true);
  const followPreview = useCallback(() => { if (nearBottom.current && messages.current) messages.current.scrollTop = messages.current.scrollHeight; }, []);
  useLayoutEffect(followPreview, [data?.messages, pendingMessages, presence?.typing, replyTo, followPreview]);
  const hasChat = Boolean(connectionId && data?.connection);
  useEffect(() => { if (hasChat && messages.current) messages.current.scrollTop = messages.current.scrollHeight; }, [hasChat]);
  useEffect(() => {
    const syncE2ee = (event) => setE2eeState(event?.detail || getE2eeSnapshot());
    window.addEventListener('hakoware-e2ee-change', syncE2ee);
    return () => window.removeEventListener('hakoware-e2ee-change', syncE2ee);
  }, []);
  useEffect(() => {
    if (!connectionId || !connPartnerId) {
      setE2eeActive(false);
      return undefined;
    }
    let active = true;
    void (async () => {
      const peer = await getPeerE2eeKey(connPartnerId);
      if (active) setE2eeActive(Boolean(e2eeState.status === 'ready' && peer?.publicKey));
    })();
    return () => { active = false; };
  }, [connectionId, connPartnerId, e2eeState.status, e2eeState.publicKey]);
  useEffect(() => {
    if (!connectionId || !data?.messages?.length || !connPartnerId) return undefined;
    const scopeId = data.connection?.id || connectionId;
    const jobs = [];
    for (const msg of data.messages) {
      if (!msg || msg.deleted) continue;
      if (msg.e2ee) {
        const k = connE2eeKey(msg.id, msg.e2ee, 'msg');
        if (k && !decryptedMapRef.current[k]?.ok) {
          jobs.push({ k, envelope: msg.e2ee, senderId: msg.fromMe ? userId : connPartnerId });
        }
      }
      if (msg.replyTo?.e2ee) {
        const rk = connE2eeKey(msg.id, msg.replyTo.e2ee, 'reply');
        if (rk && !decryptedMapRef.current[rk]?.ok) {
          jobs.push({ k: rk, envelope: msg.replyTo.e2ee, senderId: msg.replyTo.fromMe ? userId : connPartnerId });
        }
      }
    }
    if (!jobs.length) return undefined;
    let active = true;
    void (async () => {
      const updates = {};
      for (const job of jobs) {
        const res = await decryptEnvelope({ userId, scopeId, senderId: job.senderId, envelope: job.envelope });
        if (!active) return;
        updates[job.k] = res;
      }
      if (active && Object.keys(updates).length) {
        setDecryptedMap((prev) => ({ ...prev, ...updates }));
      }
    })();
    return () => { active = false; };
  }, [connectionId, data?.connection?.id, data?.messages, userId, connPartnerId, e2eeState.status, e2eeState.publicKey]);
  const resolvedMessages = useMemo(() => (data?.messages || []).map((msg) => {
    if (!msg) return msg;
    let resolvedText = msg.text;
    let e2eeLocked = false;
    let e2eePending = false;
    if (msg.e2ee && !msg.deleted) {
      const k = connE2eeKey(msg.id, msg.e2ee, 'msg');
      const entry = k ? decryptedMap[k] : null;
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
    let resolvedReply = msg.replyTo;
    if (msg.replyTo?.e2ee) {
      const rk = connE2eeKey(msg.id, msg.replyTo.e2ee, 'reply');
      const rEntry = rk ? decryptedMap[rk] : null;
      resolvedReply = {
        ...msg.replyTo,
        text: rEntry?.ok ? rEntry.text : t('Encrypted message')
      };
    }
    if (resolvedText === msg.text && resolvedReply === msg.replyTo && !e2eeLocked && !e2eePending && !msg.e2ee) {
      return msg;
    }
    return {
      ...msg,
      text: resolvedText,
      replyTo: resolvedReply,
      e2eeLocked,
      e2eePending,
      e2eeEncrypted: Boolean(msg.e2ee)
    };
  }), [data?.messages, decryptedMap, e2eeState.status, t]);
  const hasLockedMessages = useMemo(
    () => resolvedMessages.some((msg) => msg.e2eeLocked),
    [resolvedMessages]
  );
  const handleUnlockE2ee = async (event) => {
    event.preventDefault();
    if (unlockBusy || !unlockSecret.trim()) return;
    setUnlockBusy(true);
    setUnlockError('');
    try {
      await unlockE2eeWithSecret(userId, unlockSecret.trim(), unlockKind);
      if (!alive.current) return;
      setUnlockSecret('');
      setUnlockOpen(false);
      setDecryptedMap({});
    } catch (err) {
      if (alive.current) setUnlockError(err.message || t('Could not unlock your messages.'));
    } finally {
      if (alive.current) setUnlockBusy(false);
    }
  };
  const startReply = (message) => {
    closeActionMenu();
    setReplyTo({
      id: message.id,
      fromMe: Boolean(message.fromMe),
      actorName: message.fromMe ? t('You') : (data?.connection?.partner?.displayName || t('Connected')),
      text: message.e2eeLocked
        ? t('Encrypted message')
        : String(message.text || '').replace(/\s+/g, ' ').trim().slice(0, 140) || (message.image ? t('Photo') : '')
    });
    requestAnimationFrame(() => composerRef.current?.focus({ preventScroll: true }));
  };
  const toggleActionMenu = (messageId, targetEl) => {
    setCustomEmojiOpen(false);
    setConfirmDeleteId(null);
    setActionMenu((current) => {
      if (current?.id === messageId) return null;
      const rect = targetEl?.getBoundingClientRect?.();
      const listRect = messages.current?.getBoundingClientRect?.();
      const spaceAbove = rect && listRect ? rect.top - listRect.top : 240;
      const spaceBelow = rect && listRect ? listRect.bottom - rect.bottom : 240;
      return { id: messageId, below: spaceAbove < 92 && spaceBelow > spaceAbove, spaceAbove, spaceBelow };
    });
  };
  const handleBubbleTap = (event, message) => {
    if (message.deleted) return;
    if (window.getSelection?.()?.toString?.()) return;
    if (event.target.closest('a, button, input')) return;
    toggleActionMenu(message.id, event.currentTarget);
  };
  const handleReactMessage = async (message, emoji) => {
    if (!connectionId || !message?.id || message.deleted) return;
    closeActionMenu();
    try {
      const result = await people.reactMessage(connectionId, message.id, emoji);
      if (!alive.current) return;
      setData((current) => {
        if (!current?.messages) return current;
        const next = { ...current, messages: current.messages.map((item) => (item.id === message.id ? { ...item, reactions: result.reactions } : item)) };
        seedConnectionChat(connectionId, next);
        return next;
      });
    } catch (err) {
      if (alive.current) setError(err.message || t('Could not update reaction.'));
    }
  };
  const handleDeleteMessage = async (message) => {
    if (!connectionId || !message?.id || !message.fromMe || message.deleted || deletingId) return;
    closeActionMenu();
    setDeletingId(message.id);
    if (replyTo?.id === message.id) setReplyTo(null);
    const snapshot = data;
    setData((current) => {
      if (!current?.messages) return current;
      const next = {
        ...current,
        messages: current.messages.map((item) => (
          item.id === message.id
            ? { ...item, deleted: true, text: '', image: null, reactions: [], replyTo: null }
            : item.replyTo?.id === message.id
              ? { ...item, replyTo: { ...item.replyTo, text: t('Message deleted') } }
              : item
        ))
      };
      seedConnectionChat(connectionId, next);
      return next;
    });
    try {
      await people.deleteMessage(connectionId, message.id);
    } catch (err) {
      if (alive.current) {
        setData(snapshot);
        setError(err.message || t('Could not delete this message.'));
      }
    } finally {
      if (alive.current) setDeletingId(null);
    }
  };
  const jumpToMessage = (targetId) => {
    if (!targetId || !messages.current) return;
    const node = Array.from(messages.current.querySelectorAll('[data-conn-message]')).find(el => el.dataset.connMessage === targetId);
    if (!node) return;
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setJumpHighlightId(targetId);
    if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
    jumpTimerRef.current = setTimeout(() => setJumpHighlightId(null), 1400);
  };
  const drainMessageQueue = useCallback(async () => {
    if (drainingRef.current) return;
    drainingRef.current = true;
    const requestContext = context.current;
    let anySucceeded = false;
    try {
      while (sendQueueRef.current.length > 0 && alive.current && requestContext === context.current) {
        const job = sendQueueRef.current.shift();
        const conn = latestConnectionRef.current || data?.connection;
        if (!conn) break;
        try {
          const partnerIdForSend = String(conn.partner?.id || conn.partner?._id || conn.partner?.uid || '');
          if (job.photo && !job.uploadedImageId) {
            const uploaded = await uploadChatPhoto({
              file: job.photo.file,
              width: job.photo.width,
              height: job.photo.height,
              connectionId: conn.id || connectionId,
              userId,
              peerId: partnerIdForSend
            });
            job.uploadedImageId = uploaded.id || uploaded._id;
          }
          let encryptedPayload = null;
          if (job.text && partnerIdForSend) {
            const enc = await encryptForPeer({
              userId,
              peerId: partnerIdForSend,
              scopeId: conn.id || connectionId,
              plaintext: job.text
            });
            if (enc.encrypted && enc.e2ee) encryptedPayload = enc.e2ee;
          }
          const values = {
            ...(encryptedPayload ? { e2ee: encryptedPayload } : { text: job.text }),
            ...(job.uploadedImageId ? { imageId: job.uploadedImageId } : {}),
            ...(job.replyToId ? { replyToId: job.replyToId } : {})
          };
          const updated = await connectionAction(userId, conn, 'MESSAGE', values);
          if (!alive.current || requestContext !== context.current) break;
          latestConnectionRef.current = updated || conn;
          anySucceeded = true;
          const result = await people.chat(connectionId);
          if (alive.current && requestContext === context.current) {
            latestConnectionRef.current = result.connection;
            if (encryptedPayload && job.text) {
              const matched = (result.messages || []).find((m) => m.e2ee?.iv === encryptedPayload.iv && m.e2ee?.ct === encryptedPayload.ct);
              if (matched) {
                const k = connE2eeKey(matched.id, matched.e2ee, 'msg');
                if (k) setDecryptedMap((prev) => ({ ...prev, [k]: { ok: true, locked: false, text: job.text } }));
              }
            }
            setData(current => ({
              ...result,
              messages: [...(current?.messages || []).filter(value => value.sequence < (result.messages[0]?.sequence || Infinity)), ...result.messages],
              next: current?.messages?.length > 30 ? current.next : result.next
            }));
            setPendingMessages(prev => prev.filter(item => item.id !== job.id));
            if (job.photo?.previewUrl) URL.revokeObjectURL(job.photo.previewUrl);
            acknowledge(result.connection);
          }
        } catch (err) {
          if (!alive.current || requestContext !== context.current) break;
          if (err.status === 409) {
            await load();
            if (alive.current && requestContext === context.current && !job.retriedConflict) {
              sendQueueRef.current.unshift({ ...job, retriedConflict: true });
              continue;
            }
          }
          setPendingMessages(prev => prev.map(item => (
            item.id === job.id ? { ...item, status: 'FAILED', error: err.message } : item
          )));
        }
      }
    } finally {
      drainingRef.current = false;
      if (anySucceeded && alive.current && requestContext === context.current) {
        requestAnimationFrame(() => { if (messages.current && nearBottom.current) messages.current.scrollTop = messages.current.scrollHeight; });
      }
    }
  }, [userId, connectionId, data?.connection, acknowledge, load]);
  const clearAttachedPhoto = useCallback(() => {
    setAttachedPhoto((current) => {
      if (current?.previewUrl) URL.revokeObjectURL(current.previewUrl);
      return null;
    });
  }, []);
  useEffect(() => { clearAttachedPhoto(); }, [connectionId, clearAttachedPhoto]);
  const handlePhotoSelected = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || photoBusy) return;
    setPhotoBusy(true);
    setError('');
    try {
      const prepared = await prepareChatPhoto(file);
      if (!alive.current) {
        URL.revokeObjectURL(prepared.previewUrl);
        return;
      }
      setAttachedPhoto((current) => {
        if (current?.previewUrl) URL.revokeObjectURL(current.previewUrl);
        return prepared;
      });
      requestAnimationFrame(() => composerRef.current?.focus({ preventScroll: true }));
    } catch (err) {
      if (alive.current) setError(err.message || t('Could not read that photo.'));
    } finally {
      if (alive.current) setPhotoBusy(false);
    }
  };
  const startEditConnMessage = (message) => {
    closeActionMenu();
    setReplyTo(null);
    clearAttachedPhoto();
    setEditingMessage({ id: message.id, text: message.text, e2eeEncrypted: Boolean(message.e2eeEncrypted) });
    setText(message.text || '');
    requestAnimationFrame(() => composerRef.current?.focus({ preventScroll: true }));
  };
  const cancelEditConnMessage = () => {
    setEditingMessage(null);
    setText('');
  };
  const saveEditedConnMessage = async () => {
    if (!editingMessage || editBusy) return;
    const clean = text.trim();
    if (!clean) return;
    if (clean === String(editingMessage.text || '').trim()) {
      cancelEditConnMessage();
      return;
    }
    setEditBusy(true);
    setError('');
    try {
      let editPayload = clean;
      if ((e2eeActive || editingMessage.e2eeEncrypted) && connPartnerId) {
        const enc = await encryptForPeer({
          userId,
          peerId: connPartnerId,
          scopeId: data?.connection?.id || connectionId,
          plaintext: clean
        });
        if (enc.encrypted && enc.e2ee) editPayload = { e2ee: enc.e2ee };
      }
      const res = await people.editMessage(connectionId, editingMessage.id, editPayload);
      if (!alive.current) return;
      if (res?.e2ee) {
        const k = connE2eeKey(editingMessage.id, res.e2ee, 'msg');
        if (k) setDecryptedMap((prev) => ({ ...prev, [k]: { ok: true, locked: false, text: clean } }));
      }
      setData((current) => {
        if (!current?.messages) return current;
        const next = {
          ...current,
          messages: current.messages.map((item) => (
            item.id === editingMessage.id
              ? {
                  ...item,
                  text: res?.e2ee ? '' : (res?.text || clean),
                  e2ee: res?.e2ee || null,
                  editedAt: res?.editedAt || new Date().toISOString()
                }
              : item
          ))
        };
        seedConnectionChat(connectionId, next);
        return next;
      });
      cancelEditConnMessage();
    } catch (err) {
      if (alive.current) setError(err.message || t('Could not edit this message.'));
    } finally {
      if (alive.current) setEditBusy(false);
    }
  };
  const copyConnMessageText = async (message) => {
    if (!message?.text) return;
    closeActionMenu();
    try {
      await navigator.clipboard.writeText(message.text);
      setCopiedId(message.id);
      setTimeout(() => setCopiedId((curr) => (curr === message.id ? null : curr)), 1500);
    } catch {
      /* Clipboard unavailable. */
    }
  };
  useEffect(() => {
    const el = messages.current;
    if (!el) return undefined;
    const handleNativeTouchMove = (event) => {
      const state = swipeTouchRef.current;
      if (!state || event.touches.length !== 1) return;
      const touch = event.touches[0];
      const dx = touch.clientX - state.x;
      const dy = touch.clientY - state.y;
      if (!state.locked) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { state.locked = 'v'; return; }
        if (dx > 10 && dx > Math.abs(dy) * 1.35) state.locked = 'h';
      }
      if (state.locked === 'h' && event.cancelable) event.preventDefault();
    };
    el.addEventListener('touchmove', handleNativeTouchMove, { passive: false });
    return () => el.removeEventListener('touchmove', handleNativeTouchMove);
  }, [Boolean(data?.connection)]);

  const onConnTouchStart = (event, message) => {
    if (message.deleted || event.touches.length !== 1) return;
    const touch = event.touches[0];
    if (touch.clientX < 28) return;
    swipeTouchRef.current = { id: message.id, x: touch.clientX, y: touch.clientY, locked: null, dx: 0 };
  };
  const onConnTouchMove = (event, message) => {
    const state = swipeTouchRef.current;
    if (!state || state.id !== message.id || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const dx = touch.clientX - state.x;
    const dy = touch.clientY - state.y;
    if (!state.locked) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { state.locked = 'v'; return; }
      if (dx > 10 && dx > Math.abs(dy) * 1.35) state.locked = 'h';
      else return;
    }
    if (state.locked === 'h') {
      const clamped = Math.max(0, Math.min(54, Math.round(dx * 0.72)));
      state.dx = clamped;
      setSwipeState({ id: message.id, dx: clamped });
    }
  };
  const onConnTouchEnd = (message) => {
    const state = swipeTouchRef.current;
    swipeTouchRef.current = null;
    if (state && state.id === message.id && state.locked === 'h' && state.dx >= 38) {
      try { navigator.vibrate?.(12); } catch { /* Optional haptics. */ }
      startReply(message);
    }
    if (swipeState.id) setSwipeState({ id: null, dx: 0 });
  };
  const enqueueMessage = (rawText = text, explicitReply = replyTo) => {
    if (editingMessage) {
      void saveEditedConnMessage();
      return;
    }
    const clean = rawText.trim();
    const photo = attachedPhoto;
    if ((!clean && !photo) || !data?.connection) return;
    stopTypingNow();
    const id = `pending:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
    const optimistic = {
      id,
      fromMe: true,
      text: clean,
      image: photo ? { previewUrl: photo.previewUrl, width: photo.width, height: photo.height } : null,
      photo,
      replyTo: explicitReply || null,
      createdAt: new Date().toISOString(),
      status: 'SENDING'
    };
    setText('');
    setAttachedPhoto(null);
    setReplyTo(null);
    setError('');
    nearBottom.current = true;
    setPendingMessages(prev => [...prev, optimistic]);
    sendQueueRef.current.push({ id, text: clean, photo: photo || null, uploadedImageId: null, replyToId: explicitReply?.id || null });
    void drainMessageQueue();
    requestAnimationFrame(() => composerRef.current?.focus({ preventScroll: true }));
  };
  const retryPendingConnMessage = (entry) => {
    if (!entry?.id || entry.status === 'SENDING') return;
    setPendingMessages(prev => prev.map(item => (item.id === entry.id ? { ...item, status: 'SENDING', error: '' } : item)));
    sendQueueRef.current.push({ id: entry.id, text: entry.text, photo: entry.photo || null, uploadedImageId: entry.uploadedImageId || null, replyToId: entry.replyTo?.id || null });
    void drainMessageQueue();
  };
  const act = async (connection, action) => {
    if (busyRef.current) return; const requestContext = context.current;
    busyRef.current = true; setBusy(true); setError(''); sequence.current += 1;
    try {
      const updated = await connectionAction(userId, connection, action, {});
      if (!alive.current || requestContext !== context.current) return;
      if (action === 'ACCEPT' && updated?.status === 'CONNECTED' && !updated?.partner?.masked) {
        setRevealedConnection(updated);
      }
      await load();
    } catch (err) { if (alive.current && requestContext === context.current) { if (err.status === 409) await load(); setError(err.message); } }
    finally { if (requestContext === context.current) { busyRef.current = false; if (alive.current) setBusy(false); } }
  };
  const loadOlder = async () => {
    if (older || !data?.next) return; setOlder(true); const requestContext = context.current, cursor = data.next;
    const oldHeight = messages.current?.scrollHeight || 0; nearBottom.current = false;
    try { const result = await people.chat(connectionId, cursor); if (alive.current && requestContext === context.current) { setData(current => ({ ...current, next: result.next, messages: [...result.messages.filter(value => !current.messages.some(existing => existing.id === value.id)), ...current.messages] })); requestAnimationFrame(() => { if (messages.current) messages.current.scrollTop += messages.current.scrollHeight - oldHeight; }); } }
    catch (err) { if (alive.current && requestContext === context.current) setError(err.message); }
    finally { if (alive.current && requestContext === context.current) setOlder(false); }
  };
  const presenceStatus = formatPresenceStatus(presence, t);
  if (connectionId) return <section className="connection-chat" aria-label={t('Connections')}>
    <header className="connection-chat-header">
      <button type="button" className="people-more" aria-label={t('Back')} onClick={() => onNavigate('contracts', { section: 'connections' })}><ArrowLeft size={20} /></button>
      {data?.connection && <>
        <span className="connection-avatar-wrap">
          <UserAvatar person={data.connection.partner} size="sm" decorative />
        </span>
        <div>
          <h1>{data.connection.partner.displayName}</h1>
          <p>
            {presenceStatus ? (
              <span className={`connection-presence-status is-${presenceStatus.state}`}>
                {(presenceStatus.state === 'online' || presenceStatus.state === 'typing') && <i aria-hidden="true" />}
                {presenceStatus.label}
              </span>
            ) : (
              data.connection.partner.username ? `@${data.connection.partner.username}` : t('Connected')
            )}
          </p>
        </div>
        <PersonActions person={data.connection.partner} connectionId={data.connection.id} onBlocked={() => onNavigate('contracts', { section: 'connections' })} />
      </>}
    </header>
    {error && <div role="alert" className="people-error"><p>{error}</p><button type="button" onClick={() => void load()}>{t('Retry')}</button></div>}
    {!data && !error && <p role="status">{t('Opening your conversation…')}</p>}
    {data?.connection && <>
      <div className="connection-chat-tools">
        <button type="button" className="people-text-button" onClick={() => onNavigate('arena', { section: 'duels', duelId: data.connection.id })}><Swords size={16} />{t('Card duel')}</button>
        <button type="button" className="people-text-button" onClick={() => onAddFriend(data.connection.partner)}>{t('Start a Duo')}</button>
      </div>
      {(e2eeState.status === 'locked' || hasLockedMessages) && (
        <div className="connection-unlock-strip" role="region" aria-label={t('Encrypted messages')}>
          <div className="connection-unlock-head">
            <Lock size={14} aria-hidden="true" />
            <span>{t('Encrypted messages are locked on this device')}</span>
            {!unlockOpen && (
              <button type="button" className="connection-unlock-btn" onClick={() => setUnlockOpen(true)}>{t('Unlock')}</button>
            )}
          </div>
          {unlockOpen && (
            <form className="connection-unlock-form" onSubmit={handleUnlockE2ee}>
              <div className="friend-unlock-tabs" role="tablist">
                <button type="button" role="tab" aria-selected={unlockKind === 'password'} className={unlockKind === 'password' ? 'is-active' : ''} onClick={() => { setUnlockKind('password'); setUnlockError(''); }}>{t('Password')}</button>
                <button type="button" role="tab" aria-selected={unlockKind === 'recovery'} className={unlockKind === 'recovery' ? 'is-active' : ''} onClick={() => { setUnlockKind('recovery'); setUnlockError(''); }}>{t('Recovery key')}</button>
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
      <div className="connection-messages" ref={messages} onScroll={() => { const list = messages.current; nearBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < 100; }} role="log" aria-label="Messages" aria-live="polite" aria-relevant="additions text">
        {data.next && <button type="button" className="people-text-button" disabled={older} onClick={() => void loadOlder()}>{older ? t('Loading…') : t('Earlier messages')}</button>}
        {!resolvedMessages.length && <div className="people-empty"><MessageCircle size={27} /><h2>{t('You’re connected.')}</h2><p>{t('Say hello. No feeds, no daily pressure until you choose a Duo.')}</p></div>}
        {resolvedMessages.map(message => {
          const myEmojis = new Set((message.reactions || []).filter((r) => r.mine).map((r) => r.emoji));
          const confirmingDelete = confirmDeleteId === message.id;
          const timeText = new Date(message.createdAt).toLocaleTimeString(lang === 'zh' ? 'zh-CN' : undefined, { hour: 'numeric', minute: '2-digit' });
          const activeSwipeDx = swipeState.id === message.id ? swipeState.dx : 0;
          const timeMeta = (
            <time dateTime={message.createdAt}>
              {message.editedAt ? `${t('edited')} · ` : ''}{timeText}
            </time>
          );
          return (
            <div key={message.id} className={`connection-message-wrap ${message.fromMe ? 'from-me' : ''}`}>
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
                className={`connection-message-row ${message.fromMe ? 'from-me' : ''} ${activeSwipeDx > 0 ? 'is-swiping' : ''}`}
                style={activeSwipeDx > 0 ? { transform: `translateX(${activeSwipeDx}px)` } : undefined}
                onTouchStart={(event) => onConnTouchStart(event, message)}
                onTouchMove={(event) => onConnTouchMove(event, message)}
                onTouchEnd={() => onConnTouchEnd(message)}
                onTouchCancel={() => { swipeTouchRef.current = null; if (swipeState.id) setSwipeState({ id: null, dx: 0 }); }}
              >
                <div className="connection-bubble-stage">
                  {actionMenu?.id === message.id && !message.deleted && (
                    <div className={`connection-action-tray ${actionMenu.below ? 'is-below' : ''}`} data-action-menu="true" role="toolbar" aria-label={t('Message actions')}>
                      <div className="friend-action-tray-bar">
                        {QUICK_REACTION_EMOJIS.map((emoji) => (
                          <button key={emoji} type="button" className={`friend-action-tray-emoji ${myEmojis.has(emoji) ? 'is-active' : ''}`} aria-label={`${t('React')} ${emoji}`} aria-pressed={myEmojis.has(emoji)} onClick={() => void handleReactMessage(message, emoji)}>{emoji}</button>
                        ))}
                        <button type="button" className={`friend-action-tray-btn ${customEmojiOpen ? 'is-open-picker' : ''}`} aria-label={t('More reactions')} aria-expanded={customEmojiOpen} title={t('More reactions')} onClick={() => {
                          setConfirmDeleteId(null);
                          setCustomEmojiOpen((open) => {
                            const next = !open;
                            if (next && actionMenu && !actionMenu.below && actionMenu.spaceAbove < 280 && actionMenu.spaceBelow > actionMenu.spaceAbove) {
                              setActionMenu((curr) => (curr ? { ...curr, below: true } : curr));
                            }
                            return next;
                          });
                        }}>
                          <SmilePlus size={15} />
                        </button>
                        <span className="friend-action-tray-sep" aria-hidden="true" />
                        <button type="button" className="friend-action-tray-btn" aria-label={t('Reply to message')} title={t('Reply')} onClick={() => startReply(message)}>
                          <Reply size={15} />
                        </button>
                        {message.text && (
                          <button type="button" className="friend-action-tray-btn" aria-label={t('Copy text')} title={copiedId === message.id ? t('Copied') : t('Copy text')} onClick={() => void copyConnMessageText(message)}>
                            {copiedId === message.id ? <Check size={14} /> : <Copy size={14} />}
                          </button>
                        )}
                        {canEditConnMessage(message) && (
                          <button type="button" className="friend-action-tray-btn" aria-label={t('Edit message')} title={t('Edit')} onClick={() => startEditConnMessage(message)}>
                            <Pencil size={14} />
                          </button>
                        )}
                        {message.fromMe && (
                          confirmingDelete ? (
                            <button type="button" className="friend-action-tray-confirm-del" disabled={deletingId === message.id} aria-label={t('Confirm delete')} onClick={() => void handleDeleteMessage(message)}>
                              {t('Delete?')}
                            </button>
                          ) : (
                            <button type="button" className="friend-action-tray-btn is-danger" aria-label={t('Delete message')} title={t('Delete')} onClick={() => { setCustomEmojiOpen(false); setConfirmDeleteId(message.id); }}>
                              <Trash2 size={14} />
                            </button>
                          )
                        )}
                      </div>
                      {customEmojiOpen && (
                        <CustomEmojiPicker activeEmojis={myEmojis} onPick={(emoji) => void handleReactMessage(message, emoji)} />
                      )}
                    </div>
                  )}
                  <div data-conn-message={message.id} className={`connection-message ${message.fromMe ? 'from-me' : ''} ${message.image ? 'has-photo' : ''} ${message.deleted ? 'is-deleted' : ''} ${jumpHighlightId === message.id ? 'is-jump-highlight' : ''}`} onClick={(event) => handleBubbleTap(event, message)}>
                    {message.deleted ? (
                      <div className="connection-message-body">
                        <p className="connection-message-deleted-copy">{t('Message deleted')}</p>
                        <time dateTime={message.createdAt}>{timeText}</time>
                      </div>
                    ) : (
                      <>
                        {message.replyTo?.id && (
                          <button type="button" className="connection-reply-quote" aria-label={t('Jump to replied message')} onClick={(event) => { event.stopPropagation(); jumpToMessage(message.replyTo.id); }}>
                            <strong>{message.replyTo.fromMe ? t('You') : message.replyTo.actorName}</strong>
                            <span>{message.replyTo.text}</span>
                          </button>
                        )}
                        {message.image && (
                          <ChatPhoto
                            image={message.image}
                            alt={t('Photo')}
                            onLoaded={followPreview}
                            e2eeScopeId={data?.connection?.id || connectionId}
                            e2eeSenderId={message.fromMe ? userId : connPartnerId}
                            currentUserId={userId}
                            onUnlockRequest={() => setUnlockOpen(true)}
                          />
                        )}
                        <div className={`connection-message-body ${message.text && !message.e2eeLocked ? 'is-text-flow' : ''} ${message.image && !message.text && !message.e2eeLocked ? 'is-photo-only' : ''}`}>
                          {message.e2eeLocked ? (
                            <>
                              <button
                                type="button"
                                className="friend-message-locked-copy"
                                onClick={(event) => { event.stopPropagation(); setUnlockOpen(true); }}
                              >
                                <Lock size={12} aria-hidden="true" />
                                <span>{t('Encrypted message · Unlock to read')}</span>
                              </button>
                              {timeMeta}
                            </>
                          ) : message.e2eePending ? (
                            <>
                              <p className="connection-message-deleted-copy">{t('Decrypting…')}</p>
                              {timeMeta}
                            </>
                          ) : message.text ? (
                            <ChatMessageText text={message.text} kind="connection" messageId={message.id} onLayout={followPreview} meta={timeMeta} />
                          ) : timeMeta}
                        </div>
                      </>
                    )}
                  </div>
                  {!message.deleted && message.reactions?.length > 0 && (
                    <div className="connection-reactions-row" role="group" aria-label={t('Message reactions')}>
                      {message.reactions.map((entry) => (
                        <button key={entry.emoji} type="button" className={`friend-reaction-pill ${entry.mine ? 'is-mine' : ''}`} aria-pressed={entry.mine} onClick={() => void handleReactMessage(message, entry.emoji)}>
                          <span>{entry.emoji}</span>
                          {entry.count > 1 && <small>{entry.count}</small>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {!message.deleted && (
                  <button type="button" data-action-trigger="true" className={`connection-reply-btn ${actionMenu?.id === message.id ? 'is-open' : ''}`} aria-label={t('Message actions')} aria-expanded={actionMenu?.id === message.id} onClick={(event) => toggleActionMenu(message.id, event.currentTarget)}>
                    <MoreHorizontal size={15} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {pendingMessages.map(pending => (
          <div key={pending.id} className="connection-message-wrap from-me">
            <div className="connection-message-row from-me">
              <div className="connection-bubble-stage">
                <div className={`connection-message from-me is-pending ${pending.image ? 'has-photo' : ''} ${pending.status === 'FAILED' ? 'is-failed' : ''}`}>
                  {pending.replyTo?.id && (
                    <div className="connection-reply-quote">
                      <strong>{pending.replyTo.fromMe ? t('You') : pending.replyTo.actorName}</strong>
                      <span>{pending.replyTo.text}</span>
                    </div>
                  )}
                  {pending.image && <ChatPhoto image={pending.image} alt={t('Photo')} onLoaded={followPreview} />}
                  <div className={`connection-message-body ${pending.text ? 'is-text-flow' : ''} ${pending.image && !pending.text ? 'is-photo-only' : ''}`}>
                    {pending.text ? (
                      <ChatMessageText text={pending.text} meta={<time>{pending.status === 'SENDING' ? t('Sending') : t('Delivery unconfirmed')}</time>} />
                    ) : (
                      <time>{pending.status === 'SENDING' ? t('Sending') : t('Delivery unconfirmed')}</time>
                    )}
                  </div>
                  {pending.status === 'FAILED' && (
                    <button type="button" className="connection-retry-btn" onClick={() => retryPendingConnMessage(pending)}>{t('Retry message')}</button>
                  )}
                </div>
              </div>
            </div>
          </div>
        ))}
        {presence?.typing && (
          <div className="connection-typing-row" role="status" aria-live="polite">
            <div className="connection-typing-bubble">
              <span className="connection-typing-dots" aria-hidden="true"><i /><i /><i /></span>
              <span className="people-sr-only">{t('{name} is typing…', { name: data.connection.partner.displayName })}</span>
            </div>
          </div>
        )}
      </div>
      <input
        ref={photoInputRef}
        className="people-sr-only"
        type="file"
        accept="image/*"
        tabIndex={-1}
        onChange={(event) => void handlePhotoSelected(event)}
      />
      {attachedPhoto && (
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
      {editingMessage && (
        <div className="connection-reply-banner" role="region" aria-label={t('Editing message')}>
          <div className="connection-reply-banner-copy">
            <strong>{t('Editing message')}</strong>
            <span>{editingMessage.text}</span>
          </div>
          <button type="button" className="connection-reply-banner-close" aria-label={t('Cancel edit')} onClick={cancelEditConnMessage}>
            <X size={15} />
          </button>
        </div>
      )}
      {replyTo && !editingMessage && (
        <div className="connection-reply-banner" role="region" aria-label={t('Replying to {name}', { name: replyTo.actorName })}>
          <div className="connection-reply-banner-copy">
            <strong>{t('Replying to {name}', { name: replyTo.actorName })}</strong>
            <span>{replyTo.text}</span>
          </div>
          <button type="button" className="connection-reply-banner-close" aria-label={t('Cancel reply')} onClick={() => setReplyTo(null)}>
            <X size={15} />
          </button>
        </div>
      )}
      <form className="connection-composer" onSubmit={event => { event.preventDefault(); enqueueMessage(); }}>
        <div className="connection-compose-pill">
          <textarea ref={composerRef} aria-label={t('Write to {name}…', { name: data.connection.partner.displayName })} placeholder={t('Write to {name}…', { name: data.connection.partner.displayName })} rows={1} maxLength={1000} value={text} onChange={event => { const nextVal = event.target.value; setText(nextVal); signalTyping(nextVal); }} onBlur={stopTypingNow} onKeyDown={event => { if (applyComposerFormatShortcut(event, text, (nextVal) => { setText(nextVal); signalTyping(nextVal); })) return; if (event.key === 'Escape') { setReplyTo(null); if (editingMessage) cancelEditConnMessage(); } if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent?.isComposing && event.keyCode !== 229) { event.preventDefault(); enqueueMessage(); } }} />
          <button type="button" className="connection-compose-inline-btn" disabled={photoBusy} onClick={() => photoInputRef.current?.click()} aria-label={t('Send a photo')} title={t('Send a photo')}>
            {photoBusy ? <LoaderCircle size={18} className="chat-photo-spinner" /> : <ImagePlus size={19} strokeWidth={1.85} />}
          </button>
        </div>
        <button type="submit" className="connection-compose-send" aria-label={editingMessage ? t('Save edit') : t('Send message')} disabled={editBusy || (!text.trim() && !attachedPhoto)}>{editingMessage ? <Check size={19} strokeWidth={2.2} /> : <Send size={18} strokeWidth={2} />}</button>
      </form>
      <p className="people-note connection-note">
        {e2eeActive && <><Lock size={12} className="connection-e2ee-icon" aria-hidden="true" /> {t('End-to-end encrypted')} · </>}
        {t('A Duo adds a shared rhythm only when you both accept it.')}
      </p>
    </>}
  </section>;
  const connections = data?.connections || [], pending = connections.filter(value => value.status === 'PENDING'), accepted = connections.filter(value => value.status === 'CONNECTED');
  return <section className="people-connections">
    <div className="people-intro">
      <h1>{t('Connections')}</h1>
      <p>{t('People you’ve met through play. Identities stay veiled until you both choose to stay in touch.')}</p>
    </div>
    {revealedConnection && (
      <aside className="unmask-reveal-card is-banner" aria-live="polite">
        <div className="unmask-card-head">
          <UserAvatar person={revealedConnection.partner} size="md" decorative />
          <div className="unmask-card-identity">
            <span className="quiet-identity-badge is-revealed">
              <Sparkles size={12} aria-hidden="true" />
              <span>{t('Identities revealed')}</span>
            </span>
            <h2>{revealedConnection.partner.displayName}</h2>
            <p className="unmask-card-sub">
              {revealedConnection.partner.maskName || t('Connected')}
              {revealedConnection.partner.username ? ` · @${revealedConnection.partner.username}` : ''}
            </p>
          </div>
          <button type="button" className="people-more" aria-label={t('Close')} onClick={() => setRevealedConnection(null)}>
            <X size={18} />
          </button>
        </div>
        <div className="duel-connection-actions">
          <button
            type="button"
            className="people-primary"
            onClick={() => {
              const id = revealedConnection.id;
              setRevealedConnection(null);
              onNavigate('contracts', { section: 'connections', connectionId: id });
            }}
          >
            <MessageCircle size={15} />
            <span>{t('Open conversation')}</span>
          </button>
        </div>
      </aside>
    )}
    {error && <div role="alert" className="people-error"><p>{error}</p><button type="button" onClick={() => void load()}>{t('Try again')}</button></div>}
    {!data && !error && <p role="status">{t('Loading…')}</p>}
    {pending.length > 0 && (
      <section className="people-connection-list">
        <h2>{t('Invitations')}</h2>
        {pending.map(connection => (
          <article className="people-connection-row" key={connection.id}>
            <UserAvatar person={connection.partner} size="sm" decorative />
            <div>
              <strong>{connection.partner.displayName}</strong>
              <small className="people-connection-status">
                {connection.partner.masked && <EyeOff size={12} aria-hidden="true" />}
                <span>
                  {connection.requestedByMe
                    ? t('Waiting for them to accept & reveal')
                    : t('Wants to stay in touch. Accept to reveal identities')}
                </span>
              </small>
            </div>
            {connection.requestedByMe ? (
              <button type="button" className="people-pill-button" disabled={busy} onClick={() => void act(connection, 'CANCEL')}>{t('Cancel')}</button>
            ) : (
              <div className="people-invite-actions">
                <button
                  type="button"
                  className="people-pill-button is-primary"
                  disabled={busy}
                  onClick={() => void act(connection, 'ACCEPT')}
                >
                  <UserCheck size={15} />
                  <span>{t('Accept & reveal')}</span>
                </button>
                <button
                  type="button"
                  className="people-more"
                  disabled={busy}
                  aria-label={t('Decline')}
                  onClick={() => void act(connection, 'DECLINE')}
                >
                  <X size={18} />
                </button>
              </div>
            )}
            <PersonActions person={connection.partner} connectionId={connection.id} onBlocked={() => void load()} />
          </article>
        ))}
      </section>
    )}
    <section className="people-connection-list">
      <h2>{t('Conversations')}</h2>
      {accepted.map(connection => (
        <article className="people-connection-row" key={connection.id}>
          <button type="button" className="people-connection-open" onPointerEnter={() => void prefetchConnectionChat(connection.id).catch(() => {})} onFocus={() => void prefetchConnectionChat(connection.id).catch(() => {})} onClick={() => onNavigate('contracts', { section: 'connections', connectionId: connection.id })}>
            <UserAvatar person={connection.partner} size="sm" decorative />
            <span className="people-connection-copy">
              <strong>{connection.partner.displayName}</strong>
              <small>{connection.partner.username ? `@${connection.partner.username}` : t('Connected')}</small>
            </span>
            <MessageCircle size={20} />
          </button>
          <PersonActions person={connection.partner} connectionId={connection.id} onBlocked={() => void load()} />
        </article>
      ))}
      {data && !accepted.length && (
        <div className="people-empty">
          <p>{t('Play a veiled round at an open table, then reveal identities afterward if you both click.')}</p>
          <button type="button" className="people-pill-button is-primary" onClick={() => onNavigate('arena', { section: 'duels' })}>{t('Play someone new')}</button>
        </div>
      )}
    </section>
  </section>;
};
