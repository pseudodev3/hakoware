import React, { useEffect, useState } from 'react';
import { useAuth } from '../../../contexts/AuthContext';
import { CardCollection } from '../../cards/CardCollection';
import { DailyCoasterHub } from '../../cards/DailyCoasterHub';
import { StrangerTable } from '../../meet/StrangerTable';
import { PageHeading } from '../../../shared/components/PageHeading';
import { ViewTabs } from '../../../shared/components/ViewTabs';
import { DuelSpace } from '../../duels/DuelSpace';
import { useLanguage } from '../../../i18n/LanguageContext';
import './Arena.css';

const VALID_TABS = ['stranger', 'duels', 'cards'];

export const Arena = ({ showToast, onNavigate, onRefresh, focusTradeId, focusDuelId, initialView = 'stranger' }) => {
  const { user } = useAuth();
  const { t } = useLanguage();
  const normalizedInitial = VALID_TABS.includes(initialView) ? initialView : 'stranger';
  const [tab, setTab] = useState(focusDuelId ? 'duels' : focusTradeId ? 'cards' : normalizedInitial);
  const [collectionRefresh, setCollectionRefresh] = useState(0);
  const userId = String(user.uid || user.id || user._id);

  useEffect(() => {
    if (focusDuelId) setTab('duels');
    else if (focusTradeId) setTab('cards');
    else if (VALID_TABS.includes(initialView)) setTab(initialView);
  }, [focusDuelId, focusTradeId, initialView]);

  return (
    <div className="arena-view">
      {!(tab === 'duels' && focusDuelId) && <PageHeading title={t('Meet')} />}

      {!(tab === 'duels' && focusDuelId) && (
        <ViewTabs
          id="meet"
          label={t('Meet')}
          className="arena-tabs"
          value={tab}
          onChange={(value) => {
            setTab(value);
            onNavigate?.('arena', { section: value });
          }}
          items={[
            { value: 'stranger', label: t('Talk to someone') },
            { value: 'duels', label: t('Card table') },
            { value: 'cards', label: t('Charms') }
          ]}
        />
      )}

      <div
        role={tab === 'duels' && focusDuelId ? 'region' : 'tabpanel'}
        id={`meet-panel-${tab}`}
        aria-label={tab === 'duels' && focusDuelId ? 'Card duel' : undefined}
        aria-labelledby={tab === 'duels' && focusDuelId ? undefined : `meet-tab-${tab}`}
      >
        {tab === 'stranger' ? (
          <StrangerTable
            onRefresh={onRefresh}
            onOpenDuo={(friendshipId) => onNavigate?.('friend', { contractKey: friendshipId })}
          />
        ) : tab === 'duels' ? (
          <DuelSpace key={`${userId}:${focusDuelId || 'lobby'}`} focusDuelId={focusDuelId} onNavigate={onNavigate} />
        ) : (
          <>
            <DailyCoasterHub showCharms={false} onReward={() => setCollectionRefresh((k) => k + 1)} showToast={showToast} />
            <CardCollection showToast={showToast} focusTradeId={focusTradeId} refreshKey={collectionRefresh} />
          </>
        )}
      </div>
    </div>
  );
};
