import React, { useEffect, useState } from 'react';
import { Check, Clock3, Dice5, ShieldCheck, Trash2, X } from 'lucide-react';
import { Modal } from '../../../shared/components/Modal';
import { Input } from '../../../shared/components/Input';
import { Button } from '../../../shared/components/Button';
import { api } from '../../../lib/api';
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
  const [deleteLoading, setDeleteLoading] = useState(false);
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
    if (isOpen) setLimit(perspective?.limit || 7);
  }, [isOpen, perspective?.limit, friendship?._id]);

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
    if (!window.confirm(t('End your contract with {name}?', { name: friend.displayName }))) return;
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

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('Contract with {name}', { name: friend.displayName })} size="md">
      <div className="contract-settings-content">
        <section className={`contract-rule-summary ${isChaos ? 'chaos' : ''}`}>
          <span className="contract-rule-icon">
            {isChaos ? <Dice5 size={18} /> : <ShieldCheck size={18} />}
          </span>
          <div className="contract-rule-copy">
            <strong>{t(modeName)}</strong>
            <p>{perspective?.limit || 7}d · {t('Season {count}', { count: season.number || 1 })} · {t('Duo')} {t('Lv. {level}', { level: friendship.duoLevel || 1 })}</p>
          </div>
        </section>

        {isCustom ? (
          <form className="contract-settings-form" onSubmit={updateLimit}>
            <div>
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
            <Button variant="primary" type="submit" loading={loading}>{t('Save rule')}</Button>
          </form>
        ) : (
          <section className="fixed-rule-panel">
            <Clock3 size={17} strokeWidth={1.8} />
            <div>
              <strong>{t('{limit}-day grace period', { limit: perspective?.limit || 7 })}</strong>
              <p>{t('Fixed for this season.')}</p>
            </div>
          </section>
        )}

        {isChaos && (
          <section className="chaos-settings-panel">
            <div>
              <span>Chaos level</span>
              <strong>{friendship.chaos?.level || 1} / 5</strong>
            </div>
            <p>
              {friendship.chaos?.activeEvent
                ? `${friendship.chaos.activeEvent.name} is active now.`
                : friendship.chaos?.nextEventAt
                  ? `Next anomaly can strike around ${new Date(friendship.chaos.nextEventAt).toLocaleString()}.`
                  : 'Next anomaly unscheduled.'}
            </p>
          </section>
        )}

        <div className="contract-danger">
          <div>
            <strong>{t('End contract')}</strong>
            <p>{t('Ends the season and connection. Open bounty escrow is refunded. Can’t be undone.')}</p>
          </div>
          <Button variant="danger" icon={Trash2} loading={deleteLoading} onClick={terminate}>
            {t('End contract')}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
