import { Component, Suspense } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';

class ViewErrorBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return <div className="deferred-view-state" role="alert"><p>{this.props.errorText}</p><button type="button" onClick={() => window.location.reload()}>{this.props.reloadText}</button></div>;
    return this.props.children;
  }
}

export const DeferredView = ({ children }) => {
  const { t } = useLanguage();
  return <ViewErrorBoundary errorText={t('This page could not load.')} reloadText={t('Reload the page')}><Suspense fallback={<div className="deferred-view-state" role="status">{t('Opening your space…')}</div>}>{children}</Suspense></ViewErrorBoundary>;
};
