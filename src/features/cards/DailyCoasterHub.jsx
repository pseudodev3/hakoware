import React, { useCallback, useEffect, useState } from 'react';
import { Check, Coffee, Sparkles, Zap } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { equipCollectibleCharm, flipDailyCoaster, getPlayHub, peekPlayHub } from '../../services/cardService';
import { CardArtwork } from './CardArtwork';
import { useLanguage } from '../../i18n/LanguageContext';
import './CozyGames.css';

export const DailyCoasterHub = ({ compact = false, showCharms = true, onReward, showToast }) => {
  const { refreshUser } = useAuth();
  const { isZh, t } = useLanguage();
  const [hub, setHub] = useState(() => peekPlayHub() || null);
  const [flippingSlot, setFlippingSlot] = useState(null);
  const [reward, setReward] = useState(null);
  const [charmBusy, setCharmBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await getPlayHub();
      setHub(data);
    } catch {
      // Keep Home calm if hub fails to load.
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleFlip = async (slot) => {
    if (flippingSlot !== null || hub?.coasterFlippedToday) return;
    setFlippingSlot(slot);
    try {
      const result = await flipDailyCoaster(slot);
      setReward(result.reward);
      if (result.hub) setHub(result.hub);
      onReward?.(result);
      void refreshUser?.();
      showToast?.(
        result.reward.type === 'CHARM_DROP'
          ? `New Charm: ${result.reward.cardName} + ${result.reward.aura} Aura!`
          : `+${result.reward.aura} Aura from today’s coaster!`,
        'SUCCESS'
      );
    } catch (err) {
      showToast?.(err.message || 'Could not flip today’s coaster.', 'ERROR');
    } finally {
      setFlippingSlot(null);
    }
  };

  const handleEquip = async (cardId) => {
    if (charmBusy) return;
    setCharmBusy(true);
    try {
      const next = hub?.equippedCharm === cardId ? null : cardId;
      const result = await equipCollectibleCharm(next);
      if (result.hub) setHub(result.hub);
      showToast?.(next ? `${next.replace('_', ' ')} Charm equipped!` : 'Charm unequipped.', 'SUCCESS');
    } catch (err) {
      showToast?.(err.message || 'Could not equip this charm.', 'ERROR');
    } finally {
      setCharmBusy(false);
    }
  };

  if (!hub || !Array.isArray(hub.perks)) return null;
  const activePerk = hub.perks.find((item) => item.id === hub.equippedCharm);

  return (
    <section className={`coaster-hub ${compact ? 'is-compact' : ''}`} aria-label={t('Daily cafe coaster')}>
      <div className="coaster-section">
        <div className="coaster-head">
          <div>
            <h3><Coffee size={15} aria-hidden="true" /> {t('Daily cafe coaster')}</h3>
            <p>{hub.coasterFlippedToday ? t('Flipped for today. Fresh coasters tomorrow.') : t('Tap one coaster for free Aura or a Collectible Charm.')}</p>
          </div>
          {!hub.coasterFlippedToday && <span className="coaster-ready-pill">{t('Ready')}</span>}
        </div>

        {reward ? (
          <div className="coaster-reward-card" role="status">
            <div className="coaster-reward-top">
              <strong>
                {reward.type === 'CHARM_DROP' ? (isZh ? `获得「${reward.cardName}」小物！` : `Unlocked ${reward.cardName} Charm!`) : `+${reward.aura} ${t('Aura')}`}
              </strong>
              <span><Zap size={13} aria-hidden="true" /> +{reward.aura} {t('Aura')}</span>
            </div>
            {reward.perk && <p className="coaster-reward-perk">{reward.perk}</p>}
            <small>“{reward.quote}”</small>
          </div>
        ) : !hub.coasterFlippedToday ? (
          <div className="coaster-trio" role="group" aria-label={t('Daily cafe coaster')}>
            {[0, 1, 2].map((slot) => (
              <button
                type="button"
                key={slot}
                className={`coaster-tile ${flippingSlot === slot ? 'is-flipping' : ''}`}
                disabled={flippingSlot !== null}
                onClick={() => void handleFlip(slot)}
              >
                <span className="coaster-mark" aria-hidden="true"><Sparkles size={16} /></span>
                <strong>{t('Coaster {num}', { num: slot + 1 })}</strong>
                <small>{t('Tap to flip')}</small>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {!compact && showCharms && (
        <div className="charm-section">
          <div className="coaster-head">
            <div>
              <h3><Sparkles size={15} aria-hidden="true" /> {t('Collectible Power-Up Charms')}</h3>
              <p>
                {activePerk
                  ? `${t('Active')}: ${activePerk.name} · ${activePerk.perk}`
                  : t('Earn collectible charms free from Daily Cafe Coaster flips, equip 1 active passive perk at a time, and trade spare copies with friends.')}
              </p>
            </div>
            <span className="coaster-count-pill">{hub.ownedCharms.length} / {hub.perks.length}</span>
          </div>
          <div className="charm-grid">
            {hub.perks.map((item) => {
              const owned = hub.ownedCharms.includes(item.id);
              const equipped = hub.equippedCharm === item.id;
              return (
                <button
                  type="button"
                  key={item.id}
                  className={`charm-card ${owned ? 'is-owned' : 'is-locked'} ${equipped ? 'is-equipped' : ''}`}
                  disabled={!owned || charmBusy}
                  aria-pressed={equipped}
                  onClick={() => void handleEquip(item.id)}
                >
                  <CardArtwork cardId={item.id} size={44} />
                  <div className="charm-card-copy">
                    <strong>{item.name}{equipped && <span className="charm-active-tag"><Check size={11} /> {t('Active')}</span>}</strong>
                    <small>{item.perk}</small>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
