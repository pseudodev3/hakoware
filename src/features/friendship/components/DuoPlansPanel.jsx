import React, { useState } from 'react';
import { Cake, Calendar, Check, Coffee, Lock, MapPin, Pin, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import {
  addDuoPlan,
  addDuoSpecialDate,
  confirmDuoPlan,
  confirmStandaloneHangout,
  removeDuoPlan,
  removeDuoSpecialDate,
  togglePinDuoPlan
} from '../../../services/friendshipService';
import { useLanguage } from '../../../i18n/LanguageContext';
import './DuoCare.css';

export const DuoPlansPanel = ({ friendshipId, partnerName, plans, onUpdated, onOpenPact }) => {
  const { t } = useLanguage();
  const countdownText = (days) => {
    if (days === 0) return t('Today');
    if (days === 1) return t('Tomorrow');
    return t('In {days}d', { days });
  };
  const [title, setTitle] = useState('');
  const [when, setWhen] = useState('');
  const [hangoutNote, setHangoutNote] = useState('');
  const [dateTitle, setDateTitle] = useState('');
  const [dateKey, setDateKey] = useState('');
  const [annual, setAnnual] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [celebrate, setCelebrate] = useState('');

  const partnerFirst = (partnerName || t('Friend')).trim().split(/\s+/)[0];
  const data = plans || { items: [], pinned: null, pendingHangout: null, hangoutCount: 0, specialDates: [] };
  const specialDates = data.specialDates || [];

  const run = async (key, action, successMsg) => {
    if (busy) return;
    setBusy(key);
    setError('');
    setCelebrate('');
    try {
      const result = await action();
      if (result?.plans) onUpdated?.(result.plans, result.rewards);
      if (result?.completed) {
        setCelebrate(t('Memory stamped on your Shelf · +{aura} Aura & +{xp} Duo XP', { aura: result.rewards?.aura || 40, xp: result.rewards?.xp || 50 }));
      } else if (successMsg) {
        setCelebrate(successMsg);
      }
    } catch (err) {
      setError(err.message || t('Could not update plans.'));
    } finally {
      setBusy('');
    }
  };

  const submitPlan = (event) => {
    event.preventDefault();
    if (!title.trim()) return;
    void run('add', async () => {
      const res = await addDuoPlan(friendshipId, { title: title.trim(), when: when.trim(), pin: !data.pinned });
      setTitle('');
      setWhen('');
      return res;
    });
  };

  const submitHangout = (event) => {
    event.preventDefault();
    void run('hangout', async () => {
      const res = await confirmStandaloneHangout(friendshipId, hangoutNote.trim());
      setHangoutNote('');
      return res;
    }, t('Sent to {name}. Once they tap confirm, you both get +40 Aura & +50 Duo XP.', { name: partnerFirst }));
  };

  const submitSpecialDate = (event) => {
    event.preventDefault();
    if (!dateTitle.trim() || !dateKey) return;
    void run('add-date', async () => {
      const res = await addDuoSpecialDate(friendshipId, { title: dateTitle.trim(), dateKey, annual });
      setDateTitle('');
      setDateKey('');
      return res;
    });
  };

  return (
    <div className="duo-plans-panel">
      <section className="plans-irl-card" aria-label={t('Get off the screen')}>
        <div className="plans-irl-head">
          <div>
            <h2>{t('Get off the screen')}</h2>
            <p>{t('Texting keeps the light on. Meeting up or calling for real is what counts most. Both confirm to earn +40 Aura & +50 Duo XP.')}</p>
          </div>
          {data.hangoutCount > 0 && (
            <span className="plans-irl-count">{t(data.hangoutCount === 1 ? '{count} real hangout' : '{count} real hangouts', { count: data.hangoutCount })}</span>
          )}
        </div>

        {data.pendingHangout && !data.pendingHangout.initiatedByMe ? (
          <div className="plans-confirm-banner">
            <div>
              <strong>{t('{name} says you hung out', { name: partnerFirst })}</strong>
              <small>{t('“{label}”. Confirm to stamp this on your Shelf.', { label: data.pendingHangout.label })}</small>
            </div>
            <button
              type="button"
              className="btn btn-aura btn-sm"
              disabled={Boolean(busy)}
              onClick={() => void run('confirm-standalone', () => confirmStandaloneHangout(friendshipId, data.pendingHangout.label))}
            >
              <Check size={14} /> {t('Confirm · +40 Aura')}
            </button>
          </div>
        ) : data.pendingHangout?.initiatedByMe ? (
          <p className="plans-waiting-note">
            <Coffee size={14} aria-hidden="true" />
            <span>{t('Waiting for {name} to confirm “{label}”.', { name: partnerFirst, label: data.pendingHangout.label })}</span>
          </p>
        ) : (
          <form className="plans-irl-form" onSubmit={submitHangout}>
            <input
              type="text"
              maxLength={80}
              placeholder={t('Just hung out or called? (e.g. Coffee, 1hr call…)')}
              value={hangoutNote}
              onChange={(e) => setHangoutNote(e.target.value)}
            />
            <button type="submit" className="btn btn-aura btn-sm" disabled={Boolean(busy)}>
              <Check size={14} /> {busy === 'hangout' ? t('Saving…') : t('We hung out')}
            </button>
          </form>
        )}

        {celebrate && <p className="plans-celebrate" role="status">{celebrate}</p>}
        {error && <p className="duo-care-error" role="alert">{error}</p>}
      </section>

      <section className="plans-list-section" aria-label={t('Next hangout & someday list')}>
        <div className="plans-section-head">
          <h3><MapPin size={15} aria-hidden="true" /> {t('Next hangout & someday list')}</h3>
          <small>{t('Pin one plan to keep it at the top of chat.')}</small>
        </div>

        <form className="plans-add-form" onSubmit={submitPlan}>
          <input
            type="text"
            maxLength={100}
            placeholder={t('Try that ramen spot, Sunday walk, catch-up call…')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <input
            type="text"
            className="plans-when-input"
            maxLength={40}
            placeholder={t('When? (optional)')}
            value={when}
            onChange={(e) => setWhen(e.target.value)}
          />
          <button type="submit" className="duo-care-chip-btn" disabled={Boolean(busy) || !title.trim()}>
            <Plus size={14} /> {t('Add')}
          </button>
        </form>

        {data.items.length === 0 ? (
          <p className="plans-empty">{t('Nothing pinned yet. Drop one thing you actually want to do together so “we should hang out sometime” actually happens.')}</p>
        ) : (
          <ul className="plans-list">
            {data.items.map((item) => (
              <li key={item.id} className={`plan-row ${item.pinned ? 'is-pinned' : ''}`}>
                <div className="plan-row-copy">
                  <strong>
                    {item.pinned && <span className="plan-next-tag">{t('Next')}</span>}
                    {item.title}
                  </strong>
                  {item.when && <small><Calendar size={11} aria-hidden="true" /> {item.when}</small>}
                </div>
                <div className="plan-row-actions">
                  <button
                    type="button"
                    className={`plan-action-btn ${item.partnerConfirmed && !item.myConfirmed ? 'is-ready' : ''}`}
                    disabled={Boolean(busy) || item.myConfirmed}
                    onClick={() => void run(`done-${item.id}`, () => confirmDuoPlan(friendshipId, item.id), t('Marked done. Waiting for {name} to confirm.', { name: partnerFirst }))}
                  >
                    <Check size={13} />
                    <span>
                      {item.myConfirmed
                        ? t('Waiting on {name}', { name: partnerFirst })
                        : item.partnerConfirmed
                          ? t('Confirm done')
                          : t('We did this')}
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`plan-icon-btn ${item.pinned ? 'is-pinned' : ''}`}
                    aria-label={item.pinned ? t('Unpin from chat') : t('Pin as next hangout')}
                    title={item.pinned ? t('Unpin') : t('Pin as next')}
                    disabled={Boolean(busy)}
                    onClick={() => void run(`pin-${item.id}`, () => togglePinDuoPlan(friendshipId, item.id))}
                  >
                    <Pin size={14} />
                  </button>
                  <button
                    type="button"
                    className="plan-icon-btn"
                    aria-label={t('Remove plan')}
                    title={t('Remove')}
                    disabled={Boolean(busy)}
                    onClick={() => void run(`del-${item.id}`, () => removeDuoPlan(friendshipId, item.id))}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="plans-list-section" aria-label={t('Special dates')}>
        <div className="plans-section-head">
          <h3><Cake size={15} aria-hidden="true" /> {t('Special dates')}</h3>
          <small className="plans-private-note"><Lock size={11} aria-hidden="true" /> {t('Only visible to you. Quietly nudges you on the day.')}</small>
        </div>

        <form className="plans-date-form" onSubmit={submitSpecialDate}>
          <input
            type="text"
            maxLength={60}
            placeholder={t('{name}’s birthday, big interview, exam…', { name: partnerFirst })}
            value={dateTitle}
            onChange={(e) => setDateTitle(e.target.value)}
            required
          />
          <input
            type="date"
            className="plans-date-input"
            aria-label={t('Date')}
            value={dateKey}
            onChange={(e) => setDateKey(e.target.value)}
            required
          />
          <button
            type="button"
            className={`plans-annual-toggle ${annual ? 'is-on' : ''}`}
            aria-pressed={annual}
            onClick={() => setAnnual((v) => !v)}
          >
            {annual ? t('Every year') : t('One time')}
          </button>
          <button type="submit" className="duo-care-chip-btn" disabled={Boolean(busy) || !dateTitle.trim() || !dateKey}>
            <Plus size={14} /> {t('Save')}
          </button>
        </form>

        {specialDates.length > 0 && (
          <ul className="plans-list">
            {specialDates.map((item) => (
              <li key={item.id} className={`plan-row ${item.daysUntil <= 1 ? 'is-soon' : ''}`}>
                <div className="plan-row-copy">
                  <strong>
                    <span className={`plan-day-tag ${item.daysUntil === 0 ? 'is-today' : ''}`}>{countdownText(item.daysUntil)}</span>
                    {item.title}
                  </strong>
                  <small>{item.displayDate}{item.annual ? t(' · repeats yearly') : ''}</small>
                </div>
                <button
                  type="button"
                  className="plan-icon-btn"
                  aria-label={`${t('Remove')} ${item.title}`}
                  disabled={Boolean(busy)}
                  onClick={() => void run(`del-date-${item.id}`, () => removeDuoSpecialDate(friendshipId, item.id))}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="plans-pact-footer">
        <button type="button" className="plans-pact-link" onClick={onOpenPact}>
          <SlidersHorizontal size={14} aria-hidden="true" />
          <span>{t('Pact details & check-in rhythm')}</span>
        </button>
      </div>
    </div>
  );
};
