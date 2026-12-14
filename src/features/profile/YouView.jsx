import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, LogOut, Zap } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../lib/api';
import { getYouSnapshot, peekYouSnapshot } from '../../services/prefetchService';
import { prepareAvatarImage } from '../../lib/avatarImage';
import { UserAvatar } from '../../shared/components/UserAvatar';
import { DuoIdentity } from '../../shared/components/DuoIdentity';
import { PageHeading } from '../../shared/components/PageHeading';
import { ProfileShowcase } from './ProfileShowcase';
import { GameSoundSettings } from './GameSoundSettings';
import { ChatSizeSettings } from './ChatSizeSettings';
import { MessageNotificationSettings } from '../notifications/components/MessageNotificationSettings';
import { BlockedPeople } from '../people/BlockedPeople';
import { useLanguage } from '../../i18n/LanguageContext';
import { LanguageToggle } from '../../i18n/LanguageToggle';
import './YouView.css';

export const YouView = ({ friendships, showToast, onNavigate }) => {
  const { user, refreshUser, refreshBootstrap, logout } = useAuth();
  const { lang, isZh, t } = useLanguage();
  const cachedYou = peekYouSnapshot();
  const [aura, setAura] = useState(cachedYou?.aura || {
    balance: Number(user.auraBalance) || 0,
    history: [],
    totalEarned: 0,
    totalSpent: 0,
    reputation: { name: 'Spark', lifetimeEarned: 0, nextRankAt: 250, progress: 0 }
  });
  const [busy, setBusy] = useState(null);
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

  const strongest = useMemo(
    () => friendships.reduce((best, item) => ((item.duoLevel || 1) > (best?.duoLevel || 0) ? item : best), null),
    [friendships]
  );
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
      showToast?.(t('Avatar updated.'), 'SUCCESS');
    } catch (error) {
      showToast?.(error.message || t('Could not update avatar'), 'ERROR');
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
      showToast?.(t('Avatar removed.'), 'SUCCESS');
    } catch (error) {
      showToast?.(error.message || t('Could not remove avatar'), 'ERROR');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="you-view">
      <PageHeading title={t('You')} />
      <section className="profile-section" aria-label={t('Your profile')}>
        <div className="profile-identity" data-profile-decoration={user.profileDecoration || 'none'}>
          <div className="profile-avatar-control">
            <button
              type="button"
              className="profile-avatar-button"
              onClick={() => avatarInputRef.current?.click()}
              disabled={busy === 'avatar' || busy === 'avatar-remove'}
              aria-label={user.avatar ? t('Change photo') : t('Add photo')}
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
            <p>{user.username ? '@' + user.username : t('Hakoware player')}</p>
            <div className="identity-photo-actions">
              <button type="button" onClick={() => avatarInputRef.current?.click()} disabled={busy === 'avatar' || busy === 'avatar-remove'}>
                {busy === 'avatar' ? t('Preparing…') : user.avatar ? t('Change photo') : t('Add photo')}
              </button>
              {user.avatar && (
                <button type="button" className="remove" onClick={removeAvatar} disabled={busy === 'avatar' || busy === 'avatar-remove'}>
                  {busy === 'avatar-remove' ? t('Removing…') : t('Remove')}
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="you-style-area" aria-label={t('Your look')}>
        <ProfileShowcase user={user} onChanged={async () => { await refreshBootstrap(); await refresh({ silent: true }); }} />
      </section>

      <section className="you-play-area" aria-label={t('Your table')}>
        <div className="you-section-heading you-duo-heading">
          <div><h2>{t('Your table')}</h2></div>
          <button type="button" className="people-text-button" onClick={() => onNavigate?.('contracts')}>{t('Manage seats')}</button>
        </div>
        <div className={`you-duo-overview ${strongest ? '' : 'is-empty'}`}>
          {strongest && (
            <DuoIdentity friendship={strongest} userId={userId} variant="card">
              <button type="button" className="you-duo-open" onClick={() => onNavigate?.('friend', { contractKey: strongest.contractKey })}>
                {t('Open your strongest Duo')}
              </button>
            </DuoIdentity>
          )}
          <dl className="you-duo-summary" aria-label={t('Your table')}>
            <div><dt>{t('Seats filled')}</dt><dd>{friendships.length}/8</dd></div>
            <div><dt>{t('Duo XP')}</dt><dd>{totalDuoXP}</dd></div>
            <div><dt>{t('Aura')}</dt><dd>{aura.balance}</dd></div>
          </dl>
        </div>
      </section>

      <section className="you-wallet-area" aria-label={t('Aura')}>
        <section className="profile-aura-area" aria-label={t('Aura balance')}>
          <div className="profile-aura-row">
            <div className="aura-balance-copy">
              <p className="eyebrow">{t('Aura')}</p>
              <div className="aura-balance-line"><strong>{aura.balance}</strong><span>{t('spendable on themes & Duo gifts')}</span></div>
              <small>{isZh ? `通过见面、桌游与打卡获得 · 累计 ${reputation.lifetimeEarned}` : `Earned from hangouts, games & check-ins · ${reputation.lifetimeEarned} lifetime`}</small>
            </div>
            <div className="aura-rank">
              <div><strong>{reputation.name}</strong><small>{reputation.nextRankAt ? (isZh ? `距下一段位还差 ${reputation.nextRankAt - reputation.lifetimeEarned}` : `${reputation.nextRankAt - reputation.lifetimeEarned} to next rank`) : t('Top Aura rank')}</small></div>
              <span className="aura-rank-progress" aria-label={(reputation.progress || 0) + '%'}><i style={{ width: (reputation.progress || 0) + '%' }} /></span>
              <Zap size={18} strokeWidth={1.6} />
            </div>
          </div>
        </section>

        {(aura.history || []).length > 0 && (
          <section className="you-section you-secondary-section">
            <div className="you-section-heading"><div><h2>{t('Recent Aura')}</h2></div></div>
            <div className="transaction-list">
              {aura.history.slice(0, 6).map((transaction) => (
                <div className="transaction-row" key={transaction._id}>
                  <div><strong>{transaction.description}</strong><span>{new Date(transaction.createdAt).toLocaleDateString(lang === 'zh' ? 'zh-CN' : undefined)}</span></div>
                  <b className={transaction.amount >= 0 ? 'positive' : 'negative'}>{transaction.amount >= 0 ? '+' : ''}{transaction.amount}</b>
                </div>
              ))}
            </div>
          </section>
        )}
      </section>

      <section className="you-section you-secondary-section you-privacy-area" aria-label={t('Privacy & safety')}>
        <div className="you-section-heading"><div><h2>{t('Privacy & safety')}</h2></div></div>
        {user.publicMask && (
          <div className="quiet-identity-card" aria-label={t('Your quiet veil')}>
            <UserAvatar person={user.publicMask} size="md" decorative />
            <div className="quiet-identity-copy">
              <span className="quiet-identity-label">{t('Your quiet veil')}</span>
              <strong>{user.publicMask.displayName}</strong>
              <small>{t('Strangers at the Stranger Table or Card Table see only this veil. Your real name and photo unlock only when you both save a seat.')}</small>
            </div>
          </div>
        )}
        <BlockedPeople variant="settings" />
      </section>

      <section className="you-section you-secondary-section account-section" aria-label={t('Settings')}>
        <div className="you-section-heading"><div><h2>{t('Settings')}</h2></div></div>
        <LanguageToggle variant="card" />
        <ChatSizeSettings />
        <MessageNotificationSettings userId={String(userId)} showToast={showToast} />
        <GameSoundSettings userId={String(userId)} />
        <button className="account-logout-row" type="button" onClick={logout}>
          <span className="account-logout-icon"><LogOut size={18} strokeWidth={1.6} /></span>
          <span className="account-logout-copy"><strong>{t('Sign out')}</strong><small>{t('End this session on this device.')}</small></span>
          <span className="account-logout-label">{t('Sign out')}</span>
        </button>
      </section>
    </div>
  );
};
