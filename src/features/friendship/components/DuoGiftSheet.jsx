import React, { useState } from 'react';
import { Coffee, Gift, Zap } from 'lucide-react';
import { ActionSheet } from '../../../shared/components/ActionSheet';
import { leaveCoffeeOnTable, sendDuoGift } from '../../../services/friendshipService';
import { useLanguage } from '../../../i18n/LanguageContext';
import './DuoCare.css';

const GIFTS = [
  { id: 'MATCHA_DROP', label: 'Matcha & Pastry Drop', description: 'Drop a warm cafe treat straight into your chat.', cost: 25, xp: 15, tone: 'matcha' },
  { id: 'GOLD_WAX_SEAL', label: 'Gold Wax Seal', description: 'Stamp a collector seal onto your shared shelf.', cost: 35, xp: 20, tone: 'honey' },
  { id: 'POLAROID_PACK', label: 'Polaroid Stamp Pack', description: 'Celebrate your friendship story together.', cost: 40, xp: 25, tone: 'berry' },
  { id: 'ESPRESSO_BOOTH', label: 'Candlelit Booth Treat', description: 'Treat your Duo to an evening booth moment.', cost: 50, xp: 30, tone: 'tangerine' }
];

export const DuoGiftSheet = ({ friendshipId, partnerName, auraBalance = 0, onClose, onSent }) => {
  const { t } = useLanguage();
  const [selectedId, setSelectedId] = useState(GIFTS[0].id);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const selected = GIFTS.find((g) => g.id === selectedId) || GIFTS[0];
  const canAfford = Number(auraBalance || 0) >= selected.cost;

  const submitGift = async (event) => {
    event.preventDefault();
    if (busy || !canAfford) return;
    setBusy(true);
    setError('');
    try {
      const result = await sendDuoGift(friendshipId, { giftId: selected.id, note: note.trim() });
      onSent?.(result.item, 'gift');
      onClose?.();
    } catch (err) {
      setError(err.message || t('Could not send this gift.'));
    } finally {
      setBusy(false);
    }
  };

  const handleCoffee = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await leaveCoffeeOnTable(friendshipId);
      onSent?.(result.item, 'coffee');
      onClose?.();
    } catch (err) {
      setError(err.message || t('Could not leave a coffee right now.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ActionSheet title={t('Treat {name}', { name: partnerName })} onClose={() => { if (!busy) onClose?.(); }}>
      <div className="duo-gift-sheet">
        <button type="button" className="duo-coffee-quick" disabled={busy} onClick={() => void handleCoffee()}>
          <span className="duo-coffee-icon" aria-hidden="true"><Coffee size={18} /></span>
          <span>
            <strong>{t('Leave a coffee on their table')}</strong>
            <small>{t('Free warm knock. No reply needed, just “thinking of you.”')}</small>
          </span>
        </button>

        <div className="duo-gift-divider">
          <span>{t('Or spend Aura on a Duo treat')}</span>
          <b className="duo-gift-balance"><Zap size={12} aria-hidden="true" /> {Number(auraBalance || 0)} {t('Aura')}</b>
        </div>

        <form className="duo-gift-form" onSubmit={submitGift}>
          <div className="duo-gift-grid" role="group" aria-label={t('Treat Duo')}>
            {GIFTS.map((gift) => (
              <button
                type="button"
                key={gift.id}
                className={`duo-gift-option tone-${gift.tone}`}
                aria-pressed={selectedId === gift.id}
                onClick={() => setSelectedId(gift.id)}
              >
                <div className="duo-gift-opt-top">
                  <strong>{t(gift.label)}</strong>
                  <span>{gift.cost} {t('Aura')}</span>
                </div>
                <small>{t(gift.description)}</small>
                <em>+{gift.xp} {t('Duo XP')}</em>
              </button>
            ))}
          </div>

          <label className="duo-gift-note-field">
            <span>{t('Add a short note (optional)')}</span>
            <input
              type="text"
              maxLength={160}
              placeholder={t('For {name}…', { name: partnerName })}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>

          {error && <p className="duo-care-error" role="alert">{error}</p>}

          <button type="submit" className="btn btn-aura w-full" disabled={busy || !canAfford}>
            <Gift size={15} />
            <span>{busy ? t('Sending…') : canAfford ? t('Gift {label} ({cost} Aura)', { label: t(selected.label), cost: selected.cost }) : t('Need {cost} Aura', { cost: selected.cost })}</span>
          </button>
        </form>
      </div>
    </ActionSheet>
  );
};
