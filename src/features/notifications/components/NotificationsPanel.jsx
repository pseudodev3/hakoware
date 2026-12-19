import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Bell,
  BellRing,
  Check,
  CheckCheck,
  ChevronRight,
  Clock,
  Gift,
  Heart,
  MessageCircle,
  Mic,
  Moon,
  MoreHorizontal,
  Sparkles,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  X
} from 'lucide-react';
import {
  deleteNotification,
  getUserNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
  NOTIFICATION_TYPES,
  peekUserNotifications
} from '../../../services/notificationService';
import { respondToInvitation } from '../../../services/friendshipService';
import { VoiceNotesInbox } from '../../debt/components/VoiceNotesInbox';
import { UserAvatar } from '../../../shared/components/UserAvatar';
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

const isPauseNotification = (item) => (
  String(item?.title || '').toLowerCase().includes('recharging')
  || String(item?.message || '').toLowerCase().startsWith('48h pause:')
);

export const NotificationsPanel = ({
  isOpen,
  onClose,
  onUnreadCountChange,
  onMessageUnreadCountChange,
  activeChat = null,
  viewerId,
  pendingInvitations,
  onRefresh,
  onNavigate,
  showToast
}) => {
  const { lang, t } = useLanguage();
  const [notifications, setNotifications] = useState(() => (
    peekUserNotifications().filter((item) => item.type !== 'CONTRACT_INVITE')
  ));
  const [incomingAlert, setIncomingAlert] = useState(null);
  const [browserPermission, setBrowserPermission] = useState(() => getBrowserNotificationPermission());
  const [pushSupported] = useState(() => isPushSupported());
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const pushSubscribedRef = useRef(false);
  pushSubscribedRef.current = pushSubscribed;
  const [enablingPush, setEnablingPush] = useState(false);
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
  const activeChatRef = useRef(activeChat);
  activeChatRef.current = activeChat;
  const openNotificationRef = useRef(null);
  const seenMessageStateRef = useRef({ owner: null, seeded: false, keys: new Set() });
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
    return Promise.all(list.map(async (item) => {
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
    void loadNotifications({ force: true });
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event) => keyHandlerRef.current?.(event);
    document.addEventListener('keydown', onKeyDown);
    const frame = requestAnimationFrame(() => dialogRef.current?.querySelector('.activity-close-btn')?.focus());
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
      if (expanded) setExpanded(null);
      else onClose();
    }
    if (event.key !== 'Tab' || !dialogRef.current) return;
    const controls = [...dialogRef.current.querySelectorAll('button:not(:disabled), [href], [tabindex="0"]')];
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && (document.activeElement === first || !controls.includes(document.activeElement))) {
      event.preventDefault();
      last?.focus();
    }
    if (!event.shiftKey && (document.activeElement === last || !controls.includes(document.activeElement))) {
      event.preventDefault();
      first?.focus();
    }
  };
  keyHandlerRef.current = onDialogKeyDown;

  // Serialize mutations so failed writes can restore their snapshot without undoing another action.
  const mutate = async (operation, optimistic, failure) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    requestRef.current += 1;
    setLoading(false);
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
      busyRef.current = false;
      setBusy(false);
      void loadNotifications({ force: true });
    }
  };

  const handleMarkAsRead = (id) => mutate(
    () => markNotificationAsRead(id),
    (items) => items.map((item) => (notificationId(item) === id ? { ...item, read: true } : item)),
    t('Could not mark activity as read')
  );

  const handleMarkAllRead = () => mutate(
    markAllNotificationsAsRead,
    (items) => items.map((item) => ({ ...item, read: true })),
    t('Could not mark activity as read')
  );

  const handleDelete = (id) => {
    setExpanded(null);
    dialogRef.current?.querySelector('.activity-close-btn')?.focus();
    return mutate(
      () => deleteNotification(id),
      (items) => items.filter((item) => notificationId(item) !== id),
      t('Could not delete activity')
    );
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
    if (destination === 'voice') {
      setFilter('voice');
      setExpanded(null);
      return;
    }
    if (notification.cosmeticOrderId) {
      onNavigate?.('you', { cosmeticOrderId: notification.cosmeticOrderId });
      onClose();
      return;
    }
    if (notification.connectionId) {
      onNavigate?.('contracts', {
        section: 'connections',
        ...(notification.type === 'CONNECTION_MESSAGE' || notification.type === 'CONNECTION_ACCEPTED'
          ? { connectionId: notification.connectionId }
          : {})
      });
      onClose();
      return;
    }
    onNavigate?.(destination === 'you' ? 'you' : 'home');
    onClose();
  };
  openNotificationRef.current = openNotification;

  const enableBrowserAlertsFromPanel = async () => {
    if (enablingPush) return;
    setEnablingPush(true);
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
    } finally {
      setEnablingPush(false);
    }
  };

  const handleRespond = async (id, action) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    requestRef.current += 1;
    try {
      const result = await respondToInvitation(id, action);
      if (!result.success) throw new Error(result.error || t('Could not respond to contract'));
      showToast?.(action === 'ACCEPT' ? t('Contract accepted.') : t('Contract declined.'), 'SUCCESS');
      await onRefresh?.();
    } catch (error) {
      showToast?.(error.message, 'ERROR');
    } finally {
      busyRef.current = false;
      setBusy(false);
      void loadNotifications({ force: true });
    }
  };

  const getIcon = (item) => {
    if (isPauseNotification(item)) return <Moon size={16} strokeWidth={1.8} />;
    switch (item.type) {
      case 'COSMETIC_GIFT': return <Gift size={16} strokeWidth={1.8} />;
      case 'CONNECTION_INVITE': return <UserPlus size={16} strokeWidth={1.8} />;
      case 'CONNECTION_ACCEPTED':
      case NOTIFICATION_TYPES.CONTRACT_ACCEPTED: return <UserCheck size={16} strokeWidth={1.8} />;
      case 'CONTRACT_MESSAGE':
      case 'CONNECTION_MESSAGE': return <MessageCircle size={16} strokeWidth={1.8} />;
      case NOTIFICATION_TYPES.VOICE_NOTE: return <Mic size={16} strokeWidth={1.8} />;
      case NOTIFICATION_TYPES.CHECKIN:
      case NOTIFICATION_TYPES.CHECKIN_REACTION:
      case NOTIFICATION_TYPES.CHECKIN_REPLY: return <Heart size={16} strokeWidth={1.8} />;
      case NOTIFICATION_TYPES.LIMIT_CHANGED: return <Clock size={16} strokeWidth={1.8} />;
      case NOTIFICATION_TYPES.CONTRACT_DECLINED:
      case NOTIFICATION_TYPES.CONTRACT_ENDED: return <UserMinus size={16} strokeWidth={1.8} />;
      case 'OFFICIAL_NOTICE': return <Sparkles size={16} strokeWidth={1.8} />;
      default: return <Bell size={16} strokeWidth={1.8} />;
    }
  };

  const getTone = (item) => {
    if (isPauseNotification(item)) return 'gold';
    switch (item.type) {
      case NOTIFICATION_TYPES.CONTRACT_DECLINED:
      case NOTIFICATION_TYPES.CONTRACT_ENDED: return 'red';
      case NOTIFICATION_TYPES.VOICE_NOTE: return 'blue';
      case NOTIFICATION_TYPES.CONTRACT_ACCEPTED:
      case NOTIFICATION_TYPES.CHECKIN: return 'green';
      case NOTIFICATION_TYPES.CHECKIN_REACTION:
      case NOTIFICATION_TYPES.CHECKIN_REPLY:
      case NOTIFICATION_TYPES.LIMIT_CHANGED:
      case 'COSMETIC_GIFT':
      case 'OFFICIAL_NOTICE': return 'gold';
      default: return 'neutral';
    }
  };

  const getRowCopy = (item) => {
    if (item.type === 'CONTRACT_MESSAGE' || item.type === 'CONNECTION_MESSAGE') {
      if (isPauseNotification(item)) {
        return {
          heading: item.title || t('Recharging'),
          body: item.message || ''
        };
      }
      const parsed = parseMessageNotification(item, t('New message'));
      const hasActorPrefix = parsed.sender && parsed.sender !== t('New message') && parsed.preview;
      if (hasActorPrefix) {
        return { heading: parsed.sender, body: parsed.preview };
      }
      return {
        heading: item.title || t('Message'),
        body: item.message || ''
      };
    }
    const labelMap = {
      [NOTIFICATION_TYPES.CHECKIN]: t('Check-in'),
      [NOTIFICATION_TYPES.CHECKIN_REACTION]: t('Check-in reaction'),
      [NOTIFICATION_TYPES.CHECKIN_REPLY]: t('Check-in reply'),
      [NOTIFICATION_TYPES.VOICE_NOTE]: t('Voice note'),
      [NOTIFICATION_TYPES.CONTRACT_ACCEPTED]: t('Duo accepted'),
      [NOTIFICATION_TYPES.CONTRACT_DECLINED]: t('Invite declined'),
      [NOTIFICATION_TYPES.CONTRACT_ENDED]: t('Duo ended'),
      [NOTIFICATION_TYPES.LIMIT_CHANGED]: t('Pace updated'),
      CONNECTION_INVITE: t('Connection invite'),
      CONNECTION_ACCEPTED: t('Connected'),
      COSMETIC_GIFT: t('Gift received'),
      OFFICIAL_NOTICE: item.title || t('Hakoware')
    };
    return {
      heading: labelMap[item.type] || item.title || t('Update'),
      body: item.message || ''
    };
  };

  const unreadCount = notifications.filter((item) => !item.read).length;
  const pendingCount = pendingInvitations?.length || 0;
  const totalAttention = unreadCount + pendingCount;
  const visible = filter === 'unread' ? notifications.filter((item) => !item.read) : notifications;
  const showPushOptIn = browserPermission === 'default'
    || (browserPermission === 'granted' && pushSupported && !pushSubscribed);

  const offset = mobile ? 'translateY(100%)' : 'translateX(100%)';
  const panelMotion = {
    initial: { opacity: shouldReduceMotion ? 0 : 1, transform: shouldReduceMotion ? 'none' : offset },
    animate: { opacity: 1, transform: 'none' },
    exit: { opacity: shouldReduceMotion ? 0 : 1, transform: shouldReduceMotion ? 'none' : offset },
    transition: { duration: shouldReduceMotion ? 0.1 : 0.24, ease: [0.16, 1, 0.3, 1] }
  };

  return createPortal(<>
    <IncomingMessageBanner
      notification={isOpen ? null : incomingAlert}
      onOpen={(item) => openNotification(item)}
      onDismiss={() => setIncomingAlert(null)}
    />
    <AnimatePresence initial={false}>
      {isOpen && <>
        <motion.div
          className="activity-backdrop"
          aria-hidden="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onClick={onClose}
        />
        <motion.aside
          ref={dialogRef}
          className="activity-drawer"
          role="dialog"
          aria-modal="true"
          aria-labelledby="activity-title"
          {...panelMotion}
        >
          <div className="activity-sheet-handle" aria-hidden="true" />
          <header className="activity-header">
            <div className="activity-header-copy">
              <h2 id="activity-title">{t('Activity')}</h2>
              <p>
                {totalAttention > 0
                  ? t(totalAttention === 1 ? '{count} unread update' : '{count} unread updates', { count: totalAttention })
                  : t('You’re all caught up')}
              </p>
            </div>
            <button
              type="button"
              className="activity-close-btn"
              onClick={onClose}
              aria-label={t('Close activity')}
            >
              <X size={19} strokeWidth={1.9} />
            </button>
          </header>

          {showPushOptIn && (
            <button
              type="button"
              className="activity-push-strip"
              disabled={enablingPush}
              onClick={() => void enableBrowserAlertsFromPanel()}
            >
              <BellRing size={15} strokeWidth={1.85} aria-hidden="true" />
              <span>{enablingPush ? t('Setting up alerts…') : t('Turn on lock-screen alerts')}</span>
              <ChevronRight size={15} strokeWidth={1.8} aria-hidden="true" />
            </button>
          )}

          <div className="activity-toolbar">
            <div className="activity-filter-tabs" role="tablist" aria-label={t('Activity')}>
              {[
                ['all', t('All'), null],
                ['unread', t('Unread'), unreadCount || null],
                ['voice', t('Voice'), null]
              ].map(([id, label, badge]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={filter === id}
                  className={`activity-filter-tab ${filter === id ? 'is-active' : ''}`}
                  onClick={() => { setFilter(id); setExpanded(null); }}
                >
                  <span>{label}</span>
                  {badge ? <b className="activity-filter-count">{badge > 99 ? '99+' : badge}</b> : null}
                </button>
              ))}
            </div>
            {filter !== 'voice' && unreadCount > 0 && (
              <button
                type="button"
                className="activity-mark-all"
                disabled={busy}
                onClick={() => void handleMarkAllRead()}
              >
                <CheckCheck size={15} strokeWidth={1.9} aria-hidden="true" />
                <span>{busy ? t('Updating…') : t('Mark all read')}</span>
              </button>
            )}
          </div>

          <div className="activity-body">
            {loadError && (
              <div className="activity-sync-notice" role="status">
                <span>{t('Couldn’t sync activity.')}</span>
                <button type="button" disabled={loading} onClick={() => void loadNotifications({ force: true })}>
                  {t('Retry')}
                </button>
              </div>
            )}

            {filter === 'voice' ? (
              <section className="activity-voice-wrap"><VoiceNotesInbox /></section>
            ) : (
              <>
                {pendingCount > 0 && (
                  <section className="activity-invites" aria-labelledby="pending-contracts-title">
                    <h3 className="activity-group-label" id="pending-contracts-title">
                      {t('Table invites')}
                    </h3>
                    <div className="activity-invite-list">
                      {pendingInvitations.map((invitation) => {
                        const inviter = invitation.user1;
                        const inviterName = inviter?.displayName || t('Someone');
                        return (
                          <article className="activity-invite-row" key={invitation._id}>
                            <div className="activity-invite-top">
                              <UserAvatar person={inviter} size="sm" decorative />
                              <div className="activity-invite-copy">
                                <strong>{inviterName}</strong>
                                <span>{t('wants to sit at your table.')}</span>
                              </div>
                            </div>
                            <div className="activity-invite-actions">
                              <button
                                type="button"
                                className="activity-invite-btn is-primary"
                                disabled={busy}
                                onClick={() => void handleRespond(invitation._id, 'ACCEPT')}
                              >
                                {t('Accept')}
                              </button>
                              <button
                                type="button"
                                className="activity-invite-btn"
                                disabled={busy}
                                onClick={() => void handleRespond(invitation._id, 'DECLINE')}
                              >
                                {t('Decline')}
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                )}

                {loading && !notifications.length ? (
                  <div className="activity-skeleton-list" role="status" aria-label={t('Syncing activity…')}>
                    {[0, 1, 2].map((idx) => (
                      <div className="activity-skeleton-row" key={idx}>
                        <span className="activity-skeleton-icon" />
                        <span className="activity-skeleton-lines">
                          <i className="is-short" />
                          <i className="is-long" />
                        </span>
                      </div>
                    ))}
                  </div>
                ) : !visible.length ? (
                  <div className="activity-empty">
                    <Bell size={24} strokeWidth={1.5} aria-hidden="true" />
                    <strong>
                      {loadError
                        ? t('Your updates will appear here.')
                        : filter === 'unread'
                          ? t('All caught up.')
                          : t('No updates yet.')}
                    </strong>
                    <span>
                      {filter === 'unread'
                        ? t('Everything from your table has been read.')
                        : t('Messages, check-ins, and table invites land here.')}
                    </span>
                  </div>
                ) : (
                  ['Today', 'Yesterday', 'Earlier'].map((group) => {
                    const items = visible.filter((item) => dayGroup(item.createdAt) === group);
                    if (!items.length) return null;
                    return (
                      <section className="activity-group" key={group} aria-label={t(group)}>
                        <h3 className="activity-group-label">{t(group)}</h3>
                        <div className="activity-list">
                          {items.map((notification) => {
                            const id = notificationId(notification);
                            const { heading, body } = getRowCopy(notification);
                            const isExpanded = expanded === id;
                            return (
                              <article
                                className={`activity-row ${notification.read ? 'is-read' : 'is-unread'}`}
                                key={id}
                              >
                                <button
                                  type="button"
                                  className="activity-row-main"
                                  disabled={busy}
                                  onClick={() => openNotification(notification)}
                                  aria-label={`${heading}: ${body}`}
                                >
                                  <span className={`activity-row-icon tone-${getTone(notification)}`} aria-hidden="true">
                                    {!notification.read && <i className="activity-unread-dot" />}
                                    {getIcon(notification)}
                                  </span>
                                  <span className="activity-row-content">
                                    <span className="activity-row-top">
                                      <strong className="activity-row-title">{heading}</strong>
                                      <time className="activity-row-time" dateTime={notification.createdAt}>
                                        {formatRelativeCompact(notification.createdAt, lang)}
                                      </time>
                                    </span>
                                    {body && <span className="activity-row-preview">{body}</span>}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  className={`activity-row-more ${isExpanded ? 'is-open' : ''}`}
                                  disabled={busy}
                                  aria-label={t('More')}
                                  aria-expanded={isExpanded}
                                  aria-controls={`activity-options-${id}`}
                                  onClick={() => setExpanded(isExpanded ? null : id)}
                                >
                                  <MoreHorizontal size={17} />
                                </button>
                                {isExpanded && (
                                  <div className="activity-row-actions" id={`activity-options-${id}`}>
                                    {!notification.read && (
                                      <button type="button" disabled={busy} onClick={() => void handleMarkAsRead(id)}>
                                        <Check size={14} aria-hidden="true" />
                                        <span>{t('Mark read')}</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      className="is-danger"
                                      disabled={busy}
                                      onClick={() => void handleDelete(id)}
                                    >
                                      <Trash2 size={14} aria-hidden="true" />
                                      <span>{t('Delete')}</span>
                                    </button>
                                  </div>
                                )}
                              </article>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })
                )}
              </>
            )}
          </div>
        </motion.aside>
      </>}
    </AnimatePresence>
  </>, document.body);
};
