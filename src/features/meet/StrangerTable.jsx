import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, DoorOpen, HeartHandshake, LoaderCircle, MessageCircle, Send } from 'lucide-react';
import {
  enterStrangerTable,
  getStrangerTable,
  keepStrangerAtTable,
  leaveStrangerTable,
  sendStrangerMessage
} from '../../services/strangerTableService';
import { UserAvatar } from '../../shared/components/UserAvatar';
import './StrangerTable.css';

export const StrangerTable = ({ onOpenDuo, onRefresh }) => {
  const [state, setState] = useState(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const listRef = useRef(null);
  const aliveRef = useRef(true);
  const refreshedGradRef = useRef(null);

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
      if (aliveRef.current) setError(err.message || 'Could not reach the table.');
    }
  }, [onRefresh]);

  useEffect(() => {
    aliveRef.current = true;
    void load();
    return () => { aliveRef.current = false; };
  }, [load]);

  useEffect(() => {
    const active = state?.status === 'WAITING' || state?.status === 'CHATTING';
    if (!active) return undefined;
    const poll = () => { if (document.visibilityState === 'visible') void load(); };
    const timer = setInterval(poll, 2500);
    document.addEventListener('visibilitychange', poll);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', poll); };
  }, [state?.status, load]);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [state?.messages?.length]);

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
      if (aliveRef.current) setError(err.message || 'Something slipped — try again.');
    } finally {
      if (aliveRef.current) setBusy('');
    }
  };

  const handleSend = (event) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    setDraft('');
    void act('send', () => sendStrangerMessage(text));
  };

  if (!state) {
    return (
      <section className="stranger-stage is-centered" aria-label="Meet someone new">
        <p className="stranger-loading"><LoaderCircle size={16} className="stranger-spin" /> Setting the table…</p>
      </section>
    );
  }

  if (state.status === 'IDLE') {
    return (
      <section className="stranger-stage is-centered" aria-label="Meet someone new">
        <div className="stranger-hero">
          <div className="stranger-mark" aria-hidden="true">
            <MessageCircle size={26} strokeWidth={1.85} />
          </div>
          <span className="stranger-eyebrow">Hakoware · Stranger Table</span>
          <h1>Talk to someone new.</h1>
          <p>
            No real names, no profiles, no history. Messages disappear when either of you leaves —
            unless you both choose to save a seat at your Table.
          </p>
          <button
            type="button"
            className="stranger-cta"
            disabled={Boolean(busy)}
            onClick={() => void act('enter', enterStrangerTable)}
          >
            {busy === 'enter' ? 'Finding a seat…' : 'Start chatting'}
          </button>
          {state.myMask?.displayName && (
            <small className="stranger-veil-note">You’ll sit as <b>{state.myMask.displayName}</b></small>
          )}
          {error && <p className="stranger-error" role="alert">{error}</p>}
        </div>
        <footer className="stranger-footer">
          <span>Be kind to the person on the other side.</span>
        </footer>
      </section>
    );
  }

  if (state.status === 'WAITING') {
    return (
      <section className="stranger-stage is-centered" aria-label="Waiting for someone new">
        <div className="stranger-hero">
          <div className="stranger-mark is-waiting" aria-hidden="true">
            <LoaderCircle size={24} className="stranger-spin" />
          </div>
          <h1>Waiting across the table…</h1>
          <p>
            You’re sitting as <b>{state.myMask?.displayName || 'Quiet Guest'}</b>. As soon as someone else taps in, your conversation opens here.
          </p>
          <button
            type="button"
            className="stranger-quiet-btn"
            disabled={Boolean(busy)}
            onClick={() => void act('leave', leaveStrangerTable)}
          >
            Step away
          </button>
          {error && <p className="stranger-error" role="alert">{error}</p>}
        </div>
        <footer className="stranger-footer">
          <span>Be kind to the person on the other side.</span>
        </footer>
      </section>
    );
  }

  if (state.status === 'GRADUATED') {
    return (
      <section className="stranger-stage is-centered" aria-label="Saved to your Table">
        <div className="stranger-hero">
          <div className="stranger-mark is-saved" aria-hidden="true">
            <HeartHandshake size={25} strokeWidth={1.85} />
          </div>
          <span className="stranger-eyebrow">Veils lifted</span>
          <h1>Meet {state.partner?.displayName || 'your new friend'}.</h1>
          <p>
            You both saved a seat. They’re now at your Table of 8 — pick up your conversation, play tabletop games, or plan a real hangout.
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
              Open your Duo space
            </button>
            <button
              type="button"
              className="stranger-quiet-btn"
              disabled={Boolean(busy)}
              onClick={() => void act('leave', leaveStrangerTable)}
            >
              Leave stranger table
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="stranger-room" aria-label="Anonymous conversation">
      <header className="stranger-room-bar">
        <div className="stranger-room-person">
          <UserAvatar person={state.strangerMask} size="sm" decorative />
          <div>
            <strong>{state.strangerMask?.displayName || 'Stranger'}</strong>
            <small>Veiled · messages vanish when you leave</small>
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
              <><Check size={14} /> Seat saved</>
            ) : state.partnerSaved ? (
              <><HeartHandshake size={14} /> Save seat &amp; lift veils</>
            ) : (
              <><HeartHandshake size={14} /> Save a seat</>
            )}
          </button>
          <button
            type="button"
            className="stranger-leave-btn"
            disabled={Boolean(busy)}
            onClick={() => void act('leave', leaveStrangerTable)}
            aria-label="Leave conversation"
          >
            <DoorOpen size={15} /> Leave
          </button>
        </div>
      </header>

      {state.partnerSaved && !state.mySaved && (
        <div className="stranger-nudge" role="status">
          {state.strangerMask?.displayName || 'They'} wants to stay in touch — tap <b>Save seat &amp; lift veils</b> to add each other to your Table.
        </div>
      )}

      <div className="stranger-messages" ref={listRef}>
        {(!state.messages || state.messages.length === 0) ? (
          <div className="stranger-room-empty">
            <p>You’re connected with <b>{state.strangerMask?.displayName || 'someone new'}</b>.</p>
            <small>Say hello. Be kind to the person on the other side.</small>
          </div>
        ) : (
          state.messages.map((msg) => (
            <div key={msg.id} className={`stranger-bubble ${msg.mine ? 'is-mine' : ''}`}>
              <p>{msg.text}</p>
            </div>
          ))
        )}
      </div>

      {error && <p className="stranger-error" role="alert">{error}</p>}

      <form className="stranger-composer" onSubmit={handleSend}>
        <input
          type="text"
          maxLength={500}
          placeholder="Say something real…"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" disabled={!draft.trim() || busy === 'send'} aria-label="Send">
          <Send size={16} />
        </button>
      </form>
    </section>
  );
};
