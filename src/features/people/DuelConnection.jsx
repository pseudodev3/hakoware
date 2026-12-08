import { useEffect, useRef, useState } from 'react';
import { EyeOff, MessageCircle, Sparkles, UserCheck } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { UserAvatar } from '../../shared/components/UserAvatar';
import { people, connectionAction } from '../../services/peopleService';
import './People.css';

export const DuelConnection = ({
  person,
  connectionId = null,
  tableCode = null,
  peerId = null,
  onNavigate,
  onStatusChange,
  compact = false
}) => {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [justUnmasked, setJustUnmasked] = useState(false);
  const alive = useRef(false);
  const identityKey = connectionId || (tableCode && peerId ? `${tableCode}:${peerId}` : person?.username || person?.displayName);
  const personUsernameRef = useRef(person?.username);
  personUsernameRef.current = person?.username;

  useEffect(() => {
    alive.current = true;
    setData(null);
    setError('');
    setJustUnmasked(false);
    const loader = connectionId
      ? people.connection(connectionId)
      : tableCode && peerId
        ? people.tablePeer(tableCode, peerId)
        : personUsernameRef.current
          ? people.person(personUsernameRef.current)
          : null;
    if (!loader) return () => { alive.current = false; };
    loader
      .then((value) => { if (alive.current) setData(value); })
      .catch((err) => { if (alive.current) setError(err.message); });
    return () => { alive.current = false; };
  }, [identityKey, connectionId, tableCode, peerId, user._id, user.id, user.uid]);

  const act = async (action) => {
    if (busy || !data) return;
    setBusy(true);
    setError('');
    try {
      const target = data.connection || {
        id: connectionId || undefined,
        revision: 0,
        partner: person,
        tableCode,
        peerId
      };
      const connection = await connectionAction(String(user._id || user.id || user.uid), target, action);
      if (alive.current) {
        const revealedNow = action === 'ACCEPT' && connection?.status === 'CONNECTED' && !connection?.partner?.masked;
        if (revealedNow) setJustUnmasked(true);
        setData((current) => ({ ...current, person: connection?.partner || current.person, connection }));
        onStatusChange?.(connection);
      }
    } catch (err) {
      if (alive.current) setError(err.message);
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  if (!data && !error) return null;
  const conn = data?.connection;
  const partner = conn?.partner || data?.person || person;
  const status = conn?.status || 'NONE';

  if (!compact && status === 'CONNECTED' && !justUnmasked) return null;

  if (compact) {
    return (
      <aside className={`duel-connection is-compact ${justUnmasked ? 'is-unmasked' : ''}`}>
        <div className="duel-connection-compact-id">
          <UserAvatar person={partner} size="sm" decorative />
          <div>
            <h3>{partner.displayName}</h3>
            <small>
              {status === 'CONNECTED'
                ? (partner.username ? `@${partner.username}` : 'Connected')
                : partner.masked
                  ? 'Veiled player'
                  : (partner.username ? `@${partner.username}` : 'Hakoware player')}
            </small>
          </div>
        </div>
        {status === 'CONNECTED' ? (
          <button
            type="button"
            className="people-pill-button"
            onClick={() => onNavigate('contracts', { section: 'connections', connectionId: conn.id })}
          >
            <MessageCircle size={15} />
            <span>{justUnmasked ? 'Say hello' : 'Open conversation'}</span>
          </button>
        ) : status === 'PENDING' ? (
          conn.requestedByMe ? (
            <span className="duel-connection-status">Invitation sent</span>
          ) : (
            <button
              type="button"
              className="people-pill-button is-primary"
              disabled={busy}
              onClick={() => void act('ACCEPT')}
            >
              <UserCheck size={15} />
              <span>{busy ? 'Revealing…' : 'Accept & reveal'}</span>
            </button>
          )
        ) : (
          <button
            type="button"
            className="people-pill-button"
            disabled={!data || busy}
            onClick={() => void act('REQUEST')}
          >
            <span>{busy ? 'Sending…' : 'Stay in touch'}</span>
          </button>
        )}
        {error && <p role="alert" className="people-error">{error}</p>}
      </aside>
    );
  }

  if (status === 'CONNECTED' && justUnmasked) {
    return (
      <aside className="duel-connection unmask-reveal-card" aria-live="polite">
        <div className="unmask-card-head">
          <UserAvatar person={partner} size="lg" decorative />
          <div className="unmask-card-identity">
            <span className="quiet-identity-badge is-revealed">
              <Sparkles size={13} aria-hidden="true" />
              <span>Identities revealed</span>
            </span>
            <h2>You’re connected with {partner.displayName}.</h2>
            <p className="unmask-card-sub">
              {partner.maskName ? <>Previously veiled as <strong>{partner.maskName}</strong></> : null}
              {partner.maskName && partner.username ? ' — ' : null}
              {partner.username ? <span>@{partner.username}</span> : null}
            </p>
          </div>
        </div>
        <p className="unmask-card-copy">
          Your real names and photos are now shared just between the two of you. No feeds, no public followers.
        </p>
        <div className="duel-connection-actions">
          <button
            type="button"
            className="people-primary"
            onClick={() => onNavigate('contracts', { section: 'connections', connectionId: conn.id })}
          >
            <MessageCircle size={16} />
            <span>Open conversation</span>
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside className="duel-connection quiet-connect-card">
      <div className="quiet-connect-head">
        <UserAvatar person={partner} size="md" decorative />
        <div>
          {partner.masked && (
            <span className="quiet-identity-badge">
              <EyeOff size={12} aria-hidden="true" />
              <span>Veiled identity</span>
            </span>
          )}
          <h2>
            {status === 'PENDING'
              ? conn.requestedByMe
                ? 'Invitation sent.'
                : `${partner.displayName} wants to stay in touch.`
              : 'Good company? Stay in touch.'}
          </h2>
        </div>
      </div>
      <p>
        {status === 'PENDING'
          ? conn.requestedByMe
            ? `Waiting for ${partner.displayName}. Your real name and photo stay private until they accept.`
            : 'Accept to reveal your real names and open a quiet 1-on-1 conversation.'
          : 'Your real name and photo stay veiled until you both say yes.'}
      </p>
      <div className="duel-connection-actions">
        {status === 'PENDING' ? (
          conn.requestedByMe ? (
            <span className="duel-connection-status">Waiting on their reply</span>
          ) : (
            <button
              type="button"
              className="people-primary"
              disabled={busy}
              onClick={() => void act('ACCEPT')}
            >
              <UserCheck size={16} />
              <span>{busy ? 'Revealing…' : 'Accept & reveal'}</span>
            </button>
          )
        ) : (
          <button
            type="button"
            className="people-primary"
            disabled={!data || busy}
            onClick={() => void act('REQUEST')}
          >
            <span>{busy ? 'Sending…' : `Ask ${partner.displayName} to stay in touch`}</span>
          </button>
        )}
      </div>
      {error && <p role="alert" className="people-error">{error}</p>}
    </aside>
  );
};
