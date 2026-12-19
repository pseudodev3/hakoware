import React, { useEffect, useMemo, useState } from 'react';
import { Bell, Coffee, Sparkles, X } from 'lucide-react';
import { UserAvatar } from '../../shared/components/UserAvatar';
import { closeMySeat, joinFriendSeat, openMySeat } from '../../services/openSeatService';
import { useLanguage } from '../../i18n/LanguageContext';
import './AtTheTableBar.css';

const DEFAULT_TAGS = [
  { id: 'WALKING', label: 'Walking, up for a call' },
  { id: 'UNWINDING', label: 'Just unwinding' },
  { id: 'COFFEE_BREAK', label: 'Coffee break' },
  { id: 'QUICK_GAME', label: 'Down for a quick game' },
  { id: 'QUIET_COMPANY', label: 'Quiet company' }
];

const DURATIONS = [20, 30, 45];

const minutesLeft = (iso, nowMs) => {
  if (!iso) return 0;
  const diff = new Date(iso).getTime() - nowMs;
  if (Number.isNaN(diff) || diff <= 0) return 0;
  return Math.max(1, Math.ceil(diff / 60000));
};

export const AtTheTableBar = ({
  openSeat = null,
  friendships = [],
  onOpenSeatChange,
  onOpenFriend,
  onRefresh,
  showToast
}) => {
  const { t } = useLanguage();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedTag, setSelectedTag] = useState('UNWINDING');
  const [duration, setDuration] = useState(30);
  const [note, setNote] = useState('');
  const [quietNudge, setQuietNudge] = useState(false);
  const [busy, setBusy] = useState(false);
  const [joiningId, setJoiningId] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const tags = openSeat?.tags?.length ? openSeat.tags : DEFAULT_TAGS;
  const selfSeat = openSeat?.self && minutesLeft(openSeat.self.activeUntil, nowMs) > 0 ? openSeat.self : null;
  const friendSeats = useMemo(
    () => (openSeat?.seats || []).filter((seat) => minutesLeft(seat.activeUntil, nowMs) > 0),
    [openSeat?.seats, nowMs]
  );

  useEffect(() => {
    if (!selfSeat && friendSeats.length === 0) return undefined;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') setNowMs(Date.now());
    }, 30000);
    return () => window.clearInterval(timer);
  }, [selfSeat, friendSeats.length]);

  const handleOpenSeat = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const next = await openMySeat({
        durationMinutes: duration,
        tag: selectedTag,
        note: note.trim(),
        quietNudge
      });
      setNowMs(Date.now());
      onOpenSeatChange?.(next);
      setDrawerOpen(false);
      setNote('');
      showToast?.(
        next?.nudgedCount > 0
          ? t('Seat open for {mins}m. Active Duos got a quiet nudge.', { mins: duration })
          : t('Seat open for {mins}m. Clears silently when time is up.', { mins: duration }),
        'SUCCESS'
      );
    } catch (err) {
      showToast?.(err?.message || t('Could not open your seat right now.'), 'ERROR');
    } finally {
      setBusy(false);
    }
  };

  const handleStepAway = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const next = await closeMySeat();
      onOpenSeatChange?.(next);
    } catch (err) {
      showToast?.(err?.message || t('Could not clear your seat right now.'), 'ERROR');
    } finally {
      setBusy(false);
    }
  };

  const handlePullUpChair = async (seat) => {
    if (joiningId) return;
    const match = friendships.find((f) => String(f._id || f.id) === String(seat.friendshipId));
    setJoiningId(seat.friendshipId);
    try {
      const res = await joinFriendSeat(seat.friendshipId);
      if (res?.warmSeatAwarded) {
        showToast?.(
          res.debtForgiven
            ? t('Warm Seat with {name} · +{xp} Duo XP & 1d debt eased', { name: seat.displayName, xp: res.xpAwarded || 10 })
            : t('Warm Seat with {name} · +{xp} Duo XP', { name: seat.displayName, xp: res.xpAwarded || 10 }),
          'SUCCESS'
        );
        void onRefresh?.();
      }
      if (match) onOpenFriend?.(match);
    } catch {
      if (match) onOpenFriend?.(match);
    } finally {
      setJoiningId(null);
    }
  };

  const selfMins = selfSeat ? minutesLeft(selfSeat.activeUntil, nowMs) : 0;

  return (
    <section
      className={`at-table-bar ${selfSeat ? 'is-self-seated' : ''} ${friendSeats.length > 0 ? 'has-friends' : ''}`}
      aria-label={t('At the table')}
    >
      <div className="at-table-row">
        <div className="at-table-lead">
          <span className={`at-table-cup ${selfSeat || friendSeats.length > 0 ? 'is-warm' : ''}`} aria-hidden="true">
            <Coffee size={16} strokeWidth={1.9} />
          </span>
          <div className="at-table-copy">
            {selfSeat ? (
              <>
                <div className="at-table-title-line">
                  <strong>{t('You’re at the table')}</strong>
                  <span className="at-table-timer">{t('{mins}m left', { mins: selfMins })}</span>
                </div>
                <p>
                  {t(selfSeat.tagLabel)}
                  {selfSeat.note ? ` · “${selfSeat.note}”` : ''}
                </p>
              </>
            ) : friendSeats.length > 0 ? (
              <>
                <div className="at-table-title-line">
                  <strong>
                    {friendSeats.length === 1
                      ? t('{name} is at the table', { name: friendSeats[0].displayName })
                      : t('{count} friends at the table', { count: friendSeats.length })}
                  </strong>
                  <span className="at-table-quiet-tag">{t('Open seat')}</span>
                </div>
                <p>{t('Pull up a chair while they’re around. 100% penalty-free.')}</p>
              </>
            ) : (
              <>
                <div className="at-table-title-line">
                  <strong>{t('At the table')}</strong>
                  <span className="at-table-quiet-tag">{t('Open seat')}</span>
                </div>
                <p>{t('Leave your seat open for 20-45m. No debt, clears silently.')}</p>
              </>
            )}
          </div>
        </div>

        <div className="at-table-actions">
          {selfSeat ? (
            <button
              type="button"
              className="at-table-btn is-quiet"
              disabled={busy}
              onClick={() => void handleStepAway()}
            >
              {t('Step away')}
            </button>
          ) : (
            <button
              type="button"
              className={`at-table-btn ${drawerOpen ? 'is-quiet' : 'is-warm'}`}
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen((open) => !open)}
            >
              {drawerOpen ? <X size={14} aria-hidden="true" /> : <Coffee size={14} aria-hidden="true" />}
              <span>{drawerOpen ? t('Close') : t('Sit down')}</span>
            </button>
          )}
        </div>
      </div>

      {drawerOpen && !selfSeat && (
        <form className="at-table-drawer" onSubmit={handleOpenSeat}>
          <div className="at-table-tags" role="group" aria-label={t('What are you up for?')}>
            {tags.map((item) => (
              <button
                type="button"
                key={item.id}
                className={`at-table-chip ${selectedTag === item.id ? 'is-active' : ''}`}
                aria-pressed={selectedTag === item.id}
                onClick={() => setSelectedTag(item.id)}
              >
                {t(item.label)}
              </button>
            ))}
          </div>

          <div className="at-table-controls">
            <div className="at-table-durations" role="group" aria-label={t('How long?')}>
              {DURATIONS.map((mins) => (
                <button
                  type="button"
                  key={mins}
                  className={`at-table-dur ${duration === mins ? 'is-active' : ''}`}
                  aria-pressed={duration === mins}
                  onClick={() => setDuration(mins)}
                >
                  {t('{mins}m', { mins })}
                </button>
              ))}
            </div>

            <input
              type="text"
              className="at-table-note"
              maxLength={60}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('Optional short note (e.g. grabbing coffee)…')}
              aria-label={t('Optional short note')}
            />
          </div>

          <div className="at-table-foot">
            <label className="at-table-nudge">
              <input
                type="checkbox"
                checked={quietNudge}
                onChange={(e) => setQuietNudge(e.target.checked)}
              />
              <Bell size={13} aria-hidden="true" />
              <span>{t('Quietly nudge active Duos')}</span>
            </label>

            <button type="submit" className="at-table-submit" disabled={busy}>
              {busy ? t('Opening…') : t('Open seat · {mins}m', { mins: duration })}
            </button>
          </div>
        </form>
      )}

      {friendSeats.length > 0 && (
        <div className="at-table-friends" role="list" aria-label={t('Friends at the table')}>
          {friendSeats.map((seat) => {
            const mins = minutesLeft(seat.activeUntil, nowMs);
            const isJoining = joiningId === seat.friendshipId;
            return (
              <div className="at-table-friend" role="listitem" key={seat.friendshipId}>
                <div className="at-table-friend-id">
                  <div className="at-table-friend-avatar">
                    <UserAvatar person={seat} size="sm" decorative />
                    <span className="at-table-friend-dot" aria-hidden="true" />
                  </div>
                  <div className="at-table-friend-meta">
                    <div className="at-table-friend-name">
                      <strong>{seat.displayName}</strong>
                      <span>{t('{mins}m left', { mins })}</span>
                    </div>
                    <small>
                      {t(seat.tagLabel)}
                      {seat.note ? ` · “${seat.note}”` : ''}
                    </small>
                  </div>
                </div>
                <button
                  type="button"
                  className="at-table-join-btn"
                  disabled={Boolean(joiningId)}
                  onClick={() => void handlePullUpChair(seat)}
                >
                  {!seat.warmSeatClaimedToday && <Sparkles size={13} aria-hidden="true" />}
                  <span>{isJoining ? t('Joining…') : t('Pull up a chair')}</span>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
