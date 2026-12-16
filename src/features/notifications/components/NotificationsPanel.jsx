import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Bell, Check, CheckCheck, Clock, Gift, MessageSquare, MoreHorizontal, Radio, RotateCcw, Sparkles, Swords, Trash2, UserCheck, UserMinus, UserPlus, X, Zap } from 'lucide-react';
import { deleteNotification, getUserNotifications, peekUserNotifications, markAllNotificationsAsRead, markNotificationAsRead, NOTIFICATION_TYPES } from '../../../services/notificationService';
import { respondToInvitation } from '../../../services/friendshipService';
import { Button } from '../../../shared/components/Button';
import { VoiceNotesInbox } from '../../debt/components/VoiceNotesInbox';
import { ViewTabs } from '../../../shared/components/ViewTabs';
import { getWorldActivity } from '../../../services/worldActivityService';
import { WorldActivity } from './WorldActivity';
import { IncomingMessageBanner } from './IncomingMessageBanner';
import {
  countUnreadMessageNotifications,
  detectNewMessageAlerts,
  getBrowserNotificationPermission,
  messageAlertsEnabled,
  parseMessageNotification,
  playMessageChime,
  seedSeenMessageKeys,
  showBrowserMessageNotification
} from '../../../lib/messageNotifications';
import {
  getDevicePushState,
  isPushSupported,
  subscribeDeviceForPush,
  syncAppBadge,
  syncExistingPushSubscription
} from '../../../lib/webPushClient';
import { formatRelativeCompact, useLanguage } from '../../../i18n/LanguageContext';
import { decryptEnvelope, peekDecryptedEnvelope } from '../../../services/e2eeService';
import { isRealtimeConnected, subscribeRealtime } from '../../../lib/realtimeClient';
import './NotificationsPanel.css';

const notificationId = (item) => String(item.id || item._id);
const destinationFor = (type = '') => {
  if (type === 'COSMETIC_GIFT') return 'you';
  if (type.startsWith('AFTER_HOURS_') || type.startsWith('SPARK_')) return 'sparks';
  if (type === 'CARD_TRADE' || type.startsWith('BOUNTY_') || type.startsWith('DUEL_')) return 'arena';
  if (type === 'VOICE_NOTE') return 'voice';
  return 'contracts';
};
const dayGroup = (value) => {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return 'Earlier';
};

export const NotificationsPanel = ({ isOpen, onClose, onUnreadCountChange, onMessageUnreadCountChange, onWorldUnreadCountChange, worldUnreadCount = 0, activeChat = null, viewerId, pendingInvitations, onRefresh, onNavigate, showToast }) => {
  const { lang, t } = useLanguage();
  const [section, setSection] = useState('you');
  const [notifications, setNotifications] = useState(() => peekUserNotifications().filter((item) => item.type !== 'CONTRACT_INVITE'));
  const [incomingAlert, setIncomingAlert] = useState(null);
  const [browserPermission, setBrowserPermission] = useState(() => getBrowserNotificationPermission());
  const [pushSupported] = useState(() => isPushSupported());
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const pushSubscribedRef = useRef(false);
  pushSubscribedRef.current = pushSubscribed;
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [filter, setFilter] = useState('all');
  const [expanded, setExpanded] = useState(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const itemsRef = useRef(notifications);
  const requestRef = useRef(0);
  const inFlightRef = useRef(null);
  const keyHandlerRef = useRef(null);
  const dialogRef = useRef(null);
  const countCallback = useRef(onUnreadCountChange);
  countCallback.current = onUnreadCountChange;
  const msgCountCallback = useRef(onMessageUnreadCountChange);
  msgCountCallback.current = onMessageUnreadCountChange;
  const worldCallback = useRef(onWorldUnreadCountChange); worldCallback.current = onWorldUnreadCountChange;
  const activeChatRef = useRef(activeChat);
  activeChatRef.current = activeChat;
  const openNotificationRef = useRef(null);
  const seenMessageStateRef = useRef({ owner: null, seeded: false, keys: new Set() });
  const openingActivity = useRef(null);
  openingActivity.current = { world: worldUnreadCount, personal: notifications.some(item => !item.read) || Boolean(pendingInvitations?.length) };
  useEffect(() => {
    let active = true;
    let request = 0;
    worldCallback.current?.(0);
    const refresh = async () => { const current = ++request; try { const data = await getWorldActivity({ limit: 1 }); if (active && current === request) worldCallback.current?.(data.unreadCount); } catch { /* Personal activity remains available during a board outage. */ } };
    const refreshVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    void refresh(); const interval = setInterval(refreshVisible, 30000);
    window.addEventListener('hakoware-world-read', refresh);
    window.addEventListener('hakoware-world-refresh', refresh);
    window.addEventListener('focus', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => { active = false; clearInterval(interval); window.removeEventListener('hakoware-world-read', refresh); window.removeEventListener('hakoware-world-refresh', refresh); window.removeEventListener('focus', refreshVisible); document.removeEventListener('visibilitychange', refreshVisible); };
  }, [viewerId]);
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 640px)').matches);
  const shouldReduceMotion = useReducedMotion();

  const applyItems = useCallback((next, { checkIncoming = false } = {}) => {
    itemsRef.current = next;
    setNotifications(next);
    const unreadTotal = next.filter((item) => !item.read).length;
    countCallback.current?.(unreadTotal);
    msgCountCallback.current?.(countUnreadMessageNotifications(next));
    syncAppBadge(unreadTotal);

    const owner = String(viewerId || '');
    if (seenMessageStateRef.current.owner !== owner) {
      seenMessageStateRef.current = { owner, seeded: false, keys: new Set() };
      setIncomingAlert(null);
    }
    if (!seenMessageStateRef.current.seeded) {
      seenMessageStateRef.current.seeded = true;
      seenMessageStateRef.current.keys = seedSeenMessageKeys(next);
      return;
    }
    if (!checkIncoming) return;

    const isFocused = document.visibilityState === 'visible' && document.hasFocus();
    const { alerts, activeChatUpdated, nextSeen } = detectNewMessageAlerts(
      next,
      seenMessageStateRef.current.keys,
      activeChatRef.current,
      isFocused
    );
    seenMessageStateRef.current.keys = nextSeen;

    for (const item of activeChatUpdated) {
      window.dispatchEvent(new CustomEvent('hakoware-incoming-message', {
        detail: { contractKey: item.contractKey || null, connectionId: item.connectionId || null }
      }));
    }

    if (alerts.length > 0 && messageAlertsEnabled(viewerId)) {
      const latest = alerts[0];
      const { sender, preview } = parseMessageNotification(latest, t('New message'));
      if (document.visibilityState === 'visible') {
        setIncomingAlert(latest);
      }
      if (!isFocused && getBrowserNotificationPermission() === 'granted' && !pushSubscribedRef.current) {
        showBrowserMessageNotification(latest, {
          title: sender,
          body: preview || t('Sent you a message'),
          onOpen: (target) => openNotificationRef.current?.(target)
        });
      }
      playMessageChime(viewerId);
    }
  }, [viewerId, t]);
  const formatDecryptedNotification = useCallback((item, plainText) => {
    const p = item?.e2eePreview;
    if (!p || !plainText) return item;
    const actor = p.actorName || parseMessageNotification(item, '').sender;
    const snippet = p.kind === 'IMAGE'
      ? `${t('Photo')}: ${plainText.slice(0, 110)}`
      : plainText.slice(0, 140);
    return {
      ...item,
      message: actor ? `${actor}: ${snippet}` : snippet
    };
  }, [t]);

  const resolveEncryptedNotifications = useCallback(async (list) => {
    if (!Array.isArray(list) || !list.length) return [];
    const results = await Promise.all(list.map(async (item) => {
      const p = item?.e2eePreview;
      if (!p?.envelope || !p.scopeId || !p.senderId) return item;
      const cached = peekDecryptedEnvelope({
        scopeId: p.scopeId,
        senderId: p.senderId,
        envelope: p.envelope
      });
      if (cached) return formatDecryptedNotification(item, cached);
      const res = await decryptEnvelope({
        userId: viewerId,
        scopeId: p.scopeId,
        senderId: p.senderId,
        envelope: p.envelope
      });
      if (res.ok && res.text) {
        return formatDecryptedNotification(item, res.text);
      }
      return item;
    }));
    return results;
  }, [viewerId, formatDecryptedNotification]);

  const loadNotifications = useCallback(async ({ force = false, checkIncoming = true } = {}) => {
    if (busyRef.current) return;
    const request = ++requestRef.current;
    setLoading(true);
    try {
      const pending = getUserNotifications({ force, throwOnError: true });
      inFlightRef.current = pending;
      const data = await pending;
      if (request !== requestRef.current || busyRef.current) return;
      const filtered = (data || []).filter((item) => item.type !== 'CONTRACT_INVITE');
      const resolved = await resolveEncryptedNotifications(filtered);
      if (request !== requestRef.current || busyRef.current) return;
      applyItems(resolved, { checkIncoming });
      setLoadError(false);
    } catch {
      if (request === requestRef.current) setLoadError(true);
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [applyItems, resolveEncryptedNotifications]);

  useEffect(() => {
    let active = true;
    const onE2eeChange = () => {
      const current = itemsRef.current || [];
      if (!current.some((item) => item?.e2eePreview?.envelope)) return;
      void resolveEncryptedNotifications(current).then((resolved) => {
        if (!active) return;
        itemsRef.current = resolved;
        setNotifications(resolved);
        setIncomingAlert((prev) => {
          if (!prev) return prev;
          const prevId = notificationId(prev);
          return resolved.find((item) => notificationId(item) === prevId) || prev;
        });
      });
    };
    window.addEventListener('hakoware-e2ee-change', onE2eeChange);
    return () => {
      active = false;
      window.removeEventListener('hakoware-e2ee-change', onE2eeChange);
    };
  }, [resolveEncryptedNotifications]);
  useEffect(() => {
    let active = true;
    const syncPushStatus = async () => {
      const state = await getDevicePushState();
      if (!active) return;
      setBrowserPermission(state.permission);
      setPushSubscribed(state.subscribed);
    };
    void syncExistingPushSubscription(viewerId).then(() => syncPushStatus());
    const onPushState = () => void syncPushStatus();
    const onSwMessage = (event) => {
      if (event.data?.type === 'HAKOWARE_PUSH_SUB_CHANGED') {
        void syncExistingPushSubscription(viewerId, { force: true }).then(() => syncPushStatus());
      }
    };
    window.addEventListener('hakoware-push-state', onPushState);
    window.addEventListener('focus', onPushState);
    navigator.serviceWorker?.addEventListener?.('message', onSwMessage);
    return () => {
      active = false;
      window.removeEventListener('hakoware-push-state', onPushState);
      window.removeEventListener('focus', onPushState);
      navigator.serviceWorker?.removeEventListener?.('message', onSwMessage);
    };
  }, [viewerId]);

  useEffect(() => {
    void loadNotifications({ checkIncoming: false });
    const refresh = () => void loadNotifications({ force: true, checkIncoming: true });
    let timer = null;
    let realtimeDebounce = null;
    const queueRealtimeRefresh = () => {
      if (realtimeDebounce) return;
      realtimeDebounce = setTimeout(() => {
        realtimeDebounce = null;
        refresh();
      }, 150);
    };
    const schedule = () => {
      if (timer) clearInterval(timer);
      const delay = document.visibilityState === 'visible'
        ? (isRealtimeConnected() ? 18000 : 6000)
        : 25000;
      timer = setInterval(refresh, delay);
    };
    const onVisibility = () => {
      setBrowserPermission(getBrowserNotificationPermission());
      schedule();
      if (document.visibilityState === 'visible') refresh();
    };
    const unsubscribe = subscribeRealtime(({ type, data }) => {
      if (type === 'stream:ready') {
        schedule();
        if (data?.reconnected) queueRealtimeRefresh();
        return;
      }
      if (type === 'stream:closed') {
        schedule();
        return;
      }
      if (['notification:new', 'duo:message', 'duo:invite', 'duo:joined', 'duo:update', 'conn:message', 'conn:invite'].includes(type)) {
        queueRealtimeRefresh();
      }
    });
    schedule();
    window.addEventListener('hakoware-notifications-read', refresh);
    window.addEventListener('focus', onVisibility);
    window.addEventListener('online', onVisibility);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      unsubscribe();
      if (timer) clearInterval(timer);
      if (realtimeDebounce) clearTimeout(realtimeDebounce);
      window.removeEventListener('hakoware-notifications-read', refresh);
      window.removeEventListener('focus', onVisibility);
      window.removeEventListener('online', onVisibility);
      document.removeEventListener('visibilitychange', onVisibility);
      requestRef.current += 1;
    };
  }, [loadNotifications]);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 640px)');
    const update = () => setMobile(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (!isOpen) return undefined;
    setExpanded(null);
    setSection(openingActivity.current.world > 0 && !openingActivity.current.personal ? 'world' : 'you');
    window.dispatchEvent(new Event('hakoware-world-refresh'));
    void loadNotifications({ force: true });
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event) => keyHandlerRef.current?.(event);
    document.addEventListener('keydown', onKeyDown);
    const frame = requestAnimationFrame(() => dialogRef.current?.querySelector('.close-panel')?.focus());
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      requestAnimationFrame(() => { if (previousFocus?.isConnected) previousFocus.focus(); });
    };
  }, [isOpen, loadNotifications]);
  const onDialogKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      if (expanded) setExpanded(null); else onClose();
    }
    if (event.key !== 'Tab') return;
    const controls = [...dialogRef.current.querySelectorAll('button:not(:disabled), [href], [tabindex="0"]')];
    const first = controls[0]; const last = controls[controls.length - 1];
    if (event.shiftKey && (document.activeElement === first || !controls.includes(document.activeElement))) { event.preventDefault(); last?.focus(); }
    if (!event.shiftKey && (document.activeElement === last || !controls.includes(document.activeElement))) { event.preventDefault(); first?.focus(); }
  };
  keyHandlerRef.current = onDialogKeyDown;
  // Serialize mutations so failed writes can restore their snapshot without undoing another action.
  const mutate = async (operation, optimistic, failure) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); requestRef.current += 1; setLoading(false);
    const previous = itemsRef.current;
    const previousLoad = inFlightRef.current;
    applyItems(optimistic(previous));
    try {
      const result = await operation();
      if (result?.success === false) throw new Error(result.error || failure);
    } catch (error) {
      applyItems(previous);
      showToast?.(error.message || failure, 'ERROR');
    } finally {
      await previousLoad?.catch(() => {});
      busyRef.current = false; setBusy(false);
      void loadNotifications({ force: true });
    }
  };
  const handleMarkAsRead = (id) => mutate(() => markNotificationAsRead(id), (items) => items.map((item) => notificationId(item) === id ? { ...item, read: true } : item), 'Could not mark activity as read');
  const handleMarkAllRead = () => mutate(markAllNotificationsAsRead, (items) => items.map((item) => ({ ...item, read: true })), 'Could not mark activity as read');
  const handleDelete = (id) => {
    setExpanded(null);
    dialogRef.current?.querySelector('.close-panel')?.focus();
    return mutate(() => deleteNotification(id), (items) => items.filter((item) => notificationId(item) !== id), 'Could not delete activity');
  };
  const openNotification = (notification) => {
    if (busyRef.current) return;
    setIncomingAlert(null);
    if (!notification.read) void handleMarkAsRead(notificationId(notification));
    const destination = destinationFor(notification.type);
    if (notification.contractKey && destination === 'contracts') {
      onNavigate?.('friend', { contractKey: notification.contractKey, focusEventId: notification.focusEventId || null });
      onClose();
      return;
    }
    if (destination === 'voice') { setFilter('voice'); setExpanded(null); return; }
    if (notification.cosmeticOrderId) { onNavigate?.('you', { cosmeticOrderId: notification.cosmeticOrderId }); onClose(); return; }
    if (notification.duelId) { onNavigate?.('arena', { section: 'duels', duelId: notification.duelId }); onClose(); return; }
    if (notification.connectionId) { onNavigate?.('contracts', { section: 'connections', ...(notification.type === 'CONNECTION_MESSAGE' || notification.type === 'CONNECTION_ACCEPTED' ? { connectionId: notification.connectionId } : {}) }); onClose(); return; }
    if (notification.cardTradeId) { onNavigate?.('arena', { section: 'cards', focusTradeId: notification.cardTradeId }); onClose(); return; }
    if (notification.sparkPostId) { onNavigate?.('sparks', { focusPostId: notification.sparkPostId, focusReplyId: notification.sparkReplyId }); onClose(); return; }
    if (notification.wallPieceId || notification.type === 'AFTER_HOURS_WALL') { onNavigate?.('sparks', { legacy: true }); onClose(); return; }
    const roomEvent = [NOTIFICATION_TYPES.AFTER_HOURS_TAG_IN, NOTIFICATION_TYPES.AFTER_HOURS_CALLOUT].includes(notification.type);
    onNavigate?.(destination, destination === 'sparks' ? { legacy: true, focusActivityId: roomEvent ? 'room-event' : (notification.afterHoursActivityId || null) } : destination === 'arena' ? { section: 'bounties' } : undefined);
    onClose();
  };
  openNotificationRef.current = openNotification;
  const enableBrowserAlertsFromPanel = async () => {
    try {
      const result = await subscribeDeviceForPush(viewerId);
      const state = await getDevicePushState();
      setBrowserPermission(state.permission);
      setPushSubscribed(state.subscribed);
      if (result.ok) {
        showToast?.(
          result.subscribed
            ? t('Lock-screen notifications enabled on this device.')
            : t('Browser message alerts enabled.'),
          'SUCCESS'
        );
      } else if (result.reason === 'denied') {
        showToast?.(t('Notifications were blocked. Allow them in your device or browser settings.'), 'ERROR');
      }
    } catch (error) {
      showToast?.(error?.message || t('Could not enable push notifications right now.'), 'ERROR');
    }
  };
  const handleRespond = async (id, action) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); requestRef.current += 1;
    try {
      const result = await respondToInvitation(id, action);
      if (!result.success) throw new Error(result.error || 'Could not respond to contract');
      showToast?.(action === 'ACCEPT' ? 'Contract accepted' : 'Contract declined', 'SUCCESS');
      await onRefresh?.();
    } catch (error) { showToast?.(error.message, 'ERROR'); }
    finally { busyRef.current = false; setBusy(false); void loadNotifications({ force: true }); }
  };
  const getIcon = (type) => {
    switch (type) {
      case 'COSMETIC_GIFT': return <Gift size={16} strokeWidth={1.8} />;
      case 'CONNECTION_INVITE': return <UserPlus size={16} strokeWidth={1.8} />;
      case 'CONNECTION_ACCEPTED': return <UserCheck size={16} strokeWidth={1.8} />;
      case 'CONTRACT_MESSAGE':
      case 'CONNECTION_MESSAGE': return <MessageSquare size={16} strokeWidth={1.8} />;
      case NOTIFICATION_TYPES.SPARK_REACTION:
      case NOTIFICATION_TYPES.SPARK_REPLY: return <Sparkles size={16} strokeWidth={1.8} />;
      case NOTIFICATION_TYPES.LIMIT_CHANGED: return <Clock size={16} strokeWidth={1.8} />;
      case NOTIFICATION_TYPES.VOICE_NOTE: return <MessageSquare size={16} strokeWidth={1.8} />;
      case NOTIFICATION_TYPES.CONTRACT_ACCEPTED: return <UserCheck size={16} strokeWidth={1.8} />;
      case NOTIFICATION_TYPES.CONTRACT_DECLINED:
      case NOTIFICATION_TYPES.CONTRACT_ENDED: return <UserMinus size={16} strokeWidth={1.8} />;
      case NOTIFICATION_TYPES.BOUNTY_PLACED:
      case NOTIFICATION_TYPES.BOUNTY_HUNTING: return <Swords size={16} strokeWidth={1.8} />;
      case 'DUEL_INVITE':
      case 'DUEL_TURN':
      case 'DUEL_RESULT':
      case 'DUEL_UPDATE': return <Swords size={16} strokeWidth={1.8} />;
      case NOTIFICATION_TYPES.BOUNTY_REWARD: return <Zap size={16} strokeWidth={1.8} />;
      case NOTIFICATION_TYPES.BOUNTY_REFUND: return <RotateCcw size={16} strokeWidth={1.8} />;
      case NOTIFICATION_TYPES.AFTER_HOURS_CALLOUT:
      case NOTIFICATION_TYPES.AFTER_HOURS_TAG_IN:
      case NOTIFICATION_TYPES.AFTER_HOURS_CHALLENGE:
      case NOTIFICATION_TYPES.AFTER_HOURS_REPLY:
      case NOTIFICATION_TYPES.AFTER_HOURS_SPARK:
      case NOTIFICATION_TYPES.AFTER_HOURS_NOTE: return <Radio size={16} strokeWidth={1.8} />;
      default: return <Bell size={16} strokeWidth={1.8} />;
    }
  };

  const getTone = (type) => {
    switch (type) {
      case NOTIFICATION_TYPES.SPARK_REACTION:
      case NOTIFICATION_TYPES.SPARK_REPLY: return 'gold';
      case NOTIFICATION_TYPES.BOUNTY_PLACED:
      case NOTIFICATION_TYPES.CONTRACT_DECLINED:
      case NOTIFICATION_TYPES.CONTRACT_ENDED: return 'red';
      case NOTIFICATION_TYPES.VOICE_NOTE:
      case NOTIFICATION_TYPES.BOUNTY_HUNTING: return 'blue';
      case NOTIFICATION_TYPES.CONTRACT_ACCEPTED:
      case NOTIFICATION_TYPES.CHECKIN:
      case NOTIFICATION_TYPES.BOUNTY_REWARD: return 'green';
      case NOTIFICATION_TYPES.CHECKIN_REACTION:
      case NOTIFICATION_TYPES.CHECKIN_REPLY:
      case NOTIFICATION_TYPES.POKE:
      case NOTIFICATION_TYPES.MUTUAL_POKE:
      case NOTIFICATION_TYPES.HOT_SEAT_OPENED:
      case NOTIFICATION_TYPES.HOT_SEAT_ANSWERED:
      case NOTIFICATION_TYPES.HOT_SEAT_REVEALED:
      case NOTIFICATION_TYPES.SPLIT_DECISION_OPENED:
      case NOTIFICATION_TYPES.SPLIT_DECISION_ANSWERED:
      case NOTIFICATION_TYPES.SPLIT_DECISION_REVEALED:
      case NOTIFICATION_TYPES.DOUBLE_DARE_SENT:
      case NOTIFICATION_TYPES.DOUBLE_DARE_REVEALED: return 'gold';
      case NOTIFICATION_TYPES.LIMIT_CHANGED:
      case NOTIFICATION_TYPES.BOUNTY_REFUND:
      case NOTIFICATION_TYPES.AFTER_HOURS_CALLOUT:
      case NOTIFICATION_TYPES.AFTER_HOURS_TAG_IN:
      case NOTIFICATION_TYPES.AFTER_HOURS_CHALLENGE:
      case NOTIFICATION_TYPES.AFTER_HOURS_REPLY:
      case NOTIFICATION_TYPES.AFTER_HOURS_SPARK:
      case NOTIFICATION_TYPES.AFTER_HOURS_NOTE: return 'gold';
      default: return 'neutral';
    }
  };

  const formatType = (type = '') => type === 'CHECKIN' ? 'Check-in' : type
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());

  const formatTime = (dateString) => formatRelativeCompact(dateString, lang);

  const unreadCount = notifications.filter((item) => !item.read).length;
  const visible = filter === 'unread' ? notifications.filter((item) => !item.read) : notifications;
  const offset = mobile ? 'translateY(100%)' : 'translateX(100%)';
  const panelMotion = {
    initial: { opacity: shouldReduceMotion ? 0 : 1, transform: shouldReduceMotion ? 'none' : offset },
    animate: { opacity: 1, transform: 'none' },
    exit: { opacity: shouldReduceMotion ? 0 : 1, transform: shouldReduceMotion ? 'none' : offset },
    transition: { duration: shouldReduceMotion ? .1 : .24, ease: [0.32, 0.72, 0, 1] }
  };
  return createPortal(<>
    <IncomingMessageBanner
      notification={isOpen ? null : incomingAlert}
      onOpen={(item) => openNotification(item)}
      onDismiss={() => setIncomingAlert(null)}
    />
    <AnimatePresence initial={false}>
    {isOpen && <>
      <motion.div className="panel-backdrop" aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: .14 }} onClick={onClose} />
      <motion.aside ref={dialogRef} className="notifications-panel" role="dialog" aria-modal="true" aria-labelledby="activity-title" {...panelMotion}>
        <div className="panel-handle" aria-hidden="true" />
        <header className="panel-header">
          <div className="panel-heading"><h2 id="activity-title">{t('Activity')}</h2><p>{section === 'world' ? t('Flares, milestones, and Arena results.') : unreadCount ? t(unreadCount === 1 ? '{count} unread update' : '{count} unread updates', { count: unreadCount }) : t('You’re all caught up')}</p></div>
          <button className="close-panel" onClick={onClose} aria-label={t('Close activity')}><X size={20} /></button>
        </header>
        {section === 'you' && (browserPermission === 'default' || (browserPermission === 'granted' && pushSupported && !pushSubscribed)) && (
          <button type="button" className="activity-browser-optin" onClick={() => void enableBrowserAlertsFromPanel()}>
            <Bell size={14} strokeWidth={1.9} aria-hidden="true" />
            <span>{t('Enable lock-screen & browser alerts for new messages')}</span>
          </button>
        )}
        <ViewTabs id="activity-view" label={t('Activity')} className="activity-view-tabs" value={section} onChange={setSection} items={[{ value: 'you', label: t('For you'), count: unreadCount }, { value: 'world', label: t('Around Hakoware'), count: worldUnreadCount }]} />
        {section === 'you' && <div className="activity-filters" role="group" aria-label={t('Activity')}>
          {[['all', t('All')], ['unread', `${t('Unread')}${unreadCount ? ` · ${unreadCount}` : ''}`], ['voice', t('Voice')]].map(([id, label]) => <button key={id} aria-pressed={filter === id} onClick={() => { setFilter(id); setExpanded(null); }}>{label}</button>)}
        </div>}
        <div className="panel-content" role="tabpanel" id={`activity-view-panel-${section}`} aria-labelledby={`activity-view-tab-${section}`}>
          {section === 'world' ? <WorldActivity onNavigate={onNavigate} onClose={onClose} onUnreadCountChange={onWorldUnreadCountChange} /> : <>
          {loadError && <div className="activity-sync-error" role="status"><span>{t('Couldn’t sync activity.')}</span><button disabled={loading} onClick={() => void loadNotifications({ force: true })}>{t('Retry')}</button></div>}
          {filter === 'voice' ? <section className="voice-section"><VoiceNotesInbox /></section> : <>
            {pendingInvitations?.length > 0 && <section className="invitations-section" aria-labelledby="pending-contracts-title">
              <h3 className="panel-section-title" id="pending-contracts-title"><UserPlus size={16} /> {t('Contract invites')}</h3>
              {pendingInvitations.map((invitation) => <div className="invitation-card" key={invitation._id}>
                <p><strong>{invitation.user1?.displayName || t('Someone')}</strong> {t('wants to start a contract.')}</p>
                <div className="invitation-actions"><Button variant="aura" size="sm" disabled={busy} onClick={() => handleRespond(invitation._id, 'ACCEPT')}>{t('Accept')}</Button><Button variant="secondary" size="sm" disabled={busy} onClick={() => handleRespond(invitation._id, 'DECLINE')}>{t('Decline')}</Button></div>
              </div>)}
            </section>}
            {loading && !notifications.length ? <div className="panel-empty" role="status"><div className="loading-spinner" /><p>{t('Syncing activity…')}</p></div> : !visible.length ? <div className="panel-empty"><Bell size={32} strokeWidth={1.5} /><p>{loadError ? t('Your updates will appear here.') : filter === 'unread' ? t('All caught up.') : t('No updates yet.')}</p><span>{filter === 'unread' ? t('You can revisit everything in All.') : t('Check-ins, replies and invites land here.')}</span></div> : ['Today', 'Yesterday', 'Earlier'].map((group) => {
              const items = visible.filter((item) => dayGroup(item.createdAt) === group);
              if (!items.length) return null;
              return <section className="activity-group" key={group} aria-label={t(group)}><h3 className="activity-group-title">{t(group)}</h3><div className="notification-list">
                {items.map((notification) => {
                  const id = notificationId(notification); const destination = destinationFor(notification.type);
                  const destinationLabel = t({ contracts: 'Contracts', arena: 'Arena', sparks: 'Sparks', voice: 'Voice inbox', you: 'Your editions' }[destination]);
                  return <article className={`notification-item ${notification.read ? 'read' : 'unread'}`} key={id}>
                    <button className="notification-open" disabled={busy} onClick={() => openNotification(notification)} aria-label={`${formatType(notification.type)}: ${notification.message}`}>
                      <span className={`item-icon ${getTone(notification.type)}`} aria-hidden="true">{getIcon(notification.type)}</span>
                      <span className="item-body"><span className="item-header"><span className="item-type">{formatType(notification.type)}</span>{!notification.read && <span className="unread-dot" aria-label={t('Unread')} />}</span><span className="item-msg">{notification.message}</span><span className="item-meta"><time dateTime={notification.createdAt}>{formatTime(notification.createdAt)}</time><span>·</span><span>{destinationLabel}</span></span></span>
                    </button>
                    <button className="activity-more" disabled={busy} aria-label={t('More')} aria-expanded={expanded === id} aria-controls={`activity-options-${id}`} onClick={() => setExpanded(expanded === id ? null : id)}><MoreHorizontal size={20} /></button>
                    {expanded === id && <div className="activity-options" id={`activity-options-${id}`}>
                      {!notification.read && <button disabled={busy} onClick={() => void handleMarkAsRead(id)}><Check size={16} /> {t('Mark read')}</button>}
                      <button className="activity-delete" disabled={busy} onClick={() => void handleDelete(id)}><Trash2 size={16} /> {t('Delete')}</button>
                    </div>}
                  </article>;
                })}
              </div></section>;
            })}
          </>}
          </>}
        </div>
        <footer className="panel-footer">{section === 'you' ? <button className="mark-all-btn" disabled={busy || !unreadCount} onClick={() => void handleMarkAllRead()}><CheckCheck size={18} />{busy ? t('Updating…') : t('Mark all read')}</button> : <span className="world-footer-note">{t('Public game moments · Last 7 days')}</span>}<button className="activity-done" onClick={onClose}>{t('Done')}</button></footer>
      </motion.aside>
    </>}
  </AnimatePresence></>, document.body);
};
