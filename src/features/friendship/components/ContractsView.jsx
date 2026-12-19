import React, { useEffect, useMemo, useState } from 'react';
import { Check, Clock3, Dice5, Mail, Plus, Search, Swords, X } from 'lucide-react';
import { Button } from '../../../shared/components/Button';
import { FriendCard } from './FriendCard';
import { PageHeading } from '../../../shared/components/PageHeading';
import { UserAvatar } from '../../../shared/components/UserAvatar';
import { respondToInvitation } from '../../../services/friendshipService';
import { getBankruptPartner, getContractSides } from '../contractState';
import { circleRoster, filterCircleRoster } from '../../../lib/circleRoster';
import { useLanguage } from '../../../i18n/LanguageContext';
import './ContractsView.css';
import './DuoCare.css';

const FALLBACK_NAMES = {
  DONT_GHOST: "Don't Ghost Me",
  GYM_PACT: 'Gym Pact',
  STUDY_ARC: 'Study Arc',
  LOCK_IN: '30-Day Lock-In',
  LONG_DISTANCE: 'Long Distance',
  BUILD_IN_PUBLIC: 'Build in Public',
  CHAOS: 'Chaos Contract',
  CUSTOM: 'Custom'
};

export const ContractsView = ({ user, friendships, pendingReceived, pendingSent, pendingExternal = [], templates = [], openSeat = null, onAction, onAddFriend, onRefresh, onNavigate, showToast, socialContracts = {}, socialStatus = 'ready', onOpenFriend, onAcceptedFriend }) => {
  const { isZh, t } = useLanguage();
  const [respondingId, setRespondingId] = useState(null);
  const [query, setQuery] = useState(''), [filter, setFilter] = useState('all'), [now, setNow] = useState(Date.now);
  const userId = user.uid || user.id || user._id;
  useEffect(() => { setQuery(''); setFilter('all'); setNow(Date.now()); }, [userId]);
  useEffect(() => { const timer = setInterval(() => { if (document.visibilityState === 'visible') setNow(Date.now()); }, 60000); return () => clearInterval(timer); }, []);
  const waitingOnThem = pendingSent.length + pendingExternal.length;
  const activeSeatIds = useMemo(
    () => new Set((openSeat?.seats || []).filter((seat) => seat?.activeUntil && new Date(seat.activeUntil).getTime() > now).map((seat) => String(seat.friendshipId))),
    [openSeat?.seats, now]
  );
  const modeNames = useMemo(() => Object.fromEntries(templates.map((item) => [item.id, item.name])), [templates]);
  const modeName = (id) => modeNames[id] || FALLBACK_NAMES[id] || FALLBACK_NAMES.DONT_GHOST;
  const completeSeasons = friendships.filter((item) => item.season?.status === 'COMPLETE').length;
  const chaosContracts = friendships.filter((item) => item.templateId === 'CHAOS').length;
  const bankruptPartners = friendships.filter((item) => getBankruptPartner(item, userId)).length;
  const roster = useMemo(() => circleRoster(friendships, userId, socialContracts, now), [friendships, userId, socialContracts, now]);
  const visible = filterCircleRoster(roster, query, filter);
  const updatesUnavailable = filter === 'unread' && socialStatus !== 'ready';
  const resetFilters = () => { setQuery(''); setFilter('all'); };

  const respond = async (friendship, action) => {
    const id = friendship._id || friendship.id;
    setRespondingId(id);
    const result = await respondToInvitation(id, action);
    if (result.success) {
      showToast?.(action === 'ACCEPT' ? 'Season 1 started' : 'Challenge declined', 'SUCCESS');
      const refreshedContracts = await onRefresh();
      if (action === 'ACCEPT') {
        if (onAcceptedFriend) onAcceptedFriend(friendship, refreshedContracts);
        else onNavigate?.('home');
      }
    } else {
      showToast?.(result.error || 'Could not update contract', 'ERROR');
    }
    setRespondingId(null);
  };

  return (
    <div className="contracts-view">
      <PageHeading title={t('Circle')}>
        <Button variant="aura" icon={Plus} onClick={onAddFriend}>{t('New Duo')}</Button>
      </PageHeading>
      {pendingReceived.length > 0 && (
        <section className="contract-section priority-invites">
          <div className="contract-section-title"><h2>{t('Challenges')}</h2><span>{pendingReceived.length}</span></div>
          <div className="invite-list">
            {pendingReceived.map((friendship) => {
              const inviter = friendship.user1;
              const id = friendship._id || friendship.id;
              const chaos = friendship.templateId === 'CHAOS';
              return (
                <article className={`invite-card ${chaos ? 'chaos' : ''}`} key={id}>
                  <div className="invite-avatar">{chaos ? <Dice5 size={18} /> : inviter?.displayName?.[0]?.toUpperCase() || '?'}</div>
                  <div className="invite-copy">
                    <strong>{inviter?.displayName || t('Someone')}</strong>
                    <span>{inviter?.username ? `@${inviter.username} · ` : ''}{t(modeName(friendship.templateId))} · {friendship.user2Perspective?.limit || 7}d</span>
                  </div>
                  <div className="invite-actions">
                    <button className="invite-action decline" disabled={respondingId === id} onClick={() => respond(friendship, 'DECLINE')} aria-label={t('Decline')}><X size={17} /></button>
                    <button className="invite-action accept" disabled={respondingId === id} onClick={() => respond(friendship, 'ACCEPT')} aria-label={t('Accept')}><Check size={17} /></button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <div className="contracts-meta" aria-label={t('Circle')}>
        <span><b>{friendships.length}</b> {t('Active')}</span>
        {completeSeasons > 0 && <span><b>{completeSeasons}</b> {t('Recap')}</span>}
        {bankruptPartners > 0 && <span className="danger"><b>{bankruptPartners}</b> {isZh ? '待恢复' : `bankrupt partner${bankruptPartners === 1 ? '' : 's'}`}</span>}
        {chaosContracts > 0 && <span><b>{chaosContracts}</b> {t('Chaos')}</span>}
      </div>

      <section className="your-table-card" aria-label={t('Your table')}>
        <div className="your-table-head">
          <div>
            <h2>{t('Your table')}</h2>
            <p>{t('Small by design so every person counts. Keep the people you actually want to show up for.')}</p>
          </div>
          <span className="your-table-count">
            {friendships.length <= 8 ? t('{count} of 8 seats', { count: friendships.length }) : t('{count} at your table', { count: friendships.length })}
          </span>
        </div>
        <div className="your-table-seats">
          {Array.from({ length: Math.max(8, friendships.length) }).map((_, index) => {
            const seatFriend = friendships[index];
            if (seatFriend) {
              const { partner } = getContractSides(seatFriend, userId);
              const firstName = (partner?.displayName || t('Friend')).trim().split(/\s+/)[0];
              const seatActive = activeSeatIds.has(String(seatFriend._id || seatFriend.id));
              return (
                <button
                  type="button"
                  key={seatFriend._id || seatFriend.id}
                  className={`table-seat is-filled ${seatActive ? 'is-at-table' : ''}`}
                  aria-label={seatActive ? `${partner?.displayName || t('Your friend')} · ${t('At the table')}` : (partner?.displayName || t('Your friend'))}
                  onClick={() => onOpenFriend(seatFriend)}
                >
                  {seatActive && <i className="table-seat-warm-dot" aria-hidden="true" />}
                  <UserAvatar person={partner} size="sm" decorative />
                  <span>{firstName}</span>
                </button>
              );
            }
            return (
              <button
                type="button"
                key={`open-seat-${index}`}
                className="table-seat is-open"
                aria-label={t('Open seat')}
                onClick={onAddFriend}
              >
                <span className="table-seat-plus" aria-hidden="true"><Plus size={15} /></span>
                <span>{t('Open seat')}</span>
              </button>
            );
          })}
        </div>
      </section>


      {waitingOnThem > 0 && (
        <section className="contract-section compact-section">
          <div className="contract-section-title"><h2>{t('Waiting')}</h2><span>{waitingOnThem}</span></div>
          <div className="sent-list">
            {pendingSent.map((friendship) => (
              <div className="sent-row" key={friendship._id || friendship.id}>
                <Clock3 size={15} strokeWidth={1.8} />
                <div><span>{friendship.user2?.displayName || friendship.user2DisplayName}</span><small>{friendship.user2?.username ? `@${friendship.user2.username} · ` : ''}{t(modeName(friendship.templateId))}</small></div>
                <b>{t('Pending')}</b>
              </div>
            ))}
            {pendingExternal.map((invite) => (
              <div className="sent-row" key={invite.id}>
                <Mail size={15} strokeWidth={1.8} />
                <div><span>{invite.recipientEmail}</span><small>{t(modeName(invite.templateId))}</small></div>
                <b>{t('Invite sent')}</b>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="contract-section active-contract-section">
        {friendships.length > 0 && <div className="circle-roster-tools"><div className="circle-search"><Search size={17} aria-hidden="true" /><input type="search" aria-label={t('Name, @handle or Duo')} placeholder={t('Name, @handle or Duo')} value={query} onChange={event => setQuery(event.target.value)} />{query && <button type="button" aria-label={t('Clear')} onClick={() => setQuery('')}><X size={17} /></button>}</div><div className="circle-roster-filters" role="group" aria-label={t('Circle')}>{[{ id:'all', label:t('All'), count:roster.length }, { id:'unread', label:t('Unread'), count:socialStatus === 'ready' ? roster.filter(row => row.unread).length : null }, { id:'due', label:t('Check-in due'), count:roster.filter(row => row.due).length }].map(item => <button type="button" key={item.id} aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}>{item.label}{item.count !== null && <span>{item.count}</span>}</button>)}</div></div>}
        <div className="contract-section-title"><h2>{filter === 'unread' ? t('Unread') : filter === 'due' ? t('Check-in due') : t('Active')}</h2><span aria-live="polite">{updatesUnavailable ? socialStatus === 'loading' ? t('Loading…') : t('Unavailable') : visible.length}{!updatesUnavailable && query.trim() && ` / ${friendships.length}`}</span></div>
        {friendships.length === 0 ? (
          <div className="contracts-empty"><Swords size={28} strokeWidth={1.6} /><h2>{t('It starts with one person.')}</h2><p>{t('Invite a friend and pick a rhythm you can both keep.')}</p><Button variant="aura" icon={Plus} onClick={onAddFriend}>{t('Invite your person')}</Button></div>
        ) : updatesUnavailable ? <div className="circle-roster-empty" role="status"><p>{socialStatus === 'loading' ? t('Loading…') : t('Unavailable')}</p><button type="button" onClick={() => setFilter('all')}>{t('Show all friends')}</button></div> : !visible.length ? <div className="circle-roster-empty" role="status"><h3>{query.trim() ? t('No matching Duos.') : filter === 'unread' ? t('You’re caught up.') : t('No check-ins due.')}</h3><p>{query.trim() ? t('Try a name, handle or your Duo’s name.') : filter === 'unread' ? t('New updates from your people will appear here.') : t('Your shared spaces are still ready to open.')}</p><button type="button" onClick={resetFilters}>{t('Show all friends')}</button></div> : (
          <div className="contracts-grid">
            {visible.map(({ friendship }) => (
              <FriendCard
                key={friendship._id || friendship.id}
                friendship={friendship}
                currentUserId={userId}
                onAction={onAction}
                socialState={socialContracts?.[friendship._id || friendship.id]}
                socialStatus={socialStatus}
                onOpen={onOpenFriend}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
