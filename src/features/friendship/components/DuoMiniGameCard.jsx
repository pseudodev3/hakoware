import React, { useState } from 'react';
import { ArrowDown, Circle, FileText, Gamepad2, Grid3x3, Hand, Lock, RefreshCw, Scissors, Trophy, X, Zap } from 'lucide-react';
import { startDuoMiniGame, submitDuoMiniGame } from '../../../services/friendshipService';
import '../../cards/CozyGames.css';

const RockIcon = ({ size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polygon points="7,4 17,4 21,10 18,19 6,19 3,11" />
    <path d="M7 4l3 7 11-1M10 11l-4 8M10 11l5 8" />
  </svg>
);

const RpsGlyph = ({ id, size = 22 }) => {
  if (id === 'ROCK') return <RockIcon size={size} />;
  if (id === 'PAPER') return <FileText size={size} strokeWidth={1.85} aria-hidden="true" />;
  return <Scissors size={size} strokeWidth={1.85} aria-hidden="true" />;
};

const RPS_OPTIONS = [
  { id: 'ROCK', label: 'Rock' },
  { id: 'PAPER', label: 'Paper' },
  { id: 'SCISSORS', label: 'Scissors' }
];
const RPS_MAP = Object.fromEntries(RPS_OPTIONS.map((item) => [item.id, item]));

export const DuoMiniGameCard = ({ friendshipId, partnerName, miniGame, onUpdated, onClose }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [picking, setPicking] = useState(false);
  const [hoverCol, setHoverCol] = useState(null);

  const partnerFirst = (partnerName || 'Friend').trim().split(/\s+/)[0];

  const start = async (kind) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await startDuoMiniGame(friendshipId, kind);
      setPicking(false);
      onUpdated?.(result.miniGame);
    } catch (err) {
      setError(err.message || 'Could not start this game.');
    } finally {
      setBusy(false);
    }
  };

  const makeMove = async (payload) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await submitDuoMiniGame(friendshipId, payload);
      onUpdated?.(result.miniGame, result.rewards);
    } catch (err) {
      setError(err.message || 'Could not play that move.');
    } finally {
      setBusy(false);
    }
  };

  const showPicker = !miniGame || picking;
  const winSet = new Set(miniGame?.winLine || []);

  const renderStatusPill = () => {
    if (!miniGame) return null;
    if (miniGame.finished) {
      if (miniGame.winner === 'YOU') {
        return (
          <div className="arcade-banner is-win" role="status">
            <Trophy size={15} aria-hidden="true" />
            <span>You won! · +15 Aura · +15 Duo XP</span>
          </div>
        );
      }
      if (miniGame.winner === 'PARTNER') {
        return (
          <div className="arcade-banner is-loss" role="status">
            <span>{partnerFirst} took this round · +10 Aura · +15 Duo XP</span>
          </div>
        );
      }
      return (
        <div className="arcade-banner" role="status">
          <span>Draw! · +12 Aura · +15 Duo XP</span>
        </div>
      );
    }
    if (miniGame.kind === 'RPS') {
      if (miniGame.myChoice) {
        return (
          <div className="arcade-turn-bar is-waiting">
            <Lock size={13} aria-hidden="true" />
            <span>Locked {RPS_MAP[miniGame.myChoice]?.label} — waiting on {partnerFirst}</span>
          </div>
        );
      }
      return (
        <div className="arcade-turn-bar is-yours">
          <span className="arcade-dot is-mine" aria-hidden="true" />
          <span>{miniGame.partnerLocked ? `${partnerFirst} threw — tap yours to clash!` : `Round ${miniGame.round} — pick your throw`}</span>
        </div>
      );
    }
    return (
      <div className={`arcade-turn-bar ${miniGame.myTurn ? 'is-yours' : 'is-waiting'}`}>
        <span className={`arcade-dot ${miniGame.myTurn ? 'is-mine' : 'is-partner'}`} aria-hidden="true" />
        <span>
          {miniGame.myTurn
            ? miniGame.kind === 'CONNECT_FOUR'
              ? 'Your turn — tap any column to drop'
              : 'Your turn — tap an open square'
            : `Waiting on ${partnerFirst}’s move…`}
        </span>
      </div>
    );
  };

  const colHasRoom = (col) => miniGame?.board && miniGame.board[col] === 0;

  return (
    <div className="duo-minigame-card" role="region" aria-label="Duo arcade game">
      <div className="duo-minigame-head">
        <span className="duo-minigame-kicker">
          <Gamepad2 size={13} aria-hidden="true" />
          <span>{showPicker ? 'Duo arcade' : miniGame.label}</span>
        </span>
        <div className="duo-minigame-head-actions">
          {miniGame && !showPicker && (
            <button type="button" disabled={busy} onClick={() => setPicking(true)}>
              <RefreshCw size={12} /> Games
            </button>
          )}
          {miniGame && showPicker && (
            <button type="button" disabled={busy} onClick={() => setPicking(false)}>
              Back
            </button>
          )}
          <button type="button" aria-label="Close game" onClick={onClose}><X size={15} /></button>
        </div>
      </div>

      {showPicker ? (
        <div className="duo-minigame-picker">
          <p>Quick 1-tap games right in your booth — win for +15 Aura &amp; +15 Duo XP.</p>
          <div className="arcade-game-choices">
            <button type="button" disabled={busy} onClick={() => void start('CONNECT_FOUR')}>
              <span className="arcade-choice-icon"><Circle size={16} /></span>
              <strong>Four in a Row</strong>
              <small>Tap a column to drop. Connect 4 to win.</small>
            </button>
            <button type="button" disabled={busy} onClick={() => void start('TIC_TAC_TOE')}>
              <span className="arcade-choice-icon"><Grid3x3 size={16} /></span>
              <strong>Bolt Tic-Tac-Toe</strong>
              <small>Only 3 marks stay at once — zero draws.</small>
            </button>
            <button type="button" disabled={busy} onClick={() => void start('RPS')}>
              <span className="arcade-choice-icon"><Hand size={16} /></span>
              <strong>Rock · Paper · Scissors</strong>
              <small>Secret 1-tap clash. First to 2 wins.</small>
            </button>
          </div>
        </div>
      ) : miniGame.kind === 'CONNECT_FOUR' ? (
        <div className="arcade-stage">
          {renderStatusPill()}
          <div className="arcade-legend">
            <span><i className="arcade-dot is-mine" /> You</span>
            <span><i className="arcade-dot is-partner" /> {partnerFirst}</span>
          </div>
          <div className="c4-shell">
            <div className="c4-drop-rail" aria-hidden="true">
              {Array.from({ length: 6 }, (_, col) => (
                <button
                  type="button"
                  key={col}
                  tabIndex={-1}
                  className={`c4-drop-btn ${hoverCol === col && miniGame.myTurn && colHasRoom(col) ? 'is-hot' : ''}`}
                  disabled={busy || !miniGame.myTurn || !colHasRoom(col)}
                  onMouseEnter={() => setHoverCol(col)}
                  onMouseLeave={() => setHoverCol(null)}
                  onClick={() => void makeMove({ col })}
                >
                  <ArrowDown size={13} />
                </button>
              ))}
            </div>
            <div className="c4-board" role="grid" aria-label="Four in a Row board">
              {(miniGame.board || []).map((cell, idx) => {
                const col = idx % 6;
                const canDrop = !busy && miniGame.myTurn && !miniGame.finished && colHasRoom(col);
                return (
                  <button
                    type="button"
                    key={idx}
                    className={`c4-slot ${cell === 1 ? 'is-mine' : cell === 2 ? 'is-partner' : 'is-empty'} ${hoverCol === col && canDrop ? 'is-col-hover' : ''} ${miniGame.lastMove === idx ? 'is-last' : ''} ${winSet.has(idx) ? 'is-win' : ''}`}
                    aria-label={`Column ${col + 1}, ${cell === 1 ? 'your disc' : cell === 2 ? `${partnerFirst}’s disc` : 'empty'}`}
                    disabled={!canDrop}
                    onMouseEnter={() => setHoverCol(col)}
                    onMouseLeave={() => setHoverCol(null)}
                    onClick={() => void makeMove({ col })}
                  >
                    <span className="c4-disc" />
                  </button>
                );
              })}
            </div>
          </div>
          {miniGame.finished && (
            <div className="arcade-footer-actions">
              <button type="button" className="btn btn-aura btn-sm" disabled={busy} onClick={() => void start('CONNECT_FOUR')}>
                <RefreshCw size={13} /> Rematch
              </button>
              <button type="button" className="duo-care-chip-btn" disabled={busy} onClick={() => setPicking(true)}>
                Switch game
              </button>
            </div>
          )}
        </div>
      ) : miniGame.kind === 'TIC_TAC_TOE' ? (
        <div className="arcade-stage">
          {renderStatusPill()}
          <div className="arcade-legend">
            <span><i className="arcade-dot is-mine" /> You (✕)</span>
            <span><i className="arcade-dot is-partner" /> {partnerFirst} (○)</span>
            <span className="arcade-rule-pill"><Zap size={11} /> Max 3 marks each</span>
          </div>
          <div className="ttt-board" role="grid" aria-label="Bolt Tic-Tac-Toe board">
            {(miniGame.board || []).map((cell, idx) => {
              const isFading = idx === miniGame.fadingMine || idx === miniGame.fadingPartner;
              const canTap = !busy && miniGame.myTurn && !miniGame.finished && cell === 0;
              return (
                <button
                  type="button"
                  key={idx}
                  className={`ttt-cell ${cell === 1 ? 'is-mine' : cell === 2 ? 'is-partner' : 'is-empty'} ${isFading ? 'is-fading' : ''} ${miniGame.lastMove === idx ? 'is-last' : ''} ${winSet.has(idx) ? 'is-win' : ''}`}
                  aria-label={`Square ${idx + 1}, ${cell === 1 ? 'your mark' : cell === 2 ? `${partnerFirst}’s mark` : 'empty'}${isFading ? ', fades next move' : ''}`}
                  disabled={!canTap}
                  onClick={() => void makeMove({ cell: idx })}
                >
                  {cell === 1 ? <span className="ttt-glyph">✕</span> : cell === 2 ? <span className="ttt-glyph">○</span> : null}
                  {isFading && <small className="ttt-fade-tag">next out</small>}
                </button>
              );
            })}
          </div>
          {miniGame.finished && (
            <div className="arcade-footer-actions">
              <button type="button" className="btn btn-aura btn-sm" disabled={busy} onClick={() => void start('TIC_TAC_TOE')}>
                <RefreshCw size={13} /> Rematch
              </button>
              <button type="button" className="duo-care-chip-btn" disabled={busy} onClick={() => setPicking(true)}>
                Switch game
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="arcade-stage">
          <div className="rps-scoreboard">
            <div className="rps-score-side">
              <span>You</span>
              <strong>{miniGame.myWins}</strong>
              <div className="rps-pips" aria-hidden="true">
                <i className={miniGame.myWins >= 1 ? 'is-filled is-mine' : ''} />
                <i className={miniGame.myWins >= 2 ? 'is-filled is-mine' : ''} />
              </div>
            </div>
            <span className="rps-vs">First to 2</span>
            <div className="rps-score-side is-right">
              <span>{partnerFirst}</span>
              <strong>{miniGame.partnerWins}</strong>
              <div className="rps-pips" aria-hidden="true">
                <i className={miniGame.partnerWins >= 1 ? 'is-filled is-partner' : ''} />
                <i className={miniGame.partnerWins >= 2 ? 'is-filled is-partner' : ''} />
              </div>
            </div>
          </div>

          {renderStatusPill()}

          {miniGame.history?.length > 0 && (
            <div className="rps-history">
              {miniGame.history.slice(-3).map((item) => (
                <div key={item.round} className={`rps-history-row ${item.winner === 'YOU' ? 'is-win' : item.winner === 'PARTNER' ? 'is-loss' : ''}`}>
                  <span>R{item.round}</span>
                  <b className="rps-clash-pair"><RpsGlyph id={item.myChoice} size={15} /> {RPS_MAP[item.myChoice]?.label} <em>vs</em> <RpsGlyph id={item.partnerChoice} size={15} /> {RPS_MAP[item.partnerChoice]?.label}</b>
                  <small>{item.winner === 'YOU' ? 'You won' : item.winner === 'PARTNER' ? `${partnerFirst} won` : 'Tie'}</small>
                </div>
              ))}
            </div>
          )}

          {!miniGame.finished && !miniGame.myChoice && (
            <div className="rps-buttons" role="group" aria-label="Choose Rock, Paper, or Scissors">
              {RPS_OPTIONS.map((opt) => (
                <button
                  type="button"
                  key={opt.id}
                  className="rps-throw-btn"
                  disabled={busy}
                  onClick={() => void makeMove({ choice: opt.id })}
                >
                  <span className="rps-throw-icon" aria-hidden="true"><RpsGlyph id={opt.id} size={24} /></span>
                  <strong>{opt.label}</strong>
                </button>
              ))}
            </div>
          )}

          {miniGame.finished && (
            <div className="arcade-footer-actions">
              <button type="button" className="btn btn-aura btn-sm" disabled={busy} onClick={() => void start('RPS')}>
                <RefreshCw size={13} /> Rematch
              </button>
              <button type="button" className="duo-care-chip-btn" disabled={busy} onClick={() => setPicking(true)}>
                Switch game
              </button>
            </div>
          )}
        </div>
      )}

      {error && <p className="duo-care-error" role="alert">{error}</p>}
    </div>
  );
};
