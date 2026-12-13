import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  AudioLines,
  Check,
  Flame,
  Layers,
  MessageCircle,
  Radio,
  Share2,
  Swords,
  Trophy,
  UsersRound
} from 'lucide-react';
import { Button } from '../../shared/components/Button';
import { applyTheme, getInitialTheme } from '../../lib/theme';
import { useLanguage } from '../../i18n/LanguageContext';
import { LanguageToggle } from '../../i18n/LanguageToggle';
import { CardArtwork } from '../cards/CardArtwork';
import { DuoIdentity } from '../../shared/components/DuoIdentity';
import './LandingPage.css';
import './LandingHero.css';

const GAME_MODES = [
  {
    id: 'chaos',
    kicker: 'Unstable',
    title: 'Chaos Contract',
    copy: 'The rules mutate mid-season. Survive anomalies, or wear the consequence.',
    pace: '3-day base rule',
    season: '30-day season',
    icon: Flame,
    featured: false
  },
  {
    id: 'ghost',
    kicker: 'Classic',
    title: "Don't Ghost Me",
    copy: 'Three quiet days is all you get before debt starts following you around.',
    pace: '3-day rule',
    season: '30-day season',
    icon: UsersRound,
    featured: true
  },
  {
    id: 'distance',
    kicker: 'Voice-first',
    title: 'Long Distance',
    copy: 'More breathing room, more Duo XP for showing up with your actual voice.',
    pace: '4-day rule',
    season: '45-day season',
    icon: AudioLines
  },
  {
    id: 'lockin',
    kicker: 'Hard mode',
    title: '30-Day Lock-In',
    copy: 'Daily pressure for people who said they were serious and now have to prove it.',
    pace: '1-day rule',
    season: '30-day season',
    icon: Trophy
  }
].sort((a, b) => Number(b.id === 'ghost') - Number(a.id === 'ghost'));

const MODE_IDS = { ghost: 'DONT_GHOST', distance: 'LONG_DISTANCE', lockin: 'LOCK_IN', chaos: 'CHAOS' };

const LOOP = [
  ['01', 'Bring your person', 'Invite a friend by @username or email. Your season starts when they accept.'],
  ['02', 'Make a little time', 'Send a message or a voice note. An eligible check-in grows your shared Duo XP.'],
  ['03', 'Build a story together', 'Return for their reply, shared moments and a season recap. Your Duo grows across seasons.']
];

const QUESTIONS = [
  ['Do we both need an account?', 'Yes. Invite someone by @username if they already play, or by email if they are new. You can share the invite link with them. The contract begins after they accept.'],
  ['Do I have to check in every day?', 'You choose the pace together. The classic contract gives you a three-day window; Long Distance gives you four. Daily modes are there if you want a tighter rhythm.'],
  ['What happens if I miss a check-in?', 'In-game debt builds when you miss your agreed window. A check-in helps you recover. Aura and debt have no cash value. Public bankruptcy visibility is controlled in your privacy settings.'],
  ['Can we just talk?', 'Yes. Your friend space supports text and voice messages. An eligible message can also count as a check-in, so staying in touch is the point.']
];

const LandingAction = ({ children, onClick, secondary = false, compact = false }) => {
  return (
    <button
      type="button"
      className={`lp-action ${secondary ? 'lp-action-secondary' : 'lp-action-primary'} ${compact ? 'lp-action-compact' : ''}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
};

const DEMO_DUO = {
  user1: { _id: 'demo-you', displayName: 'You' },
  user2: { _id: 'demo-friend', displayName: 'Friend' },
  identity: { name: 'Sunday Coffee Crew', palette: 'clay', cover: 'orbits' },
  duoLevel: 2,
  season: { number: 1 }
};

export const LandingPage = ({ onEnter }) => {
  const { t } = useLanguage();
  const [scrolled, setScrolled] = useState(false);
  const [demoStep, setDemoStep] = useState(0);
  const reduceMotion = useReducedMotion();
  const start = () => onEnter('signup');

  useEffect(() => {
    applyTheme(getInitialTheme());
  }, []);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 24);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <div className="lp-root">
      <header className={`lp-nav ${scrolled ? 'is-scrolled' : ''}`}>
        <nav className="lp-nav-inner" aria-label={t('Main navigation')}>
          <div className="lp-brand" aria-label="Hakoware">
            <img src="/hakoware-mark-v2.png" alt="" />
            <div><strong>Hakoware</strong><span>{t('social game')}</span></div>
          </div>

          <div className="lp-nav-actions">
            <LanguageToggle />
            <Button variant="ghost" size="sm" onClick={() => onEnter('login')}>{t('Log in')}</Button>
            <LandingAction compact onClick={start}>{t('Get started')}</LandingAction>
          </div>
        </nav>
      </header>

      <main>
        <section className="lp-hero" aria-labelledby="lp-hero-title">
          <div className="lp-hero-atmosphere" aria-hidden="true" />
          <div className="lp-hero-shell">
            <div className="lp-hero-copy">
              <p className="lp-hero-eyebrow">{t('A small table for the people who matter')}</p>
              <h1 id="lp-hero-title"><span>{t('Good company.')}</span><span>{t('Never')} <em>{t('replaceable.')}</em></span></h1>
              <p className="lp-hero-description">{t('Keep a small Table of 8 close. Save shared keepsakes, seal notes for future days, and play veiled card duels when you want a little chaos.')}</p>
              <div className="lp-hero-actions">
                <LandingAction onClick={start}>{t('Pull up a chair')}</LandingAction>
                <LandingAction secondary onClick={() => document.getElementById('contract-demo')?.scrollIntoView({ behavior: reduceMotion ? 'instant' : 'smooth', block: 'center' })}>{t('Try the demo')}</LandingAction>
              </div>
              <p className="lp-start-note">{t('Free to play. Built for real friends, not feeds.')}</p>
              <div className="lp-hero-features" aria-label="Ways to play">
                <span><UsersRound size={16} strokeWidth={1.75} />{t('Table of 8 Duos')}</span>
                <span><MessageCircle size={16} strokeWidth={1.75} />{t('Keepsakes & sealed notes')}</span>
                <span><Swords size={16} strokeWidth={1.75} />{t('Veiled card duels')}</span>
              </div>
            </div>

            <div className="lp-hero-stage">
              <div className="lp-hero-hand" aria-hidden="true">
                <CardArtwork cardId="WATCHER" finishId="porcelain" size={76} />
                <CardArtwork cardId="ORBIT" size={76} />
                <CardArtwork cardId="SIGNAL_FLARE" finishId="nocturne" size={76} />
              </div>
              <div id="contract-demo" className="lp-contract-demo" role="region" aria-label={t('Interactive example')}>
                <header className="lp-demo-heading">
                  <span>{t('A Duo in the making')}</span>
                  <span>{t('Interactive example')}</span>
                </header>
                <DuoIdentity friendship={DEMO_DUO} userId="demo-you" variant="card">
                  <div className="lp-demo-duo-pace">
                    <span>{t('Don’t Ghost Me')}</span>
                    <span>{t('Every 3 days')}</span>
                  </div>
                  <div className="lp-demo-progress-label">
                    <span>{t('New Contract')}</span>
                    <strong>{t('{xp} Duo XP', { xp: demoStep * 10 })}</strong>
                  </div>
                  <div
                    className="lp-xp-track"
                    role="progressbar"
                    aria-label="Example Duo XP toward level 2"
                    aria-valuemin={0}
                    aria-valuemax={50}
                    aria-valuenow={demoStep * 10}
                  >
                    <span style={{ transform: `scaleX(${demoStep * 0.2})` }} />
                  </div>
                </DuoIdentity>
                <div className="lp-demo-conversation" aria-live="polite" aria-atomic="true">
                  <div className={`lp-demo-message own ${demoStep === 0 ? 'is-draft' : ''}`}>
                    <small>{demoStep === 0 ? t('Your first hello') : t('You')}</small>
                    <p>{t('Made it through Monday. How’s your day going?')}</p>
                    <span>
                      {demoStep === 0
                        ? t('A little message. A good place to start.')
                        : <><Check size={13} strokeWidth={2} />{t('Checked in, +10 Duo XP')}</>}
                    </span>
                  </div>
                  {demoStep === 2 && (
                    <div className="lp-demo-message">
                      <small>{t('Your friend')}</small>
                      <p>{t('Survived. Coffee later this week?')}</p>
                      <span><Check size={13} strokeWidth={2} />{t('Checked in, +10 Duo XP')}</span>
                    </div>
                  )}
                  {demoStep < 2 && (
                    <p className="lp-demo-nudge">
                      {demoStep === 0 ? t('Try sending the first check-in.') : t('Your side of the story. Now theirs.')}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  className="lp-demo-play"
                  onClick={() => (demoStep < 2 ? setDemoStep(step => step + 1) : start())}
                >
                  {demoStep === 0 ? t('Try a check-in') : demoStep === 1 ? t('See your friend’s reply') : t('Start your own Duo')}
                </button>
                <footer className="lp-demo-footer">
                  <span className="lp-demo-meta">
                    <span>{t('{count}/2 checked in', { count: demoStep })}</span>
                    <span>{t('30-day season')}</span>
                  </span>
                  {demoStep > 0
                    ? <button type="button" onClick={() => setDemoStep(0)}>{t('Replay demo')}</button>
                    : <span>{t('No account needed')}</span>}
                </footer>
              </div>
            </div>
          </div>
        </section>

        <section className="lp-hangout-section" aria-label="Things to do in Hakoware">
          <div className="lp-section-intro compact">
            <h2>{t('Something worth coming back for.')}</h2>
            <p>{t('Private friend spaces, collectible cards, and new faces at the table.')}</p>
          </div>
          <div className="lp-hangout-grid">
            <article className="lp-hangout-card">
              <MessageCircle size={22} strokeWidth={1.75} />
              <h3>{t('Your friend space.')}</h3>
              <p>{t('Text, send a voice note, and keep your shared story in one place. An eligible message counts as your check-in.')}</p>
              <span className="lp-hangout-tag">{t('Between you and your friend')}</span>
            </article>
            <article className="lp-hangout-card is-cards">
              <Layers size={22} strokeWidth={1.75} />
              <h3>{t('Collectible charms.')}</h3>
              <div className="lp-card-shelf" aria-label={t('Collectible charms')}>
                <CardArtwork cardId="EMBER" size={48} />
                <CardArtwork cardId="ORBIT" size={48} />
                <CardArtwork cardId="OATH" size={48} />
              </div>
              <p>{t('Flip a daily cafe coaster to earn passive power-up charms, trade spares with friends, and unlock themes with Aura.')}</p>
              <span className="lp-hangout-tag">{t('Earned through play, zero paywalls')}</span>
            </article>
            <article className="lp-hangout-card is-room">
              <Swords size={22} strokeWidth={1.75} />
              <h3>{t('A new face at the table.')}</h3>
              <p>{t('A free deck. A few clever moves. Play someone new, then connect if you both want to keep talking.')}</p>
              <span className="lp-hangout-tag">{t('Meet through play')}</span>
            </article>
          </div>
        </section>

        <section id="game-loop" className="lp-loop-section">
          <div className="lp-section-intro">
            <span>{t('How a season works')}</span>
            <h2>{t('One relationship. One season. A lot can happen.')}</h2>
            <p>{t('The mechanics are simple enough to understand in a minute, leaving behind a history that makes each Duo feel distinct.')}</p>
          </div>

          <div className="lp-loop-list">
            {LOOP.map(([number, title, copy]) => (
              <article key={number} className="lp-loop-row">
                <span className="lp-loop-number">{number}</span>
                <h3>{t(title)}</h3>
                <p>{t(copy)}</p>
                <ArrowRight size={18} strokeWidth={1.7} aria-hidden="true" />
              </article>
            ))}
          </div>
        </section>

        <section className="lp-modes-section">
          <div className="lp-section-intro compact">
            <span>{t('Contract modes')}</span>
            <h2>{t('Find your kind of together.')}</h2>
            <p>{t('Start with the classic, stay close from a distance, or turn up the challenge. You choose the rhythm.')}</p>
          </div>

          <div className="lp-mode-grid">
            {GAME_MODES.map((mode) => {
              const Icon = mode.icon;
              return (
                <article className={`lp-mode-card ${mode.featured ? 'featured' : ''}`} key={mode.id}>
                  <div className="lp-mode-card-top">
                    <div className="lp-mode-icon"><Icon size={19} strokeWidth={1.8} /></div>
                    <span>{t(mode.kicker)}</span>
                  </div>
                  <h3>{t(mode.title)}</h3>
                  <p>{t(mode.copy)}</p>
                  <div className="lp-mode-meta">
                    <span>{t(mode.pace)}</span>
                    <span>{t(mode.season)}</span>
                  </div>
                  <button type="button" className="lp-mode-start" onClick={() => onEnter('signup', MODE_IDS[mode.id])}>
                    {t('Choose {title}', { title: t(mode.title) })}
                  </button>
                  {mode.id === 'chaos' && <div className="lp-chaos-stamp">{t('Rules mutate mid-season')}</div>}
                </article>
              );
            })}
          </div>
        </section>

        <section className="lp-pressure-section">
          <div className="lp-pressure-copy">
            <span>{t('Stakes and recap')}</span>
            <h2>{t('A little chaos.')}<br />{t('A story worth keeping.')}</h2>
            <p>
              {t('For Duos who like a challenge, Arena adds playful stakes. Your season recap keeps the wins, misses and comebacks in one shared story.')}
            </p>
          </div>

          <div className="lp-pressure-grid">
            <div className="lp-arena-preview">
              <div className="lp-panel-title">
                <Swords size={17} strokeWidth={1.8} />
                <div><span>{t('Arena example')}</span><strong>{t('Open pressure')}</strong></div>
              </div>
              <div className="lp-bounty-row">
                <span className="lp-mini-avatar">H</span>
                <div><strong>herman</strong><small>{t('Communication Criminal')}</small></div>
                <b>80 {t('Aura')}</b>
              </div>
              <div className="lp-bounty-row">
                <span className="lp-mini-avatar wanted">M</span>
                <div><strong>maya</strong><small>{t('Wanted, 31h remaining')}</small></div>
                <b>120 {t('Aura')}</b>
              </div>
              <div className="lp-arena-foot"><Flame size={14} strokeWidth={1.8} /> {t('The board remembers.')}</div>
            </div>

            <div className="lp-recap-preview">
              <div className="lp-recap-head">
                <div><span>{t('Season recap example')}</span><strong>ghostt × herman</strong></div>
                <Share2 size={18} strokeWidth={1.8} aria-hidden="true" />
              </div>
              <div className="lp-recap-grade"><span>{t('Duo')} Lv. 12</span><strong>A</strong></div>
              <div className="lp-recap-stats">
                <div><strong>11</strong><span>{t('check-ins')}</span></div>
                <div><strong>4</strong><span>{t('voice')}</span></div>
                <div><strong>2</strong><span>{t('chaos survived')}</span></div>
                <div><strong>+135</strong><span>{t('XP')}</span></div>
              </div>
              <blockquote>{t('“Disturbingly consistent.”')}</blockquote>
              <div className="lp-recap-brand">
                <img src="/hakoware-mark-v2.png" alt="" />
                <span>{t('Hakoware, Season 03')}</span>
              </div>
            </div>
          </div>
        </section>

        <section className="lp-world-strip">
          <div className="lp-world-icon"><Radio size={20} strokeWidth={1.8} /></div>
          <div>
            <span>{t('Weekly world event')}</span>
            <strong>{t('Open Mic')}</strong>
            <p>{t('Some weeks, a world event gives voice check-ins bonus Duo XP.')}</p>
          </div>
          <span className="lp-world-time">{t('A little change of pace')}</span>
        </section>

        <section className="lp-final-section">
          <div className="lp-final-mark"><img src="/hakoware-mark-v2.png" alt="" /></div>
          <span>{t('Start small')}</span>
          <h2>{t('Pick one person.')}<br />{t('Make it interesting.')}</h2>
          <p>{t('You only need one contract for Hakoware to start telling a story.')}</p>
          <Button variant="aura" size="lg" onClick={start}>{t('Create your account')}</Button>
        </section>

        <section className="lp-faq" aria-labelledby="lp-faq-heading">
          <div className="lp-section-intro compact"><h2 id="lp-faq-heading">{t('Before you start.')}</h2></div>
          <div>
            {QUESTIONS.map(([question, answer]) => (
              <details key={question}>
                <summary>{t(question)}<PlusIcon /></summary>
                <p>{t(answer)}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-footer-main">
          <div className="lp-brand">
            <img src="/hakoware-mark-v2.png" alt="" />
            <div><strong>Hakoware</strong><span>{t('built as its own world')}</span></div>
          </div>
          <p>{t('Social pressure. Duo progression. Mild consequences.')}</p>
        </div>
        <nav className="lp-footer-links" aria-label="Legal and support">
          <Link to="/privacy">{t('Privacy')}</Link>
          <Link to="/terms">{t('Terms')}</Link>
          <Link to="/community">{t('Community')}</Link>
          <Link to="/contact">{t('Contact')}</Link>
        </nav>
      </footer>
    </div>
  );
};

const PlusIcon = () => <span className="lp-faq-plus" aria-hidden="true">+</span>;
