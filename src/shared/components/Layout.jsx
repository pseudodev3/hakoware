import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Home, Layers, LogOut, Moon, PanelLeft, Plus, Sun, Users, UserRound, UserRoundPlus, X, Zap } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { applyTheme, getInitialTheme } from '../../lib/theme';
import { trackChatViewport } from '../../lib/chatViewport';
import { NotificationsPanel } from '../../features/notifications/components/NotificationsPanel';
import { UserAvatar } from './UserAvatar';
import { ActionSheet } from './ActionSheet';
import './Layout.css';

const NAV_ITEMS = [
  { id: 'home', label: 'Home', description: 'Your people, closer', icon: Home },
  { id: 'contracts', label: 'Circle', description: 'Your table & Duos', icon: Users },
  { id: 'arena', label: 'Arena', description: 'Duels & cards', icon: Layers },
  { id: 'you', label: 'You', description: 'Your corner of it all', icon: UserRound }
];

export const Layout = ({ children, activeTab, onTabChange, onAddFriend, pendingInvitations = [], onRefresh, showToast, friendSpace = false }) => {
  const { user, logout, bootstrapData } = useAuth();
  const [showNotifications, setShowNotifications] = useState(false);
  const [showAccountActions, setShowAccountActions] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(bootstrapData?.notifications?.unreadCount || 0);
  const [worldUnreadCount, setWorldUnreadCount] = useState(0);
  const [theme, setTheme] = useState(getInitialTheme);
  const shellRef = useRef(null);
  const circleContext = ['home', 'contracts', 'arena'].includes(activeTab);
  const closeNotifications = useCallback(() => setShowNotifications(false), []);
  const closeAccountActions = () => setShowAccountActions(false);
  const accountAction = action => { setShowAccountActions(false); action(); };
  const currentLabel = NAV_ITEMS.find((item) => item.id === activeTab)?.label || 'Hakoware';
  const totalBadge = unreadCount + worldUnreadCount + pendingInvitations.length;

  useEffect(() => { applyTheme(theme); }, [theme]);
  useEffect(() => { setShowAccountActions(false); setSidebarOpen(false); }, [activeTab, friendSpace, user?.uid, user?.id, user?._id]);
  useEffect(() => {
    if (!sidebarOpen) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') setSidebarOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sidebarOpen]);
  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 768px)');
    const closeOnDesktop = () => { if (!mobile.matches) setShowAccountActions(false); };
    mobile.addEventListener('change', closeOnDesktop);
    return () => mobile.removeEventListener('change', closeOnDesktop);
  }, []);
  useEffect(() => {
    if (friendSpace) return trackChatViewport(shellRef.current);
    return undefined;
  }, [friendSpace]);
  useEffect(() => { if (shellRef.current) shellRef.current.inert = showNotifications; }, [showNotifications]);
  useEffect(() => {
    if (bootstrapData?.notifications) {
      setUnreadCount(bootstrapData.notifications.unreadCount || 0);
    }
  }, [bootstrapData?.notifications?.unreadCount]);

  const toggleTheme = () => setTheme((current) => current === 'dark' ? 'light' : 'dark');
  const ThemeIcon = theme === 'dark' ? Sun : Moon;
  const themeLabel = theme === 'dark' ? 'Use light mode' : 'Use dark mode';

  return (
    <div ref={shellRef} className={`app-layout ${circleContext ? 'circle-context' : ''} ${friendSpace ? 'friend-space-layout' : ''} ${sidebarOpen ? 'is-sidebar-open' : ''}`}>
      {sidebarOpen && <button type="button" className="sidebar-backdrop" aria-label="Close navigation menu" onClick={() => setSidebarOpen(false)} />}
      <aside className={`sidebar ${sidebarOpen ? 'is-open' : ''}`} aria-hidden={!sidebarOpen}>
        <div className="sidebar-top-row">
          <button type="button" className="sidebar-brand" onClick={() => { setSidebarOpen(false); onTabChange('home'); }} aria-label="Hakoware home">
            <img className="brand-mark" src="/hakoware-mark-v2.png" alt="" />
            <span>Hakoware<small>Keep the loop alive.</small></span>
          </button>
          <button type="button" className="sidebar-close-btn" onClick={() => setSidebarOpen(false)} aria-label="Hide sidebar">
            <X size={18} />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              data-nav={item.id}
              className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
              onClick={() => { setSidebarOpen(false); onTabChange(item.id); }}
              aria-current={activeTab === item.id ? 'page' : undefined}
            >
              <span className="nav-icon-badge" aria-hidden="true">
                <item.icon size={18} strokeWidth={2} />
              </span>
              <span>{item.label}<small>{item.description}</small></span>

              {item.id === 'contracts' && pendingInvitations.length > 0 && <b className="nav-count">{pendingInvitations.length}</b>}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button className="new-contract-btn" onClick={() => { setSidebarOpen(false); onAddFriend(); }}>
            <Plus size={18} strokeWidth={2} />
            <span>New Duo</span>
          </button>

          <button className="sidebar-user" onClick={() => { setSidebarOpen(false); onTabChange('you'); }} aria-label="Open your profile">
            <UserAvatar person={user} size="sm" className="sidebar-avatar" decorative />
            <span className="sidebar-user-copy">
              <strong>{user?.displayName}</strong>
              <small>{user?.username ? `@${user.username}` : 'Your profile'}</small>
            </span>
          </button>

          <div className="sidebar-utility-row">
            <button className="utility-btn" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}>
              <ThemeIcon size={17} strokeWidth={1.8} />
              <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
            </button>
            <button className="logout-btn" onClick={logout} aria-label="Sign out">
              <LogOut size={17} strokeWidth={1.8} />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </aside>

      <main className="content-container">
        {!friendSpace && <header className="content-header">
          <div className="desktop-header-left">
            <button
              type="button"
              className="sidebar-toggle-btn"
              onClick={() => setSidebarOpen((value) => !value)}
              aria-label={sidebarOpen ? 'Hide navigation sidebar' : 'Show navigation sidebar'}
              aria-expanded={sidebarOpen}
            >
              <PanelLeft size={19} strokeWidth={1.9} />
            </button>
            <button type="button" className="desktop-brand-chip" onClick={() => onTabChange('home')}>
              <img src="/hakoware-mark-v2.png" alt="" />
              <strong>Hakoware</strong>
            </button>
            <span className="desktop-page-label">{currentLabel}</span>
          </div>
          <div className="mobile-brand">
            <img src="/hakoware-mark-v2.png" alt="" />
            <div><strong>Hakoware</strong><span>{currentLabel}</span></div>
          </div>
          <div className="header-actions">
            <button type="button" className="header-aura" onClick={() => onTabChange('you')} aria-label={`Your balance: ${user?.auraBalance || 0} Aura. Open your profile.`}>
              <Zap size={15} strokeWidth={2} /><span>{user?.auraBalance || 0}</span><small>Aura</small>
            </button>
            <button type="button" className="notification-btn desktop-theme-btn" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}>
              <ThemeIcon size={18} strokeWidth={1.8} />
            </button>
            <button className="notification-btn" onClick={() => setShowNotifications(true)} aria-label="Open notifications">
              <Bell size={19} strokeWidth={1.8} />
              {totalBadge > 0 && <span className="notification-badge">{totalBadge > 99 ? '99+' : totalBadge}</span>}
            </button>
            <button type="button" className="header-account-btn" onClick={() => setShowAccountActions(true)} aria-label="Open account actions" aria-haspopup="dialog" aria-expanded={showAccountActions}>
              <UserAvatar person={user} size="sm" decorative />
            </button>
          </div>
        </header>}

        <div className="scroll-content" id="main-app-content">{children}</div>
      </main>

      <div className="mobile-dock">
        <nav className="mobile-nav" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            data-nav={item.id}
            className={`mobile-nav-item ${activeTab === item.id ? 'active' : ''}`}
            onClick={() => onTabChange(item.id)}
            aria-current={activeTab === item.id ? 'page' : undefined}
          >
            <item.icon className="nav-icon" size={20} strokeWidth={1.8} />
            <span>{item.label}</span>
          </button>
        ))}
        </nav>
      </div>

      {showAccountActions && <ActionSheet title="Your space" onClose={closeAccountActions} footer={
        <button type="button" className="header-account-balance" onClick={() => accountAction(() => onTabChange('you'))} aria-label={`Your balance: ${user?.auraBalance || 0} Aura. Open your profile.`}>
          <Zap size={18} strokeWidth={1.8} /><span>Aura balance</span><strong>{Number(user?.auraBalance || 0).toLocaleString()}</strong>
        </button>
      }>
        <div className="header-account-summary">
          <UserAvatar person={user} size="md" decorative />
          <div><strong>{user?.displayName}</strong><span>{user?.username ? `@${user.username}` : 'Your account'}</span></div>
        </div>
        <div className="header-account-actions">
          <button type="button" onClick={() => accountAction(() => onTabChange('you'))}>
            <UserRound size={20} strokeWidth={1.8} /><span><strong>Your profile</strong><small>Bank, identity and settings</small></span>
          </button>
          <button type="button" onClick={() => accountAction(onAddFriend)}>
            <UserRoundPlus size={20} strokeWidth={1.8} /><span><strong>Add a friend</strong><small>Start a Duo together</small></span>
          </button>
          <button type="button" onClick={toggleTheme} aria-label={themeLabel}>
            <ThemeIcon size={20} strokeWidth={1.8} /><span><strong>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</strong><small>Switch appearance</small></span>
          </button>
        </div>
      </ActionSheet>}

      <NotificationsPanel
        isOpen={showNotifications}
        onClose={closeNotifications}
        onUnreadCountChange={setUnreadCount}
        onWorldUnreadCountChange={setWorldUnreadCount}
        worldUnreadCount={worldUnreadCount}
        viewerId={user?.uid || user?.id || user?._id}
        pendingInvitations={pendingInvitations}
        onRefresh={onRefresh}
        onNavigate={onTabChange}
        showToast={showToast}
      />
    </div>
  );
};
