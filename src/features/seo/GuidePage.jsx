import React from 'react';
import { ArrowLeft, ArrowRight, Compass, Mail } from 'lucide-react';
import { Link } from 'react-router-dom';
import './GuidePage.css';

const GUIDES = {
  'close-friends': {
    eyebrow: 'CLOSE FRIENDS',
    title: 'A private space for close friends, without the feed.',
    intro: 'Most social apps push you to broadcast to hundreds of people while your closest friendships quietly drift. Hakoware flips the scale: a small table of 8 Duos, private conversations, and gentle rituals that keep real friendships alive.',
    highlights: [
      ['Small by design', 'Your Table holds up to 8 close Duos so every friend feels chosen, never buried under an algorithm or infinite scroll.'],
      ['Quiet outside your Circle', 'Strangers never see your real name, handle, or avatar unless you mutually connect. Your conversations stay strictly between the two of you.'],
      ['Built to get you off the screen', 'Pin real-life hangout plans, confirm when you actually meet up, and stamp shared memories onto your Duo shelf together.']
    ],
    sections: [
      [
        'Why small circles beat public feeds',
        'When an app rewards public likes and follower counts, catching up with one real friend starts to feel secondary. Hakoware removes public follower graphs, vanity metrics, and algorithmic timelines. Opening the app takes you straight to the people you actually want to hear from.'
      ],
      [
        'Private Duo rooms with shared history',
        'Every friendship gets its own private room with text and voice messages, message replies, emoji reactions, saved keepsakes, and custom solid Duo card themes you style together. Important moments never disappear into a giant chat log.'
      ],
      [
        'Gentle accountability instead of awkward silence',
        'Pick a check-in window that matches real life, from daily check-ins to relaxed multi-day rhythms. Sending a real message or voice note counts automatically, turning staying in touch into a light shared streak rather than a chore.'
      ]
    ]
  },
  'long-distance': {
    eyebrow: 'LONG DISTANCE',
    title: 'Stay close with long-distance friends across time zones.',
    intro: 'Living in different cities or schedules makes real-time calls hard to line up. Hakoware is built for warm asynchronous friendship: voice notes, care postcards, time-capsule notes, and a relaxed pace that respects both calendars.',
    highlights: [
      ['Async by default', 'Check in on your own schedule with a 4-day Long Distance grace window so time-zone gaps never feel like falling behind.'],
      ['Sealed notes for future days', 'Write a note today and lock it for a birthday, trip, exam, or quiet week ahead. Neither of you can peek until unlock day arrives.'],
      ['Warm care postcards & voice notes', 'Send quick illustrated care postcards or short voice updates when typing a long paragraph feels too heavy.']
    ],
    sections: [
      [
        'Better than "we should catch up sometime"',
        'Long-distance friendships rarely fade from lack of care; they fade because weeks slip by without a small prompt. A shared 4-day window gives both of you a light nudge to drop a voice note, photo link, or quick life update before silence stretches into months.'
      ],
      [
        'Keep a shelf of shared keepsakes',
        'Save favorite messages directly to your shared Duo shelf, open weekly two-way reflections that reveal only after both friends answer, and celebrate special dates like friendversaries and upcoming visits.'
      ],
      [
        'Works like an app on your phone',
        'Install Hakoware to your mobile Home Screen for instant lock-screen push notifications whenever your friend sends a message, postcard, or voice check-in, even if you have not opened the app in days.'
      ]
    ]
  },
  'tabletop-games': {
    eyebrow: 'TABLETOP GAMES',
    title: 'Quick tabletop games & card duels inside your friend chat.',
    intro: 'Sometimes you want to hang out with a friend without needing a deep conversation. Hakoware packs low-effort turn-based tabletop games and veiled card duels right into your Duo space so you can play a move in five seconds and come back whenever.',
    highlights: [
      ['Zero-friction tabletop classics', 'Play Four in a Row, Tic-Tac-Toe (classic or 3-piece Bolt mode), and Best-of-3 Rock Paper Scissors directly inside your Duo room.'],
      ['Veiled Card Duels', 'Want a little chaos? Step up to the Card Table for short, psychological card duels against close friends or veiled strangers at Open Tables.'],
      ['Earn Aura & Duo XP together', 'Every finished match levels up your shared Duo and earns Aura you can spend on free in-app charms, card backs, and Duo gifts.']
    ],
    sections: [
      [
        'Play at your own pace',
        'No waiting in lobbies or locking both people into a 30-minute session. Drop a disc in Four in a Row on your commute, send a quick reaction, and your friend gets a ping when it is their turn.'
      ],
      [
        'Meet someone new without profile fatigue',
        'At Open Tables, you sit down under a quiet masked codename and play a quick round or trade a light message first. Real names and private chat only unlock if both people choose to stay in touch.'
      ],
      [
        '100% free to play together',
        'Everything you need to chat, play mini-games, collect charms, and style your Duo cards is free on the web, iOS, and Android.'
      ]
    ]
  }
};

export const GUIDE_PATHS = Object.keys(GUIDES).map((slug) => `/${slug}`);

export const GuidePage = ({ slug = 'close-friends' }) => {
  const guide = GUIDES[slug] || GUIDES['close-friends'];
  const otherGuides = Object.entries(GUIDES).filter(([key]) => key !== slug);

  return (
    <main className="guide-page">
      <div className="guide-shell">
        <header className="guide-header">
          <Link className="guide-back" to="/">
            <ArrowLeft size={16} aria-hidden="true" /> Back to Hakoware
          </Link>
          <Link className="guide-brand" to="/" aria-label="Hakoware home">
            <img src="/hakoware-mark-v2.png" alt="Hakoware" />
          </Link>
        </header>

        <section className="guide-hero">
          <div className="guide-eyebrow">
            <Compass size={14} aria-hidden="true" /> {guide.eyebrow}
          </div>
          <h1>{guide.title}</h1>
          <p>{guide.intro}</p>
          <div className="guide-hero-actions">
            <Link className="guide-primary-cta" to="/">
              Pull up a chair <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <span className="guide-note">Free on web, iOS, and Android. No feeds or algorithms.</span>
          </div>
        </section>

        <section className="guide-highlights" aria-label="Key highlights">
          {guide.highlights.map(([heading, copy]) => (
            <article className="guide-highlight" key={heading}>
              <h2>{heading}</h2>
              <p>{copy}</p>
            </article>
          ))}
        </section>

        <div className="guide-sections">
          {guide.sections.map(([heading, body]) => (
            <section className="guide-section" key={heading}>
              <h2>{heading}</h2>
              <p>{body}</p>
            </section>
          ))}
        </div>

        <section className="guide-more" aria-label="More ways to use Hakoware">
          <h3>Explore more on Hakoware</h3>
          <div className="guide-more-links">
            {otherGuides.map(([key, item]) => (
              <Link className="guide-more-card" key={key} to={`/${key}`}>
                <span>{item.eyebrow}</span>
                <strong>{item.title}</strong>
              </Link>
            ))}
          </div>
        </section>

        <footer className="guide-footer">
          <div>
            <Mail size={15} aria-hidden="true" />
            <a href="mailto:hakoware265@gmail.com">hakoware265@gmail.com</a>
          </div>
          <nav aria-label="Site links">
            <Link to="/">Home</Link>
            <Link to="/privacy">Privacy</Link>
            <Link to="/terms">Terms</Link>
            <Link to="/community">Community</Link>
            <Link to="/contact">Contact</Link>
          </nav>
        </footer>
      </div>
    </main>
  );
};
