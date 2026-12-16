import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, DoorOpen, HeartHandshake, LoaderCircle, MessageCircle, Send } from 'lucide-react';
import {
  enterStrangerTable,
  getStrangerTable,
  keepStrangerAtTable,
  leaveStrangerTable,
  peekStrangerTable,
  sendStrangerMessage
} from '../../services/strangerTableService';
import { UserAvatar } from '../../shared/components/UserAvatar';
import { subscribeRealtime } from '../../lib/realtimeClient';
import { useLanguage } from '../../i18n/LanguageContext';
import './StrangerTable.css';

export const StrangerTable = ({ onOpenDuo, onRefresh }) => {
  const { isZh, t } = useLanguage();
  const [state, setState] = useState(() => peekStrangerTable() || null);
  const [draft, setDraft] = useState('');
  const [pendingMessages, setPendingMessages] = useState([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const aliveRef = useRef(true);
  const refreshedGradRef = useRef(null);
  const sendQueueRef = useRef([]);
  const drainingRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const next = await getStrangerTable();
      if (!aliveRef.current) return;
      setState(next);
      setError('');
      if (next?.status === 'GRADUATED' && next.friendshipId && refreshedGradRef.current !== next.friendshipId) {
        refreshedGradRef.current = next.friendshipId;
        void onRefresh?.();
      }
    } catch (err) {
      if (aliveRef.current) setError(err.message || t('Could not reach the table.'));
    }
  }, [onRefresh]);

  useEffect(() => {
    aliveRef.current = true;
    void load();
    return () => { aliveRef.current = false; };
  }, [load]);

  useEffect(() => {
    const active = state?.status === 'WAITING' || state?.status === 'CHATTING';
    const intervalMs = active ? 2500 : 15000;
    const poll = () => { if (document.visibilityState === 'visible') void load(); };
    const unsubscribe = subscribeRealtime(({ type, data }) => {
      if (!aliveRef.current) return;
      if (type === 'stranger:update' || (type === 'stream:ready' && data?.reconnected)) {
        void load();
      }
    });
    const timer = setInterval(poll, intervalMs);
    document.addEventListener('visibilitychange', poll);
    window.addEventListener('online', poll);
    return () => {
      unsubscribe();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
      window.removeEventListener('online', poll);
    };
  }, [state?.status, load]);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [state?.messages?.length, pendingMessages.length]);

  const act = async (key, fn) => {
    if (busy) return;
    setBusy(key);
    setError('');
    try {
      const next = await fn();
      if (!aliveRef.current) return;
      setState(next);
      if (next?.status === 'GRADUATED' && next.friendshipId) {
        refreshedGradRef.current = next.friendshipId;
        await onRefresh?.();
      }
    } catch (err) {
      if (aliveRef.current) setError(err.message || t('Something slipped. Try again.'));
    } finally {
      if (aliveRef.current) setBusy('');
    }
  };

  const drainStrangerQueue = useCallback(async () => {
    if (drainingRef.current) return;
    drainingRef.current = true;
    try {
      while (sendQueueRef.current.length > 0 && aliveRef.current) {
        const job = sendQueueRef.current.shift();
        try {
          const next = await sendStrangerMessage(job.text);
          if (!aliveRef.current) break;
          setState(next);
          setPendingMessages((prev) => prev.filter((item) => item.id !== job.id));
          setError('');
        } catch (err) {
          if (!aliveRef.current) break;
          setPendingMessages((prev) => prev.filter((item) => item.id !== job.id));
          setError(err.message || t('Something slipped. Try again.'));
        }
      }
    } finally {
      drainingRef.current = false;
    }
  }, [t]);

  const handleSend = (event) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    const id = `stranger-pending-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setDraft('');
    setError('');
    setPendingMessages((prev) => [...prev, { id, text, mine: true }]);
    sendQueueRef.current.push({ id, text });
    void drainStrangerQueue();
    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  };

  if (!state) {
    return (
      <section className="stranger-stage is-centered" aria-label={t('Stranger Table')}>
        <p className="stranger-loading"><LoaderCircle size={16} className="stranger-spin" /> {t('Setting the table…')}</p>
      </section>
    );
  }

  if (state.status === 'IDLE') {
    return (
      <section className="stranger-stage is-centered" aria-label={t('Stranger Table')}>
        <div className="stranger-hero">
          <div className="stranger-mark" aria-hidden="true">
            <MessageCircle size={26} strokeWidth={1.85} />
          </div>
          <span className="stranger-eyebrow">{t('Stranger Table')}</span>
          <h1>{t('Talk to someone new.')}</h1>
          {typeof state.onlineCount === 'number' && (
            <p className="stranger-online-line" role="status">
              <i className="stranger-online-dot" aria-hidden="true" />
              <span>
                {state.onlineCount === 1
                  ? t('1 person online')
                  : t('{count} people online', { count: state.onlineCount })}
                {state.waitingCount > 0 && (
                  <>
                    {' · '}
                    {state.waitingCount === 1
                      ? t('1 waiting at the table')
                      : t('{count} waiting at the table', { count: state.waitingCount })}
                  </>
                )}
              </span>
            </p>
          )}
          <p>
            {t('No real names, no profiles, no history. Messages disappear when either of you leaves, unless you both choose to save a seat at your Table.')}
          </p>
          <button
            type="button"
            className="stranger-cta"
            disabled={Boolean(busy)}
            onClick={() => void act('enter', enterStrangerTable)}
          >
            {busy === 'enter' ? t('Finding a seat…') : t('Start chatting')}
          </button>
          {state.myMask?.displayName && (
            <small className="stranger-veil-note">{t('You’ll sit as')} <b>{state.myMask.displayName}</b></small>
          )}
          {error && <p className="stranger-error" role="alert">{error}</p>}
        </div>
        <footer className="stranger-footer">
          <span>{t('Be kind to the person on the other side.')}</span>
        </footer>
      </section>
    );
  }

  if (state.status === 'WAITING') {
    return (
      <section className="stranger-stage is-centered" aria-label={t('Waiting across the table…')}>
        <div className="stranger-hero">
          <div className="stranger-mark is-waiting" aria-hidden="true">
            <LoaderCircle size={24} className="stranger-spin" />
          </div>
          <h1>{t('Waiting across the table…')}</h1>
          {typeof state.onlineCount === 'number' && (
            <p className="stranger-online-line" role="status">
              <i className="stranger-online-dot" aria-hidden="true" />
              <span>
                {state.onlineCount === 1
                  ? t('1 person online')
                  : t('{count} people online', { count: state.onlineCount })}
              </span>
            </p>
          )}
          <p>
            {isZh
              ? <>你当前以 <b>{state.myMask?.displayName || 'Quiet Guest'}</b> 身份入座。一旦有另一位陌生人进来，对话就会在这里开启。</>
              : <>You’re sitting as <b>{state.myMask?.displayName || 'Quiet Guest'}</b>. As soon as someone else taps in, your conversation opens here.</>}
          </p>
          <button
            type="button"
            className="stranger-quiet-btn"
            disabled={Boolean(busy)}
            onClick={() => void act('leave', leaveStrangerTable)}
          >
            {t('Step away')}
          </button>
          {error && <p className="stranger-error" role="alert">{error}</p>}
        </div>
        <footer className="stranger-footer">
          <span>{t('Be kind to the person on the other side.')}</span>
        </footer>
      </section>
    );
  }

  if (state.status === 'GRADUATED') {
    return (
      <section className="stranger-stage is-centered" aria-label={t('Veils lifted')}>
        <div className="stranger-hero">
          <div className="stranger-mark is-saved" aria-hidden="true">
            <HeartHandshake size={25} strokeWidth={1.85} />
          </div>
          <span className="stranger-eyebrow">{t('Veils lifted')}</span>
          <h1>{t('Meet {name}.', { name: state.partner?.displayName || t('Your friend') })}</h1>
          <p>
            {t('You both saved a seat. They’re now at your Table of 8. Pick up your conversation, play tabletop games, or plan a real hangout.')}
          </p>
          <div className="stranger-grad-actions">
            <button
              type="button"
              className="stranger-cta"
              onClick={async () => {
                await onRefresh?.();
                onOpenDuo?.(state.friendshipId);
              }}
            >
              {t('Open your Duo space')}
            </button>
            <button
              type="button"
              className="stranger-quiet-btn"
              disabled={Boolean(busy)}
              onClick={() => void act('leave', leaveStrangerTable)}
            >
              {t('Leave stranger table')}
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="stranger-room" aria-label={t('Stranger Table')}>
      <header className="stranger-room-bar">
        <div className="stranger-room-person">
          <UserAvatar person={state.strangerMask} size="sm" decorative />
          <div>
            <strong>{state.strangerMask?.displayName || t('Stranger')}</strong>
            <small>{t('Veiled · messages vanish when you leave')}</small>
          </div>
        </div>
        <div className="stranger-room-actions">
          <button
            type="button"
            className={`stranger-keep-btn ${state.mySaved ? 'is-saved' : state.partnerSaved ? 'is-ready' : ''}`}
            disabled={Boolean(busy) || state.mySaved}
            onClick={() => void act('keep', keepStrangerAtTable)}
          >
            {state.mySaved ? (
              <><Check size={14} /> {t('Seat saved')}</>
            ) : state.partnerSaved ? (
              <><HeartHandshake size={14} /> {t('Save seat & lift veils')}</>
            ) : (
              <><HeartHandshake size={14} /> {t('Save a seat')}</>
            )}
          </button>
          <button
            type="button"
            className="stranger-leave-btn"
            disabled={Boolean(busy)}
            onClick={() => void act('leave', leaveStrangerTable)}
            aria-label={t('Leave')}
          >
            <DoorOpen size={15} /> {t('Leave')}
          </button>
        </div>
      </header>

      {state.partnerSaved && !state.mySaved && (
        <div className="stranger-nudge" role="status">
          {isZh
            ? <>{state.strangerMask?.displayName || '对方'} 想继续和你保持联系。点<b>留座并互相揭面</b>即可把彼此加入小桌。</>
            : <>{state.strangerMask?.displayName || 'They'} wants to stay in touch. Tap <b>Save seat &amp; lift veils</b> to add each other to your Table.</>}
        </div>
      )}

      <div className="stranger-messages" ref={listRef}>
        {(!state.messages || state.messages.length === 0) && pendingMessages.length === 0 ? (
          <div className="stranger-room-empty">
            <p>{isZh ? <>你已与 <b>{state.strangerMask?.displayName || '一位新朋友'}</b> 坐到同一张桌。</> : <>You’re connected with <b>{state.strangerMask?.displayName || 'someone new'}</b>.</>}</p>
            <small>{t('Say hello. Be kind to the person on the other side.')}</small>
          </div>
        ) : (
          <>
            {(state.messages || []).map((msg) => (
              <div key={msg.id} className={`stranger-bubble ${msg.mine ? 'is-mine' : ''}`}>
                <p>{msg.text}</p>
              </div>
            ))}
            {pendingMessages.map((msg) => (
              <div key={msg.id} className="stranger-bubble is-mine" style={{ opacity: 0.78 }}>
                <p>{msg.text}</p>
              </div>
            ))}
          </>
        )}
      </div>

      {error && <p className="stranger-error" role="alert">{error}</p>}

      <form className="stranger-composer" onSubmit={handleSend}>
        <input
          ref={inputRef}
          type="text"
          maxLength={500}
          placeholder={t('Say something real…')}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.nativeEvent?.isComposing || e.keyCode === 229)) {
              e.preventDefault();
            }
          }}
        />
        <button type="submit" disabled={!draft.trim()} aria-label={t('Send')}>
          <Send size={16} />
        </button>
      </form>
    </section>
  );
};
