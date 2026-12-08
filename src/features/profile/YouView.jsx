import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Clock3, Eye, EyeOff, Flame, LogOut, Zap } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { returnTheFavor } from '../../services/auraService';
import { api } from '../../lib/api';
import { Button } from '../../shared/components/Button';
import { getYouSnapshot, peekYouSnapshot } from '../../services/prefetchService';
import { prepareAvatarImage } from '../../lib/avatarImage';
import { UserAvatar } from '../../shared/components/UserAvatar';
import { DuoIdentity } from '../../shared/components/DuoIdentity';
import { PageHeading } from '../../shared/components/PageHeading';
import { AuraBank } from './AuraBank';
import { ProfileShowcase } from './ProfileShowcase';
import { GameSoundSettings } from './GameSoundSettings';
import { PlayRewards } from '../duels/PlayRewards';
import { BlockedPeople } from '../people/BlockedPeople';
import './YouView.css';

const daysLeft = (date) => Math.max(1, Math.ceil((new Date(date).getTime() - Date.now()) / 86400000));

export const YouView = ({ friendships, showToast, onNavigate }) => {
  const { user, refreshUser, refreshBootstrap, logout } = useAuth();
  const cachedYou = peekYouSnapshot();
  const [aura, setAura] = useState(cachedYou?.aura || {
    balance: Number(user.auraBalance) || 0,
    history: [],
    totalEarned: 0,
    totalSpent: 0,
    reputation: { name: 'Spark', lifetimeEarned: 0, nextRankAt: 250, progress: 0 }
  });
  const [grudges, setGrudges] = useState(cachedYou?.grudges || []);
  const [busy, setBusy] = useState(null);
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const avatarInputRef = useRef(null);
  const userId = user.uid || user.id || user._id;

  const refresh = async ({ silent = false, refreshAccount = true, force = true } = {}) => {
    const [snapshotResult, userResult] = await Promise.allSettled([
      getYouSnapshot({ force }),
      refreshAccount ? refreshUser() : Promise.resolve(null)
    ]);
    const refreshedUser = userResult.status === 'fulfilled' && userResult.value?.success ? userResult.value.user : null;

    if (snapshotResult.status === 'fulfilled') {
      setAura(snapshotResult.value.aura);
      setGrudges(snapshotResult.value.grudges || []);
    } else {
      const fallbackBalance = Number(refreshedUser?.auraBalance ?? user.auraBalance) || 0;
      setAura((current) => ({ ...current, balance: fallbackBalance }));
      if (!silent) showToast?.(snapshotResult.reason?.message || 'Could not refresh profile data', 'ERROR');
    }
  };

  useEffect(() => {
    const warm = Boolean(peekYouSnapshot());
    void refresh({ silent: warm, refreshAccount: false, force: warm });
  }, []);
  useEffect(() => { setAura((current) => ({ ...current, balance: Number(user.auraBalance) || 0 })); }, [user.auraBalance]);

  const appearsOnShameBoard = !user.privacySettings?.optOutPublicBankruptcy;
  const strongest = useMemo(
    () => friendships.reduce((best, item) => ((item.duoLevel || 1) > (best?.duoLevel || 0) ? item : best), null),
    [friendships]
  );
  const activeSeasons = friendships.filter((item) => item.season?.status === 'ACTIVE').length;
  const totalDuoXP = friendships.reduce((sum, item) => sum + (item.duoXP || 0), 0);
  const reputation = aura.reputation || { name: 'Spark', lifetimeEarned: aura.totalEarned || 0, nextRankAt: null, progress: 0 };

  const changeAvatar = async (event) => {
    const sourceFile = event.target.files?.[0];
    event.target.value = '';
    if (!sourceFile || busy) return;

    setBusy('avatar');
    try {
      const avatarFile = await prepareAvatarImage(sourceFile);
      const formData = new FormData();
      formData.append('avatar', avatarFile);
      await api.upload('/users/avatar', formData);
      await refreshUser();
      showToast?.('Avatar updated.', 'SUCCESS');
    } catch (error) {
      showToast?.(error.message || 'Could not update avatar', 'ERROR');
    } finally {
      setBusy(null);
    }
  };

  const removeAvatar = async () => {
    if (!user.avatar || busy) return;
    setBusy('avatar-remove');
    try {
      await api.delete('/users/avatar');
      await refreshUser();
      showToast?.('Avatar removed.', 'SUCCESS');
    } catch (error) {
      showToast?.(error.message || 'Could not remove avatar', 'ERROR');
    } finally {
      setBusy(null);
    }
  };

  const revenge = async (grudge) => {
    setBusy(`revenge-${grudge.friendshipId}`);
    try {
      const result = await returnTheFavor(grudge.friendshipId);
      showToast?.(`Favor returned · ${result.stolen} Aura taken · ${result.cost} spent`, 'SUCCESS');
      await refresh();
    } catch (error) {
      showToast?.(error.message || 'Could not return the favor', 'ERROR');
    } finally {
      setBusy(null);
    }
  };

  const toggleShameBoard = async () => {
    setSavingPrivacy(true);
    try {
      await api.patch('/users/preferences', { optOutPublicBankruptcy: appearsOnShameBoard });
      await refreshUser();
      showToast?.(appearsOnShameBoard ? 'Hidden from the public Shame Board' : 'Public Shame Board enabled', 'SUCCESS');
    } catch (error) {
      showToast?.(error.message || 'Could not update privacy', 'ERROR');
    } finally {
      setSavingPrivacy(false);
    }
  };

  return (
    <div className="you-view">
      <PageHeading title="You" />
      <section className="profile-section" aria-label="Your profile">
        <div className="profile-identity" data-profile-decoration={user.profileDecoration || 'none'}>
          <div className="profile-avatar-control">
            <button
              type="button"
              className="profile-avatar-button"
              onClick={() => avatarInputRef.current?.click()}
              disabled={busy === 'avatar' || busy === 'avatar-remove'}
              aria-label={user.avatar ? 'Change avatar' : 'Add avatar'}
            >
              <UserAvatar person={user} size="lg" className="identity-avatar" decorative />
              <span className="profile-avatar-camera" aria-hidden="true"><Camera size={13} strokeWidth={2} /></span>
            </button>
            <input
              ref={avatarInputRef}
              className="profile-avatar-input"
              type="file"
              accept="image/*"
              onChange={changeAvatar}
              tabIndex={-1}
            />
          </div>
          <div className="identity-copy">
            <h2>{user.displayName}</h2>
            <p>{user.username ? '@' + user.username : 'Hakoware player'}</p>
            <div className="identity-photo-actions">
              <button type="button" onClick={() => avatarInputRef.current?.click()} disabled={busy === 'avatar' || busy === 'avatar-remove'}>
                {busy === 'avatar' ? 'Preparing…' : user.avatar ? 'Change photo' : 'Add photo'}
              </button>
              {user.avatar && (
                <button type="button" className="remove" onClick={removeAvatar} disabled={busy === 'avatar' || busy === 'avatar-remove'}>
                  {busy === 'avatar-remove' ? 'Removing…' : 'Remove'}
                </button>
              )}
            </div>
          </div>
        </div>
      </section>
      <section className="you-style-area" aria-label="Your style">
        <ProfileShowcase user={user} onChanged={async () => { await refreshBootstrap(); await refresh({ silent: true }); }} />
      </section>

      <section className="you-play-area" aria-label="Your Duos and activity">
        <div className="you-section-heading you-duo-heading"><div><h2>Duos</h2></div><button type="button" className="people-text-button" onClick={() => onNavigate?.('contracts')}>Open Circle</button></div>
        <div className={`you-duo-overview ${strongest ? '' : 'is-empty'}`}>
          {strongest && <DuoIdentity friendship={strongest} userId={userId} variant="card"><button type="button" className="you-duo-open" onClick={() => onNavigate?.('friend', { contractKey: strongest.contractKey })}>Open your strongest Duo</button></DuoIdentity>}
          <dl className="you-duo-summary" aria-label="Duo progress">
            <div><dt>Duos</dt><dd>{friendships.length}</dd></div>
            <div><dt>Active seasons</dt><dd>{activeSeasons}</dd></div>
            <div><dt>Duo XP</dt><dd>{totalDuoXP}</dd></div>
          </dl>
        </div>
        <p className="you-season-note">Seasons last 30 days, or 45 for Long Distance. Manage each season inside its Duo.</p>
        {grudges.length > 0 && (
          <section className="you-section you-grudges" aria-label="Your grudges">
            <div className="you-section-heading"><div><h3>Grudges</h3></div></div>
            <div className="grudge-list">
              {grudges.map((grudge) => {
                const isVictim = grudge.role === 'VICTIM';
                const otherPerson = isVictim
                  ? { displayName: grudge.claimantName, avatar: grudge.claimantAvatar }
                  : { displayName: grudge.victimName, avatar: grudge.victimAvatar };
                const otherName = otherPerson.displayName || 'Contract partner';
                const revengeAffordable = aura.balance >= grudge.revengeCost;
                const stateLabel = isVictim
                  ? grudge.revengeReady ? 'REVENGE OPEN' : 'GRUDGE'
                  : 'YOU CLAIMED';

                return (
                  <article className={`grudge-card ${grudge.revengeReady ? 'revenge-ready' : ''}`} key={grudge.friendshipId}>
                    <UserAvatar person={otherPerson} size="lg" className="grudge-person-avatar" decorative />

                    <div className="grudge-card-main">
                      <div className="grudge-card-top">
                        <strong>{otherName}</strong>
                        <span className={grudge.revengeReady ? 'ready' : ''}>{stateLabel}</span>
                      </div>

                      <p>
                        {isVictim
                          ? grudge.revengeReady
                            ? `${otherName} went bankrupt. Your window is open.`
                            : `${otherName} claimed ${grudge.originalClaimAmount} Aura from you.`
                          : `You claimed ${grudge.originalClaimAmount} Aura from ${otherName}.`}
                      </p>

                      <div className="grudge-card-meta">
                        <span><Clock3 size={12} /> {daysLeft(grudge.expiresAt)}d left</span>
                        {isVictim && !grudge.revengeReady && <span>Opens if they go bankrupt</span>}
                        {!isVictim && <span>Stay solvent</span>}
                      </div>
                    </div>

                    <div className="grudge-card-side">
                      <div className="grudge-card-amount">
                        <Flame size={14} strokeWidth={1.8} />
                        <strong>{grudge.originalClaimAmount}</strong>
                        <small>Aura</small>
                      </div>

                      {isVictim && grudge.revengeReady ? (
                        revengeAffordable ? (
                          <Button
                            variant="danger"
                            size="sm"
                            loading={busy === 'revenge-' + grudge.friendshipId}
                            onClick={() => revenge(grudge)}
                          >
                            Return the Favor · {grudge.revengeCost}
                          </Button>
                        ) : (
                          <span className="grudge-action-state">Need {grudge.revengeCost} Aura</span>
                        )
                      ) : (
                        <span className="grudge-action-state">
                          {isVictim ? 'Waiting on them' : 'Window active'}
                        </span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

      </section>

      <section className="you-wallet-area" aria-label="Your Aura and bank">
        <section className="profile-aura-area" aria-label="Your Aura">
          <div className="profile-aura-row">
            <div className="aura-balance-copy">
              <p className="eyebrow">Aura</p>
              <div className="aura-balance-line"><strong>{aura.balance}</strong><span>spendable</span></div>
              <small>Earned through play · {reputation.lifetimeEarned} lifetime</small>
            </div>
            <div className="aura-rank">
              <div><strong>{reputation.name}</strong><small>{reputation.nextRankAt ? reputation.nextRankAt - reputation.lifetimeEarned + ' to next rank' : 'Top Aura rank'}</small></div>
              <span className="aura-rank-progress" aria-label={(reputation.progress || 0) + '% to next Aura rank'}><i style={{ width: (reputation.progress || 0) + '%' }} /></span>
              <Zap size={18} strokeWidth={1.6} />
            </div>
          </div>

        </section>

        {aura.gameRewards && <PlayRewards data={aura.gameRewards} onPlay={() => onNavigate?.('arena', { section: 'duels' })} />}
        <AuraBank userId={userId} walletBalance={aura.balance} onChanged={() => void refresh()} onExploreDuo={() => onNavigate?.('contracts')} />
        <section className="you-section you-secondary-section">
          <div className="you-section-heading"><div><h2>Aura history</h2></div></div>
          <div className="transaction-list">
            {aura.history.length === 0 ? <p className="you-empty">No Aura activity yet.</p> : aura.history.slice(0, 8).map((transaction) => (
              <div className="transaction-row" key={transaction._id}>
                <div><strong>{transaction.description}</strong><span>{new Date(transaction.createdAt).toLocaleDateString()}</span></div>
                <b className={transaction.amount >= 0 ? 'positive' : 'negative'}>{transaction.amount >= 0 ? '+' : ''}{transaction.amount}</b>
              </div>
            ))}
          </div>
        </section>

      </section>

      <section className="you-section you-secondary-section you-privacy-area" aria-label="Privacy and safety">
        <div className="you-section-heading"><div><h2>Privacy &amp; safety</h2></div></div>
        {user.publicMask && (
          <div className="quiet-identity-card" aria-label="Your public veil">
            <UserAvatar person={user.publicMask} size="md" decorative />
            <div className="quiet-identity-copy">
              <span className="quiet-identity-label">Your public veil</span>
              <strong>{user.publicMask.displayName}</strong>
              <small>Outside your Circle, strangers on Open Tables, Arena, and Around Hakoware see this codename and sigil. Your real name and photo unlock only for accepted connections and Duos.</small>
            </div>
          </div>
        )}
        <button className="privacy-row" type="button" onClick={toggleShameBoard} disabled={savingPrivacy} aria-pressed={appearsOnShameBoard}>
          <span className="privacy-icon">{appearsOnShameBoard ? <Eye size={18} strokeWidth={1.6} /> : <EyeOff size={18} strokeWidth={1.6} />}</span>
          <span className="privacy-copy"><strong>Appear on the Shame Board</strong><small>{appearsOnShameBoard ? 'If you become bankrupt, the Arena can show your public debt total.' : 'Your bankruptcy stays out of the public ranking.'}</small></span>
          <span className={'privacy-switch ' + (appearsOnShameBoard ? 'on' : '')} aria-hidden="true"><i /></span>
        </button>
        <BlockedPeople variant="settings" />
      </section>

      <section className="you-section you-secondary-section account-section" aria-label="Account settings">
        <div className="you-section-heading"><div><h2>Settings</h2></div></div>
        <GameSoundSettings userId={String(userId)} />
        <button className="account-logout-row" type="button" onClick={logout}>
          <span className="account-logout-icon"><LogOut size={18} strokeWidth={1.6} /></span>
          <span className="account-logout-copy"><strong>Sign out</strong><small>End this session on this device.</small></span>
          <span className="account-logout-label">Sign out</span>
        </button>
      </section>
    </div>
  );
};
