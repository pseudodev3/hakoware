import React, { useEffect, useMemo, useState } from 'react';
import { Bookmark, CalendarDays, Coffee, Flame, Gamepad2, MapPin, MessageCircle, Mic, RefreshCw, Share2, Trophy, Zap } from 'lucide-react';
import { Modal } from '../../../shared/components/Modal';
import { Button } from '../../../shared/components/Button';
import { DuoCover } from '../../../shared/components/DuoIdentity';
import { UserAvatar } from '../../../shared/components/UserAvatar';
import { getContractRecap, runContractBack } from '../../../services/friendshipService';
import { shareHakoware } from '../../../lib/share';
import { buildRecapShareCard, recapText, seasonGrade } from '../../../lib/recapShareCard';
import { duoStyle } from '../../../lib/duoIdentity';
import { useLanguage } from '../../../i18n/LanguageContext';
import './ContractRecapModal.css';

const GRADE_VERDICTS = {
  S: 'Rare air. You two actually keep your word.',
  A: 'Steady warmth. Almost never missed a beat.',
  B: 'Real rhythm. Life got busy, you still showed up.',
  C: 'A little quiet, still at the table.',
  D: 'Just getting warmed up. The next chapter is yours.'
};

const ReceiptEdge = ({ flip = false }) => (
  <svg
    className={`cafe-receipt-edge ${flip ? 'is-bottom' : 'is-top'}`}
    viewBox="0 0 360 10"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    <path
      d={
        flip
          ? 'M0,0 L360,0 L360,2 L350,10 L340,2 L330,10 L320,2 L310,10 L300,2 L290,10 L280,2 L270,10 L260,2 L250,10 L240,2 L230,10 L220,2 L210,10 L200,2 L190,10 L180,2 L170,10 L160,2 L150,10 L140,2 L130,10 L120,2 L110,10 L100,2 L90,10 L80,2 L70,10 L60,2 L50,10 L40,2 L30,10 L20,2 L10,10 L0,2 Z'
          : 'M0,10 L360,10 L360,8 L350,0 L340,8 L330,0 L320,8 L310,0 L300,8 L290,0 L280,8 L270,0 L260,8 L250,0 L240,8 L230,0 L220,8 L210,0 L200,8 L190,0 L180,8 L170,0 L160,8 L150,0 L140,8 L130,0 L120,8 L110,0 L100,8 L90,0 L80,8 L70,0 L60,8 L50,0 L40,8 L30,0 L20,8 L10,0 L0,8 Z'
      }
      fill="currentColor"
    />
  </svg>
);

const ReceiptBarcode = () => {
  const bars = [2, 1, 3, 1, 1, 2, 1, 3, 2, 1, 1, 3, 1, 2, 1, 1, 2, 3, 1, 2, 1, 3, 1, 1, 2, 1, 2, 1, 3, 2];
  let x = 0;
  return (
    <svg className="cafe-receipt-barcode" viewBox="0 0 180 28" aria-hidden="true">
      {bars.map((width, index) => {
        const px = x;
        x += width * 2 + 2;
        return <rect key={index} x={px} y="0" width={width * 1.7} height="28" rx="0.5" fill="currentColor" />;
      })}
    </svg>
  );
};

export const ContractRecapModal = ({ isOpen, onClose, friendship, onRefresh, showToast }) => {
  const { lang, t } = useLanguage();
  const [recap, setRecap] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('week');

  const friendshipId = friendship?._id || friendship?.id;

  const load = async () => {
    if (!friendshipId) return;
    setLoading(true);
    try {
      setRecap(await getContractRecap(friendshipId));
    } catch (error) {
      showToast?.(error.message || t('Could not load recap'), 'ERROR');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setTab(friendship?.season?.status === 'COMPLETE' ? 'season' : 'week');
      load();
    } else setRecap(null);
  }, [isOpen, friendshipId]);

  const grade = useMemo(() => seasonGrade(recap), [recap]);
  const pairedPeople = useMemo(() => {
    const fromFriendship = [friendship?.user1, friendship?.user2].filter(Boolean);
    if (fromFriendship.length >= 2) return fromFriendship;
    return (recap?.players || []).slice(0, 2);
  }, [friendship?.user1, friendship?.user2, recap?.players]);
  const names = useMemo(
    () => (recap?.players || pairedPeople).map((player) => player?.displayName).filter(Boolean).join(' + '),
    [recap?.players, pairedPeople]
  );

  const share = async () => {
    if (!recap) return;
    setBusy(true);
    try {
      const blob = await buildRecapShareCard(recap, tab === 'receipt' ? 'season' : tab, friendship?.identity);
      const file = new File([blob], `hakoware-${tab}-recap.png`, { type: 'image/png' });
      const result = await shareHakoware({
        source: tab === 'season' && recap.season?.status === 'COMPLETE' ? 'SEASON_COMPLETE' : 'RECAP',
        title: t('Hakoware recap'),
        text: recapText(recap, tab === 'receipt' ? 'season' : tab, friendship?.identity?.name),
        url: window.location.origin,
        files: [file]
      });

      if (result.cancelled) return;
      if (result.success && result.method === 'CLIPBOARD') {
        showToast?.(t('Recap copied.'), 'SUCCESS');
      } else if (!result.success) {
        showToast?.(result.error || t('Could not share recap'), 'ERROR');
      }
    } catch (error) {
      showToast?.(error.message || t('Could not share recap'), 'ERROR');
    } finally {
      setBusy(false);
    }
  };

  const runBack = async () => {
    setBusy(true);
    try {
      await runContractBack(friendshipId);
      showToast?.(t('Season restarted · +50 Duo XP'), 'SUCCESS');
      await onRefresh?.();
      await load();
    } catch (error) {
      showToast?.(error.message || t('Could not run it back'), 'ERROR');
    } finally {
      setBusy(false);
    }
  };

  const seasonNumber = recap?.season?.number || friendship?.season?.number || 1;
  const seasonComplete = recap?.season?.status === 'COMPLETE';
  const daysTogether = Number(friendship?.story?.daysTogether) || 1;
  const keepsakeCount = Math.max(
    Number(recap?.season?.keepsakes) || 0,
    Number(friendship?.story?.keepsakeCount) || 0
  );
  const warmSeats = Math.max(
    Number(recap?.season?.warmSeats) || 0,
    Number(friendship?.warmSeatCount) || 0
  );
  const seasonHangouts = Number(recap?.season?.hangouts) || 0;
  const seasonMiniGames = Number(recap?.season?.miniGames) || 0;
  const seasonMessages = Number(recap?.season?.messages) || 0;
  const showChaosStats = Boolean(
    recap?.template?.chaos ||
    (recap?.season?.chaosSurvived || 0) > 0 ||
    (recap?.season?.chaosFailed || 0) > 0 ||
    (recap?.season?.bankruptcies || 0) > 0
  );

  const chapterTiming = useMemo(() => {
    const startRaw = recap?.season?.startedAt || friendship?.season?.startedAt;
    const endRaw = recap?.season?.endsAt || friendship?.season?.endsAt;
    if (!startRaw || !endRaw) return null;
    const startMs = new Date(startRaw).getTime();
    const endMs = new Date(endRaw).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return null;
    const nowMs = Date.now();
    const totalDays = Math.max(1, Math.round((endMs - startMs) / 86400000));
    const elapsedDays = Math.min(totalDays, Math.max(1, Math.ceil((nowMs - startMs) / 86400000)));
    const daysLeft = Math.max(0, Math.ceil((endMs - nowMs) / 86400000));
    const pct = seasonComplete ? 100 : Math.max(6, Math.min(100, Math.round(((nowMs - startMs) / (endMs - startMs)) * 100)));
    return { totalDays, elapsedDays, daysLeft, pct };
  }, [recap?.season?.startedAt, recap?.season?.endsAt, friendship?.season?.startedAt, friendship?.season?.endsAt, seasonComplete]);

  const rhythmDays = useMemo(() => {
    const list = Array.isArray(recap?.weekly?.dailyRhythm) ? recap.weekly.dailyRhythm : [];
    if (!list.length) return [];
    const weekdayFmt = new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', { weekday: 'narrow', timeZone: 'UTC' });
    return list.map((entry) => {
      const date = new Date(`${entry.dayKey}T12:00:00Z`);
      const label = Number.isNaN(date.getTime()) ? '' : weekdayFmt.format(date);
      return { ...entry, label };
    });
  }, [recap?.weekly?.dailyRhythm, lang]);

  const activeRhythmDays = rhythmDays.filter((d) => d.count > 0).length;
  const verdictLine = GRADE_VERDICTS[grade] || GRADE_VERDICTS.D;
  const receiptDate = new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  }).format(new Date());

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('Season recap')} size="lg">
      {loading && !recap ? (
        <div className="recap-loading">
          <RefreshCw className="animate-spin" size={18} />
          <span>{t('Building your recap…')}</span>
        </div>
      ) : recap ? (
        <div className="recap-wrap" style={duoStyle(friendship)}>
          <section className={`recap-poster ${recap.template?.chaos ? 'is-chaos' : ''}`}>
            <DuoCover cover={friendship?.identity?.cover} className="recap-poster-cover" />

            <div className="recap-poster-top">
              <div className="recap-poster-avatars">
                {pairedPeople.map((person, idx) => (
                  <UserAvatar key={person?.username || person?.displayName || idx} person={person} size="sm" decorative />
                ))}
                <span className="recap-poster-edition">
                  {t('Season {num}', { num: seasonNumber })}
                  {recap.template?.name ? ` · ${t(recap.template.name)}` : ''}
                </span>
              </div>
              {seasonComplete && <span className="recap-complete-pill">{t('Season complete')}</span>}
            </div>

            <div className="recap-poster-body">
              <div className="recap-poster-copy">
                <h2>{friendship?.identity?.name || names || t('Your Duo')}</h2>
                <p>
                  {tab === 'week'
                    ? (recap.weekly?.line ? t(recap.weekly.line) : t('Still showing up.'))
                    : t(verdictLine)}
                </p>
              </div>
              <div className="recap-grade-seal" aria-label={`${t('Season grade')} ${grade}`}>
                <strong>{grade}</strong>
                <span>{seasonComplete ? t('Final grade') : t('Pace')}</span>
              </div>
            </div>

            <div className="recap-level-band">
              <div className="recap-level-meta">
                <span>
                  <b>{t('Duo Lv. {level}', { level: recap.duo?.level || 1 })}</b>
                  {recap.duo?.title ? ` · ${t(recap.duo.title)}` : ''}
                </span>
                <span className="recap-level-xp">{(recap.duo?.xp || 0).toLocaleString()} XP</span>
              </div>
              <div className="recap-level-track">
                <span style={{ transform: `scaleX(${Math.max(4, Math.min(100, recap.duo?.progress || 0)) / 100})` }} />
              </div>
            </div>
          </section>

          <div className="recap-tabs" role="tablist" aria-label={t('Report range')}>
            <button type="button" role="tab" aria-selected={tab === 'week'} className={tab === 'week' ? 'is-active' : ''} onClick={() => setTab('week')}>
              {t('This week')}
            </button>
            <button type="button" role="tab" aria-selected={tab === 'season'} className={tab === 'season' ? 'is-active' : ''} onClick={() => setTab('season')}>
              {t('Season')}
            </button>
            <button type="button" role="tab" aria-selected={tab === 'receipt'} className={tab === 'receipt' ? 'is-active' : ''} onClick={() => setTab('receipt')}>
              {t('Cafe receipt')}
            </button>
          </div>

          {tab === 'week' ? (
            <div className="recap-panel">
              <div className="recap-lead-pair">
                <div className="recap-lead-stat">
                  <span><CalendarDays size={14} aria-hidden="true" /> {t('Check-ins')}</span>
                  <strong>{recap.weekly?.checkins || 0}</strong>
                </div>
                <div className="recap-lead-stat is-accent">
                  <span><Zap size={14} aria-hidden="true" /> {t('Duo XP')}</span>
                  <strong>+{recap.weekly?.xpGained || 0}</strong>
                </div>
              </div>

              {rhythmDays.length > 0 && (
                <div className="recap-rhythm">
                  <div className="recap-rhythm-head">
                    <span>{t('Last 7 days')}</span>
                    <small>{t('{count} of 7 active days', { count: activeRhythmDays })}</small>
                  </div>
                  <div className="recap-rhythm-bars" aria-label={t('Last 7 days')}>
                    {rhythmDays.map((day, index) => (
                      <div key={day.dayKey || index} className={`recap-rhythm-day ${day.count > 0 ? 'is-lit' : ''} ${index === rhythmDays.length - 1 ? 'is-today' : ''}`}>
                        <span className="recap-rhythm-dot" aria-hidden="true" />
                        <small>{day.label}</small>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <dl className="recap-ledger">
                <div>
                  <dt><Mic size={14} aria-hidden="true" /> {t('Voice notes')}</dt>
                  <dd>{recap.weekly?.voiceNotes || 0}</dd>
                </div>
                {(recap.weekly?.messages || 0) > 0 && (
                  <div>
                    <dt><MessageCircle size={14} aria-hidden="true" /> {t('Messages')}</dt>
                    <dd>{recap.weekly.messages}</dd>
                  </div>
                )}
                {(recap.weekly?.warmSeats || 0) > 0 && (
                  <div>
                    <dt><Coffee size={14} aria-hidden="true" /> {t('Warm Seats')}</dt>
                    <dd>{recap.weekly.warmSeats}</dd>
                  </div>
                )}
                {(recap.weekly?.miniGames || 0) > 0 && (
                  <div>
                    <dt><Gamepad2 size={14} aria-hidden="true" /> {t('Mini-games')}</dt>
                    <dd>{recap.weekly.miniGames}</dd>
                  </div>
                )}
                {(showChaosStats || (recap.weekly?.chaosSurvived || 0) > 0) && (
                  <div>
                    <dt><Flame size={14} aria-hidden="true" /> {t('Chaos cleared')}</dt>
                    <dd>{recap.weekly?.chaosSurvived || 0}</dd>
                  </div>
                )}
              </dl>
            </div>
          ) : tab === 'receipt' ? (
            <div className="cafe-receipt-shell">
              <article className="cafe-receipt-card" aria-label={t('Duo cafe receipt')}>
                <ReceiptEdge />
                <div className="cafe-receipt-inner">
                  <header className="cafe-receipt-head">
                    <span className="cafe-receipt-brand">HAKOWARE CAFE · TABLE OF 8</span>
                    <strong>{friendship?.identity?.name || names || 'OUR DUO'}</strong>
                    <small>
                      ORDER #{String(seasonNumber).padStart(3, '0')} · {receiptDate.toUpperCase()}
                    </small>
                  </header>

                  <dl className="cafe-receipt-lines">
                    <div><dt>{t('DAYS TOGETHER')}</dt><dd>{daysTogether}</dd></div>
                    <div><dt>{t('CHECK-INS KEPT')}</dt><dd>{recap.season?.checkins || 0}</dd></div>
                    <div><dt>{t('VOICE NOTES')}</dt><dd>{recap.season?.voiceNotes || 0}</dd></div>
                    <div><dt>{t('KEEPSAKES SAVED')}</dt><dd>{keepsakeCount}</dd></div>
                    {warmSeats > 0 && <div><dt>{t('WARM SEATS')}</dt><dd>{warmSeats}</dd></div>}
                    {seasonHangouts > 0 && <div><dt>{t('HANGOUTS')}</dt><dd>{seasonHangouts}</dd></div>}
                    {seasonMiniGames > 0 && <div><dt>{t('MINI-GAMES')}</dt><dd>{seasonMiniGames}</dd></div>}
                    {showChaosStats && <div><dt>{t('CHAOS SURVIVED')}</dt><dd>{recap.season?.chaosSurvived || 0}</dd></div>}
                    <div className="is-total"><dt>{t('TOTAL DUO XP')}</dt><dd>+{(recap.duo?.xp || 0).toLocaleString()} XP</dd></div>
                  </dl>

                  <footer className="cafe-receipt-foot">
                    <div className="cafe-receipt-stamp">
                      <span>{t('GRADE')} {grade}</span>
                      <small>DUO LV. {recap.duo?.level || 1}</small>
                    </div>
                    <ReceiptBarcode />
                    <p>{t('THANK YOU FOR SHOWING UP · IRREPLACEABLE')}</p>
                  </footer>
                </div>
                <ReceiptEdge flip />
              </article>
            </div>
          ) : (
            <div className="recap-panel">
              {chapterTiming && (
                <div className="recap-chapter-band">
                  <div className="recap-chapter-meta">
                    <strong>{t('Day {count} together', { count: daysTogether })}</strong>
                    <span>
                      {seasonComplete
                        ? t('Season {num} complete', { num: seasonNumber })
                        : t('Day {elapsed} of {total}', { elapsed: chapterTiming.elapsedDays, total: chapterTiming.totalDays })}
                    </span>
                  </div>
                  <div className="recap-chapter-track">
                    <span style={{ transform: `scaleX(${chapterTiming.pct / 100})` }} />
                  </div>
                </div>
              )}

              <div className="recap-season-grid">
                <div>
                  <span><CalendarDays size={14} aria-hidden="true" /> {t('Check-ins kept')}</span>
                  <strong>{recap.season?.checkins || 0}</strong>
                </div>
                <div>
                  <span><Mic size={14} aria-hidden="true" /> {t('Voice notes')}</span>
                  <strong>{recap.season?.voiceNotes || 0}</strong>
                </div>
                <div>
                  <span><Bookmark size={14} aria-hidden="true" /> {t('Keepsakes')}</span>
                  <strong>{keepsakeCount}</strong>
                </div>
                <div className="is-accent">
                  <span><Zap size={14} aria-hidden="true" /> {t('XP gained')}</span>
                  <strong>+{(recap.season?.xpGained || 0).toLocaleString()}</strong>
                </div>
              </div>

              {(warmSeats > 0 || seasonHangouts > 0 || seasonMiniGames > 0 || seasonMessages > 0 || showChaosStats) && (
                <dl className="recap-ledger">
                  {warmSeats > 0 && (
                    <div>
                      <dt><Coffee size={14} aria-hidden="true" /> {t('Warm Seats')}</dt>
                      <dd>{warmSeats}</dd>
                    </div>
                  )}
                  {seasonHangouts > 0 && (
                    <div>
                      <dt><MapPin size={14} aria-hidden="true" /> {t('Real-life hangouts')}</dt>
                      <dd>{seasonHangouts}</dd>
                    </div>
                  )}
                  {seasonMiniGames > 0 && (
                    <div>
                      <dt><Gamepad2 size={14} aria-hidden="true" /> {t('Mini-games played')}</dt>
                      <dd>{seasonMiniGames}</dd>
                    </div>
                  )}
                  {seasonMessages > 0 && (
                    <div>
                      <dt><MessageCircle size={14} aria-hidden="true" /> {t('Messages exchanged')}</dt>
                      <dd>{seasonMessages}</dd>
                    </div>
                  )}
                  {showChaosStats && (
                    <>
                      <div>
                        <dt><Flame size={14} aria-hidden="true" /> {t('Chaos survived')}</dt>
                        <dd>{recap.season?.chaosSurvived || 0}</dd>
                      </div>
                      {(recap.season?.chaosFailed || 0) > 0 && (
                        <div>
                          <dt>{t('Chaos failed')}</dt>
                          <dd>{recap.season.chaosFailed}</dd>
                        </div>
                      )}
                      {(recap.season?.bankruptcies || 0) > 0 && (
                        <div>
                          <dt>{t('Bankruptcies')}</dt>
                          <dd>{recap.season.bankruptcies}</dd>
                        </div>
                      )}
                    </>
                  )}
                </dl>
              )}
            </div>
          )}

          {recap.chaos && (
            <section className="recap-chaos-state">
              <Flame size={16} strokeWidth={1.9} />
              <div>
                <strong>{t('Chaos Level {level}', { level: recap.chaos.level || 1 })}</strong>
                <span>
                  {recap.chaos.activeEvent
                    ? t('{name} is live now.', { name: recap.chaos.activeEvent.name })
                    : recap.chaos.lastConsequence
                      ? t('Last consequence: {text}', { text: recap.chaos.lastConsequence })
                      : t('No active anomaly.')}
                </span>
              </div>
            </section>
          )}

          <div className="recap-actions">
            {seasonComplete ? (
              <Button variant="aura" icon={Trophy} loading={busy} onClick={runBack}>{t('Run it back')}</Button>
            ) : (
              <Button variant="secondary" icon={RefreshCw} loading={loading} onClick={load}>{t('Refresh')}</Button>
            )}
            <Button variant="primary" icon={Share2} loading={busy} onClick={share}>{t('Share recap')}</Button>
          </div>
        </div>
      ) : (
        <div className="recap-loading"><span>{t('No recap yet.')}</span></div>
      )}
    </Modal>
  );
};
