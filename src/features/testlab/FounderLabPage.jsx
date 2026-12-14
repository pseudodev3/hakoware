import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Ban,
  Bell,
  Check,
  Gamepad2,
  LogOut,
  Megaphone,
  MessageSquare,
  Moon,
  Palette,
  Radio,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sun,
  Target,
  Trash2,
  UsersRound,
  Zap
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { Button } from '../../shared/components/Button';
import { applyTheme, getInitialTheme } from '../../lib/theme';
import { getGrowthMetrics } from '../../services/growthService';
import {
  cleanupFounderTestAccounts,
  getFounderMe,
  listFounderUsers,
  refillFounderAura,
  revokeFounderUserSessions,
  sendFounderBroadcast,
  sendFounderUserNotice,
  setFounderUserSuspension,
  unlockAllFounderStyles
} from '../../services/founderAdminService';
import { CommunityReports } from './CommunityReports';
import './FounderLabPage.css';

const QUICK_REFILLS = [500, 2500, 10000];

const formatShortDate = (value) => {
  if (!value) return 'Never';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'Never';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

export const FounderLabPage = ({ showToast }) => {
  const navigate = useNavigate();
  const { refreshUser, refreshBootstrap } = useAuth();
  const [theme, setTheme] = useState(getInitialTheme);
  const [status, setStatus] = useState('loading');
  const [errorDetail, setErrorDetail] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [me, setMe] = useState(null);
  const [growth, setGrowth] = useState(null);
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState('');

  // Aura refill state (self-only for @hakoware)
  const [auraMode, setAuraMode] = useState('add');
  const [auraAmount, setAuraAmount] = useState('1000');

  // Direct notice & suspension inline drawers
  const [noticeTarget, setNoticeTarget] = useState(null);
  const [noticeTitle, setNoticeTitle] = useState('Message from @hakoware');
  const [noticeBody, setNoticeBody] = useState('');
  const [suspendTarget, setSuspendTarget] = useState(null);
  const [suspendReason, setSuspendReason] = useState('');

  // Broadcast state
  const [broadcastTitle, setBroadcastTitle] = useState('Update from @hakoware');
  const [broadcastBody, setBroadcastBody] = useState('');

  useEffect(() => { applyTheme(theme); }, [theme]);

  const loadUsers = async (search = query) => {
    setUsersLoading(true);
    try {
      const res = await listFounderUsers(search, 30);
      setUsers(res?.users || []);
    } catch (error) {
      console.warn('Could not load founder users:', error.message);
    } finally {
      setUsersLoading(false);
    }
  };

  const loadCore = async ({ quiet = false } = {}) => {
    try {
      const [meData, growthData] = await Promise.all([
        getFounderMe(),
        getGrowthMetrics().catch(() => null)
      ]);
      setMe(meData);
      if (growthData) setGrowth(growthData);
      setErrorDetail('');
      setStatus('ready');
      return meData;
    } catch (error) {
      if (error.status === 403 || error.message === 'Founder access only') {
        setStatus('denied');
        return null;
      }
      const detail = error.status === 404
        ? 'The Founder Admin backend route is not deployed yet. Deploy the latest server build on the VPS.'
        : error.message || 'Could not reach the Hakoware API.';
      setErrorDetail(detail);
      setStatus('error');
      if (!quiet) showToast?.(detail, 'ERROR');
      return null;
    }
  };

  useEffect(() => {
    void (async () => {
      const ok = await loadCore({ quiet: true });
      if (ok) void loadUsers('');
    })();
  }, []);

  const refreshAll = async () => {
    setRefreshing(true);
    try {
      const ok = await loadCore({ quiet: true });
      if (ok) await loadUsers(query);
      setRefreshTick((n) => n + 1);
    } finally {
      setRefreshing(false);
    }
  };

  const syncAccount = async () => {
    await Promise.allSettled([refreshUser(), refreshBootstrap()]);
  };

  const handleAuraRefill = async (amountValue, mode = auraMode) => {
    const parsed = Number.parseInt(String(amountValue), 10);
    if (!Number.isInteger(parsed) || (mode === 'add' ? parsed < 1 : parsed < 0)) {
      showToast?.('Enter a valid whole number of Aura.', 'ERROR');
      return;
    }
    setBusy('aura');
    try {
      const res = await refillFounderAura(parsed, mode);
      setMe((prev) => (prev ? { ...prev, auraBalance: res.auraBalance } : prev));
      await syncAccount();
      showToast?.(
        mode === 'set'
          ? `Aura balance set to ${res.auraBalance.toLocaleString()}.`
          : `+${parsed.toLocaleString()} Aura added (${res.auraBalance.toLocaleString()} total).`,
        'SUCCESS'
      );
    } catch (error) {
      showToast?.(error.message || 'Could not update Aura balance.', 'ERROR');
    } finally {
      setBusy('');
    }
  };

  const handleUnlockAllStyles = async () => {
    setBusy('styles');
    try {
      const res = await unlockAllFounderStyles();
      if (res?.me) setMe(res.me);
      await syncAccount();
      showToast?.('All card styles, frames, and backdrops unlocked for @hakoware.', 'SUCCESS');
    } catch (error) {
      showToast?.(error.message || 'Could not unlock all styles.', 'ERROR');
    } finally {
      setBusy('');
    }
  };

  const handleCleanupTests = async () => {
    if (!window.confirm(`Delete ${me?.staleTestAccounts || 0} legacy test account(s) and their data?`)) return;
    setBusy('cleanup');
    try {
      const res = await cleanupFounderTestAccounts();
      showToast?.(`Removed ${res.deletedPlayers || 0} legacy test account(s).`, 'SUCCESS');
      await refreshAll();
    } catch (error) {
      showToast?.(error.message || 'Could not clean up test accounts.', 'ERROR');
    } finally {
      setBusy('');
    }
  };

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    void loadUsers(query);
  };

  const handleToggleSuspend = async (userRow, nextSuspended, reason = '') => {
    setBusy(`suspend-${userRow._id}`);
    try {
      await setFounderUserSuspension(userRow._id, nextSuspended, reason);
      setSuspendTarget(null);
      setSuspendReason('');
      showToast?.(
        nextSuspended
          ? `@${userRow.username || userRow.displayName} suspended and signed out.`
          : `@${userRow.username || userRow.displayName} reinstated.`,
        'SUCCESS'
      );
      await loadUsers(query);
    } catch (error) {
      showToast?.(error.message || 'Could not update account status.', 'ERROR');
    } finally {
      setBusy('');
    }
  };

  const handleRevokeSessions = async (userRow) => {
    if (!window.confirm(`Sign out @${userRow.username || userRow.displayName} from all devices?`)) return;
    setBusy(`revoke-${userRow._id}`);
    try {
      await revokeFounderUserSessions(userRow._id);
      showToast?.(`Signed out @${userRow.username || userRow.displayName} everywhere.`, 'SUCCESS');
    } catch (error) {
      showToast?.(error.message || 'Could not sign out user.', 'ERROR');
    } finally {
      setBusy('');
    }
  };

  const handleSendDirectNotice = async (event) => {
    event.preventDefault();
    if (!noticeTarget || !noticeBody.trim()) return;
    setBusy(`notice-${noticeTarget._id}`);
    try {
      await sendFounderUserNotice(noticeTarget._id, noticeTitle, noticeBody);
      showToast?.(`Official notice sent to @${noticeTarget.username || noticeTarget.displayName}.`, 'SUCCESS');
      setNoticeTarget(null);
      setNoticeBody('');
    } catch (error) {
      showToast?.(error.message || 'Could not send notice.', 'ERROR');
    } finally {
      setBusy('');
    }
  };

  const handleBroadcast = async (event) => {
    event.preventDefault();
    if (!broadcastBody.trim()) return;
    if (!window.confirm(`Send this official @hakoware announcement to all active users?`)) return;
    setBusy('broadcast');
    try {
      const res = await sendFounderBroadcast(broadcastTitle, broadcastBody);
      showToast?.(`Announcement sent to ${res.recipients} active account(s).`, 'SUCCESS');
      setBroadcastBody('');
    } catch (error) {
      showToast?.(error.message || 'Could not send announcement.', 'ERROR');
    } finally {
      setBusy('');
    }
  };

  const ThemeIcon = theme === 'dark' ? Sun : Moon;

  if (status === 'loading') {
    return (
      <div className="founder-route founder-route-centered">
        <div className="founder-route-loader">Opening Founder console…</div>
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

  if (status === 'error' || !me) {
    return (
      <div className="founder-route founder-route-centered">
        <div className="founder-denied">
          <img src="/hakoware-mark-v2.png" alt="" />
          <span>FOUNDER</span>
          <h1>Founder console unavailable.</h1>
          <p>{errorDetail}</p>
          <Button variant="secondary" onClick={() => void loadCore()}>Retry</Button>
        </div>
      </div>
    );
  }

  const pulse = growth?.pulse || null;
  const editions = pulse?.editions || [];
  const allStylesOwned = me.ownedEditionCount >= me.totalEditionCount && me.totalEditionCount > 0;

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
            <span>@{me.username || 'hakoware'} admin</span>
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
            onClick={() => setTheme((value) => (value === 'dark' ? 'light' : 'dark'))}
            aria-label="Toggle theme"
            title="Toggle theme"
          >
            <ThemeIcon size={16} aria-hidden="true" />
          </button>
        </div>
      </header>

      <main className="founder-route-main">
        {growth && (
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
        )}

        <section className="founder-section" aria-label="Official account Aura and perks">
          <div className="founder-section-head">
            <div className="founder-section-title">
              <h2>@{me.username || 'hakoware'} treasury</h2>
              <span className="founder-shield-tag">
                <ShieldCheck size={13} aria-hidden="true" />
                Founder account only
              </span>
            </div>
            <div className="founder-balance-readout">
              <Zap size={16} aria-hidden="true" />
              <strong>{me.auraBalance.toLocaleString()}</strong>
              <span>Aura</span>
            </div>
          </div>
          <p className="founder-section-note">
            Refill or set any Aura balance for your official founder account. This endpoint strictly rejects any other account ID.
          </p>

          <div className="founder-treasury-grid">
            <form
              className="founder-refill-form"
              onSubmit={(event) => {
                event.preventDefault();
                void handleAuraRefill(auraAmount, auraMode);
              }}
            >
              <div className="founder-quick-refills" role="group" aria-label="Quick Aura refill">
                {QUICK_REFILLS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className="founder-chip-btn is-accent"
                    disabled={busy === 'aura'}
                    onClick={() => void handleAuraRefill(preset, 'add')}
                  >
                    <Zap size={13} aria-hidden="true" />+{preset.toLocaleString()}
                  </button>
                ))}
              </div>

              <div className="founder-refill-custom">
                <div className="founder-mode-toggle" role="group" aria-label="Refill mode">
                  <button
                    type="button"
                    aria-pressed={auraMode === 'add'}
                    onClick={() => setAuraMode('add')}
                  >
                    Add
                  </button>
                  <button
                    type="button"
                    aria-pressed={auraMode === 'set'}
                    onClick={() => setAuraMode('set')}
                  >
                    Set exact
                  </button>
                </div>
                <input
                  type="number"
                  min={auraMode === 'add' ? 1 : 0}
                  max={auraMode === 'add' ? 1000000 : 10000000}
                  step="1"
                  aria-label="Custom Aura amount"
                  value={auraAmount}
                  onChange={(event) => setAuraAmount(event.target.value)}
                  required
                />
                <Button variant="aura" size="sm" type="submit" loading={busy === 'aura'}>
                  {auraMode === 'set' ? 'Set balance' : 'Refill Aura'}
                </Button>
              </div>
            </form>

            <div className="founder-perks-col">
              <div className="founder-perk-row">
                <div>
                  <strong>Full card style catalog</strong>
                  <small>{me.ownedEditionCount}/{me.totalEditionCount} editions unlocked on @{me.username || 'hakoware'}</small>
                </div>
                <button
                  type="button"
                  className={`founder-action-btn ${allStylesOwned ? 'is-done' : ''}`}
                  disabled={busy === 'styles' || allStylesOwned}
                  onClick={() => void handleUnlockAllStyles()}
                >
                  {allStylesOwned ? <><Check size={14} aria-hidden="true" /> All unlocked</> : <><Palette size={14} aria-hidden="true" /> Unlock all</>}
                </button>
              </div>
              {me.staleTestAccounts > 0 && (
                <div className="founder-perk-row">
                  <div>
                    <strong>Legacy test accounts</strong>
                    <small>{me.staleTestAccounts} leftover test account(s) from the old Test Lab</small>
                  </div>
                  <button
                    type="button"
                    className="founder-action-btn is-danger"
                    disabled={busy === 'cleanup'}
                    onClick={() => void handleCleanupTests()}
                  >
                    <Trash2 size={14} aria-hidden="true" /> Clean up
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="founder-section" aria-label="User directory and moderation">
          <div className="founder-section-head">
            <div className="founder-section-title">
              <h2>Users &amp; moderation</h2>
              <span className="founder-muted-inline">{users.length} shown</span>
            </div>
            <form className="founder-search-form" onSubmit={handleSearchSubmit}>
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search @username, name, or email"
                aria-label="Search users"
              />
              <button type="submit" className="founder-chip-btn" disabled={usersLoading}>
                {usersLoading ? 'Searching…' : 'Search'}
              </button>
            </form>
          </div>

          {users.length === 0 && !usersLoading ? (
            <p className="founder-quiet-empty">No matching accounts found.</p>
          ) : (
            <div className="founder-user-list">
              {users.map((row) => {
                const isSuspended = Boolean(row.suspendedAt);
                const handleLabel = row.username ? `@${row.username}` : 'no handle';
                return (
                  <article className={`founder-user-row ${isSuspended ? 'is-suspended' : ''}`} key={row._id}>
                    <div className="founder-user-main">
                      <div className="founder-user-copy">
                        <div className="founder-user-name">
                          <strong>{row.displayName}</strong>
                          <span>{handleLabel}</span>
                          {row.isFounder && <em className="founder-role-badge">Founder</em>}
                          {isSuspended && <em className="founder-role-badge is-suspended">Suspended</em>}
                        </div>
                        <small>
                          {row.email} · {row.duoCount} Duos · {row.auraBalance.toLocaleString()} Aura · {row.pushDevices} push · active {formatShortDate(row.lastActiveAt || row.createdAt)}
                        </small>
                        {isSuspended && row.suspendedReason && (
                          <p className="founder-suspend-note">Reason: {row.suspendedReason}</p>
                        )}
                      </div>

                      {!row.isFounder && (
                        <div className="founder-user-actions">
                          <button
                            type="button"
                            className="founder-chip-btn"
                            onClick={() => {
                              setSuspendTarget(null);
                              setNoticeTarget(noticeTarget?._id === row._id ? null : row);
                              setNoticeTitle('Message from @hakoware');
                              setNoticeBody('');
                            }}
                          >
                            <Send size={13} aria-hidden="true" /> Notice
                          </button>
                          <button
                            type="button"
                            className="founder-chip-btn"
                            disabled={busy === `revoke-${row._id}`}
                            onClick={() => void handleRevokeSessions(row)}
                          >
                            <LogOut size={13} aria-hidden="true" /> Sign out
                          </button>
                          {isSuspended ? (
                            <button
                              type="button"
                              className="founder-chip-btn is-accent"
                              disabled={busy === `suspend-${row._id}`}
                              onClick={() => void handleToggleSuspend(row, false)}
                            >
                              Reinstate
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="founder-chip-btn is-danger"
                              onClick={() => {
                                setNoticeTarget(null);
                                setSuspendTarget(suspendTarget?._id === row._id ? null : row);
                                setSuspendReason('');
                              }}
                            >
                              <Ban size={13} aria-hidden="true" /> Suspend
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {noticeTarget?._id === row._id && (
                      <form className="founder-inline-drawer" onSubmit={handleSendDirectNotice}>
                        <input
                          type="text"
                          maxLength={80}
                          value={noticeTitle}
                          onChange={(event) => setNoticeTitle(event.target.value)}
                          placeholder="Title"
                          aria-label="Notice title"
                        />
                        <input
                          type="text"
                          maxLength={400}
                          value={noticeBody}
                          onChange={(event) => setNoticeBody(event.target.value)}
                          placeholder={`Official message to ${handleLabel}…`}
                          aria-label="Notice message"
                          required
                        />
                        <div className="founder-drawer-actions">
                          <button type="button" className="founder-chip-btn" onClick={() => setNoticeTarget(null)}>Cancel</button>
                          <Button variant="aura" size="sm" type="submit" loading={busy === `notice-${row._id}`}>Send notice</Button>
                        </div>
                      </form>
                    )}

                    {suspendTarget?._id === row._id && (
                      <form
                        className="founder-inline-drawer"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void handleToggleSuspend(row, true, suspendReason);
                        }}
                      >
                        <input
                          type="text"
                          maxLength={200}
                          value={suspendReason}
                          onChange={(event) => setSuspendReason(event.target.value)}
                          placeholder="Optional suspension reason shown on login"
                          aria-label="Suspension reason"
                        />
                        <div className="founder-drawer-actions">
                          <button type="button" className="founder-chip-btn" onClick={() => setSuspendTarget(null)}>Cancel</button>
                          <button type="submit" className="founder-action-btn is-danger" disabled={busy === `suspend-${row._id}`}>
                            <Ban size={14} aria-hidden="true" /> Confirm suspend
                          </button>
                        </div>
                      </form>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section className="founder-section" aria-label="Official announcement">
          <div className="founder-section-head">
            <div className="founder-section-title">
              <h2>Official announcement</h2>
            </div>
            <p className="founder-section-note">Send a quiet in-app notice from @{me.username || 'hakoware'} to all active accounts.</p>
          </div>
          <form className="founder-broadcast-form" onSubmit={handleBroadcast}>
            <input
              type="text"
              maxLength={80}
              value={broadcastTitle}
              onChange={(event) => setBroadcastTitle(event.target.value)}
              placeholder="Announcement title"
              aria-label="Announcement title"
              required
            />
            <textarea
              rows={2}
              maxLength={400}
              value={broadcastBody}
              onChange={(event) => setBroadcastBody(event.target.value)}
              placeholder="Write a short note for Hakoware players…"
              aria-label="Announcement message"
              required
            />
            <div className="founder-broadcast-foot">
              <small>{broadcastBody.length}/400</small>
              <Button variant="secondary" size="sm" icon={Megaphone} type="submit" loading={busy === 'broadcast'} disabled={broadcastBody.trim().length < 4}>
                Send to active users
              </Button>
            </div>
          </form>
        </section>

        {growth && (
          <>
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
      </main>
    </div>
  );
};
