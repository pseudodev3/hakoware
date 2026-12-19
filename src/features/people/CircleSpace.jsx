import { useEffect, useState } from 'react';
import { ContractsView } from '../friendship/components/ContractsView';
import { ViewTabs } from '../../shared/components/ViewTabs';
import { Connections } from './Connections';
import { peekConnections, people } from '../../services/peopleService';
import { useLanguage } from '../../i18n/LanguageContext';
import './People.css';

export const CircleSpace = ({ section = 'duos', connectionId, ...props }) => {
  const { t } = useLanguage();
  const cached = peekConnections();
  const [hasLegacyConnections, setHasLegacyConnections] = useState(
    () => Boolean(connectionId || section === 'connections' || cached?.connections?.length)
  );

  useEffect(() => {
    if (hasLegacyConnections) return undefined;
    let alive = true;
    void people.connections().then((res) => {
      if (alive && res?.connections?.length) setHasLegacyConnections(true);
    }).catch(() => {});
    return () => { alive = false; };
  }, [hasLegacyConnections]);

  const selected = hasLegacyConnections && section === 'connections' ? 'connections' : 'duos';
  if (selected === 'connections' && connectionId) {
    return <Connections key={connectionId} connectionId={connectionId} onNavigate={props.onNavigate} onAddFriend={props.onAddFriend} />;
  }
  if (!hasLegacyConnections) {
    return (
      <div className="circle-space">
        <ContractsView {...props} />
      </div>
    );
  }
  return (
    <div className="circle-space">
      <ViewTabs
        id="circle"
        label={t('Your circle')}
        className="circle-space-tabs"
        value={selected}
        items={[{ value: 'duos', label: t('Duos') }, { value: 'connections', label: t('Connections') }]}
        onChange={value => props.onNavigate('contracts', { section: value })}
      />
      <div role="tabpanel" id={`circle-panel-${selected}`} aria-labelledby={`circle-tab-${selected}`}>
        {selected === 'duos' ? <ContractsView {...props} /> : <Connections onNavigate={props.onNavigate} onAddFriend={props.onAddFriend} />}
      </div>
    </div>
  );
};
