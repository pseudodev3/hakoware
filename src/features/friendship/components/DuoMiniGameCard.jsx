import React, { useState } from 'react';
import { ArrowLeft, FileText, Lock, RotateCcw, Scissors, X } from 'lucide-react';
import { startDuoMiniGame, submitDuoMiniGame } from '../../../services/friendshipService';
import '../../cards/CozyGames.css';

/* Minimal vector artwork — zero emoji tofu, zero generic icon-in-box clutter */
const RockSvg = ({ size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polygon points="7,4 17,4 21,10 18,19 6,19 3,11" />
    <path d="M7 4l3 7 11-1M10 11l-4 8M10 11l5 8" />
  </svg>
);

const RpsIcon = ({ id, size = 22 }) => {
  if (id === 'ROCK') return <RockSvg size={size} />;
  if (id === 'PAPER') return <FileText size={size} strokeWidth={1.75} aria-hidden="true" />;
  return <Scissors size={size} strokeWidth={1.75} aria-hidden="true" />;
};

const MarkX = () => (
  <svg className="ttt-svg" viewBox="0 0 36 36" fill="none" aria-hidden="true">
    <path d="M9 9L27 27M27 9L9 27" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
  </svg>
);

const MarkO = () => (
  <svg className="ttt-svg" viewBox="0 0 36 36" fill="none" aria-hidden="true">
    <circle cx="18" cy="18" r="10.5" stroke="currentColor" strokeWidth="3.5" />
  </svg>
);

/* Miniature geometric thumbnails for the 2x2 tabletop game picker */
const ThumbC4 = () => (
  <svg className="tt-thumb" viewBox="0 0 32 28" fill="none" aria-hidden="true">
    <rect x="1" y="1" width="30" height="26" rx="5" fill="var(--c4-frame)" />
    <circle cx="8" cy="8" r="2.6" fill="var(--c4-hole)" />
    <circle cx="16" cy="8" r="2.6" fill="var(--c4-hole)" />
    <circle cx="24" cy="8" r="2.6" fill="var(--c4-hole)" />
    <circle cx="8" cy="15" r="2.6" fill="var(--accent)" />
    <circle cx="16" cy="15" r="2.6" fill="var(--aura-green)" />
    <circle cx="24" cy="15" r="2.6" fill="var(--c4-hole)" />
    <circle cx="8" cy="22" r="2.6" fill="var(--aura-green)" />
    <circle cx="16" cy="22" r="2.6" fill="var(--accent)" />
    <circle cx="24" cy="22" r="2.6" fill="var(--accent)" />
  </svg>
);

const ThumbTtt = ({ bolt = false }) => (
  <svg className="tt-thumb" viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <path d="M11.5 4v24M20.5 4v24M4 11.5h24M4 20.5h24" stroke="var(--border-active)" strokeWidth="1.4" strokeLinecap="round" />
    <path d="M5.8 5.8l3.4 3.4M9.2 5.8L5.8 9.2" stroke="var(--accent)" strokeWidth="1.8" strokeLinecap="round" opacity={bolt ? 0.35 : 1} />
    <circle cx="16" cy="16" r="2.5" stroke="var(--aura-green)" strokeWidth="1.8" />
    <path d="M22.8 22.8l3.4 3.4M26.2 22.8l-3.4 3.4" stroke="var(--accent)" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

const ThumbRps = () => (
  <svg className="tt-thumb" viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <circle cx="11" cy="11" r="3" stroke="var(--accent)" strokeWidth="1.8" />
    <circle cx="11" cy="21" r="3" stroke="var(--accent)" strokeWidth="1.8" />
    <path d="M13.5 12.5L24 22M13.5 19.5L24 10" stroke="var(--text-primary)" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

const cellCenter = (idx) => ({
  x: (idx % 3) * 100 + 50,
  y: Math.floor(idx / 3) * 100 + 50
});

const RPS_OPTIONS = [
  { id: 'ROCK', label: 'Rock' },
  { id: 'PAPER', label: 'Paper' },
  { id: 'SCISSORS', label: 'Scissors' }
];
const RPS_LABEL = { ROCK: 'Rock', PAPER: 'Paper', SCISSORS: 'Scissors' };

export const DuoMiniGameCard = ({ friendshipId, partnerName, miniGame, onUpdated, onClose }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [picking, setPicking] = useState(false);
  const [hoverCol, setHoverCol] = useState(null);

  const partnerFirst = (partnerName || 'Friend').trim().split(/\s+/)[0];

  const start = async (kind, variant = null) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await startDuoMiniGame(friendshipId, kind, variant);
      setPicking(false);
      onUpdated?.(result.miniGame);
    } catch (err) {
      setError(err.message || 'Could not start game.');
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
  const colHasRoom = (col) => Boolean(miniGame?.board && miniGame.board[col] === 0);

  const statusText = () => {
    if (!miniGame || showPicker) return null;
    if (miniGame.finished) {
      if (miniGame.winner === 'YOU') return { tone: 'win', text: 'You won · +15 Aura' };
      if (miniGame.winner === 'PARTNER') return { tone: 'muted', text: `${partnerFirst} won · +10 Aura` };
      return { tone: 'muted', text: 'Draw · +12 Aura' };
    }
    if (miniGame.kind === 'RPS') {
      if (miniGame.myChoice) return { tone: 'muted', text: `Locked ${RPS_LABEL[miniGame.myChoice]} · waiting` };
      return { tone: 'mine', text: miniGame.partnerLocked ? `${partnerFirst} threw · your pick` : `Round ${miniGame.round}` };
    }
    return miniGame.myTurn
      ? { tone: 'mine', text: 'Your turn' }
      : { tone: 'partner', text: `${partnerFirst}’s turn` };
  };

  const status = statusText();
  const tttVariant = miniGame?.variant === 'BOLT' ? 'BOLT' : 'CLASSIC';
  const winStrike = miniGame?.kind === 'TIC_TAC_TOE' && miniGame.winLine?.length === 3
    ? { a: cellCenter(miniGame.winLine[0]), b: cellCenter(miniGame.winLine[2]) }
    : null;

  return (
    <div className="tt-tray" role="region" aria-label="Tabletop game">
      <div className="tt-bar">
        <div className="tt-bar-left">
          <strong className="tt-title">{showPicker ? 'Tabletop' : miniGame.label}</strong>
          {status && (
            <span className={`tt-status is-${status.tone}`} role="status">
              <i aria-hidden="true" />
              {status.text}
            </span>
          )}
        </div>
        <div className="tt-bar-right">
          {!showPicker && miniGame?.kind === 'TIC_TAC_TOE' && (
            <div className="tt-mode-switch" role="group" aria-label="Tic-Tac-Toe rules">
              <button
                type="button"
                aria-pressed={tttVariant === 'CLASSIC'}
                disabled={busy}
                onClick={() => tttVariant !== 'CLASSIC' && void start('TIC_TAC_TOE', 'CLASSIC')}
              >
                Classic
              </button>
              <button
                type="button"
                aria-pressed={tttVariant === 'BOLT'}
                disabled={busy}
                onClick={() => tttVariant !== 'BOLT' && void start('TIC_TAC_TOE', 'BOLT')}
              >
                Bolt
              </button>
            </div>
          )}
          {miniGame && (
            <button type="button" className="tt-bar-link" disabled={busy} onClick={() => setPicking((v) => !v)}>
              {showPicker ? 'Back' : <><ArrowLeft size={13} aria-hidden="true" />Games</>}
            </button>
          )}
          <button type="button" className="tt-bar-close" aria-label="Close game" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
      </div>

      {showPicker ? (
        <div className="tt-menu">
          <button type="button" className="tt-menu-item" disabled={busy} onClick={() => void start('CONNECT_FOUR')}>
            <ThumbC4 />
            <span>
              <strong>Four in a Row</strong>
              <small>6×5 drop · connect four</small>
            </span>
          </button>
          <button type="button" className="tt-menu-item" disabled={busy} onClick={() => void start('TIC_TAC_TOE', 'CLASSIC')}>
            <ThumbTtt />
            <span>
              <strong>Tic-Tac-Toe</strong>
              <small>Classic 3×3 · draws on</small>
            </span>
          </button>
          <button type="button" className="tt-menu-item" disabled={busy} onClick={() => void start('TIC_TAC_TOE', 'BOLT')}>
            <ThumbTtt bolt />
            <span>
              <strong>Bolt Tic-Tac-Toe</strong>
              <small>3 marks max · no draws</small>
            </span>
          </button>
          <button type="button" className="tt-menu-item" disabled={busy} onClick={() => void start('RPS')}>
            <ThumbRps />
            <span>
              <strong>Rock Paper Scissors</strong>
              <small>Secret throw · first to 2</small>
            </span>
          </button>
        </div>
      ) : miniGame.kind === 'CONNECT_FOUR' ? (
        <div className="tt-split">
          <div className="c4-unit">
            <div className="c4-hover-track" aria-hidden="true">
              {Array.from({ length: 6 }, (_, col) => (
                <span key={col} className={`c4-ghost ${hoverCol === col && miniGame.myTurn && !miniGame.finished && colHasRoom(col) ? 'is-visible' : ''}`} />
              ))}
            </div>
            <div className="c4-rack" role="grid" aria-label="Four in a Row board">
              {(miniGame.board || []).map((cell, idx) => {
                const col = idx % 6;
                const canDrop = !busy && miniGame.myTurn && !miniGame.finished && colHasRoom(col);
                return (
                  <button
                    type="button"
                    key={idx}
                    className={`c4-well ${cell === 1 ? 'is-mine' : cell === 2 ? 'is-partner' : 'is-empty'} ${miniGame.lastMove === idx ? 'is-last' : ''} ${winSet.has(idx) ? 'is-win' : ''}`}
                    aria-label={`Column ${col + 1}, ${cell === 1 ? 'your disc' : cell === 2 ? `${partnerFirst}’s disc` : 'empty'}`}
                    disabled={!canDrop}
                    onMouseEnter={() => setHoverCol(col)}
                    onMouseLeave={() => setHoverCol(null)}
                    onClick={() => void makeMove({ col })}
                  >
                    <span className="c4-token" />
                  </button>
                );
              })}
            </div>
          </div>
          <div className="tt-aside">
            <div className="tt-players">
              <span className={!miniGame.finished && miniGame.myTurn ? 'is-active' : ''}><i className="tt-chip is-mine" />You</span>
              <span className={!miniGame.finished && !miniGame.myTurn ? 'is-active' : ''}><i className="tt-chip is-partner" />{partnerFirst}</span>
            </div>
            <p className="tt-hint">
              {miniGame.finished
                ? '+15 Duo XP added to your pact.'
                : miniGame.myTurn
                  ? 'Tap any column to drop.'
                  : `Waiting for ${partnerFirst}.`}
            </p>
            {miniGame.finished && (
              <button type="button" className="tt-rematch" disabled={busy} onClick={() => void start('CONNECT_FOUR')}>
                <RotateCcw size={13} aria-hidden="true" /> Rematch
              </button>
            )}
          </div>
        </div>
      ) : miniGame.kind === 'TIC_TAC_TOE' ? (
        <div className="tt-split">
          <div className="ttt-stage">
            <div className="ttt-grid" role="grid" aria-label={`${miniGame.label} board`}>
              {(miniGame.board || []).map((cell, idx) => {
                const isFading = idx === miniGame.fadingMine || idx === miniGame.fadingPartner;
                const canTap = !busy && miniGame.myTurn && !miniGame.finished && cell === 0;
                return (
                  <button
                    type="button"
                    key={idx}
                    className={`ttt-sq ${cell === 1 ? 'is-mine' : cell === 2 ? 'is-partner' : 'is-empty'} ${isFading ? 'is-fading' : ''} ${winSet.has(idx) ? 'is-win' : ''}`}
                    aria-label={`Square ${idx + 1}, ${cell === 1 ? 'X' : cell === 2 ? 'O' : 'empty'}${isFading ? ', clears on next move' : ''}`}
                    disabled={!canTap}
                    onClick={() => void makeMove({ cell: idx })}
                  >
                    {cell === 1 ? <MarkX /> : cell === 2 ? <MarkO /> : null}
                  </button>
                );
              })}
            </div>
            {winStrike && (
              <svg className="ttt-strike" viewBox="0 0 300 300" aria-hidden="true">
                <line x1={winStrike.a.x} y1={winStrike.a.y} x2={winStrike.b.x} y2={winStrike.b.y} />
              </svg>
            )}
          </div>
          <div className="tt-aside">
            <div className="tt-players">
              <span className={!miniGame.finished && miniGame.myTurn ? 'is-active' : ''}><i className="tt-chip is-mine" />You · X</span>
              <span className={!miniGame.finished && !miniGame.myTurn ? 'is-active' : ''}><i className="tt-chip is-partner" />{partnerFirst} · O</span>
            </div>
            <p className="tt-hint">
              {miniGame.finished
                ? '+15 Duo XP added to your pact.'
                : tttVariant === 'BOLT'
                  ? miniGame.fadingMine !== null && miniGame.myTurn
                    ? 'Your faded X clears on your next tap.'
                    : 'Only 3 marks stay on the board — no draws.'
                  : 'Classic rules · 3 in a row or draw.'}
            </p>
            {miniGame.finished && (
              <button type="button" className="tt-rematch" disabled={busy} onClick={() => void start('TIC_TAC_TOE', tttVariant)}>
                <RotateCcw size={13} aria-hidden="true" /> Rematch
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="rps-mat">
          <div className="rps-tally">
            <div className="rps-who">
              <span>You</span>
              <strong>{miniGame.myWins}</strong>
              <span className="rps-dots" aria-hidden="true">
                <i className={miniGame.myWins >= 1 ? 'is-mine' : ''} />
                <i className={miniGame.myWins >= 2 ? 'is-mine' : ''} />
              </span>
            </div>
            <span className="rps-sep">Best of 3</span>
            <div className="rps-who is-right">
              <span>{partnerFirst}</span>
              <strong>{miniGame.partnerWins}</strong>
              <span className="rps-dots" aria-hidden="true">
                <i className={miniGame.partnerWins >= 1 ? 'is-partner' : ''} />
                <i className={miniGame.partnerWins >= 2 ? 'is-partner' : ''} />
              </span>
            </div>
          </div>

          {!miniGame.finished ? (
            miniGame.myChoice ? (
              <div className="rps-locked">
                <Lock size={14} aria-hidden="true" />
                <span>You picked <b>{RPS_LABEL[miniGame.myChoice]}</b> — waiting for {partnerFirst}.</span>
              </div>
            ) : (
              <div className="rps-row" role="group" aria-label="Choose Rock, Paper, or Scissors">
                {RPS_OPTIONS.map((opt) => (
                  <button
                    type="button"
                    key={opt.id}
                    className="rps-tile"
                    disabled={busy}
                    onClick={() => void makeMove({ choice: opt.id })}
                  >
                    <RpsIcon id={opt.id} size={22} />
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            )
          ) : (
            <div className="rps-done">
              <span>+15 Duo XP added to your pact.</span>
              <button type="button" className="tt-rematch" disabled={busy} onClick={() => void start('RPS')}>
                <RotateCcw size={13} aria-hidden="true" /> Rematch
              </button>
            </div>
          )}

          {miniGame.history?.length > 0 && (
            <div className="rps-log">
              {miniGame.history.slice(-3).map((item) => (
                <span key={item.round} className={item.winner === 'YOU' ? 'is-win' : ''}>
                  R{item.round} · {RPS_LABEL[item.myChoice]} vs {RPS_LABEL[item.partnerChoice]}
                  {item.winner === 'YOU' ? ' ✓' : item.winner === 'DRAW' ? ' =' : ''}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {error && <p className="duo-care-error" role="alert">{error}</p>}
    </div>
  );
};
