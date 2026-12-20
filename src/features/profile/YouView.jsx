import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, Pencil, X, Zap } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../lib/api';
import { getYouSnapshot, peekYouSnapshot } from '../../services/prefetchService';
import { prepareAvatarImage } from '../../lib/avatarImage';
import { UserAvatar } from '../../shared/components/UserAvatar';
import { DuoIdentity } from '../../shared/components/DuoIdentity';
import { TableInviteCard } from '../../shared/components/TableInviteCard';
import { ProfileShowcase } from './ProfileShowcase';
import { useLanguage } from '../../i18n/LanguageContext';
import './YouView.css';

export const YouView = ({ friendships, showToast, onNavigate }) => {
  const { user, refreshUser, refreshBootstrap } = useAuth();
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
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(user.displayName || '');
  const [auraFilter, setAuraFilter] = useState('all');
  const [showAllAura, setShowAllAura] = useState(false);
  const avatarInputRef = useRef(null);
  const nameInputRef = useRef(null);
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
  useEffect(() => {
    if (!editingName) setNameDraft(user.displayName || '');
  }, [user.displayName, editingName]);

  const strongest = useMemo(
    () => friendships.reduce((best, item) => ((item.duoLevel || 1) > (best?.duoLevel || 0) ? item : best), null),
    [friendships]
  );
  const totalDuoXP = friendships.reduce((sum, item) => sum + (item.duoXP || 0), 0);
  const reputation = aura.reputation || { name: 'Spark', lifetimeEarned: aura.totalEarned || 0, nextRankAt: null, progress: 0 };
  const allHistory = useMemo(() => (Array.isArray(aura.history) ? aura.history : []), [aura.history]);
  const filteredHistory = useMemo(() => {
    if (auraFilter === 'earned') return allHistory.filter((item) => Number(item.amount) >= 0);
    if (auraFilter === 'spent') return allHistory.filter((item) => Number(item.amount) < 0);
    return allHistory;
  }, [allHistory, auraFilter]);
  const visibleHistory = showAllAura ? filteredHistory : filteredHistory.slice(0, 10);
  const formatTxDate = (value) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    }).format(date);
  };

  const startEditName = () => {
    setNameDraft(user.displayName || '');
    setEditingName(true);
    requestAnimationFrame(() => nameInputRef.current?.focus());
  };

  const saveDisplayName = async (event) => {
    event.preventDefault();
    const clean = nameDraft.replace(/\s+/g, ' ').trim();
    if (clean.length < 2) return;
    if (clean === user.displayName) {
      setEditingName(false);
      return;
    }
    setBusy('name');
    try {
      await api.patch('/users/me', { displayName: clean });
      await refreshUser();
      await refreshBootstrap();
      setEditingName(false);
      showToast?.(t('Display name updated.'), 'SUCCESS');
    } catch (error) {
      showToast?.(error.message || t('Could not update display name.'), 'ERROR');
    } finally {
      setBusy(null);
    }
  };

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
            {editingName ? (
              <form className="identity-name-form" onSubmit={saveDisplayName}>
                <input
                  ref={nameInputRef}
                  type="text"
                  minLength={2}
                  maxLength={32}
                  aria-label={t('Display name')}
                  value={nameDraft}
                  onChange={(event) => setNameDraft(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Escape') setEditingName(false); }}
                  disabled={busy === 'name'}
                  required
                />
                <button type="submit" className="identity-name-btn is-save" disabled={busy === 'name' || nameDraft.replace(/\s+/g, ' ').trim().length < 2} aria-label={t('Save')}>
                  <Check size={16} />
                </button>
                <button type="button" className="identity-name-btn" disabled={busy === 'name'} onClick={() => setEditingName(false)} aria-label={t('Cancel')}>
                  <X size={16} />
                </button>
              </form>
            ) : (
              <div className="identity-name-row">
                <h2>{user.displayName}</h2>
                <button
                  type="button"
                  className="identity-edit-trigger"
                  onClick={startEditName}
                  aria-label={t('Edit display name')}
                  title={t('Edit display name')}
                >
                  <Pencil size={14} strokeWidth={1.85} />
                </button>
              </div>
            )}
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

        <dl className="you-ledger-strip" aria-label={t('Your table')}>
          <div><dt>{t('Seats filled')}</dt><dd>{friendships.length}<span>/8</span></dd></div>
          <div><dt>{t('Duo XP')}</dt><dd>{totalDuoXP.toLocaleString()}</dd></div>
          <div><dt>{t('Aura')}</dt><dd className="is-aura">{aura.balance.toLocaleString()}</dd></div>
        </dl>

        {user.username && (
          <TableInviteCard
            username={user.username}
            displayName={user.displayName}
            showToast={showToast}
          />
        )}
      </section>

      <section className="you-style-area" aria-label={t('Your look')}>
        <ProfileShowcase user={user} onChanged={async () => { await refreshBootstrap(); await refresh({ silent: true }); }} />
      </section>

      {strongest && (
        <section className="you-play-area" aria-label={t('Your table')}>
          <div className="you-section-heading you-duo-heading">
            <div><h2>{t('Your strongest Duo')}</h2></div>
            <button type="button" className="people-text-button" onClick={() => onNavigate?.('contracts')}>{t('Manage seats')}</button>
          </div>
          <div className="you-duo-feature">
            <DuoIdentity friendship={strongest} userId={userId} variant="card">
              <button type="button" className="you-duo-open" onClick={() => onNavigate?.('friend', { contractKey: strongest.contractKey })}>
                {t('Open your strongest Duo')}
              </button>
            </DuoIdentity>
          </div>
        </section>
      )}

      <section className="you-wallet-area" aria-label={t('Aura')}>
        <section className="profile-aura-area" aria-label={t('Aura balance')}>
          <div className="profile-aura-row">
            <div className="aura-balance-copy">
              <p className="eyebrow">{t('Aura')}</p>
              <div className="aura-balance-line"><strong>{aura.balance.toLocaleString()}</strong><span>{t('spendable on themes & Duo rituals')}</span></div>
              <small>{isZh ? `通过见面、桌游与打卡获得 · 累计 ${reputation.lifetimeEarned}` : `Earned from hangouts, games & check-ins · ${reputation.lifetimeEarned} lifetime`}</small>
            </div>
            <div className="aura-rank">
              <div><strong>{reputation.name}</strong><small>{reputation.nextRankAt ? (isZh ? `距下一段位还差 ${reputation.nextRankAt - reputation.lifetimeEarned}` : `${reputation.nextRankAt - reputation.lifetimeEarned} to next rank`) : t('Top Aura rank')}</small></div>
              <span className="aura-rank-progress" aria-label={(reputation.progress || 0) + '%'}><i style={{ width: (reputation.progress || 0) + '%' }} /></span>
              <Zap size={18} strokeWidth={1.6} />
            </div>
          </div>
        </section>

        {allHistory.length > 0 && (
          <section className="you-section you-secondary-section">
            <div className="you-aura-history-head">
              <div>
                <h2>{t('Recent Aura')}</h2>
                <p className="you-aura-totals">
                  <span className="is-earned">+{Number(aura.totalEarned || 0).toLocaleString()} {t('earned')}</span>
                  <span aria-hidden="true">·</span>
                  <span className="is-spent">-{Number(aura.totalSpent || 0).toLocaleString()} {t('spent')}</span>
                </p>
              </div>
              <div className="you-aura-filters" role="group" aria-label={t('Filter Aura history')}>
                {[
                  { id: 'all', label: t('All') },
                  { id: 'earned', label: t('Earned') },
                  { id: 'spent', label: t('Spent') }
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={auraFilter === opt.id ? 'is-active' : ''}
                    aria-pressed={auraFilter === opt.id}
                    onClick={() => { setAuraFilter(opt.id); setShowAllAura(false); }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {visibleHistory.length === 0 ? (
              <p className="you-empty">
                {auraFilter === 'spent' ? t('No Aura spent yet.') : t('No Aura activity yet.')}
              </p>
            ) : (
              <>
                <div className="transaction-list">
                  {visibleHistory.map((transaction) => {
                    const amount = Number(transaction.amount) || 0;
                    return (
                      <div className="transaction-row" key={transaction._id}>
                        <div>
                          <strong>{transaction.description}</strong>
                          <span>{formatTxDate(transaction.createdAt)}</span>
                        </div>
                        <b className={amount >= 0 ? 'positive' : 'negative'}>
                          {amount >= 0 ? '+' : ''}{amount.toLocaleString()}
                        </b>
                      </div>
                    );
                  })}
                </div>
                {filteredHistory.length > 10 && (
                  <button
                    type="button"
                    className="you-aura-more-btn"
                    onClick={() => setShowAllAura((open) => !open)}
                  >
                    {showAllAura
                      ? t('Show less')
                      : t('Show all ({count})', { count: filteredHistory.length })}
                  </button>
                )}
              </>
            )}
          </section>
        )}
      </section>
    </div>
  );
};
