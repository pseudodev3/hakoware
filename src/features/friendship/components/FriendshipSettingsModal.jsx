import React, { useEffect, useState } from 'react';
import { AlertTriangle, Bookmark, Check, Clock3, Dice5, Moon, ShieldCheck, Trash2, X } from 'lucide-react';
import { Modal } from '../../../shared/components/Modal';
import { Input } from '../../../shared/components/Input';
import { Button } from '../../../shared/components/Button';
import { UserAvatar } from '../../../shared/components/UserAvatar';
import { api } from '../../../lib/api';
import { getDuoStory, peekDuoStory, startDuoBreather } from '../../../services/friendshipService';
import './FriendshipSettingsModal.css';
import { DuoCover, DuoIdentity } from '../../../shared/components/DuoIdentity';
import { DUO_PALETTES, DUO_COVERS, normalizeDuoCover } from '../../../lib/duoIdentity';
import { saveDuoIdentity } from '../../../services/presentationService';
import { usePresentationViewport } from '../../../shared/hooks/usePresentationViewport';
import { useLanguage } from '../../../i18n/LanguageContext';

const MODE_NAMES = {
  DONT_GHOST: "Don't Ghost Me",
  GYM_PACT: 'Gym Pact',
  STUDY_ARC: 'Study Arc',
  LOCK_IN: '30-Day Lock-In',
  LONG_DISTANCE: 'Long Distance',
  BUILD_IN_PUBLIC: 'Build in Public',
  CHAOS: 'Chaos Contract',
  CUSTOM: 'Custom'
};

export const FriendshipSettingsModal = ({
  isOpen,
  mode = 'pact',
  onClose,
  friendship,
  currentUserId,
  onRefresh,
  showToast
}) => {
  const { t } = useLanguage();
  usePresentationViewport(isOpen);
  const user1Id = friendship?.user1?._id || friendship?.user1;
  const isUser1 = String(user1Id) === String(currentUserId);
  const perspective = isUser1 ? friendship?.user1Perspective : friendship?.user2Perspective;
  const friend = isUser1 ? friendship?.user2 : friendship?.user1;

  const [limit, setLimit] = useState(7);
  const [loading, setLoading] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [breatherLoading, setBreatherLoading] = useState(false);
  const [storySnapshot, setStorySnapshot] = useState(null);
  const [identity, setIdentity] = useState({ name: '', palette: 'citron', cover: 'monolith' });
  const [identityBusy, setIdentityBusy] = useState(false);
  const [identityError, setIdentityError] = useState('');

  const initialName = friendship?.identity?.name || '';
  const initialPalette = friendship?.identity?.palette || 'citron';
  const initialCover = normalizeDuoCover(friendship?.identity?.cover);

  useEffect(() => {
    if (isOpen) {
      setIdentity({
        name: initialName,
        palette: initialPalette,
        cover: initialCover
      });
      setIdentityError('');
    }
  }, [isOpen, friendship?._id, initialName, initialPalette, initialCover]);

  useEffect(() => {
    if (isOpen) {
      setLimit(perspective?.limit || 7);
      setConfirmEnd(false);
      setBreatherLoading(false);
      const fid = friendship?._id || friendship?.id;
      setStorySnapshot(fid ? peekDuoStory(fid) : null);
    }
  }, [isOpen, perspective?.limit, friendship?._id, friendship?.id]);

  useEffect(() => {
    if (!isOpen || !confirmEnd) return undefined;
    const fid = friendship?._id || friendship?.id;
    if (!fid) return undefined;
    let alive = true;
    void getDuoStory(fid).then((res) => {
      if (alive && res) setStorySnapshot(res);
    }).catch(() => {});
    return () => { alive = false; };
  }, [isOpen, confirmEnd, friendship?._id, friendship?.id]);

  if (!friendship || !friend) return null;

  const id = friendship._id || friendship.id;
  const isStyleMode = mode === 'style';

  const activePalette = DUO_PALETTES[identity.palette] || DUO_PALETTES.citron;
  const activeCoverLabel = DUO_COVERS[identity.cover] || DUO_COVERS.monolith;
  const isDirty = (
    identity.name.trim() !== initialName.trim()
    || identity.palette !== initialPalette
    || identity.cover !== initialCover
  );

  const handleSaveStyle = async (event) => {
    event.preventDefault();
    if (identityBusy || !isDirty) return;
    setIdentityBusy(true);
    setIdentityError('');
    try {
      await saveDuoIdentity(id, {
        name: identity.name.trim(),
        palette: identity.palette,
        cover: identity.cover
      });
      await onRefresh();
      showToast?.(t('Your Duo has a new look.'), 'SUCCESS');
      onClose();
    } catch (error) {
      setIdentityError(error.message);
    } finally {
      setIdentityBusy(false);
    }
  };

  if (isStyleMode) {
    const styleFooter = (
      <div className="duo-studio-footer">
        <Button variant="ghost" type="button" onClick={onClose} disabled={identityBusy}>
          {t('Cancel')}
        </Button>
        <Button
          variant="aura"
          type="submit"
          form="duo-style-form"
          loading={identityBusy}
          disabled={!isDirty || identityBusy}
        >
          {t('Save Duo look')}
        </Button>
      </div>
    );

    return (
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title={t('Style your Duo')}
        size="md"
        footer={styleFooter}
      >
        <form id="duo-style-form" className="duo-studio" onSubmit={handleSaveStyle}>
          <div className="duo-studio-preview">
            <DuoIdentity
              friendship={{ ...friendship, identity }}
              userId={currentUserId}
              variant="preview"
            />
          </div>

          <div className="duo-studio-field">
            <div className="duo-studio-label-row">
              <label htmlFor="duo-name-input">{t('Duo name')}</label>
              <span className="duo-studio-count">{identity.name.length}/32</span>
            </div>
            <div className="duo-studio-input-wrap">
              <input
                id="duo-name-input"
                type="text"
                value={identity.name}
                maxLength={32}
                placeholder={t('Your inside joke goes here')}
                onChange={(event) => {
                  setIdentity((prev) => ({ ...prev, name: event.target.value }));
                  if (identityError) setIdentityError('');
                }}
                disabled={identityBusy}
                autoComplete="off"
              />
              {identity.name.length > 0 && (
                <button
                  type="button"
                  className="duo-studio-clear"
                  onClick={() => setIdentity((prev) => ({ ...prev, name: '' }))}
                  disabled={identityBusy}
                  aria-label={t('Clear')}
                >
                  <X size={15} aria-hidden="true" />
                </button>
              )}
            </div>
            <p className="duo-studio-hint">{t('One shared name and look. Either of you can change it.')}</p>
          </div>

          <div className="duo-studio-group" role="group" aria-labelledby="duo-color-label">
            <div className="duo-studio-label-row">
              <span id="duo-color-label" className="duo-studio-label">{t('Color')}</span>
              <span className="duo-studio-value">{t(activePalette.name)}</span>
            </div>
            <div className="duo-swatch-rail">
              {Object.entries(DUO_PALETTES).map(([key, palette]) => {
                const selected = identity.palette === key;
                return (
                  <button
                    key={key}
                    type="button"
                    className="duo-swatch-btn"
                    aria-pressed={selected}
                    aria-label={t(palette.name)}
                    title={t(palette.name)}
                    style={{ '--swatch': palette.color, '--swatch-ink': palette.ink }}
                    disabled={identityBusy}
                    onClick={() => setIdentity((prev) => ({ ...prev, palette: key }))}
                  >
                    <span className="duo-swatch-dot" aria-hidden="true">
                      {selected && <Check size={15} strokeWidth={2.7} />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="duo-studio-group" role="group" aria-labelledby="duo-design-label">
            <div className="duo-studio-label-row">
              <span id="duo-design-label" className="duo-studio-label">{t('Card design')}</span>
              <span className="duo-studio-value">{t(activeCoverLabel)}</span>
            </div>
            <div
              className="duo-pattern-grid"
              style={{ '--duo-accent': activePalette.color, '--duo-ink': activePalette.ink }}
            >
              {Object.entries(DUO_COVERS).map(([key, label]) => {
                const selected = identity.cover === key;
                return (
                  <button
                    key={key}
                    type="button"
                    className="duo-pattern-tile"
                    aria-pressed={selected}
                    disabled={identityBusy}
                    onClick={() => setIdentity((prev) => ({ ...prev, cover: key }))}
                  >
                    <span className="duo-pattern-canvas" aria-hidden="true">
                      <DuoCover cover={key} />
                      {selected && (
                        <span className="duo-pattern-check">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                    </span>
                    <span className="duo-pattern-label">{t(label)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {identityError && (
            <p role="alert" className="duo-studio-error">{identityError}</p>
          )}
        </form>
      </Modal>
    );
  }

  const templateId = friendship.templateId || 'DONT_GHOST';
  const isCustom = templateId === 'CUSTOM';
  const isChaos = templateId === 'CHAOS';
  const modeName = MODE_NAMES[templateId] || MODE_NAMES.DONT_GHOST;
  const season = friendship.season || {};

  const updateLimit = async (event) => {
    event.preventDefault();
    setLoading(true);
    try {
      await api.put(`/friendships/${id}/limit`, { limit });
      showToast?.(t('Grace period updated'), 'SUCCESS');
      await onRefresh();
      onClose();
    } catch (error) {
      showToast?.(error.message || t('Could not update contract'), 'ERROR');
    } finally {
      setLoading(false);
    }
  };

  const terminate = async () => {
    if (deleteLoading || breatherLoading) return;
    setDeleteLoading(true);
    try {
      await api.delete(`/friendships/${id}`);
      showToast?.(t('Contract ended'), 'SUCCESS');
      await onRefresh();
      onClose();
    } catch (error) {
      showToast?.(error.message || t('Could not update contract'), 'ERROR');
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleBreather = async () => {
    if (breatherLoading || deleteLoading) return;
    setBreatherLoading(true);
    try {
      await startDuoBreather(id);
      showToast?.(t('72-hour breather started. Both clocks are paused.'), 'SUCCESS');
      await onRefresh();
      onClose();
    } catch (error) {
      showToast?.(error.message || t('Could not start a 72-hour breather right now.'), 'ERROR');
    } finally {
      setBreatherLoading(false);
    }
  };

  const memoryStats = storySnapshot?.story || friendship.story || null;
  const recentKeepsakes = (storySnapshot?.keepsakes || []).slice(0, 2);

  return (
    <Modal isOpen={isOpen} onClose={() => { if (!deleteLoading && !loading) onClose(); }} title={t('Contract with {name}', { name: friend.displayName })} size="md">
      <div className="contract-settings-sheet">
        <div className="contract-pact-hero">
          <UserAvatar person={friend} size="md" decorative />
          <div className="contract-pact-hero-copy">
            <div className="contract-pact-mode-line">
              {isChaos
                ? <Dice5 size={15} strokeWidth={1.75} className="is-chaos" aria-hidden="true" />
                : <ShieldCheck size={15} strokeWidth={1.75} aria-hidden="true" />}
              <strong>{t(modeName)}</strong>
            </div>
            <p>{friend.username ? `@${friend.username}` : friend.displayName}</p>
          </div>
        </div>

        <dl className="contract-pact-specs" aria-label={t('Contract details')}>
          <div>
            <dt>{t('Grace')}</dt>
            <dd>{perspective?.limit || 7}d</dd>
          </div>
          <div>
            <dt>{t('Seasons')}</dt>
            <dd>{t('Season {count}', { count: season.number || 1 })}</dd>
          </div>
          <div>
            <dt>{t('Duo')}</dt>
            <dd>{t('Lv. {level}', { level: friendship.duoLevel || 1 })}</dd>
          </div>
        </dl>

        {isCustom ? (
          <form className="contract-settings-form" onSubmit={updateLimit}>
            <div className="contract-settings-form-head">
              <h3>{t('Your grace period')}</h3>
              <p>{t('Set your check-in window.')}</p>
            </div>
            <Input
              label={t('Days')}
              type="number"
              min="1"
              max="30"
              icon={Clock3}
              value={limit}
              onChange={(event) => setLimit(Number(event.target.value))}
              required
            />
            <p className="settings-help">
              {limit === 1
                ? t('Debt starts after 1 day of silence.')
                : t('Debt starts after {limit} days of silence.', { limit })}
            </p>
            <div className="contract-settings-form-actions">
              <Button variant="aura" type="submit" loading={loading}>{t('Save rule')}</Button>
            </div>
          </form>
        ) : (
          <div className="fixed-rule-row">
            <Clock3 size={16} strokeWidth={1.7} aria-hidden="true" />
            <span>
              <strong>{t('{limit}-day grace period', { limit: perspective?.limit || 7 })}</strong>
              {' · '}
              {t('Fixed for this season.')}
            </span>
          </div>
        )}

        {isChaos && (
          <div className="chaos-settings-strip">
            <div className="chaos-settings-head">
              <span>{t('Chaos level')}</span>
              <strong>{friendship.chaos?.level || 1} / 5</strong>
            </div>
            <p>
              {friendship.chaos?.activeEvent
                ? `${friendship.chaos.activeEvent.name} is active now.`
                : friendship.chaos?.nextEventAt
                  ? `Next anomaly can strike around ${new Date(friendship.chaos.nextEventAt).toLocaleString()}.`
                  : t('Next anomaly unscheduled.')}
            </p>
          </div>
        )}

        <div className={`contract-end-zone ${confirmEnd ? 'is-confirming' : ''}`}>
          {!confirmEnd ? (
            <div className="contract-end-row">
              <div className="contract-end-copy">
                <strong>{t('End contract')}</strong>
                <p>{t('Ends the season and connection. Open bounty escrow is refunded.')}</p>
              </div>
              <button
                type="button"
                className="contract-end-trigger"
                disabled={loading || deleteLoading}
                onClick={() => setConfirmEnd(true)}
              >
                <Trash2 size={15} strokeWidth={1.75} aria-hidden="true" />
                <span>{t('End contract')}</span>
              </button>
            </div>
          ) : (
            <div className="contract-end-confirm" role="alertdialog" aria-label={t('End your contract with {name}?', { name: friend.displayName })}>
              <div className="contract-end-confirm-head">
                <AlertTriangle size={16} strokeWidth={1.8} aria-hidden="true" />
                <strong>{t('Need space, or ready to end this Duo?')}</strong>
              </div>
              {memoryStats && (
                <div className="contract-end-memories">
                  <p className="contract-end-memory-summary">
                    {t('You & {name} · Day {days} · Season {seasons}', {
                      name: friend.displayName,
                      days: memoryStats.daysTogether || 1,
                      seasons: memoryStats.seasonsCount || season.number || 1
                    })}
                    {memoryStats.keepsakeCount > 0 ? ` · ${t(memoryStats.keepsakeCount === 1 ? '{count} keepsake' : '{count} keepsakes', { count: memoryStats.keepsakeCount })}` : ''}
                  </p>
                  {recentKeepsakes.length > 0 && (
                    <div className="contract-end-keepsake-list">
                      {recentKeepsakes.map((item) => (
                        <blockquote key={item.id} className="contract-end-keepsake-quote">
                          <Bookmark size={12} aria-hidden="true" />
                          <span>{item.text.length > 110 ? `${item.text.slice(0, 110)}…` : item.text}</span>
                        </blockquote>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <div className="contract-breather-box">
                <div>
                  <strong>{t('Take a 72-hour breather instead')}</strong>
                  <p>{t('Pauses both clocks and quiets alerts for 3 days without erasing your shared history.')}</p>
                </div>
                <Button variant="secondary" icon={Moon} loading={breatherLoading} disabled={deleteLoading} onClick={handleBreather}>
                  {t('Take a 72-hour breather')}
                </Button>
              </div>
              <p className="contract-end-final-note">{t('Ending permanently removes this Duo and refunds open bounty escrow. Can’t be undone.')}</p>
              <div className="contract-end-confirm-actions">
                <Button variant="ghost" type="button" disabled={deleteLoading || breatherLoading} onClick={() => setConfirmEnd(false)}>
                  {t('Keep contract')}
                </Button>
                <Button variant="danger" icon={Trash2} loading={deleteLoading} disabled={breatherLoading} onClick={terminate}>
                  {t('Yes, end contract')}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
