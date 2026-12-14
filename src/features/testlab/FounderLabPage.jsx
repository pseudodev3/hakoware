import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Bell,
  Clock3,
  Gamepad2,
  MessageSquare,
  Moon,
  Palette,
  Radio,
  RefreshCw,
  RotateCcw,
  Skull,
  Sparkles,
  Sun,
  SwitchCamera,
  Target,
  UserPlus,
  UsersRound,
  Zap
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../shared/components/Button';
import { applyTheme, getInitialTheme } from '../../lib/theme';
import {
  beginTestSession,
  completeTestSeason,
  createTestContract,
  createTestPlayer,
  enterTestPlayer,
  getFounderLab,
  resetFounderLab,
  setTestAura,
  setTestContractState,
  triggerTestChaos
} from '../../services/testLabService';
import { getGrowthMetrics } from '../../services/growthService';
import { CommunityReports } from './CommunityReports';
import './FounderLabPage.css';

const idOf = (value) => String(value?._id || value || '');
const nameOf = (value) => value?.displayName || 'Test player';

export const FounderLabPage = ({ showToast }) => {
  const navigate = useNavigate();
  const [theme, setTheme] = useState(getInitialTheme);
  const [lab, setLab] = useState(null);
  const [status, setStatus] = useState('loading');
  const [errorDetail, setErrorDetail] = useState('');
  const [busy, setBusy] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [name, setName] = useState('Test A');
  const [user1Id, setUser1Id] = useState('');
  const [user2Id, setUser2Id] = useState('');
  const [templateId, setTemplateId] = useState('DONT_GHOST');
  const [targets, setTargets] = useState({});
  const [chaosTypes, setChaosTypes] = useState({});
  const [growth, setGrowth] = useState(null);

  useEffect(() => { applyTheme(theme); }, [theme]);

  const loadGrowth = async () => {
    try {
      setGrowth(await getGrowthMetrics());
    } catch (error) {
      console.warn('Could not load growth metrics:', error.message);
    }
  };

  const load = async ({ quiet = false } = {}) => {
    try {
      const data = await getFounderLab();
      setLab(data);
      setErrorDetail('');
      setStatus('ready');
      return data;
    } catch (error) {
      if (error.status === 403 || error.message === 'Founder access only') {
        setStatus('denied');
        return null;
      }

      const detail = error.status === 404
        ? 'The Founder Lab backend route is not deployed yet. Deploy the latest main build on the VPS.'
        : error.status === 500
          ? 'The Founder Lab backend returned a server error. Check the latest VPS API logs.'
          : error.message || 'Could not reach the Hakoware API.';

      setErrorDetail(detail);
      setStatus('error');
      if (!quiet) showToast?.(detail, 'ERROR');
      return null;
    }
  };

  const refreshAll = async () => {
    setRefreshing(true);
    try {
      await Promise.all([load({ quiet: true }), loadGrowth()]);
      setRefreshTick((n) => n + 1);
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void load({ quiet: true });
    void loadGrowth();
  }, []);

  useEffect(() => {
    if (!lab?.players?.length) return;
    setUser1Id((value) => value || idOf(lab.players[0]));
    setUser2Id((value) => value || idOf(lab.players[1] || lab.players[0]));
  }, [lab?.players]);

  const playersById = useMemo(
    () => new Map((lab?.players || []).map((player) => [idOf(player), player])),
    [lab?.players]
  );

  const run = async (key, action, successMessage) => {
    setBusy(key);
    try {
      await action();
      if (successMessage) showToast?.(successMessage, 'SUCCESS');
      await load({ quiet: true });
    } catch (error) {
      showToast?.(error.message || 'Founder Lab action failed', 'ERROR');
    } finally {
      setBusy('');
    }
  };

  const addPlayer = async () => {
    const displayName = name.trim();
    if (!displayName) return;
    await run('create-player', () => createTestPlayer(displayName), displayName + ' spawned');
    const next = Math.min((lab?.players?.length || 0) + 2, 26);
    setName('Test ' + String.fromCharCode(64 + next));
  };

  const addContract = async () => {
    if (!user1Id || !user2Id || user1Id === user2Id) {
      showToast?.('Choose two different test players', 'ERROR');
      return;
    }
    await run(
      'create-contract',
      () => createTestContract(user1Id, user2Id, templateId),
      'Test Duo started'
    );
  };

  const enterPlayer = async (player) => {
    const key = 'enter-' + idOf(player);
    setBusy(key);
    try {
      const result = await enterTestPlayer(idOf(player));
      beginTestSession(result.token);
    } catch (error) {
      setBusy('');
      showToast?.(error.message || 'Could not enter test player', 'ERROR');
    }
  };

  const targetFor = (contract) => targets[idOf(contract)] || idOf(contract.user1);
  const chaosFor = (contract) => chaosTypes[idOf(contract)] || lab?.chaosEvents?.[0]?.type || 'VOICE_TAX';

  const changeState = async (contract, state) => {
    const targetId = targetFor(contract);
    const who = playersById.get(targetId)?.displayName || 'Player';
    await run(
      'state-' + idOf(contract) + '-' + state,
      () => setTestContractState(idOf(contract), targetId, state),
      who + ' -> ' + state.toLowerCase()
    );
  };

  const fireChaos = async (contract) => {
    const type = chaosFor(contract);
    await run(
      'chaos-' + idOf(contract),
      () => triggerTestChaos(idOf(contract), targetFor(contract), type),
      type.replaceAll('_', ' ') + ' triggered'
    );
  };

  const reset = async () => {
    if (!window.confirm('Delete every Founder Lab player, Duo, photo, voice note, message, queue seat, and notification?')) return;
    await run('reset', resetFounderLab, 'Founder Lab reset');
    setUser1Id('');
    setUser2Id('');
  };

  const ThemeIcon = theme === 'dark' ? Sun : Moon;

  if (status === 'loading') {
    return (
      <div className="founder-route founder-route-centered">
        <div className="founder-route-loader">Opening Founder dashboard…</div>
      </div>
    );
  }

  if (status === 'denied') {
    return (
      <div className="founder-route founder-route-centered">
        <div className="founder-denied">
          <img src="/hakoware-mark-v2.png" alt="" />
          <span>404</span>
          <h1>Nothing here.</h1>
          <p>This route is private.</p>
          <Button variant="secondary" onClick={() => navigate('/')}>Back to Hakoware</Button>
        </div>
      </div>
    );
  }

  if (status === 'error' || !lab) {
    return (
      <div className="founder-route founder-route-centered">
        <div className="founder-denied">
          <img src="/hakoware-mark-v2.png" alt="" />
          <span>FOUNDER</span>
          <h1>Founder dashboard unavailable.</h1>
          <p>{errorDetail}</p>
          <Button variant="secondary" onClick={() => void load()}>Retry</Button>
        </div>
      </div>
    );
  }

  const pulse = growth?.pulse || null;
  const editions = pulse?.editions || [];

  return (
    <div className="founder-route">
      <header className="founder-route-header">
        <button type="button" className="founder-nav-btn" onClick={() => navigate('/')}>
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Hakoware</span>
        </button>
        <div className="founder-route-brand">
          <img src="/hakoware-mark-v2.png" alt="" />
          <div>
            <strong>Founder</strong>
            <span>Live pulse &amp; sandbox</span>
          </div>
        </div>
        <div className="founder-header-actions">
          <button
            type="button"
            className="founder-icon-btn"
            onClick={() => void refreshAll()}
            disabled={refreshing}
            aria-label="Refresh metrics"
            title="Refresh metrics"
          >
            <RefreshCw size={16} className={refreshing ? 'is-spinning' : ''} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="founder-icon-btn"
            onClick={() => setTheme((value) => value === 'dark' ? 'light' : 'dark')}
            aria-label="Toggle theme"
            title="Toggle theme"
          >
            <ThemeIcon size={16} aria-hidden="true" />
          </button>
        </div>
      </header>

      <main className="founder-route-main">
        {growth && (
          <>
            <section className="founder-section founder-section-first" aria-label="Live product pulse">
              <div className="founder-section-head">
                <div className="founder-section-title">
                  <h1>Live pulse</h1>
                  {pulse?.live && (
                    <span className="founder-live-tag">
                      <Radio size={13} aria-hidden="true" />
                      {pulse.live.activeUsers} online ({pulse.live.activeStreams} streams)
                    </span>
                  )}
                </div>
                <p className="founder-section-note">
                  Real accounts only. Updated {new Date(growth.generatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.
                </p>
              </div>

              <dl className="founder-pulse-grid">
                <div>
                  <dt><UsersRound size={14} aria-hidden="true" /> Users</dt>
                  <dd>{growth.users.total.toLocaleString()}</dd>
                  <small>+{growth.users.new7d} in 7d</small>
                </div>
                <div>
                  <dt><Activity size={14} aria-hidden="true" /> Active Duos</dt>
                  <dd>{growth.duos.active.toLocaleString()}</dd>
                  <small>{growth.duos.activated} mutual · {growth.duos.active7d} active 7d</small>
                </div>
                <div>
                  <dt><MessageSquare size={14} aria-hidden="true" /> Messages</dt>
                  <dd>{(pulse?.messages7d ?? 0).toLocaleString()}</dd>
                  <small>7d · {(pulse?.messagesTotal ?? 0).toLocaleString()} total · {pulse?.photosShared ?? 0} photos</small>
                </div>
                <div>
                  <dt><Gamepad2 size={14} aria-hidden="true" /> Hangouts &amp; Play</dt>
                  <dd>{((pulse?.hangoutsConfirmed ?? 0) + (pulse?.miniGamesCompleted ?? 0)).toLocaleString()}</dd>
                  <small>{pulse?.hangoutsConfirmed ?? 0} hangouts · {pulse?.miniGamesCompleted ?? 0} mini-games</small>
                </div>
                <div>
                  <dt><Bell size={14} aria-hidden="true" /> Push alerts</dt>
                  <dd>{(pulse?.pushDevices ?? 0).toLocaleString()}</dd>
                  <small>{pulse?.pushUsers ?? 0} people subscribed</small>
                </div>
                <div>
                  <dt><Palette size={14} aria-hidden="true" /> Style unlocks</dt>
                  <dd>{(pulse?.totalEditionsUnlocked ?? 0).toLocaleString()}</dd>
                  <small>{growth.sharing.total} shares · {pulse?.strangerConnections ?? 0} Meet chats</small>
                </div>
              </dl>
            </section>

            <section className="founder-section" aria-label="Activation and retention">
              <div className="founder-section-head">
                <div className="founder-section-title">
                  <h2>Activation &amp; retention</h2>
                  <span className="founder-goal-stat">
                    <Target size={14} aria-hidden="true" />
                    <strong>{growth.duos.activated}/20</strong> first mutual Duos ({growth.goals.activatedDuosProgress}%)
                  </span>
                </div>
              </div>

              <div className="founder-progress-track" aria-label={`${growth.goals.activatedDuosProgress}% of first 20 mutual Duos goal`}>
                <i style={{ width: `${growth.goals.activatedDuosProgress}%` }} />
              </div>

              {growth.product && (
                <div className="founder-split-metrics">
                  <div className="founder-metric-block">
                    <h3>Signup to mutual Duo</h3>
                    <div className="founder-funnel-row">
                      <span><small>Real accounts</small><strong>{growth.product.activation.signups}</strong></span>
                      <span><small>Accepted a Duo</small><strong>{growth.product.activation.usersWithFirstDuo}</strong></span>
                      <span><small>Both checked in</small><strong>{growth.product.activation.usersWithFirstMutual}</strong></span>
                    </div>
                  </div>
                  <div className="founder-metric-block">
                    <h3>28-day return</h3>
                    <div className="founder-funnel-row">
                      <span>
                        <small>Next-day return</small>
                        <strong>{growth.product.retention.day1.rate === null ? 'Collecting' : `${growth.product.retention.day1.rate}%`}</strong>
                        <em>{growth.product.retention.day1.returned}/{growth.product.retention.day1.eligible}</em>
                      </span>
                      <span>
                        <small>Day-7 return</small>
                        <strong>{growth.product.retention.day7.rate === null ? 'Collecting' : `${growth.product.retention.day7.rate}%`}</strong>
                        <em>{growth.product.retention.day7.returned}/{growth.product.retention.day7.eligible}</em>
                      </span>
                      <span>
                        <small>Active this week</small>
                        <strong>{growth.product.retention.active7d}</strong>
                        <em>{growth.duos.pendingExternalInvites} invites pending</em>
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {editions.length > 0 && (
              <section className="founder-section" aria-label="Card style adoption">
                <div className="founder-section-head">
                  <div className="founder-section-title">
                    <h2>Card style adoption</h2>
                  </div>
                  <p className="founder-section-note">Aura unlocks and wishlists across all {editions.length} editions.</p>
                </div>
                <div className="founder-edition-table">
                  <div className="founder-edition-row is-head">
                    <span>Edition</span>
                    <span>Cost</span>
                    <span>Unlocked</span>
                    <span>Saved</span>
                  </div>
                  {editions.map((item) => (
                    <div className="founder-edition-row" key={item.id}>
                      <strong>{item.name}</strong>
                      <span>{item.auraCost} Aura</span>
                      <b>{item.unlocked}</b>
                      <span>{item.saved}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        <CommunityReports refreshKey={refreshTick} />

        <section className="founder-section" aria-label="Test lab sandbox">
          <div className="founder-section-head">
            <div className="founder-section-title">
              <h2>Test lab</h2>
              <span className="founder-muted-inline">{lab.players.length}/8 test players</span>
            </div>
            <button type="button" className="founder-action-btn is-danger" onClick={reset} disabled={busy === 'reset'}>
              <RotateCcw size={14} aria-hidden="true" />
              <span>{busy === 'reset' ? 'Resetting…' : 'Reset lab'}</span>
            </button>
          </div>
          <p className="founder-section-note">
            Spawn isolated test players, pair them into Duos, jump time or trigger anomalies, and impersonate any account for 30 minutes without polluting real metrics.
          </p>

          <div className="founder-lab-grid">
            <article className="founder-panel">
              <div className="founder-panel-head">
                <strong>Test players</strong>
                <small>{lab.players.length}/8</small>
              </div>

              <div className="founder-create-row">
                <input
                  value={name}
                  maxLength={32}
                  aria-label="Test player name"
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Test player name"
                />
                <Button size="sm" variant="secondary" icon={UserPlus} loading={busy === 'create-player'} onClick={addPlayer}>
                  Spawn
                </Button>
              </div>

              <div className="founder-player-list">
                {lab.players.length === 0 ? (
                  <p className="founder-quiet-empty">Spawn two test players to simulate a Duo flow.</p>
                ) : lab.players.map((player) => (
                  <div className="founder-player" key={idOf(player)}>
                    <span className="founder-avatar">{player.displayName?.[0]?.toUpperCase()}</span>
                    <div className="founder-player-copy">
                      <strong>{player.displayName}</strong>
                      <small>{player.auraBalance} Aura</small>
                    </div>
                    <div className="founder-player-actions">
                      <button
                        type="button"
                        className="founder-chip-btn"
                        onClick={() => run('aura-' + idOf(player), () => setTestAura(idOf(player), 1000), player.displayName + ' now has 1000 Aura')}
                      >
                        <Zap size={13} aria-hidden="true" /> 1000
                      </button>
                      <button
                        type="button"
                        className="founder-chip-btn is-accent"
                        onClick={() => enterPlayer(player)}
                        disabled={busy === 'enter-' + idOf(player)}
                      >
                        <SwitchCamera size={13} aria-hidden="true" /> Act as
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </article>

            <article className="founder-panel">
              <div className="founder-panel-head">
                <strong>Start a test Duo</strong>
              </div>
              <div className="founder-contract-form">
                <select aria-label="First test player" value={user1Id} onChange={(event) => setUser1Id(event.target.value)}>
                  <option value="">Player A</option>
                  {lab.players.map((player) => <option key={idOf(player)} value={idOf(player)}>{player.displayName}</option>)}
                </select>
                <span>×</span>
                <select aria-label="Second test player" value={user2Id} onChange={(event) => setUser2Id(event.target.value)}>
                  <option value="">Player B</option>
                  {lab.players.map((player) => <option key={idOf(player)} value={idOf(player)}>{player.displayName}</option>)}
                </select>
                <select aria-label="Duo pace" className="founder-mode" value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
                  {lab.templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
                </select>
                <Button variant="aura" size="sm" loading={busy === 'create-contract'} disabled={lab.players.length < 2} onClick={addContract}>
                  Start Duo
                </Button>
              </div>
            </article>
          </div>

          <div className="founder-contracts">
            <h3 className="founder-subhead">Duo state controls</h3>
            {lab.contracts.length === 0 ? (
              <p className="founder-quiet-empty">Start a test Duo above to fast-forward timers, test overdue states, or trigger anomalies.</p>
            ) : lab.contracts.map((contract) => {
              const id = idOf(contract);
              const target = targetFor(contract);
              const isChaos = contract.templateId === 'CHAOS';

              return (
                <article className="founder-contract-card" key={id}>
                  <div className="founder-contract-top">
                    <div>
                      <span>{contract.templateId.replaceAll('_', ' ')}</span>
                      <strong>{nameOf(contract.user1)} × {nameOf(contract.user2)}</strong>
                    </div>
                    <small>S{contract.season?.number || 1} · {contract.season?.status || 'ACTIVE'}</small>
                  </div>

                  <div className="founder-target-row">
                    <label htmlFor={`target-${id}`}>Target player</label>
                    <select id={`target-${id}`} value={target} onChange={(event) => setTargets((current) => ({ ...current, [id]: event.target.value }))}>
                      {[contract.user1, contract.user2].map((player) => (
                        <option key={idOf(player)} value={idOf(player)}>{nameOf(player)}</option>
                      ))}
                    </select>
                  </div>

                  <div className="founder-state-buttons">
                    <button type="button" className="founder-chip-btn" onClick={() => changeState(contract, 'CLEAR')}>Clear</button>
                    <button type="button" className="founder-chip-btn" onClick={() => changeState(contract, 'READY')}><Clock3 size={13} aria-hidden="true" /> Ready</button>
                    <button type="button" className="founder-chip-btn" onClick={() => changeState(contract, 'OVERDUE')}>Overdue</button>
                    <button type="button" className="founder-chip-btn is-danger" onClick={() => changeState(contract, 'BANKRUPT')}><Skull size={13} aria-hidden="true" /> Bankrupt</button>
                    <button type="button" className="founder-chip-btn" onClick={() => run('season-' + id, () => completeTestSeason(id), 'Season completed')}>End season</button>
                  </div>

                  {isChaos && (
                    <div className="founder-chaos-row">
                      <select aria-label="Chaos anomaly" value={chaosFor(contract)} onChange={(event) => setChaosTypes((current) => ({ ...current, [id]: event.target.value }))}>
                        {lab.chaosEvents.map((event) => <option key={event.type} value={event.type}>{event.name}</option>)}
                      </select>
                      <Button size="sm" variant="secondary" icon={Sparkles} loading={busy === 'chaos-' + id} onClick={() => fireChaos(contract)}>
                        Trigger anomaly
                      </Button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
};
