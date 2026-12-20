import React, { useEffect, useRef, useState } from 'react';
import { Cake, Coffee, Clock3, LockOpen, Plus, UserPlus, Users } from 'lucide-react';
import { Button } from '../../shared/components/Button';
import { respondToInvitation } from '../../services/friendshipService';
import { decryptEnvelope, peekDecryptedEnvelope } from '../../services/e2eeService';
import { FriendCard } from '../friendship/components/FriendCard';
import { NextMove } from './NextMove';
import { DailyCoasterHub } from '../cards/DailyCoasterHub';
import { InstallAppBanner } from '../../shared/components/InstallAppBanner';
import { TableInviteCard } from '../../shared/components/TableInviteCard';
import { getBankruptPartner, getContractSides } from '../friendship/contractState';
import './HomeView.css';
import { HomeReunion } from './HomeReunion';
import { AtTheTableBar } from './AtTheTableBar';
import { formatRelativeCompact, useLanguage } from '../../i18n/LanguageContext';

const contractState = (friendship, userId) => {
  const { ownDebt } = getContractSides(friendship, userId);
  const limit = ownDebt?.limit || 7;
  const daysMissed = ownDebt?.daysMissed || 0;
  const debt = ownDebt?.totalDebt || 0;
  const isPaused = Boolean(ownDebt?.isPaused);
  return { debt, daysLeft: isPaused ? limit : Math.max(0, limit - daysMissed), daysMissed, isPaused };
};

const WORLD_RULE_COPY = {
  DUO_RUSH: '+25% Duo XP',
  OPEN_MIC: 'Voice check-ins +10 XP',
  CLEAN_SWEEP: 'Check-ins +5 XP',
  ANOMALY_SEASON: 'Chaos cycles faster'
};

const priority = (friendship, userId, socialContracts = {}) => {
  const social = socialContracts?.[friendship._id || friendship.id];
  const { ownDebt } = getContractSides(friendship, userId);
  if (getBankruptPartner(friendship, userId) || ownDebt?.isBankrupt) return 60000;
  if (friendship.chaos?.wantedUserId && friendship.chaos?.wantedUntil) return 55000;
  if (friendship.chaos?.activeEvent) return 50000;
  if (social?.unseenActivity?.some((item) => item.type === 'MESSAGE')) return 49500;
  if (friendship.season?.status === 'COMPLETE') return 49000;
  if (ownDebt?.isRecovering) return 48000;
  const state = contractState(friendship, userId);
  if (state.debt > 0) return 47000 + Math.min(state.debt, 9) * 100;
  if (social?.moment?.status === 'OPEN') return 46000;
  if (social?.firstMutualCheckin) return 30000;
  if (social?.unseenActivity?.length) return 20000;
  if (social?.moment?.status === 'BREWING') return 1500;
  if (state.daysLeft <= 1) return 1000 + (1 - state.daysLeft) * 10;
  return -state.daysLeft;
};


export const HomeView = ({ user, friendships, pendingInvitations, pendingOutboundCount = 0, worldEvent, openSeat = null, onOpenSeatChange, onAction, onAddFriend, onNavigate, onRefresh, showToast, socialPresence = { pulse: [], contracts: {} }, socialStatus = 'ready', onActivitySeen, onOpenFriend, onAcceptedFriend }) => {
  const { lang, t } = useLanguage();
  const userId = user.uid || user.id || user._id;
  const socialContracts = socialPresence?.contracts || {};
  const newestActivityAt = (friendship) => {
    const state = socialContracts[friendship._id || friendship.id];
    return new Date(state?.firstMutualCheckin?.createdAt || state?.unseenActivity?.[0]?.createdAt || 0).getTime();
  };
  const sorted = [...friendships].sort((a, b) => priority(b, userId, socialContracts) - priority(a, userId, socialContracts)
    || newestActivityAt(b) - newestActivityAt(a));
  const hot = sorted.filter((friendship) => {
    const state = contractState(friendship, userId);
    const social = socialContracts?.[friendship._id || friendship.id];
    return getBankruptPartner(friendship, userId)
      || getContractSides(friendship, userId).ownDebt?.isBankrupt
      || getContractSides(friendship, userId).ownDebt?.isRecovering
      || (friendship.chaos?.wantedUserId && friendship.chaos?.wantedUntil)
      || friendship.chaos?.activeEvent
      || social?.moment?.status === 'OPEN'
      || friendship.season?.status === 'COMPLETE'
      || state.debt > 0
      || state.daysLeft <= 1;
  });
  const [showAllPulse, setShowAllPulse] = useState(false);
  const [seatDrawerOpen, setSeatDrawerOpen] = useState(false);
  const [seatClockMs, setSeatClockMs] = useState(() => Date.now());
  const visible = sorted.slice(1, 4);
  const hasNewUpdates = sorted.some((item) => {
    const social = socialContracts[item._id || item.id];
    return social?.firstMutualCheckin || social?.unseenActivity?.length;
  });
  const [respondingInviteId, setRespondingInviteId] = useState(null);

  const selfSeatActive = Boolean(
    openSeat?.self?.activeUntil && new Date(openSeat.self.activeUntil).getTime() > seatClockMs
  );
  const activeFriendSeatCount = (openSeat?.seats || []).filter(
    (seat) => seat?.activeUntil && new Date(seat.activeUntil).getTime() > seatClockMs
  ).length;

  useEffect(() => {
    if (!openSeat?.self?.activeUntil && !(openSeat?.seats || []).length) return undefined;
    setSeatClockMs(Date.now());
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') setSeatClockMs(Date.now());
    }, 30000);
    return () => window.clearInterval(timer);
  }, [openSeat?.self?.activeUntil, openSeat?.seats]);

  useEffect(() => {
    if (selfSeatActive && seatDrawerOpen) setSeatDrawerOpen(false);
  }, [selfSeatActive, seatDrawerOpen]);

  const previewedMessageIds = new Set(sorted.slice(0, 4).map((friendship) => socialContracts[friendship._id || friendship.id]?.lastMessage?.id).filter(Boolean));
  // Only the exact latest message is already represented above. Older replies
  // and messages outside the featured Duo and three other rows stay in this list.
  const pulse = (socialPresence?.pulse || []).filter((item) => item.type !== 'MESSAGE' || !previewedMessageIds.has(item.id));
  const shownPulse = showAllPulse ? pulse : pulse.slice(0, 4);
  const shownPulseRef = useRef(shownPulse);
  shownPulseRef.current = shownPulse;
  const shownPulseE2eeKey = shownPulse
    .filter((item) => item?.e2ee && item.friendshipId && item.senderId)
    .map((item) => `${item.id}:${item.e2ee.ct}`)
    .join('|');
  const [pulseE2eeTick, setPulseE2eeTick] = useState(0);
  const [decryptedPulse, setDecryptedPulse] = useState(() => ({}));

  useEffect(() => {
    const onChange = () => setPulseE2eeTick((n) => n + 1);
    window.addEventListener('hakoware-e2ee-change', onChange);
    return () => window.removeEventListener('hakoware-e2ee-change', onChange);
  }, []);

  useEffect(() => {
    if (!shownPulseE2eeKey) return undefined;
    const targets = shownPulseRef.current.filter((item) => item?.e2ee && item.friendshipId && item.senderId);
    if (!targets.length) return undefined;
    let active = true;
    void (async () => {
      const updates = {};
      for (const item of targets) {
        const cached = peekDecryptedEnvelope({
          scopeId: item.friendshipId,
          senderId: item.senderId,
          envelope: item.e2ee
        });
        if (cached) {
          updates[item.id] = cached;
          continue;
        }
        const res = await decryptEnvelope({
          userId,
          scopeId: item.friendshipId,
          senderId: item.senderId,
          envelope: item.e2ee
        });
        if (!active) return;
        if (res.ok && res.text) updates[item.id] = res.text;
      }
      if (active && Object.keys(updates).length) {
        setDecryptedPulse((prev) => {
          const changed = Object.entries(updates).some(([k, v]) => prev[k] !== v);
          return changed ? { ...prev, ...updates } : prev;
        });
      }
    })();
    return () => { active = false; };
  }, [shownPulseE2eeKey, userId, pulseE2eeTick]);

  const pulseDisplayText = (item) => {
    if (!item?.e2ee) return item.text;
    const plain = decryptedPulse[item.id] || peekDecryptedEnvelope({
      scopeId: item.friendshipId,
      senderId: item.senderId,
      envelope: item.e2ee
    });
    if (!plain) return item.text;
    const actor = item.actorName ? `${item.actorName}: ` : '';
    return item.kind === 'IMAGE'
      ? `${actor}${t('Photo')}: ${plain.slice(0, 100)}`
      : `${actor}${plain.slice(0, 120)}`;
  };

  const openPulse = (item) => {
    const friendship = friendships.find((entry) => String(entry._id || entry.id) === String(item.friendshipId));
    if (friendship) onOpenFriend?.(friendship, { focusEventId: item.id });
  };

  const pulseTime = (value) => formatRelativeCompact(value, lang);


  const respondToPending = async (invitation, action) => {
    const id = invitation?._id || invitation?.id;
    if (!id || respondingInviteId) return;
    setRespondingInviteId(id);
    const result = await respondToInvitation(id, action);
    if (result.success) {
      showToast?.(action === 'ACCEPT' ? t('Contract accepted.') : t('Contract declined.'), 'SUCCESS');
      const refreshedContracts = await onRefresh?.();
      if (action === 'ACCEPT') onAcceptedFriend?.(invitation, refreshedContracts);
    } else {
      showToast?.(result.error || t('Could not update contract'), 'ERROR');
    }
    setRespondingInviteId(null);
  };

  if (friendships.length === 0 && pendingInvitations.length > 0) {
    const invitation = pendingInvitations[0];
    const inviter = invitation?.user1?.username ? `@${invitation.user1.username}` : (invitation?.user1?.displayName || t('Someone'));
    const mode = String(invitation?.templateId || 'DONT_GHOST').replaceAll('_', ' ').toLowerCase();
    return (
      <div className="home-view onboarding-home">
        <section className="first-contract-card pending-first-contract">
          <div className="first-contract-mark pending"><UserPlus size={24} strokeWidth={1.8} /></div>
          <p className="eyebrow">{t('Challenge received')}</p>
          <h1>{t('{inviter} put you under contract.', { inviter })}</h1>
          <p className="first-contract-copy">{t('They picked')} <strong>{mode}</strong>. {t('Accept to start Season 1.')}</p>
          <div className="first-contract-actions">
            <Button
              variant="secondary"
              disabled={respondingInviteId === (invitation._id || invitation.id)}
              onClick={() => respondToPending(invitation, 'DECLINE')}
            >
              {t('Decline')}
            </Button>
            <Button
              variant="aura"

              loading={respondingInviteId === (invitation._id || invitation.id)}
              onClick={() => respondToPending(invitation, 'ACCEPT')}
            >
              {t('Accept & start')}
            </Button>
          </div>
          {pendingInvitations.length > 1 && (
            <button className="pending-count-note pending-count-button" type="button" onClick={() => onNavigate('contracts')}>
              {t('+{count} more waiting · Review all', { count: pendingInvitations.length - 1 })}
            </button>
          )}
        </section>
      </div>
    );
  }

  if (friendships.length === 0 && pendingOutboundCount > 0) {
    return (
      <div className="home-view onboarding-home">
        <section className="first-contract-card pending-first-contract">
          <div className="first-contract-mark pending"><Clock3 size={24} strokeWidth={1.8} /></div>
          <p className="eyebrow">{t('Invite sent')}</p>
          <h1>{t('Your first move is made.')}</h1>
          <p className="first-contract-copy">{t('Your friend’s acceptance starts the season. Send them a quick heads-up or share your sealed table link.')}</p>
          <ol className="onboarding-path" aria-label="Your first Duo"><li className="complete"><span>01</span>{t('Invite your person')}</li><li className="current"><span>02</span>{t('They accept')}</li><li><span>03</span>{t('Check in together')}</li></ol>
          <div className="first-contract-actions">
            <Button variant="aura" onClick={() => onNavigate('contracts')}>{t('View your invitation')}</Button>
            <Button variant="secondary" onClick={onAddFriend}>{t('Invite another friend')}</Button>
          </div>
          {user?.username && (
            <div className="onboarding-invite-slot">
              <TableInviteCard username={user.username} displayName={user.displayName} showToast={showToast} />
            </div>
          )}
        </section>
      </div>
    );
  }

  if (friendships.length === 0) {
    const identity = user.username ? `@${user.username}` : user.displayName;
    return (
      <div className="home-view onboarding-home">
        <section className="first-contract-card">
          <div className="first-contract-mark"><img src="/hakoware-mark-v2.png" alt="" /></div>
          <p className="eyebrow">{t('You’re in, {identity}', { identity })}</p>
          <h1>{t('Who do you want')}<br />{t('to show up for?')}</h1>
          <p className="first-contract-copy">{t('A far-away friend. Your gym partner. The person you keep meaning to call. Leave them a sealed note and save them a seat.')}</p>
          <div className="first-contract-actions">
            <Button variant="aura" icon={UserPlus} onClick={onAddFriend}>{t('Invite by @username or email')}</Button>
          </div>
          {user?.username && (
            <div className="onboarding-invite-slot">
              <TableInviteCard username={user.username} displayName={user.displayName} showToast={showToast} />
            </div>
          )}
          <p className="onboarding-short-rule">
            {t('Your private Duo booth, keepsake shelf, and sealed notes open the moment they accept.')}
          </p>
        </section>
      </div>
    );
  }

  const readySealedDuos = sorted.filter((item) => (item.story?.readyCapsuleCount || 0) > 0);
  const isAllCaughtUp = hot.length === 0 && !hasNewUpdates && pendingInvitations.length === 0;
  const headerSubtitle = hot.length
    ? t('Your people are waiting.')
    : hasNewUpdates
      ? t('Pick up where you left off.')
      : isAllCaughtUp
        ? t('All caught up. Enjoy your day, or pull up a chair.')
        : t('Keep a little time for your people.');

  return (
    <div className="home-view circle-first-home crew-home">
      <div className="home-top-bar">
        <div className="home-return-heading">
          <h1>{t('Good to see you, {name}.', { name: user.displayName || user.username })}</h1>
          <p>{headerSubtitle}</p>
        </div>
        <div className="home-quick-actions" role="group" aria-label="Quick actions">
          <button type="button" className="home-quick-pill is-primary" onClick={onAddFriend}>
            <Plus size={14} aria-hidden="true" />
            <span>{t('Save a seat')}</span>
          </button>
          {!selfSeatActive && (
            <button
              type="button"
              className={`home-quick-pill is-seat ${seatDrawerOpen ? 'is-open' : ''}`}
              aria-expanded={seatDrawerOpen}
              onClick={() => setSeatDrawerOpen((open) => !open)}
            >
              <Coffee size={14} aria-hidden="true" />
              <span>{t('Sit down')}</span>
              {activeFriendSeatCount > 0 && !seatDrawerOpen && (
                <i className="home-quick-dot" aria-hidden="true" />
              )}
            </button>
          )}
          <button type="button" className="home-quick-pill" onClick={() => onNavigate('contracts')}>
            <Users size={14} aria-hidden="true" />
            <span>{t('Table ({count}/8)', { count: friendships.length })}</span>
          </button>
        </div>
      </div>
      <AtTheTableBar
        openSeat={openSeat}
        friendships={friendships}
        drawerOpen={seatDrawerOpen}
        onDrawerOpenChange={setSeatDrawerOpen}
        onOpenSeatChange={onOpenSeatChange}
        onOpenFriend={onOpenFriend}
        onRefresh={onRefresh}
        showToast={showToast}
      />
      <InstallAppBanner />
      {(() => {
        const upcoming = sorted
          .map((item) => ({ item, date: item.story?.upcomingSpecialDate }))
          .filter((entry) => entry.date && entry.date.daysUntil <= 1);
        if (!upcoming.length) return null;
        const first = upcoming[0];
        const { partner } = getContractSides(first.item, userId);
        return (
          <button type="button" className="home-sealed-ready-banner" onClick={() => onOpenFriend?.(first.item)}>
            <span className="home-sealed-ready-icon" aria-hidden="true"><Cake size={16} /></span>
            <span>
              <strong>{t('{day}: {title}', { day: first.date.daysUntil === 0 ? t('Today') : t('Tomorrow'), title: first.date.title })}</strong>
              <small>{t('Just for you. Open your space with {name} to say something nice.', { name: partner?.displayName || t('Your friend') })}</small>
            </span>
          </button>
        );
      })()}
      {readySealedDuos.length > 0 && (() => {
        const firstReady = readySealedDuos[0];
        const { partner } = getContractSides(firstReady, userId);
        return (
          <button type="button" className="home-sealed-ready-banner" onClick={() => onOpenFriend?.(firstReady)}>
            <span className="home-sealed-ready-icon" aria-hidden="true"><LockOpen size={16} /></span>
            <span>
              <strong>{t('Sealed note ready with {name}', { name: partner?.displayName || t('Your friend') })}</strong>
              <small>{t('Open their Duo space and break the seal on your shelf.')}</small>
            </span>
          </button>
        );
      })()}
      <HomeReunion friendship={sorted[0]} userId={userId} socialState={socialContracts[sorted[0]._id || sorted[0].id]} onOpenFriend={onOpenFriend} onAction={onAction} />

      {pendingInvitations.length > 0 && (() => {
        const invitation = pendingInvitations[0];
        const id = invitation?._id || invitation?.id;
        const inviter = invitation?.user1?.username
          ? `@${invitation.user1.username}`
          : (invitation?.user1?.displayName || t('Someone'));
        return (
          <div className="circle-pending-link">
            <span>{t('{inviter} challenged you', { inviter })}{pendingInvitations.length > 1 ? ` · +${pendingInvitations.length - 1}` : ''}</span>
            <div>
              <button type="button" className="circle-pending-review" onClick={() => onNavigate('contracts')}>{t('Review')}</button>
              <button
                type="button"
                className="circle-pending-accept"
                disabled={respondingInviteId === id}
                onClick={() => respondToPending(invitation, 'ACCEPT')}
              >
                {respondingInviteId === id ? t('Accepting…') : t('Accept')}
              </button>
            </div>
          </div>
        );
      })()}

      <div className={`home-hangout ${!visible.length && !pulse.length ? 'is-quiet' : ''}`}>
        {(visible.length > 0 || pulse.length > 0) && <section className="home-friends" aria-label={t('Conversations')}>
          {visible.length > 0 && <><div className="home-friends-heading"><h2>{t('More from your circle')}</h2><button type="button" onClick={() => onNavigate('contracts')}>{t('Your circle')}</button></div>
          <div className="circle-contracts crew-conversations">{visible.map((friendship) => (
            <FriendCard
              key={friendship._id || friendship.id}
              friendship={friendship}
              currentUserId={userId}
              onAction={onAction}
              onOpen={onOpenFriend}
              socialState={socialPresence?.contracts?.[friendship._id || friendship.id]}
              socialStatus={socialStatus}
            />
          ))}</div></>}

          {pulse.length > 0 && (
            <section className="circle-pulse" aria-label={t('While you were gone')}>
              <div className="circle-pulse-heading">
                <span>{t('While you were gone')}</span>
                <button type="button" onClick={() => onActivitySeen?.(shownPulse)} aria-label={t('Dismiss shown')}>{t('Dismiss shown')}</button>
              </div>
              <div className="circle-pulse-list">
                {shownPulse.map((item) => (
                  <button type="button" className={`circle-pulse-row ${item.tone || 'neutral'}`} key={item.id} onClick={() => openPulse(item)}>
                    <i aria-hidden="true" />
                    <span>{pulseDisplayText(item)}</span>
                    <time dateTime={item.createdAt}>{pulseTime(item.createdAt)}</time>

                  </button>
                ))}
              </div>
              {pulse.length > 4 && <button className="circle-pulse-more" type="button" onClick={() => setShowAllPulse((value) => !value)}>{showAllPulse ? t('Show less') : t('See {count} more', { count: pulse.length - 4 })}</button>}
            </section>
          )}
        </section>}

        <aside className="home-side">
          <NextMove friendships={sorted} userId={userId} socialContracts={socialContracts} handledContractId={sorted[0]?._id || sorted[0]?.id} onOpenFriend={onOpenFriend} onAction={onAction} />
          <DailyCoasterHub compact showToast={showToast} />
        </aside>
      </div>

    </div>
  );
};
