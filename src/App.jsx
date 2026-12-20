import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useAuth } from './contexts/AuthContext';
import {
  claimPersonalInvite,
  getContractMeta,
  getSocialPresence,
  getUserFriendships,
  reactToLatestCheckin,
  replyToLatestCheckin,
  respondToContractMoment,
  sendContractMessage
} from './services/friendshipService';
import { encryptForPeer } from './services/e2eeService';
import { getOpenSeatState } from './services/openSeatService';
import { subscribeRealtime } from './lib/realtimeClient';
import { getUserAura } from './services/auraService';
import { Layout } from './shared/components/Layout';
import { ClaimUsername, Login, Signup } from './features/auth/Auth';
import { duoShareFeedback, shareDuo } from './services/duoSharingService';
import { LandingPage } from './features/landing/LandingPage';
import { HomeView } from './features/home/HomeView';
import { DeferredView } from './shared/components/DeferredView';
import { returnToFounderSession } from './services/testLabService';
import { prefetchCheckinState, prefetchWarmTabs, registerTabPreloaders } from './services/prefetchService';
import Toast from './components/Toast';
import { applyCircleSeen, markCircleSeen, readCircleSeen } from './lib/circleActivity';
import { PageMetadata } from './shared/components/PageMetadata';
import { useLanguage } from './i18n/LanguageContext';

const PENDING_INVITE_KEY = 'hakoware:pending-invite';
const PENDING_INVITE_REPLY_KEY = 'hakoware:pending-invite-reply';
const INVITE_TOKEN_RE = /^[A-Za-z0-9_-]{16,40}$/;
const getUrlInvite = () => {
  const params = new URLSearchParams(window.location.search);
  const invite = String(params.get('invite') || '').trim();
  return invite && INVITE_TOKEN_RE.test(invite) ? invite : '';
};
const isJoinLink = () => {
  const params = new URLSearchParams(window.location.search);
  return params.get('join') === '1' || Boolean(getUrlInvite());
};
const loadFriendSpace = () => import('./features/friendship/components/FriendSpace').then(module => ({ default: module.FriendSpace }));
const loadYouView = () => import('./features/profile/YouView').then(module => ({ default: module.YouView }));
const loadSettingsView = () => import('./features/profile/SettingsView').then(module => ({ default: module.SettingsView }));
const loadCircleSpace = () => import('./features/people/CircleSpace').then(module => ({ default: module.CircleSpace }));
const loadContractRecapModal = () => import('./features/friendship/components/ContractRecapModal').then(module => ({ default: module.ContractRecapModal }));
const loadAddFriendModal = () => import('./features/friendship/components/AddFriendModal').then(module => ({ default: module.AddFriendModal }));
const loadFriendshipSettingsModal = () => import('./features/friendship/components/FriendshipSettingsModal').then(module => ({ default: module.FriendshipSettingsModal }));
const loadCheckinModal = () => import('./features/debt/components/CheckinModal').then(module => ({ default: module.CheckinModal }));
const loadVoiceCheckinModal = () => import('./features/debt/components/VoiceCheckinModal').then(module => ({ default: module.VoiceCheckinModal }));
registerTabPreloaders([loadFriendSpace, loadYouView, loadSettingsView, loadCircleSpace]);
const FriendSpace = lazy(loadFriendSpace);
const YouView = lazy(loadYouView);
const SettingsView = lazy(loadSettingsView);
const CircleSpace = lazy(loadCircleSpace);
const ContractRecapModal = lazy(loadContractRecapModal);
const AddFriendModal = lazy(loadAddFriendModal);
const FriendshipSettingsModal = lazy(loadFriendshipSettingsModal);
const CheckinModal = lazy(loadCheckinModal);
const VoiceCheckinModal = lazy(loadVoiceCheckinModal);
const InviteEntryView = lazy(() => import('./features/auth/InviteEntryView').then(module => ({ default: module.InviteEntryView })));
const ResetPassword = lazy(() => import('./features/auth/ResetPassword').then(module => ({ default: module.ResetPassword })));
const GameMoment = lazy(() => import('./features/friendship/components/GameMoment').then(module => ({ default: module.GameMoment })));
const GameSoundManager = lazy(() => import('./shared/components/GameSoundManager').then(module => ({ default: module.GameSoundManager })));
const LegalPage = lazy(() => import('./features/legal/LegalPage').then(module => ({ default: module.LegalPage })));
const GuidePage = lazy(() => import('./features/seo/GuidePage').then(module => ({ default: module.GuidePage })));
const FounderLabPage = lazy(() => import('./features/testlab/FounderLabPage').then(module => ({ default: module.FounderLabPage })));

function FounderRoute({ showToast }) {
  const { isAuthenticated, user } = useAuth();
  if (!isAuthenticated) return <Navigate to="/" replace />;
  if (user?.isTestAccount) return <Navigate to="/" replace />;
  if (user && !user.username) return <ClaimUsername />;
  return <DeferredView><FounderLabPage showToast={showToast} /></DeferredView>;
}

const TestSessionBar = ({ user }) => {
  if (!user?.isTestAccount || !localStorage.getItem('hakoware_founder_token')) return null;
  return (
    <div className="test-session-bar">
      <span><strong>TEST SESSION</strong> · {user.displayName}</span>
      <button type="button" onClick={returnToFounderSession}>Return to Founder</button>
    </div>
  );
};

function MainApp({ showToast }) {
  const { user, isAuthenticated, bootstrapData, restoreError, retryingRestore, retryRestore, logout, refreshBootstrap, refreshUser } = useAuth();
  const { t } = useLanguage();
  const shouldReduceMotion = useReducedMotion();
  const joining = isJoinLink();
  const [hasEntered, setHasEntered] = useState(joining);
  const [pendingInviteToken, setPendingInviteToken] = useState(() => {
    const fromUrl = getUrlInvite();
    if (fromUrl) {
      try { sessionStorage.setItem(PENDING_INVITE_KEY, fromUrl); } catch { /* Optional storage. */ }
      return fromUrl;
    }
    try {
      const saved = sessionStorage.getItem(PENDING_INVITE_KEY) || '';
      if (saved && INVITE_TOKEN_RE.test(saved)) return saved;
      if (saved) sessionStorage.removeItem(PENDING_INVITE_KEY);
      return '';
    } catch { return ''; }
  });
  const [pendingInviteReply, setPendingInviteReply] = useState(() => {
    try { return sessionStorage.getItem(PENDING_INVITE_REPLY_KEY) || ''; } catch { return ''; }
  });
  const [invitePreviewOpen, setInvitePreviewOpen] = useState(() => Boolean(getUrlInvite()));
  const claimingInviteRef = useRef(false);
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const requestedTab = params.get('view') || 'home';
  const activeTab = ['home', 'contracts', 'you', 'settings'].includes(requestedTab) ? requestedTab : 'home';
  const friendKey = location.pathname.startsWith('/circle/') ? location.pathname.split('/')[2] : null;
  const returnFocusRef = useRef(null);
  const [friendships, setFriendships] = useState(bootstrapData?.contracts?.active || []);
  const [pendingReceived, setPendingReceived] = useState(bootstrapData?.contracts?.pendingReceived || []);
  const [pendingSent, setPendingSent] = useState(bootstrapData?.contracts?.pendingSent || []);
  const [pendingExternal, setPendingExternal] = useState(bootstrapData?.contracts?.pendingExternal || []);
  const [contractMeta, setContractMeta] = useState(bootstrapData?.meta || { templates: [], worldEvent: null });
  const [openSeat, setOpenSeat] = useState(bootstrapData?.openSeat || { self: null, seats: [] });
  const [showSignup, setShowSignup] = useState(joining);
  const [preferredMode, setPreferredMode] = useState('DONT_GHOST');
  const [modalType, setModalType] = useState(null);
  const [selectedFriendship, setSelectedFriendship] = useState(null);
  const [contractPrefill, setContractPrefill] = useState(null);
  const [socialPresence, setSocialPresence] = useState({ pulse: [], contracts: {} });
  const [socialStatus, setSocialStatus] = useState('loading');
  const circleSeenRef = useRef({ userId: null, items: {} });
  useEffect(() => {
    setSocialPresence({ pulse: [], contracts: {} });
    setSocialStatus('loading');
    const userId = String(user?.uid || user?.id || user?._id || '');
    circleSeenRef.current = { userId, items: readCircleSeen(localStorage, userId) };
  }, [user?.uid, user?.id, user?._id]);

  const applyBootstrap = (payload) => {
    if (!payload) return;
    const contracts = payload.contracts || {};
    const activeContracts = contracts.active || [];
    setFriendships(activeContracts);
    prefetchCheckinState(activeContracts);
    setPendingReceived(contracts.pendingReceived || []);
    setPendingSent(contracts.pendingSent || []);
    setPendingExternal(contracts.pendingExternal || []);
    if (payload.meta) setContractMeta(payload.meta);
    if (payload.openSeat) setOpenSeat(payload.openSeat);
  };

  const loadOpenSeat = async () => {
    if (!isAuthenticated || !user) return;
    try {
      const next = await getOpenSeatState();
      if (next) setOpenSeat(next);
    } catch {
      /* Keep current open seat snapshot on transient error. */
    }
  };


  const circleSeen = () => {
    const userId = String(user?.uid || user?.id || user?._id || '');
    if (circleSeenRef.current.userId !== userId) {
      circleSeenRef.current = {
        userId,
        items: readCircleSeen(localStorage, userId)
      };
    }
    return circleSeenRef.current;
  };

  const loadSocial = async () => {
    if (!isAuthenticated || !user) return;
    const viewerId = String(user.uid || user.id || user._id);
    try {
      circleSeen();
      const data = await getSocialPresence(new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString());
      if (circleSeenRef.current.userId !== viewerId) return;
      setSocialPresence(applyCircleSeen(data || { pulse: [], contracts: {} }, circleSeen().items));
      setSocialStatus('ready');
    } catch (error) {
      if (circleSeenRef.current.userId !== viewerId) return;
      console.error('Could not load social presence:', error);
      setSocialStatus('error');
    }
  };

  const markActivitySeen = (items) => {
    if (!user) return;
    const state = circleSeen();
    state.items = markCircleSeen(localStorage, state.userId, state.items, items);
    setSocialPresence((current) => applyCircleSeen(current, state.items));
  };

  const loadData = async () => {
    if (!isAuthenticated || !user) return;

    try {
      const oldBalance = Number(user.auraBalance) || 0;
      const refreshed = await refreshBootstrap();

      if (refreshed.success) {
        applyBootstrap(refreshed.data);
        void loadSocial();
        const nextBalance = Number(refreshed.user?.auraBalance ?? oldBalance) || 0;
        if (nextBalance > oldBalance) {
          showToast(`+${nextBalance - oldBalance} Aura`, 'SUCCESS');
        }
        return refreshed.data?.contracts || null;
      }

      console.warn('Bootstrap sync failed, using legacy data endpoints:', refreshed.error);
      const [contracts, meta] = await Promise.all([
        getUserFriendships(),
        getContractMeta()
      ]);

      const activeContracts = contracts.active || [];
      setFriendships(activeContracts);
      prefetchCheckinState(activeContracts);
      setPendingReceived(contracts.pendingReceived || []);
      setPendingSent(contracts.pendingSent || []);
      setPendingExternal(contracts.pendingExternal || []);
      setContractMeta(meta || { templates: [], worldEvent: null });
      void loadSocial();

      await getUserAura({ force: true }).catch((auraError) => {
        console.error('Fallback Aura sync failed:', auraError);
      });

      const userResult = await refreshUser();
      const nextBalance = Number(userResult.user?.auraBalance ?? oldBalance) || 0;
      if (nextBalance > oldBalance) {
        showToast(`+${nextBalance - oldBalance} Aura`, 'SUCCESS');
      }
      prefetchWarmTabs();
      return contracts;
    } catch (error) {
      console.error('Failed to sync Hakoware:', error);
      showToast(error.message || 'Could not sync Hakoware', 'ERROR');
      return null;
    }
  };

  useEffect(() => {
    if (!isAuthenticated) return undefined;

    if (bootstrapData) {
      applyBootstrap(bootstrapData);
      void loadSocial();
      return prefetchWarmTabs();
    }

    void loadData();
    return undefined;
  }, [isAuthenticated, bootstrapData?.generatedAt]);

  const loadDataRef = useRef(null);
  loadDataRef.current = loadData;
  const loadSocialRef = useRef(null);
  loadSocialRef.current = loadSocial;
  const loadOpenSeatRef = useRef(null);
  loadOpenSeatRef.current = loadOpenSeat;
  const tRef = useRef(t);
  tRef.current = t;
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  useEffect(() => {
    if (!isAuthenticated || !user) return undefined;

    let lastFullSync = Date.now();
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastFullSync >= 10000) {
        lastFullSync = now;
        void loadDataRef.current?.();
      } else {
        void loadSocialRef.current?.();
      }
    };
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        lastFullSync = Date.now();
        void loadDataRef.current?.();
      }
    }, 45000);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
    };
  }, [isAuthenticated, user?.uid, user?.id, user?._id]);

  const openFriend = (friendship, options = {}) => {
    const key = friendship.contractKey || friendship._id || friendship.id;
    const query = new URLSearchParams({ view: activeTab });
    if (activeTab === 'sparks' && params.get('spark')) query.set('spark', params.get('spark'));
    if (activeTab === 'sparks' && params.get('reply')) query.set('reply', params.get('reply'));
    if (activeTab === 'arena') {
      query.set('section', params.get('section') || 'duels');
      if (params.get('duel')) query.set('duel', params.get('duel'));
    }
    if (options.focusEventId) query.set('event', options.focusEventId);
    if (options.contract) query.set('contract', '1');
    returnFocusRef.current = activeTab === 'sparks' ? 'sparks-heading' : `friend-open-${friendship._id || friendship.id}`;
    navigate(`/circle/${encodeURIComponent(key)}?${query}`);
  };
  const openAcceptedFriend = (invitation, contracts) => {
    const id = String(invitation?._id || invitation?.id || '');
    const accepted = (contracts?.active || []).find((item) => String(item._id || item.id) === id
      || (invitation?.contractKey && item.contractKey === invitation.contractKey));
    if (accepted) openFriend(accepted);
    else navigateTo('contracts');
  };
  const navigateTo = (tab, options = {}) => {
    if (tab === 'afterHours' || tab === 'sparks' || tab === 'arena') tab = 'home';
    if (tab === 'friend') {
      const match = friendships.find((item) => item.contractKey === options.contractKey);
      if (match) { openFriend(match, options); return; }
      tab = 'contracts';
    }
    const query = new URLSearchParams({ view: tab });
    if (tab === 'you' && options.cosmeticOrderId) query.set('cosmetic_order', options.cosmeticOrderId);
    if (tab === 'contracts') { query.set('section', options.section || 'duos'); if (options.connectionId) query.set('connection', options.connectionId); }
    navigate(tab === 'home' ? '/' : `/?${query}`, { replace: Boolean(options.replace) });
  };

  const openedFriend = friendKey ? friendships.find((item) => String(item.contractKey || item._id || item.id) === friendKey) : null;
  useEffect(() => {
    if (friendKey || !returnFocusRef.current) return undefined;
    const frame = requestAnimationFrame(() => document.getElementById(returnFocusRef.current)?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [friendKey, activeTab]);

  const handleAction = async (type, friendship, payload = null) => {
    if (type === 'DUEL') {
      navigateTo('arena', { section: 'duels', duelId: friendship._id || friendship.id });
      return { success: true };
    }
    if (type === 'ARENA') {
      navigateTo('arena', { section: 'bounties' });
      return { success: true };
    }

    const friendshipId = friendship?._id || friendship?.id;
    if (type === 'REACT') {
      const result = await reactToLatestCheckin(friendshipId, payload);
      showToast(result.success ? `Reacted ${payload}` : result.error || 'Could not react', result.success ? 'SUCCESS' : 'ERROR');
      if (result.success) await loadSocial();
      return result;
    }

    if (type === 'SHARE_DUO') {
      try {
        const result = await shareDuo(friendship, user);
        const feedback = duoShareFeedback(result);
        if (feedback) showToast(feedback.message, feedback.type);
        return result;
      } catch (error) {
        showToast(error.message || 'Could not share your Duo', 'ERROR');
        return { success: false };
      }
    }

    if (type === 'REPLY') {
      const result = await replyToLatestCheckin(friendshipId, payload);
      showToast(result.success ? 'Reply sent.' : result.error || 'Could not reply', result.success ? 'SUCCESS' : 'ERROR');
      if (result.success) await loadSocial();
      return result;
    }

    if (type === 'MOMENT_RESPONSE') {
      const result = await respondToContractMoment(friendshipId, payload?.momentId, payload?.value);
      const resolvedLabel = result.moment?.type === 'SPLIT_DECISION'
        ? 'Split Decision revealed.'
        : result.moment?.type === 'DOUBLE_DARE'
          ? 'Double Dare resolved.'
          : 'Hot Seat revealed.';
      const waitingLabel = result.moment?.type === 'DOUBLE_DARE'
        ? result.moment?.phase === 'WAITING'
          ? 'Dare sent. Waiting on them.'
          : 'Choice locked.'
        : 'Answer locked. Waiting on them.';
      const message = result.success
        ? result.moment?.status === 'RESOLVED'
          ? resolvedLabel
          : waitingLabel
        : result.error || 'Could not answer';
      showToast(message, result.success ? 'SUCCESS' : 'ERROR');
      if (result.success) await loadSocial();
      return result;
    }

    setSelectedFriendship(friendship);
    if (['CHECKIN', 'VOICE_CHECKIN', 'SETTINGS', 'STYLE_DUO', 'RECAP'].includes(type)) setModalType(type);
    return { success: true };
  };

  const openNewContract = (person = null, source = 'DIRECT') => {
    setContractPrefill({ person, source, templateId: preferredMode });
    setModalType('ADD_FRIEND');
  };

  const closeModal = () => {
    setModalType(null);
    setSelectedFriendship(null);
    setContractPrefill(null);
  };

  const handleEnter = (intent = 'signup', templateId = 'DONT_GHOST') => {
    setPreferredMode(templateId);
    setShowSignup(intent !== 'login');
    setHasEntered(true);
    window.scrollTo({ top: 0 });
  };
  const handleBackToLanding = () => {
    setShowSignup(false);
    setHasEntered(false);
  };

  useEffect(() => {
    const fromUrl = new URLSearchParams(location.search).get('invite');
    const clean = String(fromUrl || '').trim();
    if (clean && INVITE_TOKEN_RE.test(clean)) {
      try { sessionStorage.setItem(PENDING_INVITE_KEY, clean); } catch { /* Optional storage. */ }
      setPendingInviteToken(clean);
      setInvitePreviewOpen(true);
      setHasEntered(true);
      setShowSignup(true);
    }
  }, [location.search]);

  useEffect(() => {
    if (!isAuthenticated || !user?.username || !pendingInviteToken || claimingInviteRef.current) return;
    claimingInviteRef.current = true;
    const targetToken = pendingInviteToken;
    const queuedReply = pendingInviteReply.trim();
    const viewerId = String(user.uid || user.id || user._id || '');
    void (async () => {
      try {
        const res = await claimPersonalInvite(targetToken);
        try {
          sessionStorage.removeItem(PENDING_INVITE_KEY);
          sessionStorage.removeItem(PENDING_INVITE_REPLY_KEY);
        } catch { /* Optional storage. */ }
        setPendingInviteToken('');
        setPendingInviteReply('');
        setInvitePreviewOpen(false);
        if (queuedReply && res?.friendshipId) {
          try {
            let encryptedPayload = null;
            if (res.inviterId && viewerId) {
              const enc = await encryptForPeer({
                userId: viewerId,
                peerId: String(res.inviterId),
                scopeId: String(res.friendshipId),
                plaintext: queuedReply
              }).catch(() => null);
              if (enc?.encrypted && enc?.e2ee) encryptedPayload = enc.e2ee;
            }
            await sendContractMessage(res.friendshipId, {
              clientId: crypto.randomUUID(),
              ...(encryptedPayload ? { e2ee: encryptedPayload } : { text: queuedReply })
            });
          } catch {
            /* Keep onboarding smooth even if the optional first reply could not auto-send. */
          }
        }
        const contracts = await loadData();
        const match = (contracts?.active || []).find((item) => item.contractKey === res.contractKey || String(item._id || item.id) === String(res.friendshipId));
        if (res?.inviterName) {
          showToast(
            res.alreadyConnected
              ? t('Opened your Duo with {name}.', { name: res.inviterName })
              : t('Pulled up a chair with {name}.', { name: res.inviterName }),
            'SUCCESS'
          );
        }
        if (match) {
          openFriend(match);
        } else {
          navigate('/', { replace: true });
        }
      } catch (err) {
        try {
          sessionStorage.removeItem(PENDING_INVITE_KEY);
          sessionStorage.removeItem(PENDING_INVITE_REPLY_KEY);
        } catch { /* Optional storage. */ }
        setPendingInviteToken('');
        setPendingInviteReply('');
        setInvitePreviewOpen(false);
        showToast(err.message || t('Could not join this table right now.'), 'ERROR');
        if (new URLSearchParams(location.search).has('invite')) {
          navigate('/', { replace: true });
        }
      } finally {
        claimingInviteRef.current = false;
      }
    })();
  }, [isAuthenticated, user?.username, pendingInviteToken]);

  useEffect(() => {
    if (!isAuthenticated || !user) return undefined;
    let dataTimer = null;
    let socialTimer = null;
    let seatTimer = null;
    const queueDataRefresh = () => {
      if (dataTimer) return;
      dataTimer = setTimeout(() => {
        dataTimer = null;
        void loadDataRef.current?.();
      }, 140);
    };
    const queueSocialRefresh = () => {
      if (socialTimer || dataTimer) return;
      socialTimer = setTimeout(() => {
        socialTimer = null;
        void loadSocialRef.current?.();
      }, 140);
    };
    const queueSeatRefresh = () => {
      if (seatTimer || dataTimer) return;
      seatTimer = setTimeout(() => {
        seatTimer = null;
        void loadOpenSeatRef.current?.();
      }, 140);
    };
    const viewerUid = String(user.uid || user.id || user._id || '');
    const unsubscribe = subscribeRealtime(({ type, data }) => {
      if (type === 'duo:joined' || type === 'duo:invite' || type === 'duo:update') {
        queueDataRefresh();
        if (type === 'duo:invite' && data?.inviterName && String(data?.toUserId || '') === viewerUid) {
          showToastRef.current?.(tRef.current('{name} invited you to start a Duo.', { name: data.inviterName }), 'SUCCESS');
        } else if (type === 'duo:update' && data?.action === 'ACCEPT' && data?.responderName && String(data?.toUserId || '') === viewerUid) {
          showToastRef.current?.(tRef.current('{name} accepted your Duo invite.', { name: data.responderName }), 'SUCCESS');
        } else if (type === 'duo:joined' && data?.joinerName) {
          showToastRef.current?.(tRef.current('{name} joined your Table.', { name: data.joinerName }), 'SUCCESS');
        }
      } else if (type === 'table:open-seat') {
        queueSeatRefresh();
      } else if (type === 'stream:ready' && data?.reconnected) {
        queueDataRefresh();
      } else if (['duo:message', 'duo:edit', 'duo:delete', 'duo:react', 'duo:mood', 'duo:game'].includes(type)) {
        queueSocialRefresh();
      }
    });
    return () => {
      unsubscribe();
      if (dataTimer) clearTimeout(dataTimer);
      if (socialTimer) clearTimeout(socialTimer);
      if (seatTimer) clearTimeout(seatTimer);
    };
  }, [isAuthenticated, user?.uid, user?.id, user?._id]);

  if (isAuthenticated && user && !user.username && !user.isTestAccount) {
    return <ClaimUsername />;
  }

  if (!isAuthenticated && restoreError) {
    return (
      <div className="session-reconnect-screen" role="status" aria-live="polite">
        <div className="session-reconnect-card">
          <img src="/hakoware-mark-v2.png" alt="" width="40" height="40" className="session-reconnect-mark" />
          <h1>{t('Waking up the table…')}</h1>
          <p>{t('Your session is safe, but Hakoware could not reach the server just yet.')}</p>
          <div className="session-reconnect-actions">
            <button
              type="button"
              className="session-reconnect-primary"
              disabled={retryingRestore}
              onClick={() => void retryRestore()}
            >
              {retryingRestore ? t('Reconnecting…') : t('Try again')}
            </button>
            <button
              type="button"
              className="session-reconnect-secondary"
              disabled={retryingRestore}
              onClick={logout}
            >
              {t('Sign out')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    if (pendingInviteToken && invitePreviewOpen) {
      const stashReply = (text) => {
        const clean = String(text || '').trim().slice(0, 280);
        setPendingInviteReply(clean);
        try {
          if (clean) sessionStorage.setItem(PENDING_INVITE_REPLY_KEY, clean);
          else sessionStorage.removeItem(PENDING_INVITE_REPLY_KEY);
        } catch { /* Optional storage. */ }
      };
      return (
        <DeferredView>
          <InviteEntryView
            token={pendingInviteToken}
            initialReply={pendingInviteReply}
            onCommitReply={stashReply}
            onContinueLogin={(replyText) => {
              stashReply(replyText);
              setInvitePreviewOpen(false);
              setHasEntered(true);
              setShowSignup(false);
            }}
            onBack={() => {
              try {
                sessionStorage.removeItem(PENDING_INVITE_KEY);
                sessionStorage.removeItem(PENDING_INVITE_REPLY_KEY);
              } catch { /* Optional storage. */ }
              setPendingInviteToken('');
              setPendingInviteReply('');
              setInvitePreviewOpen(false);
              setHasEntered(false);
              if (new URLSearchParams(location.search).has('invite')) {
                navigate('/', { replace: true });
              }
            }}
          />
        </DeferredView>
      );
    }
    if (!hasEntered) return <LandingPage onEnter={handleEnter} />;
    return showSignup
      ? <Signup onToggle={() => setShowSignup(false)} onBack={pendingInviteToken ? () => setInvitePreviewOpen(true) : handleBackToLanding} showToast={showToast} inviteToken={pendingInviteToken} inviteReply={pendingInviteReply} />
      : <Login onToggle={() => setShowSignup(true)} onBack={pendingInviteToken ? () => setInvitePreviewOpen(true) : handleBackToLanding} showToast={showToast} inviteToken={pendingInviteToken} inviteReply={pendingInviteReply} />;
  }

  return (
    <>
      <TestSessionBar user={user} />
      <Layout
      activeTab={activeTab}
      friendSpace={Boolean(friendKey)}
      activeChat={{ contractKey: friendKey || null, connectionId: params.get('connection') || null }}
      onTabChange={navigateTo}
      onAddFriend={() => openNewContract()}
      pendingInvitations={pendingReceived}
      onRefresh={loadData}
      showToast={showToast}
    >
      <motion.div
        key={`${user.uid || user.id || user._id}:${friendKey || activeTab}`}
        className="tab-stage"
        initial={shouldReduceMotion || friendKey ? false : { opacity: 0, y: 5 }}
        animate={friendKey ? { opacity: 1 } : { opacity: 1, y: 0 }}
        transition={{ duration: shouldReduceMotion ? 0 : .17, ease: [0.2, 0, 0, 1] }}
      >
        <DeferredView key={`${user.uid || user.id || user._id}:${friendKey || activeTab}`}>
        {openedFriend && <FriendSpace
          key={openedFriend._id || openedFriend.id}
          friendship={openedFriend}
          currentUserId={user.uid || user.id || user._id}
          socialState={socialPresence.contracts?.[openedFriend._id || openedFriend.id]}
          partnerOpenSeat={(openSeat?.seats || []).find((seat) => String(seat.friendshipId) === String(openedFriend._id || openedFriend.id) && new Date(seat.activeUntil).getTime() > Date.now()) || null}
          focusEventId={params.get('event')}
          initialContract={params.get('contract') === '1'}
          onBack={() => navigateTo(activeTab, { replace: true, section: params.get('section'), duelId: params.get('duel'), focusPostId: activeTab === 'sparks' ? params.get('spark') : null, focusReplyId: activeTab === 'sparks' ? params.get('reply') : null })}
          onAction={handleAction}
          onRefresh={loadData}
          onActivitySeen={markActivitySeen}
        />}
        {friendKey && !openedFriend && <div className="friend-unavailable"><h1>{t('This friend space is unavailable.')}</h1><p>{t('It may have ended or your circle needs a refresh.')}</p><button onClick={() => void loadData()}>{t('Refresh circle')}</button><button onClick={() => navigateTo('home')}>{t('Back to your circle')}</button></div>}
        {!friendKey && activeTab === 'home' && (
          <HomeView
            user={user}
            friendships={friendships}
            pendingInvitations={pendingReceived}
            pendingOutboundCount={pendingSent.length + pendingExternal.length}
            worldEvent={contractMeta.worldEvent}
            openSeat={openSeat}
            onOpenSeatChange={setOpenSeat}
            onAction={handleAction}
            onAddFriend={() => openNewContract()}
            onNavigate={navigateTo}
            onRefresh={loadData}
            onAcceptedFriend={openAcceptedFriend}
            showToast={showToast}
            socialPresence={socialPresence}
            socialStatus={socialStatus}
            onActivitySeen={markActivitySeen}
            onOpenFriend={openFriend}
          />
        )}

        {!friendKey && activeTab === 'contracts' && (
          <CircleSpace
            section={params.get('section')}
            connectionId={params.get('connection')}
            user={user}
            friendships={friendships}
            pendingReceived={pendingReceived}
            pendingSent={pendingSent}
            pendingExternal={pendingExternal}
            templates={contractMeta.templates}
            openSeat={openSeat}
            onAction={handleAction}
            onAddFriend={person => openNewContract(person)}
            onRefresh={loadData}
            onNavigate={navigateTo}
            showToast={showToast}
            socialContracts={socialPresence.contracts}
            socialStatus={socialStatus}
            onAcceptedFriend={openAcceptedFriend}
            onActivitySeen={markActivitySeen}
            onOpenFriend={openFriend}
          />
        )}

        {!friendKey && activeTab === 'you' && <YouView friendships={friendships} showToast={showToast} onNavigate={navigateTo} />}
        {!friendKey && activeTab === 'settings' && <SettingsView showToast={showToast} onNavigate={navigateTo} />}
        </DeferredView>
      </motion.div>

      <Suspense fallback={null}>
        {modalType === 'ADD_FRIEND' && (
          <AddFriendModal
            isOpen
            onClose={closeModal}
            onRefresh={loadData}
            showToast={showToast}
            templates={contractMeta.templates}
            prefillPerson={contractPrefill?.person || null}
            initialTemplateId={contractPrefill?.templateId || 'DONT_GHOST'}
            source={contractPrefill?.source || 'DIRECT'}
          />
        )}

        {(modalType === 'SETTINGS' || modalType === 'STYLE_DUO') && (
          <FriendshipSettingsModal
            isOpen
            mode={modalType === 'STYLE_DUO' ? 'style' : 'pact'}
            onClose={closeModal}
            friendship={selectedFriendship}
            currentUserId={user.uid || user.id || user._id}
            onRefresh={loadData}
            showToast={showToast}
          />
        )}

        {modalType === 'CHECKIN' && (
          <CheckinModal
            isOpen
            onClose={closeModal}
            friendship={selectedFriendship}
            currentUserId={user.uid || user.id || user._id}
            onRefresh={loadData}
            showToast={showToast}
          />
        )}

        {modalType === 'VOICE_CHECKIN' && (
          <VoiceCheckinModal
            isOpen
            onClose={closeModal}
            friendship={selectedFriendship}
            currentUserId={user.uid || user.id || user._id}
            onRefresh={loadData}
            showToast={showToast}
          />
        )}

        {modalType === 'RECAP' && (
          <ContractRecapModal
            isOpen
            onClose={closeModal}
            friendship={selectedFriendship}
            onRefresh={loadData}
            showToast={showToast}
          />
        )}

        <GameMoment user={user} friendships={friendships} onAction={handleAction} showToast={showToast} />
        <GameSoundManager userId={String(user.uid || user.id || user._id)} />
      </Suspense>
      </Layout>
    </>
  );
}

function App() {
  const [toast, setToast] = useState(null);
  const showToast = (message, type = 'SUCCESS') => setToast({ message, type, id: Date.now() });

  return (
    <BrowserRouter>
      <PageMetadata />
      <Routes>
        <Route path="/reset-password" element={<DeferredView><ResetPassword showToast={showToast} /></DeferredView>} />
        <Route path="/reset-password/:token" element={<DeferredView><ResetPassword showToast={showToast} /></DeferredView>} />
        <Route path="/founder" element={<FounderRoute showToast={showToast} />} />
        <Route path="/close-friends" element={<DeferredView><GuidePage slug="close-friends" /></DeferredView>} />
        <Route path="/long-distance" element={<DeferredView><GuidePage slug="long-distance" /></DeferredView>} />
        <Route path="/tabletop-games" element={<DeferredView><GuidePage slug="tabletop-games" /></DeferredView>} />
        <Route path="/privacy" element={<DeferredView><LegalPage type="privacy" /></DeferredView>} />
        <Route path="/terms" element={<DeferredView><LegalPage type="terms" /></DeferredView>} />
        <Route path="/community" element={<DeferredView><LegalPage type="community" /></DeferredView>} />
        <Route path="/contact" element={<DeferredView><LegalPage type="contact" /></DeferredView>} />
        <Route path="/*" element={<MainApp showToast={showToast} />} />
      </Routes>
      <AnimatePresence>
        {toast && <Toast key={toast.id} message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
      </AnimatePresence>
    </BrowserRouter>
  );
}

export default App;
