import React, { useEffect, useState } from 'react';
import { AlertTriangle, BatteryLow, Check, Flame, ShieldCheck, Sparkles, Sun, Target, Zap } from 'lucide-react';
import { Modal } from '../../../shared/components/Modal';
import { Button } from '../../../shared/components/Button';
import { UserAvatar } from '../../../shared/components/UserAvatar';
import { performCheckin } from '../../../services/friendshipService';
import { getContractBounty, peekContractBounty } from '../../../services/bountyService';
import { useDebt } from '../../../hooks/useDebt';
import { playGameSound } from '../../../lib/gameSounds';
import { formatShortDate, useLanguage } from '../../../i18n/LanguageContext';
import './CheckinModal.css';

const CHECKIN_STATUSES = [
  { id: 'ALIVE', label: 'Alive', Icon: Sun },
  { id: 'LOCKED_IN', label: 'Locked in', Icon: Flame },
  { id: 'BARELY', label: 'Barely', Icon: BatteryLow },
  { id: 'CHAOS', label: 'Chaos', Icon: Zap }
];

export const CheckinModal = ({ isOpen, onClose, friendship, currentUserId, onRefresh, showToast }) => {
  const { lang, t } = useLanguage();
  const [loading, setLoading] = useState(false);
  const [bounty, setBounty] = useState(null);
  const [bountyLoading, setBountyLoading] = useState(false);
  const [bountySyncError, setBountySyncError] = useState(false);
  const [checkinStatus, setCheckinStatus] = useState('');
  const [error, setError] = useState('');
  const user1Id = friendship?.user1?._id || friendship?.user1;
  const isUser1 = String(user1Id) === String(currentUserId);
  const perspective = isUser1 ? friendship?.user1Perspective : friendship?.user2Perspective;
  const friend = isUser1 ? friendship?.user2 : friendship?.user1;
  const stats = useDebt(perspective);

  useEffect(() => {
    if (!isOpen) return;
    setCheckinStatus('');
    setError('');
  }, [isOpen, friendship?._id, friendship?.id]);

  useEffect(() => {
    let active = true;
    const loadBounty = async () => {
      const friendshipId = friendship?._id || friendship?.id;
      if (!isOpen || !friendshipId) {
        setBounty(null);
        setBountySyncError(false);
        setBountyLoading(false);
        return;
      }

      const cached = peekContractBounty(friendshipId);
      const hasWarmState = cached !== undefined;

      if (hasWarmState) {
        setBounty(cached || null);
        setBountyLoading(false);
      } else {
        setBountyLoading(true);
      }
      setBountySyncError(false);

      try {
        const result = await getContractBounty(friendshipId, { force: hasWarmState });
        if (active) setBounty(result || null);
      } catch {
        if (active && !hasWarmState) {
          setBounty(null);
          setBountySyncError(true);
        }
      } finally {
        if (active) setBountyLoading(false);
      }
    };

    void loadBounty();
    return () => { active = false; };
  }, [isOpen, friendship?._id, friendship?.id]);

  if (!friendship || !friend || !stats) return null;

  const pressureReady = bounty?.status === 'PRESSURE_SENT' && bounty?.hunterName;
  const hasOpenBounty = Boolean(bounty && ['ACTIVE', 'HUNTING', 'PRESSURE_SENT'].includes(bounty.status));
  const fundingBreakdown = bounty?.chaosAmount > 0
    ? `${bounty.chaosAmount} Chaos${bounty.partnerAmount > 0 ? ` + ${bounty.partnerAmount} Partner` : ''}`
    : null;

  const handleCheckin = async (creditHunter = false) => {
    if (loading) return;
    if (bountyLoading) return showToast?.(t('Arena is still syncing'), 'ERROR');
    if (bountySyncError) return showToast?.(t('Could not verify the bounty. Reopen this check-in.'), 'ERROR');

    setLoading(true);
    setError('');
    const creditId = creditHunter && pressureReady ? bounty._id : null;
    const bountyDecision = pressureReady ? (creditHunter ? 'CREDIT' : 'ESCAPE') : null;
    const result = await performCheckin(
      friendship._id || friendship.id,
      'TEXT',
      creditId,
      bountyDecision,
      null,
      { checkinStatus }
    );
    if (result.success) {
      playGameSound('checkin', currentUserId, result.game?.checkinEventId);
      const xp = result.game?.xp;
      const chaos = result.game?.chaosResolved ? ' · anomaly survived' : '';
      const wanted = result.game?.wantedCleared ? ' · Wanted cleared' : '';
      const bountyResult = result.bounty?.outcome === 'CLAIMED'
        ? ` · ${bounty?.hunterName || 'hunter'} credited`
        : result.bounty?.outcome === 'ESCAPED'
          ? ' · bounty escaped'
          : '';
      const recovery = result.recovery?.started
        ? ' · recovery started · 1 clean check-in left'
        : result.recovery?.completed
          ? ' · bankruptcy recovery complete'
          : '';
      showToast?.(`Checked in with ${friend.displayName}${xp ? ` · +${xp} Duo XP` : ''}${chaos}${wanted}${bountyResult}${recovery}`, 'SUCCESS');
      await onRefresh?.();
      onClose?.();
    } else {
      setError(result.error || t('Could not check in. Try again.'));
      showToast?.(result.error || t('Could not check in'), 'ERROR');
      try {
        const refreshedBounty = await getContractBounty(friendship._id || friendship.id, { force: true });
        setBounty(refreshedBounty || null);
        setBountySyncError(false);
      } catch {
        // Keep the current UI state; the server already rejected the unsafe submission.
      }
    }
    setLoading(false);
  };

  const lastInteraction = perspective?.lastInteraction ? new Date(perspective.lastInteraction) : null;
  const lastCheckinLabel = lastInteraction
    ? formatShortDate(lastInteraction, lang, { month: 'short', day: 'numeric' })
    : (lang === 'zh' ? '从未' : 'Never');
  const activeChaos = friendship.chaos?.activeEvent;
  const isChaosTarget = activeChaos && String(activeChaos.targetUserId) === String(currentUserId);
  const checkinBlocked = bountyLoading || bountySyncError;
  const close = () => { if (!loading) onClose?.(); };

  const standingTone = stats.isBankrupt || stats.totalDebt > 0
    ? 'is-alert'
    : stats.isRecovering
      ? 'is-recovering'
      : 'is-clear';
  const standingTitle = stats.isBankrupt
    ? t('Bankruptcy recovery')
    : stats.isRecovering
      ? t('Final recovery step')
      : stats.totalDebt > 0
        ? t('{count}d overdue', { count: stats.totalDebt })
        : t('On track');
  const standingCopy = stats.isBankrupt
    ? t('Recovery starts now. Drops to {limit}; one clean check-in remains.', { limit: stats.limit })
    : stats.isRecovering
      ? t('One more clean check-in completes recovery.')
      : stats.totalDebt > 0
        ? t('This check-in clears it.')
        : t('Inside grace period.');

  const actions = pressureReady ? (
    <div className="checkin-proof-actions">
      <Button type="button" variant="ghost" disabled={checkinBlocked} loading={loading} onClick={() => handleCheckin(false)}>{t('Escape')}</Button>
      <Button variant="aura" icon={ShieldCheck} disabled={checkinBlocked} loading={loading} onClick={() => handleCheckin(true)}>{t('Credit {name}', { name: bounty.hunterName })}</Button>
    </div>
  ) : (
    <div className="checkin-actions">
      <Button type="button" variant="ghost" onClick={close} disabled={loading}>{t('Cancel')}</Button>
      <Button variant="aura" icon={Check} disabled={checkinBlocked} loading={loading || bountyLoading} onClick={() => handleCheckin(false)}>
        {bountyLoading ? t('Syncing Arena…') : hasOpenBounty ? t('Check in & escape') : t('Check in')}
      </Button>
    </div>
  );

  return (
    <Modal isOpen={isOpen} onClose={close} title={t('Check in with {name}', { name: friend.displayName })} size="md" footer={actions}>
      <div className="checkin-sheet">
        <div className={`checkin-hero ${standingTone}`}>
          <UserAvatar person={friend} size="md" decorative />
          <div className="checkin-hero-copy">
            <div className="checkin-standing-line">
              <i className="checkin-standing-dot" aria-hidden="true" />
              <strong>{standingTitle}</strong>
            </div>
            <p>{standingCopy}</p>
          </div>
        </div>

        <dl className="checkin-spec-strip" aria-label={t('Check-in summary')}>
          <div>
            <dt>{t('Current debt')}</dt>
            <dd className={stats.totalDebt > 0 ? 'is-debt' : ''}>{stats.totalDebt}d</dd>
          </div>
          <div>
            <dt>{t('Last')}</dt>
            <dd>{lastCheckinLabel}</dd>
          </div>
          <div>
            <dt>{t('Grace')}</dt>
            <dd>{stats.limit}d</dd>
          </div>
        </dl>

        {isChaosTarget && (
          <div className="checkin-notice is-chaos">
            <Sparkles size={16} strokeWidth={1.7} aria-hidden="true" />
            <div>
              <strong>{activeChaos.name}</strong>
              <p>{activeChaos.description}</p>
            </div>
          </div>
        )}

        {bountySyncError && (
          <div className="checkin-notice is-alert" role="alert">
            <AlertTriangle size={16} strokeWidth={1.7} aria-hidden="true" />
            <div>
              <strong>{t('Bounty not verified.')}</strong>
              <p>{t('Reopen this check-in before submitting.')}</p>
            </div>
          </div>
        )}

        {hasOpenBounty && !bountySyncError && (
          <div className={`checkin-notice ${pressureReady ? 'is-gold' : 'is-alert'}`}>
            {pressureReady
              ? <ShieldCheck size={16} strokeWidth={1.7} aria-hidden="true" />
              : <Target size={16} strokeWidth={1.7} aria-hidden="true" />}
            <div>
              <span className="checkin-notice-kicker">
                {pressureReady ? t('Proof of pressure') : t('Live bounty')}
              </span>
              <strong>{t('{amount} Aura on this check-in', { amount: bounty.amount })}</strong>
              <p>
                {fundingBreakdown ? `${fundingBreakdown}. ` : ''}{pressureReady
                  ? `Credit ${bounty.hunterName} only if their pressure brought you back. Otherwise, escape.`
                  : bounty.status === 'HUNTING'
                    ? `${bounty.hunterName || 'A hunter'} picked this up. Check in to escape.`
                    : bounty?.chaosAmount > 0
                      ? bounty?.partnerAmount > 0
                        ? 'No proof yet. Check in to escape; partner Aura returns.'
                        : 'No proof yet. Check in to escape before a hunter gets paid.'
                      : 'No proof yet. Check in to close the bounty and return escrow.'}
              </p>
            </div>
          </div>
        )}

        <div className="checkin-vibe-block">
          <div className="checkin-vibe-head">
            <span>{t('Add a vibe?')}</span>
            <small>{t('Optional')}</small>
          </div>
          <div className="checkin-vibe-grid" role="group" aria-label={t('Add a vibe?')}>
            {CHECKIN_STATUSES.map(({ id, label, Icon }) => {
              const selected = checkinStatus === id;
              return (
                <button
                  type="button"
                  key={id}
                  className={`checkin-vibe-chip ${selected ? 'is-active' : ''}`}
                  disabled={loading}
                  onClick={() => setCheckinStatus((current) => (current === id ? '' : id))}
                  aria-pressed={selected}
                >
                  <Icon size={15} strokeWidth={1.75} aria-hidden="true" />
                  <span>{t(label)}</span>
                </button>
              );
            })}
          </div>
        </div>

        <p className="checkin-footnote">
          {stats.isBankrupt
            ? t('Recovery takes two clean check-ins, at least 20h apart.')
            : t('One check-in every 20h. Resets your side + earns Duo XP.')}
        </p>

        {error && <p className="checkin-error" role="alert">{error}</p>}
      </div>
    </Modal>
  );
};
