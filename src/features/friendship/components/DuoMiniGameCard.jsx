import React, { useEffect, useState } from 'react';
import { Check, Gamepad2, Lock, RefreshCw, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { startDuoMiniGame, submitDuoMiniGame } from '../../../services/friendshipService';
import '../../cards/CozyGames.css';

export const DuoMiniGameCard = ({ friendshipId, partnerName, miniGame, onUpdated, onClose }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [picks, setPicks] = useState([null, null, null, null, null]);
  const [sliderVal, setSliderVal] = useState(50);

  useEffect(() => {
    setPicks([null, null, null, null, null]);
    setSliderVal(50);
    setError('');
  }, [miniGame?.roundId]);

  const start = async (kind) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await startDuoMiniGame(friendshipId, kind);
      onUpdated?.(result.miniGame);
    } catch (err) {
      setError(err.message || 'Could not start this round.');
    } finally {
      setBusy(false);
    }
  };

  const submitThisOrThat = async () => {
    if (busy || picks.some((v) => v === null)) return;
    setBusy(true);
    setError('');
    try {
      const result = await submitDuoMiniGame(friendshipId, { answers: picks });
      onUpdated?.(result.miniGame, result.rewards);
    } catch (err) {
      setError(err.message || 'Could not lock in your picks.');
    } finally {
      setBusy(false);
    }
  };

  const submitSamePage = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await submitDuoMiniGame(friendshipId, { value: sliderVal });
      onUpdated?.(result.miniGame, result.rewards);
    } catch (err) {
      setError(err.message || 'Could not lock in your spot.');
    } finally {
      setBusy(false);
    }
  };

  const partnerFirst = (partnerName || 'Friend').trim().split(/\s+/)[0];

  return (
    <div className="duo-minigame-card" role="region" aria-label="Quick Duo mini-game">
      <div className="duo-minigame-head">
        <span className="duo-minigame-kicker">
          <Gamepad2 size={13} aria-hidden="true" />
          <span>{miniGame?.kind === 'THIS_OR_THAT' ? 'This or That' : miniGame?.kind === 'SAME_PAGE' ? 'Same Page' : 'Quick 1-tap game'}</span>
        </span>
        <div className="duo-minigame-head-actions">
          {miniGame && (
            <button type="button" disabled={busy} onClick={() => void start(miniGame.kind === 'THIS_OR_THAT' ? 'SAME_PAGE' : 'THIS_OR_THAT')}>
              <RefreshCw size={12} /> Switch
            </button>
          )}
          <button type="button" aria-label="Close quick game" onClick={onClose}><X size={15} /></button>
        </div>
      </div>

      {!miniGame ? (
        <div className="duo-minigame-picker">
          <p>Zero brainpower — 10 seconds, 1 tap, earns +10 Aura &amp; +15 Duo XP together.</p>
          <div className="duo-minigame-choices">
            <button type="button" disabled={busy} onClick={() => void start('THIS_OR_THAT')}>
              <Sparkles size={16} aria-hidden="true" />
              <strong>This or That</strong>
              <small>5 rapid 1-tap picks to see how much you match.</small>
            </button>
            <button type="button" disabled={busy} onClick={() => void start('SAME_PAGE')}>
              <SlidersHorizontal size={16} aria-hidden="true" />
              <strong>Same Page</strong>
              <small>Tap 1 spot on the bar and see your Sync %.</small>
            </button>
          </div>
        </div>
      ) : miniGame.kind === 'THIS_OR_THAT' ? (
        miniGame.unlocked ? (
          <div className="duo-minigame-result">
            <div className="duo-minigame-score-row">
              <strong>{miniGame.score}% match</strong>
              <span>+15 Duo XP · +10 Aura</span>
            </div>
            <div className="duo-tot-results">
              {miniGame.pairs.map(([left, right], index) => {
                const mine = miniGame.myAnswers[index];
                const theirs = miniGame.partnerAnswers?.[index];
                const matched = mine === theirs;
                return (
                  <div key={index} className={`duo-tot-res-row ${matched ? 'is-match' : 'is-diff'}`}>
                    <span>You: <b>{mine === 0 ? left : right}</b></span>
                    <span>{partnerFirst}: <b>{theirs === 0 ? left : right}</b></span>
                  </div>
                );
              })}
            </div>
            <button type="button" className="duo-care-chip-btn" disabled={busy} onClick={() => void start('THIS_OR_THAT')}>
              <RefreshCw size={13} /> Play another round
            </button>
          </div>
        ) : miniGame.myDone ? (
          <div className="duo-minigame-waiting">
            <Lock size={15} aria-hidden="true" />
            <span>Your 5 picks are locked! Waiting on {partnerFirst} to reveal your Match %.</span>
          </div>
        ) : (
          <div className="duo-tot-play">
            <p className="duo-minigame-sub">{miniGame.title} — tap 5 quick picks:</p>
            <div className="duo-tot-list">
              {miniGame.pairs.map(([left, right], index) => (
                <div key={index} className="duo-tot-pair">
                  <button
                    type="button"
                    aria-pressed={picks[index] === 0}
                    onClick={() => setPicks((prev) => prev.map((v, i) => (i === index ? 0 : v)))}
                  >
                    {left}
                  </button>
                  <button
                    type="button"
                    aria-pressed={picks[index] === 1}
                    onClick={() => setPicks((prev) => prev.map((v, i) => (i === index ? 1 : v)))}
                  >
                    {right}
                  </button>
                </div>
              ))}
            </div>
            <button type="button" className="btn btn-aura btn-sm" disabled={busy || picks.some((v) => v === null)} onClick={() => void submitThisOrThat()}>
              <Check size={14} />
              <span>{busy ? 'Locking…' : miniGame.partnerDone ? 'Lock & reveal Match %' : 'Lock my 5 picks'}</span>
            </button>
          </div>
        )
      ) : (
        miniGame.unlocked ? (
          <div className="duo-minigame-result">
            <div className="duo-minigame-score-row">
              <strong>{miniGame.score}% in sync</strong>
              <span>+15 Duo XP · +10 Aura</span>
            </div>
            <p className="duo-minigame-sub">{miniGame.prompt}</p>
            <div className="duo-sync-bar-wrap">
              <div className="duo-sync-track">
                <span className="duo-sync-pin is-mine" style={{ left: `${miniGame.myValue}%` }} title={`You: ${miniGame.myValue}%`}>You</span>
                <span className="duo-sync-pin is-partner" style={{ left: `${miniGame.partnerValue}%` }} title={`${partnerFirst}: ${miniGame.partnerValue}%`}>{partnerFirst}</span>
              </div>
              <div className="duo-sync-labels"><span>{miniGame.left}</span><span>{miniGame.right}</span></div>
            </div>
            <button type="button" className="duo-care-chip-btn" disabled={busy} onClick={() => void start('SAME_PAGE')}>
              <RefreshCw size={13} /> Next prompt
            </button>
          </div>
        ) : miniGame.myDone ? (
          <div className="duo-minigame-waiting">
            <Lock size={15} aria-hidden="true" />
            <span>Your spot is locked on “{miniGame.prompt}”. Waiting on {partnerFirst} to snap together!</span>
          </div>
        ) : (
          <div className="duo-sp-play">
            <p className="duo-minigame-sub">{miniGame.prompt}</p>
            <input
              type="range"
              min={0}
              max={100}
              value={sliderVal}
              aria-label={miniGame.prompt}
              className="duo-sync-slider"
              onChange={(e) => setSliderVal(Number(e.target.value))}
            />
            <div className="duo-sync-labels"><span>{miniGame.left}</span><span>{miniGame.right}</span></div>
            <button type="button" className="btn btn-aura btn-sm" disabled={busy} onClick={() => void submitSamePage()}>
              <Check size={14} />
              <span>{busy ? 'Locking…' : miniGame.partnerDone ? 'Lock & reveal Sync %' : 'Lock my spot'}</span>
            </button>
          </div>
        )
      )}

      {error && <p className="duo-care-error" role="alert">{error}</p>}
    </div>
  );
};
