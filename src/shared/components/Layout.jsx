import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Compass, Globe, Home, LogOut, Moon, PanelLeft, Plus, Settings, Sun, UserRound, UserRoundPlus, X, Zap } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../i18n/LanguageContext';
import { LanguageToggle } from '../../i18n/LanguageToggle';
import { applyTheme, getInitialTheme } from '../../lib/theme';
import { trackChatViewport } from '../../lib/chatViewport';
import { syncUnreadDocumentBadge } from '../../lib/messageNotifications';
import { NotificationsPanel } from '../../features/notifications/components/NotificationsPanel';
import { UserAvatar } from './UserAvatar';
import { ActionSheet } from './ActionSheet';
import './Layout.css';

const NAV_ITEMS = [
  { id: 'home', label: 'Table', description: 'Your 8 people', icon: Home },
  { id: 'arena', label: 'Meet', description: 'Strangers, cards & charms', icon: Compass },
  { id: 'you', label: 'You', description: 'Profile, look & Aura', icon: UserRound },
  { id: 'settings', label: 'Settings', description: 'Appearance, alerts & safety', icon: Settings }
];

export const Layout = ({ children, activeTab, onTabChange, onAddFriend, pendingInvitations = [], onRefresh, showToast, friendSpace = false, activeChat = null }) => {
  const { user, logout, bootstrapData } = useAuth();
  const { lang, toggleLang, t } = useLanguage();
  const [showNotifications, setShowNotifications] = useState(false);
  const [showAccountActions, setShowAccountActions] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(bootstrapData?.notifications?.unreadCount || 0);
  const [unreadMessageCount, setUnreadMessageCount] = useState(0);
  const [worldUnreadCount, setWorldUnreadCount] = useState(0);
  const [theme, setTheme] = useState(getInitialTheme);
  const shellRef = useRef(null);
  const circleContext = ['home', 'contracts', 'arena'].includes(activeTab);
  const closeNotifications = useCallback(() => setShowNotifications(false), []);
  const closeAccountActions = () => setShowAccountActions(false);
  const accountAction = action => { setShowAccountActions(false); action(); };
  const rawLabel = activeTab === 'contracts' ? 'Table' : (NAV_ITEMS.find((item) => item.id === activeTab)?.label || 'Table');
  const currentLabel = t(rawLabel);
  const totalBadge = unreadCount + worldUnreadCount + pendingInvitations.length;
  const tableUnreadCount = unreadMessageCount + pendingInvitations.length;

  useEffect(() => {
    syncUnreadDocumentBadge(unreadCount + pendingInvitations.length);
    return () => syncUnreadDocumentBadge(0);
  }, [unreadCount, pendingInvitations.length]);

  useEffect(() => { applyTheme(theme); }, [theme]);
  useEffect(() => {
    const syncTheme = (event) => {
      const next = event?.detail;
      if (next === 'dark' || next === 'light') {
        setTheme((current) => (current === next ? current : next));
      }
    };
    window.addEventListener('hakoware-theme-change', syncTheme);
    return () => window.removeEventListener('hakoware-theme-change', syncTheme);
  }, []);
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
  const themeLabel = theme === 'dark' ? t('Use light mode') : t('Use dark mode');

  return (
    <div ref={shellRef} className={`app-layout ${circleContext ? 'circle-context' : ''} ${friendSpace ? 'friend-space-layout' : ''} ${sidebarOpen ? 'is-sidebar-open' : ''}`}>
      {sidebarOpen && <button type="button" className="sidebar-backdrop" aria-label={t('Close navigation menu')} onClick={() => setSidebarOpen(false)} />}
      <aside className={`sidebar ${sidebarOpen ? 'is-open' : ''}`} aria-hidden={!sidebarOpen}>
        <div className="sidebar-top-row">
          <span className="sidebar-heading">{t('Menu')}</span>
          <button type="button" className="sidebar-close-btn" onClick={() => setSidebarOpen(false)} aria-label={t('Hide sidebar')}>
            <X size={18} />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label={t('Main navigation')}>
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              data-nav={item.id}
              className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
              onClick={() => { setSidebarOpen(false); onTabChange(item.id); }}
              aria-current={activeTab === item.id ? 'page' : undefined}
            >
              <span className="nav-icon-badge" aria-hidden="true">
                <item.icon className="nav-icon" size={18} strokeWidth={1.75} />
              </span>
              <span>{t(item.label)}<small>{t(item.description)}</small></span>

              {item.id === 'home' && tableUnreadCount > 0 && <b className="nav-count">{tableUnreadCount > 99 ? '99+' : tableUnreadCount}</b>}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button className="new-contract-btn" onClick={() => { setSidebarOpen(false); onAddFriend(); }}>
            <Plus size={18} strokeWidth={2} />
            <span>{t('New Duo')}</span>
          </button>

          <button className="sidebar-user" onClick={() => { setSidebarOpen(false); onTabChange('you'); }} aria-label={t('Your profile')}>
            <UserAvatar person={user} size="sm" className="sidebar-avatar" decorative />
            <span className="sidebar-user-copy">
              <strong>{user?.displayName}</strong>
              <small>{user?.username ? `@${user.username}` : t('Your profile')}</small>
            </span>
          </button>

          <div className="sidebar-utility-row">
            <button className="utility-btn" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}>
              <ThemeIcon size={17} strokeWidth={1.8} />
              <span>{theme === 'dark' ? t('Light mode') : t('Dark mode')}</span>
            </button>
            <button className="utility-btn" onClick={toggleLang} aria-label={t('Switch language')}>
              <Globe size={17} strokeWidth={1.8} />
              <span>{lang === 'zh' ? 'English' : '简体中文'}</span>
            </button>
            <button className="logout-btn" onClick={logout} aria-label={t('Sign out')}>
              <LogOut size={17} strokeWidth={1.8} />
              <span>{t('Sign out')}</span>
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
              aria-label={sidebarOpen ? t('Hide navigation sidebar') : t('Show navigation sidebar')}
              aria-expanded={sidebarOpen}
            >
              <PanelLeft size={19} strokeWidth={1.9} />
            </button>
            <span className="desktop-page-label">{currentLabel}</span>
          </div>
          <span className="mobile-page-title">{currentLabel}</span>
          <div className="header-actions">
            <button type="button" className="header-aura" onClick={() => onTabChange('you')} aria-label={`${user?.auraBalance || 0} ${t('Aura')}`}>
              <Zap size={15} strokeWidth={2} /><span>{user?.auraBalance || 0}</span><small>{t('Aura')}</small>
            </button>
            <LanguageToggle className="is-header" />
            <button type="button" className="notification-btn desktop-theme-btn" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}>
              <ThemeIcon size={18} strokeWidth={1.8} />
            </button>
            <button className="notification-btn" onClick={() => setShowNotifications(true)} aria-label={t('Open notifications')}>
              <Bell size={19} strokeWidth={1.8} />
              {totalBadge > 0 && <span className="notification-badge">{totalBadge > 99 ? '99+' : totalBadge}</span>}
            </button>
            <button type="button" className="header-account-btn" onClick={() => setShowAccountActions(true)} aria-label={t('Open account actions')} aria-haspopup="dialog" aria-expanded={showAccountActions}>
              <UserAvatar person={user} size="sm" decorative />
            </button>
          </div>
        </header>}

        <div className="scroll-content" id="main-app-content">{children}</div>
      </main>

      <div className="mobile-dock">
        <nav className="mobile-nav" aria-label={t('Main navigation')}>
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            data-nav={item.id}
            className={`mobile-nav-item ${activeTab === item.id ? 'active' : ''}`}
            onClick={() => onTabChange(item.id)}
            aria-current={activeTab === item.id ? 'page' : undefined}
          >
            <span className="mobile-nav-icon-wrap" aria-hidden="true">
              <item.icon className="nav-icon" size={20} strokeWidth={1.8} />
              {item.id === 'home' && tableUnreadCount > 0 && <i className="mobile-nav-dot" />}
            </span>
            <span>{t(item.label)}</span>
          </button>
        ))}
        </nav>
      </div>

      {showAccountActions && <ActionSheet title={t('Your space')} onClose={closeAccountActions} footer={
        <button type="button" className="header-account-balance" onClick={() => accountAction(() => onTabChange('you'))} aria-label={`${user?.auraBalance || 0} ${t('Aura')}`}>
          <Zap size={18} strokeWidth={1.8} /><span>{t('Aura balance')}</span><strong>{Number(user?.auraBalance || 0).toLocaleString()}</strong>
        </button>
      }>
        <div className="header-account-summary">
          <UserAvatar person={user} size="md" decorative />
          <div><strong>{user?.displayName}</strong><span>{user?.username ? `@${user.username}` : t('Your account')}</span></div>
        </div>
        <div className="header-account-actions">
          <button type="button" onClick={() => accountAction(() => onTabChange('you'))}>
            <UserRound size={20} strokeWidth={1.8} /><span><strong>{t('Your profile')}</strong><small>{t('Profile, look & Aura')}</small></span>
          </button>
          <button type="button" onClick={() => accountAction(() => onTabChange('settings'))}>
            <Settings size={20} strokeWidth={1.8} /><span><strong>{t('Settings')}</strong><small>{t('Appearance, alerts & safety')}</small></span>
          </button>
          <button type="button" onClick={() => accountAction(onAddFriend)}>
            <UserRoundPlus size={20} strokeWidth={1.8} /><span><strong>{t('Add a friend')}</strong><small>{t('Start a Duo together')}</small></span>
          </button>
          <button type="button" onClick={toggleLang} aria-label={t('Switch language')}>
            <Globe size={20} strokeWidth={1.8} /><span><strong>{t('Language')}</strong><small>{lang === 'zh' ? '当前：简体中文（点此切换 English）' : 'Current: English (tap for 简体中文)'}</small></span>
          </button>
          <button type="button" onClick={toggleTheme} aria-label={themeLabel}>
            <ThemeIcon size={20} strokeWidth={1.8} /><span><strong>{theme === 'dark' ? t('Light mode') : t('Dark mode')}</strong><small>{t('Switch appearance')}</small></span>
          </button>
        </div>
      </ActionSheet>}

      <NotificationsPanel
        isOpen={showNotifications}
        onClose={closeNotifications}
        onUnreadCountChange={setUnreadCount}
        onMessageUnreadCountChange={setUnreadMessageCount}
        onWorldUnreadCountChange={setWorldUnreadCount}
        worldUnreadCount={worldUnreadCount}
        activeChat={activeChat}
        viewerId={user?.uid || user?.id || user?._id}
        pendingInvitations={pendingInvitations}
        onRefresh={onRefresh}
        onNavigate={onTabChange}
        showToast={showToast}
      />
    </div>
  );
};
