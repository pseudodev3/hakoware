import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  Coffee,
  HeartHandshake,
  Lock,
  MailOpen,
  Moon,
  Sun
} from 'lucide-react';
import { applyTheme, getInitialTheme } from '../../lib/theme';
import { useLanguage } from '../../i18n/LanguageContext';
import { LanguageToggle } from '../../i18n/LanguageToggle';
import { HOMEPAGE_FAQ } from '../../lib/siteSeo';
import './LandingPage.css';

const CONTRACT_RHYTHMS = [
  {
    id: 'ghost',
    modeId: 'DONT_GHOST',
    title: "Don't Ghost Me",
    pace: 'Every 3 days',
    season: '30-day season',
    note: 'Classic',
    copy: 'Three quiet days before playful debt starts following you around. Enough nudge to reach out without feeling like a chore.'
  },
  {
    id: 'distance',
    modeId: 'LONG_DISTANCE',
    title: 'Long Distance',
    pace: 'Every 4 days',
    season: '45-day season',
    note: 'Voice-friendly',
    copy: 'Extra breathing room across time zones, with bonus Duo XP when you show up with your actual voice.'
  },
  {
    id: 'lockin',
    modeId: 'LOCK_IN',
    title: '30-Day Lock-In',
    pace: 'Daily',
    season: '30-day season',
    note: 'Tight rhythm',
    copy: 'For two people who swore they would keep a daily habit together and want a visible ledger to prove it.'
  },
  {
    id: 'chaos',
    modeId: 'CHAOS',
    title: 'Chaos Contract',
    pace: '3-day base',
    season: '30-day season',
    note: 'Wildcard',
    copy: 'Mid-season rule twists and mild consequences when you both want a little drama with your check-ins.'
  }
];

const BOOTH_SCENES = [
  { id: 'note', label: 'Sealed note', icon: MailOpen },
  { id: 'table', label: 'At the table', icon: Coffee },
  { id: 'care', label: 'Low battery', icon: Moon }
];

const PRINCIPLES = [
  {
    title: 'Private before it leaves your phone.',
    copy: 'Messages, photos, and voice notes are end-to-end encrypted on your device. No public follower counts, no algorithmic timeline, and no ads.'
  },
  {
    title: 'Built for real life, not fragile streaks.',
    copy: 'Pause your clock for 48 hours on Low Battery, slide a Peace Offering card when things feel off, or spend Aura to quietly cover a friend’s tab.'
  },
  {
    title: 'Open your seat for 30 quiet minutes.',
    copy: 'Set a steaming cup on the Table when you are walking or unwinding. If a friend pulls up a chair, you both get a Warm Seat bonus. If not, it clears silently.'
  }
];

export const LandingPage = ({ onEnter }) => {
  const { t } = useLanguage();
  const [scrolled, setScrolled] = useState(false);
  const [theme, setTheme] = useState(() => (typeof window !== 'undefined' ? getInitialTheme() : 'dark'));
  const [scene, setScene] = useState('note');
  const [noteUnsealed, setNoteUnsealed] = useState(false);
  const [noteReplied, setNoteReplied] = useState(false);
  const [joinedSeat, setJoinedSeat] = useState(false);
  const [peaceSent, setPeaceSent] = useState(false);
  const [selectedRhythmId, setSelectedRhythmId] = useState('ghost');

  const start = (modeId) => onEnter('signup', modeId);
  const activeRhythm = CONTRACT_RHYTHMS.find((item) => item.id === selectedRhythmId) || CONTRACT_RHYTHMS[0];

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 18);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const toggleTheme = () => setTheme((current) => (current === 'dark' ? 'light' : 'dark'));

  return (
    <div className="lp-root">
      <header className={`lp-nav ${scrolled ? 'is-scrolled' : ''}`}>
        <nav className="lp-nav-inner" aria-label={t('Main navigation')}>
          <a href="#top" className="lp-brand" aria-label="Hakoware">
            <img src="/hakoware-mark-v2.png" alt="" width="30" height="30" />
            <strong>Hakoware</strong>
          </a>

          <div className="lp-nav-actions">
            <button
              type="button"
              className="lp-icon-btn"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? t('Use light mode') : t('Use dark mode')}
              title={theme === 'dark' ? t('Use light mode') : t('Use dark mode')}
            >
              {theme === 'dark' ? <Sun size={16} strokeWidth={1.8} /> : <Moon size={16} strokeWidth={1.8} />}
            </button>
            <LanguageToggle />
            <button type="button" className="lp-text-btn" onClick={() => onEnter('login')}>
              {t('Log in')}
            </button>
            <button type="button" className="lp-cta-btn is-compact" onClick={() => start()}>
              {t('Save a seat')}
            </button>
          </div>
        </nav>
      </header>

      <main id="top">
        <section className="lp-hero" aria-labelledby="lp-hero-title">
          <div className="lp-container">
            <div className="lp-hero-editorial">
              <div className="lp-hero-copy">
                <p className="lp-kicker">
                  <Lock size={13} strokeWidth={1.9} aria-hidden="true" />
                  <span>{t('Table of 8 · End-to-end encrypted')}</span>
                </p>
                <h1 id="lp-hero-title">
                  {t('A small table for the people you actually keep.')}
                </h1>
              </div>
              <div className="lp-hero-aside">
                <p className="lp-lead">
                  {t('Private Duo chats, voice notes, sealed memories, and gentle check-in rhythms for your eight closest friends. No feeds, no algorithms, no noise.')}
                </p>
                <div className="lp-hero-cta-row">
                  <button type="button" className="lp-cta-btn" onClick={() => start()}>
                    <span>{t('Pull up a chair')}</span>
                    <ArrowRight size={16} strokeWidth={2} aria-hidden="true" />
                  </button>
                  <span className="lp-hero-footnote">
                    {t('Free · Encrypted on your device')}
                  </span>
                </div>
              </div>
            </div>

            <div className="lp-stage" role="region" aria-label={t('Interactive Duo preview')}>
              <div className="lp-booth lp-booth-wide">
                <aside className="lp-booth-rail" aria-label={t('Table of 8 seats')}>
                  <div className="lp-rail-head">
                    <strong>{t('Your table')}</strong>
                    <span>3 / 8</span>
                  </div>
                  <div className="lp-rail-seats">
                    <div className="lp-rail-seat is-active">
                      <span className="lp-rail-avatar is-warm" aria-hidden="true">M</span>
                      <div>
                        <strong>Mina</strong>
                        <small>{t('At the table · 24m')}</small>
                      </div>
                    </div>
                    <div className="lp-rail-seat">
                      <span className="lp-rail-avatar" aria-hidden="true">K</span>
                      <div>
                        <strong>Kenji</strong>
                        <small>{t('Day 42 · Season 2')}</small>
                      </div>
                    </div>
                    <div className="lp-rail-seat">
                      <span className="lp-rail-avatar" aria-hidden="true">S</span>
                      <div>
                        <strong>Sora</strong>
                        <small>{t('Low battery · 48h')}</small>
                      </div>
                    </div>
                    <div className="lp-rail-open-slots">
                      <span>{t('5 open seats waiting')}</span>
                    </div>
                  </div>
                  <div className="lp-rail-foot">
                    <Lock size={11} strokeWidth={2} aria-hidden="true" />
                    <span>{t('Zero ads or tracking')}</span>
                  </div>
                </aside>

                <div className="lp-booth-main">
                  <div className="lp-booth-head">
                    <div className="lp-booth-duo">
                      <span className="lp-booth-avatar" aria-hidden="true">M</span>
                      <div>
                        <strong>{t('Sunday Coffee')}</strong>
                        <small>{t('You & Mina · Season 1 · Day 18')}</small>
                      </div>
                    </div>
                    <span className="lp-booth-e2ee">
                      <Lock size={11} strokeWidth={2} aria-hidden="true" />
                      <span>{t('Encrypted')}</span>
                    </span>
                  </div>

                  <div className="lp-booth-tabs" role="tablist" aria-label={t('Try a Hakoware moment')}>
                    {BOOTH_SCENES.map((tab) => {
                      const Icon = tab.icon;
                      const active = scene === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          className={`lp-booth-tab ${active ? 'is-active' : ''}`}
                          onClick={() => setScene(tab.id)}
                        >
                          <Icon size={14} strokeWidth={1.85} aria-hidden="true" />
                          <span>{t(tab.label)}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="lp-booth-body" aria-live="polite">
                    {scene === 'note' && (
                      <div className="lp-scene">
                        <div className={`lp-sealed-paper ${noteUnsealed ? 'is-open' : ''}`}>
                          <span className="lp-paper-from">{t('Sealed note from Mina')}</span>
                          {!noteUnsealed ? (
                            <>
                              <p className="lp-paper-teaser">{t('Waiting on your table. Tap to break the seal before you even sign up.')}</p>
                              <button
                                type="button"
                                className="lp-booth-action is-primary"
                                onClick={() => setNoteUnsealed(true)}
                              >
                                {t('Break the seal')}
                              </button>
                            </>
                          ) : (
                            <>
                              <p className="lp-paper-message">
                                {t('“Still owe you iced matcha from last week. Saved you a seat here so we stop disappearing for a month.”')}
                              </p>
                              {!noteReplied ? (
                                <button
                                  type="button"
                                  className="lp-booth-action is-primary"
                                  onClick={() => setNoteReplied(true)}
                                >
                                  {t('Send quick reply')}
                                </button>
                              ) : (
                                <div className="lp-reply-bubble">
                                  <p>{t('Thursday afternoon works. You’re buying.')}</p>
                                  <span><Check size={12} strokeWidth={2.2} aria-hidden="true" /> {t('Checked in · +10 Duo XP')}</span>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                        <div className="lp-scene-foot">
                          <span>{noteReplied ? t('Seat claimed · Season 1 live') : t('Invite links open the note first')}</span>
                          {noteUnsealed && (
                            <button
                              type="button"
                              className="lp-reset-link"
                              onClick={() => { setNoteUnsealed(false); setNoteReplied(false); }}
                            >
                              {t('Replay')}
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {scene === 'table' && (
                      <div className="lp-scene">
                        <div className="lp-open-seat-card">
                          <div className="lp-seat-top">
                            <span className="lp-seat-dot" aria-hidden="true" />
                            <strong>{t('Mina is at the table')}</strong>
                            <span className="lp-seat-time">{t('24m left')}</span>
                          </div>
                          <p className="lp-seat-vibe">{t('Walking, up for a call · “Grabbing coffee near the park”')}</p>
                          {!joinedSeat ? (
                            <button
                              type="button"
                              className="lp-booth-action is-primary"
                              onClick={() => setJoinedSeat(true)}
                            >
                              {t('Pull up a chair')}
                            </button>
                          ) : (
                            <div className="lp-warm-seat-reward">
                              <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                              <span>{t('Warm Seat overlap · +10 Duo XP & 1d debt eased')}</span>
                            </div>
                          )}
                        </div>
                        <div className="lp-scene-foot">
                          <span>{t('100% penalty-free. Clears silently when time is up.')}</span>
                          {joinedSeat && (
                            <button type="button" className="lp-reset-link" onClick={() => setJoinedSeat(false)}>
                              {t('Reset')}
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {scene === 'care' && (
                      <div className="lp-scene">
                        <div className="lp-care-preview">
                          <div className="lp-care-banner">
                            <Moon size={15} strokeWidth={1.9} aria-hidden="true" />
                            <div>
                              <strong>{t('Low battery · Clock paused 48h')}</strong>
                              <small>{t('“Recharging, not mad at you.” Zero debt added.')}</small>
                            </div>
                          </div>

                          <div className="lp-peace-card">
                            <div className="lp-peace-head">
                              <HeartHandshake size={14} strokeWidth={1.9} aria-hidden="true" />
                              <span>{t('Peace Offering')}</span>
                            </div>
                            <p>{t('“I’ve been off lately, can we reset?”')}</p>
                            {!peaceSent ? (
                              <button
                                type="button"
                                className="lp-booth-action"
                                onClick={() => setPeaceSent(true)}
                              >
                                {t('Meet halfway')}
                              </button>
                            ) : (
                              <span className="lp-peace-done">
                                <Check size={13} strokeWidth={2.2} aria-hidden="true" />
                                {t('Reset accepted · +10 Duo XP')}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="lp-scene-foot">
                          <span>{t('Honesty made easier than disappearing.')}</span>
                          {peaceSent && (
                            <button type="button" className="lp-reset-link" onClick={() => setPeaceSent(false)}>
                              {t('Reset')}
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="lp-manifesto" aria-labelledby="lp-manifesto-title">
          <div className="lp-container lp-manifesto-grid">
            <div className="lp-manifesto-lead">
              <h2 id="lp-manifesto-title">
                {t('Why only eight seats?')}
              </h2>
              <p>
                {t('Most apps turn friendships into public feeds or chores to clear before midnight. Hakoware stays small on purpose so showing up feels warm again.')}
              </p>
            </div>

            <div className="lp-principles">
              {PRINCIPLES.map((item) => (
                <article key={item.title} className="lp-principle-row">
                  <h3>{t(item.title)}</h3>
                  <p>{t(item.copy)}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-rhythms" aria-labelledby="lp-rhythms-title">
          <div className="lp-container">
            <div className="lp-rhythms-head">
              <h2 id="lp-rhythms-title">{t('Pick a rhythm that fits the friendship.')}</h2>
              <p>{t('Every Duo sets its own cadence. Change pace, pause when life gets loud, or keep a shared shelf of keepsakes and sealed notes across seasons.')}</p>
            </div>

            <div className="lp-rhythms-layout">
              <div className="lp-rhythm-list" role="tablist" aria-label={t('Contract rhythms')}>
                {CONTRACT_RHYTHMS.map((rhythm) => {
                  const selected = rhythm.id === activeRhythm.id;
                  return (
                    <button
                      key={rhythm.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      className={`lp-rhythm-row ${selected ? 'is-selected' : ''}`}
                      onClick={() => setSelectedRhythmId(rhythm.id)}
                    >
                      <span className="lp-rhythm-name">
                        <strong>{t(rhythm.title)}</strong>
                        <small>{t(rhythm.note)}</small>
                      </span>
                      <span className="lp-rhythm-pace">{t(rhythm.pace)}</span>
                    </button>
                  );
                })}
              </div>

              <div className="lp-rhythm-detail" role="tabpanel">
                <div className="lp-rhythm-specs">
                  <span>{t(activeRhythm.pace)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{t(activeRhythm.season)}</span>
                </div>
                <h3>{t(activeRhythm.title)}</h3>
                <p>{t(activeRhythm.copy)}</p>
                <button
                  type="button"
                  className="lp-cta-btn is-compact"
                  onClick={() => start(activeRhythm.modeId)}
                >
                  <span>{t('Start with {title}', { title: t(activeRhythm.title) })}</span>
                  <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="lp-faq" aria-labelledby="lp-faq-heading">
          <div className="lp-container lp-faq-grid">
            <div className="lp-faq-lead">
              <h2 id="lp-faq-heading">{t('Before you start.')}</h2>
              <p>{t('Short answers, no fine print.')}</p>
            </div>
            <div className="lp-faq-list">
              {HOMEPAGE_FAQ.map(([question, answer]) => (
                <details key={question}>
                  <summary>
                    <span>{t(question)}</span>
                    <span className="lp-faq-plus" aria-hidden="true">+</span>
                  </summary>
                  <p>{t(answer)}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-closing" aria-labelledby="lp-closing-title">
          <div className="lp-container lp-closing-inner">
            <img src="/hakoware-mark-v2.png" alt="" width="40" height="40" className="lp-closing-mark" />
            <h2 id="lp-closing-title">{t('Pick one friend. Save them a seat.')}</h2>
            <p>{t('Leave them a sealed note, send the link, and your private Duo booth opens the moment they reply.')}</p>
            <button type="button" className="lp-cta-btn" onClick={() => start()}>
              <span>{t('Create your account')}</span>
              <ArrowRight size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-container lp-footer-inner">
          <div className="lp-footer-brand">
            <img src="/hakoware-mark-v2.png" alt="" width="24" height="24" />
            <span>{t('Hakoware · Made for real friends, not feeds.')}</span>
          </div>
          <nav className="lp-footer-links" aria-label={t('Explore, legal, and support')}>
            <Link to="/close-friends">{t('Close friends')}</Link>
            <Link to="/long-distance">{t('Long distance')}</Link>
            <Link to="/tabletop-games">{t('Tabletop games')}</Link>
            <Link to="/privacy">{t('Privacy')}</Link>
            <Link to="/terms">{t('Terms')}</Link>
            <Link to="/community">{t('Community')}</Link>
            <Link to="/contact">{t('Contact')}</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
};
