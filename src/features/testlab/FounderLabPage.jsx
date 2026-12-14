import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Megaphone,
  Moon,
  Palette,
  RefreshCw,
  Search,
  Send,
  Sun,
  Trash2,
  X,
  Zap
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { Button } from '../../shared/components/Button';
import { applyTheme, getInitialTheme } from '../../lib/theme';
import { COSMETIC_PACKS } from '../../lib/cosmetics';
import { getGrowthMetrics } from '../../services/growthService';
import {
  cleanupFounderTestAccounts,
  getFounderMe,
  listFounderUsers,
  refillFounderAura,
  sendFounderBroadcast,
  sendFounderUserNotice,
  setFounderUserSuspension,
  unlockAllFounderStyles
} from '../../services/founderAdminService';
import { api } from '../../lib/api';
import { CommunityReports } from './CommunityReports';
import './FounderLabPage.css';

const QUICK_REFILLS = [500, 2500, 10000];
const EDITION_ACCENTS = Object.fromEntries(COSMETIC_PACKS.map((p) => [p.id, p.accent]));

const formatShortDate = (value) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

export const FounderLabPage = ({ showToast }) => {
  const navigate = useNavigate();
  const { refreshUser, refreshBootstrap } = useAuth();
  const [theme, setTheme] = useState(getInitialTheme);
  const [tab, setTab] = useState('overview');
  const [status, setStatus] = useState('loading');
  const [errorDetail, setErrorDetail] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [me, setMe] = useState(null);
  const [growth, setGrowth] = useState(null);
  const [openReportsCount, setOpenReportsCount] = useState(0);
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState('');

  // Aura refill state (self-only for @hakoware)
  const [auraMode, setAuraMode] = useState('add');
  const [auraAmount, setAuraAmount] = useState('1000');

  // Direct official notice & broadcast drawers
  const [noticeTarget, setNoticeTarget] = useState(null);
  const [noticeTitle, setNoticeTitle] = useState('Message from @hakoware');
  const [noticeBody, setNoticeBody] = useState('');
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [broadcastTitle, setBroadcastTitle] = useState('Update from @hakoware');
  const [broadcastBody, setBroadcastBody] = useState('');

  useEffect(() => { applyTheme(theme); }, [theme]);

  const loadUsers = async (search = query) => {
    setUsersLoading(true);
    try {
      const res = await listFounderUsers(search, 30);
      setUsers(res?.users || []);
    } catch (error) {
      console.warn('Could not load founder members:', error.message);
    } finally {
      setUsersLoading(false);
    }
  };

  const loadCore = async ({ quiet = false } = {}) => {
    try {
      const [meData, growthData, reportsData] = await Promise.all([
        getFounderMe(),
        getGrowthMetrics().catch(() => null),
        api.get('/people/reports').catch(() => null)
      ]);
      setMe(meData);
      if (growthData) setGrowth(growthData);
      if (Array.isArray(reportsData)) setOpenReportsCount(reportsData.length);
      setErrorDetail('');
      setStatus('ready');
      return meData;
    } catch (error) {
      if (error.status === 403 || error.message === 'Founder access only') {
        setStatus('denied');
        return null;
      }
      const detail = error.status === 404
        ? 'The Founder backend route is not deployed yet.'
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
          ? `Aura set to ${res.auraBalance.toLocaleString()}.`
          : `+${parsed.toLocaleString()} Aura added.`,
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
      showToast?.('All card styles unlocked for @hakoware.', 'SUCCESS');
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

  const handleReinstate = async (userRow) => {
    setBusy(`reinstate-${userRow._id}`);
    try {
      await setFounderUserSuspension(userRow._id, false);
      showToast?.(`@${userRow.username || userRow.displayName} reinstated.`, 'SUCCESS');
      await loadUsers(query);
    } catch (error) {
      showToast?.(error.message || 'Could not reinstate account.', 'ERROR');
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
      showToast?.(`Notice sent to @${noticeTarget.username || noticeTarget.displayName}.`, 'SUCCESS');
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
    if (!window.confirm('Send this official @hakoware announcement to all active users?')) return;
    setBusy('broadcast');
    try {
      const res = await sendFounderBroadcast(broadcastTitle, broadcastBody);
      showToast?.(`Announcement sent to ${res.recipients} active account(s).`, 'SUCCESS');
      setBroadcastBody('');
      setBroadcastOpen(false);
    } catch (error) {
      showToast?.(error.message || 'Could not send announcement.', 'ERROR');
    } finally {
      setBusy('');
    }
  };

  const ThemeIcon = theme === 'dark' ? Sun : Moon;

  if (status === 'loading') {
    return (
      <div className="fc-shell fc-centered">
        <div className="fc-loader" role="status">Loading console…</div>
      </div>
    );
  }

  if (status === 'denied') {
    return (
      <div className="fc-shell fc-centered">
        <div className="fc-state-card">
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
      <div className="fc-shell fc-centered">
        <div className="fc-state-card">
          <img src="/hakoware-mark-v2.png" alt="" />
          <span>FOUNDER</span>
          <h1>Console unavailable.</h1>
          <p>{errorDetail}</p>
          <Button variant="secondary" onClick={() => void loadCore()}>Retry</Button>
        </div>
      </div>
    );
  }

  const pulse = growth?.pulse || null;
  const editions = [...(pulse?.editions || [])].sort((a, b) => (b.unlocked - a.unlocked) || (b.saved - a.saved));
  const maxEditionCount = Math.max(1, ...editions.map((e) => Math.max(e.unlocked, e.saved)));
  const allStylesOwned = me.ownedEditionCount >= me.totalEditionCount && me.totalEditionCount > 0;
  const onlineNow = pulse?.live?.activeUsers ?? 0;

  return (
    <div className="fc-shell">
      <header className="fc-topbar">
        <div className="fc-topbar-inner">
          <button type="button" className="fc-back" onClick={() => navigate('/')}>
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Hakoware</span>
          </button>

          <div className="fc-identity">
            <img src="/hakoware-mark-v2.png" alt="" />
            <strong>@{me.username || 'hakoware'}</strong>
            <span className="fc-live-meta">
              <i className={onlineNow > 0 ? 'is-live' : ''} aria-hidden="true" />
              {onlineNow} online
            </span>
          </div>

          <div className="fc-top-actions">
            <button
              type="button"
              className="fc-icon-btn"
              onClick={() => void refreshAll()}
              disabled={refreshing}
              aria-label="Refresh console"
              title="Refresh"
            >
              <RefreshCw size={15} className={refreshing ? 'is-spinning' : ''} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="fc-icon-btn"
              onClick={() => setTheme((value) => (value === 'dark' ? 'light' : 'dark'))}
              aria-label="Toggle theme"
              title="Toggle theme"
            >
              <ThemeIcon size={15} aria-hidden="true" />
            </button>
          </div>
        </div>

        <nav className="fc-tabs" role="tablist" aria-label="Founder console views">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'overview'}
            className={tab === 'overview' ? 'is-active' : ''}
            onClick={() => setTab('overview')}
          >
            Overview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'moderation'}
            className={tab === 'moderation' ? 'is-active' : ''}
            onClick={() => setTab('moderation')}
          >
            Moderation
            {openReportsCount > 0 && <span className="fc-tab-count">{openReportsCount}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'treasury'}
            className={tab === 'treasury' ? 'is-active' : ''}
            onClick={() => setTab('treasury')}
          >
            Treasury
          </button>
        </nav>
      </header>

      <main className="fc-main">
        {tab === 'overview' && !growth && (
          <div className="fc-stage fc-stage-narrow" role="tabpanel">
            <div className="fc-page-intro">
              <h1>Overview</h1>
              <p>Live metrics could not be loaded right now.</p>
            </div>
            <div>
              <button type="button" className="fc-btn" onClick={() => void refreshAll()} disabled={refreshing}>
                <RefreshCw size={14} className={refreshing ? 'is-spinning' : ''} aria-hidden="true" />
                Retry metrics
              </button>
            </div>
          </div>
        )}

        {tab === 'overview' && growth && (
          <div className="fc-stage" role="tabpanel">
            <div className="fc-page-intro">
              <h1>Overview</h1>
              <p>
                Aggregate real-account numbers · updated {new Date(growth.generatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
              </p>
            </div>

            <dl className="fc-kpi-strip" aria-label="Key metrics">
              <div>
                <dt>People</dt>
                <dd>{growth.users.total.toLocaleString()}</dd>
                <small>+{growth.users.new7d} this week</small>
              </div>
              <div>
                <dt>Active Duos</dt>
                <dd>{growth.duos.active.toLocaleString()}</dd>
                <small>{growth.duos.activated} mutual · {growth.duos.active7d} active 7d</small>
              </div>
              <div>
                <dt>Messages (7d)</dt>
                <dd>{(pulse?.messages7d ?? 0).toLocaleString()}</dd>
                <small>{(pulse?.messagesTotal ?? 0).toLocaleString()} total · {pulse?.photosShared ?? 0} photos</small>
              </div>
              <div>
                <dt>Hangouts &amp; Play</dt>
                <dd>{((pulse?.hangoutsConfirmed ?? 0) + (pulse?.miniGamesCompleted ?? 0)).toLocaleString()}</dd>
                <small>{pulse?.hangoutsConfirmed ?? 0} hangouts · {pulse?.miniGamesCompleted ?? 0} games</small>
              </div>
            </dl>

            <div className="fc-two-col">
              <section className="fc-block" aria-label="Activation and retention">
                <div className="fc-block-head">
                  <div>
                    <h2>Activation &amp; return</h2>
                    <p>{growth.duos.activated} of 20 first mutual Duos ({growth.goals.activatedDuosProgress}%)</p>
                  </div>
                </div>

                <div className="fc-bar-track" aria-hidden="true">
                  <i style={{ width: `${growth.goals.activatedDuosProgress}%` }} />
                </div>

                {growth.product && (
                  <>
                    <div className="fc-stat-row">
                      <div>
                        <span>Signed up</span>
                        <strong>{growth.product.activation.signups}</strong>
                      </div>
                      <div>
                        <span>Joined a Duo</span>
                        <strong>{growth.product.activation.usersWithFirstDuo}</strong>
                      </div>
                      <div>
                        <span>Mutual check-in</span>
                        <strong>{growth.product.activation.usersWithFirstMutual}</strong>
                      </div>
                    </div>

                    <div className="fc-stat-row is-ruled">
                      <div>
                        <span>Next-day return</span>
                        <strong>{growth.product.retention.day1.rate === null ? '--' : `${growth.product.retention.day1.rate}%`}</strong>
                        <small>{growth.product.retention.day1.returned}/{growth.product.retention.day1.eligible}</small>
                      </div>
                      <div>
                        <span>Day-7 return</span>
                        <strong>{growth.product.retention.day7.rate === null ? '--' : `${growth.product.retention.day7.rate}%`}</strong>
                        <small>{growth.product.retention.day7.returned}/{growth.product.retention.day7.eligible}</small>
                      </div>
                      <div>
                        <span>Active 7d</span>
                        <strong>{growth.product.retention.active7d}</strong>
                        <small>{pulse?.pushUsers ?? 0} on push ({pulse?.pushDevices ?? 0} devices)</small>
                      </div>
                    </div>
                  </>
                )}
              </section>

              <section className="fc-block" aria-label="Card style adoption">
                <div className="fc-block-head">
                  <div>
                    <h2>Card styles</h2>
                    <p>{pulse?.totalEditionsUnlocked ?? 0} Aura unlocks across {editions.length} editions</p>
                  </div>
                </div>

                <div className="fc-editions">
                  {editions.map((item) => {
                    const pct = Math.round((item.unlocked / maxEditionCount) * 100);
                    return (
                      <div className="fc-edition-item" key={item.id}>
                        <div className="fc-edition-top">
                          <span className="fc-edition-name">
                            <i style={{ background: EDITION_ACCENTS[item.id] || 'var(--accent)' }} aria-hidden="true" />
                            <strong>{item.name}</strong>
                          </span>
                          <span className="fc-edition-nums">
                            <b>{item.unlocked}</b> unlocked · {item.saved} saved
                          </span>
                        </div>
                        <div className="fc-edition-bar" aria-hidden="true">
                          <i style={{ width: `${item.unlocked ? Math.max(6, pct) : 0}%`, background: EDITION_ACCENTS[item.id] || 'var(--accent)' }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          </div>
        )}

        {tab === 'moderation' && (
          <div className="fc-stage" role="tabpanel">
            <div className="fc-page-intro is-split">
              <div>
                <h1>Moderation &amp; notices</h1>
                <p>Public handles only. Emails, messages, and private activity stay hidden.</p>
              </div>
              <button
                type="button"
                className="fc-btn"
                onClick={() => setBroadcastOpen((v) => !v)}
                aria-expanded={broadcastOpen}
              >
                {broadcastOpen ? <><X size={14} aria-hidden="true" /> Close announcement</> : <><Megaphone size={14} aria-hidden="true" /> Announcement</>}
              </button>
            </div>

            {broadcastOpen && (
              <form className="fc-broadcast" onSubmit={handleBroadcast}>
                <div className="fc-broadcast-fields">
                  <label>
                    <span>Title</span>
                    <input
                      type="text"
                      maxLength={80}
                      value={broadcastTitle}
                      onChange={(event) => setBroadcastTitle(event.target.value)}
                      required
                    />
                  </label>
                  <label>
                    <span>Message to active accounts</span>
                    <textarea
                      rows={3}
                      maxLength={400}
                      value={broadcastBody}
                      onChange={(event) => setBroadcastBody(event.target.value)}
                      placeholder="Write a short note from @hakoware…"
                      required
                    />
                  </label>
                </div>
                <div className="fc-broadcast-foot">
                  <small>{broadcastBody.length}/400</small>
                  <Button variant="aura" size="sm" type="submit" loading={busy === 'broadcast'} disabled={broadcastBody.trim().length < 4}>
                    Send announcement
                  </Button>
                </div>
              </form>
            )}

            <CommunityReports
              refreshKey={refreshTick}
              showToast={showToast}
              onCountChange={setOpenReportsCount}
              onModerationChanged={() => void loadUsers(query)}
            />

            <section className="fc-block" aria-label="Members">
              <div className="fc-block-head">
                <div>
                  <h2>Members</h2>
                  <p>Search by handle or display name to send a direct notice or reinstate a suspended account.</p>
                </div>
                <form className="fc-search" onSubmit={handleSearchSubmit}>
                  <Search size={15} aria-hidden="true" />
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => {
                      const next = event.target.value;
                      setQuery(next);
                      if (next === '' && query !== '') void loadUsers('');
                    }}
                    placeholder="Search @username…"
                    aria-label="Search members by username or display name"
                  />
                  <button type="submit" className="fc-btn" disabled={usersLoading}>
                    {usersLoading ? '…' : 'Find'}
                  </button>
                </form>
              </div>

              {users.length === 0 && !usersLoading ? (
                <p className="fc-empty">No matching handles found.</p>
              ) : (
                <div className="fc-list">
                  {users.map((row) => {
                    const isSuspended = Boolean(row.suspendedAt);
                    const handleLabel = row.username ? `@${row.username}` : 'no handle';
                    return (
                      <article className={`fc-list-item ${isSuspended ? 'is-muted' : ''}`} key={row._id}>
                        <div className="fc-row">
                          <div className="fc-row-copy">
                            <div className="fc-row-title">
                              <strong>{handleLabel}</strong>
                              {row.displayName && row.displayName !== row.username && <span>{row.displayName}</span>}
                              {row.isFounder && <span className="fc-tag">Founder</span>}
                              {isSuspended && <span className="fc-tag is-danger">Suspended</span>}
                            </div>
                            <small>
                              Joined {formatShortDate(row.createdAt)}
                              {isSuspended && row.suspendedReason ? ` · ${row.suspendedReason}` : ''}
                            </small>
                          </div>

                          {!row.isFounder && (
                            <div className="fc-row-actions">
                              <button
                                type="button"
                                className="fc-btn is-ghost"
                                onClick={() => {
                                  setNoticeTarget(noticeTarget?._id === row._id ? null : row);
                                  setNoticeTitle('Message from @hakoware');
                                  setNoticeBody('');
                                }}
                              >
                                <Send size={13} aria-hidden="true" /> Notice
                              </button>
                              {isSuspended && (
                                <button
                                  type="button"
                                  className="fc-btn"
                                  disabled={busy === `reinstate-${row._id}`}
                                  onClick={() => void handleReinstate(row)}
                                >
                                  Reinstate
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        {noticeTarget?._id === row._id && (
                          <form className="fc-drawer" onSubmit={handleSendDirectNotice}>
                            <input
                              type="text"
                              maxLength={80}
                              value={noticeTitle}
                              onChange={(event) => setNoticeTitle(event.target.value)}
                              aria-label="Notice title"
                            />
                            <input
                              type="text"
                              maxLength={400}
                              value={noticeBody}
                              onChange={(event) => setNoticeBody(event.target.value)}
                              placeholder={`Write a direct message to ${handleLabel}…`}
                              aria-label="Notice message"
                              required
                            />
                            <div className="fc-drawer-foot">
                              <button type="button" className="fc-btn is-ghost" onClick={() => setNoticeTarget(null)}>Cancel</button>
                              <Button variant="aura" size="sm" type="submit" loading={busy === `notice-${row._id}`}>Send notice</Button>
                            </div>
                          </form>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'treasury' && (
          <div className="fc-stage fc-stage-narrow" role="tabpanel">
            <div className="fc-page-intro">
              <h1>@{me.username || 'hakoware'} treasury</h1>
              <p>Self-only Aura refill and studio unlocks. Strictly bound to your official founder account.</p>
            </div>

            <div className="fc-balance-hero">
              <span>Current balance</span>
              <strong>
                <Zap size={24} aria-hidden="true" />
                {me.auraBalance.toLocaleString()}
                <small>Aura</small>
              </strong>
            </div>

            <form
              className="fc-refill-block"
              onSubmit={(event) => {
                event.preventDefault();
                void handleAuraRefill(auraAmount, auraMode);
              }}
            >
              <div className="fc-presets" role="group" aria-label="Quick Aura top-up">
                {QUICK_REFILLS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className="fc-btn"
                    disabled={busy === 'aura'}
                    onClick={() => void handleAuraRefill(preset, 'add')}
                  >
                    +{preset.toLocaleString()} Aura
                  </button>
                ))}
              </div>

              <div className="fc-custom-row">
                <div className="fc-segment" role="group" aria-label="Refill mode">
                  <button type="button" aria-pressed={auraMode === 'add'} onClick={() => setAuraMode('add')}>Add</button>
                  <button type="button" aria-pressed={auraMode === 'set'} onClick={() => setAuraMode('set')}>Set exact</button>
                </div>
                <label className="fc-sr-only" htmlFor="fc-aura-input">Custom Aura amount</label>
                <input
                  id="fc-aura-input"
                  type="number"
                  min={auraMode === 'add' ? 1 : 0}
                  max={auraMode === 'add' ? 1000000 : 10000000}
                  step="1"
                  value={auraAmount}
                  onChange={(event) => setAuraAmount(event.target.value)}
                  required
                />
                <Button variant="aura" size="md" type="submit" loading={busy === 'aura'}>
                  {auraMode === 'set' ? 'Set balance' : 'Refill'}
                </Button>
              </div>
            </form>

            <section className="fc-block" aria-label="Official account perks">
              <div className="fc-list">
                <div className="fc-list-item">
                  <div className="fc-row">
                    <div className="fc-row-copy">
                      <strong>Card style catalog</strong>
                      <small>{me.ownedEditionCount} of {me.totalEditionCount} editions unlocked on @{me.username || 'hakoware'}</small>
                    </div>
                    <button
                      type="button"
                      className={`fc-btn ${allStylesOwned ? 'is-done' : ''}`}
                      disabled={busy === 'styles' || allStylesOwned}
                      onClick={() => void handleUnlockAllStyles()}
                    >
                      {allStylesOwned ? <><Check size={14} aria-hidden="true" /> Unlocked</> : <><Palette size={14} aria-hidden="true" /> Unlock all</>}
                    </button>
                  </div>
                </div>

                {me.staleTestAccounts > 0 && (
                  <div className="fc-list-item">
                    <div className="fc-row">
                      <div className="fc-row-copy">
                        <strong>Legacy test accounts</strong>
                        <small>{me.staleTestAccounts} leftover test account(s) from the retired Test Lab</small>
                      </div>
                      <button
                        type="button"
                        className="fc-btn is-danger"
                        disabled={busy === 'cleanup'}
                        onClick={() => void handleCleanupTests()}
                      >
                        <Trash2 size={14} aria-hidden="true" /> Clean up
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
};
