import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Check, Plus, Sparkles } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { ActionSheet } from '../../shared/components/ActionSheet';
import { UserAvatar } from '../../shared/components/UserAvatar';
import {
  createCardOffer,
  equipCollectibleCharm,
  getCardCollection,
  getPlayHub,
  respondToCardOffer,
} from '../../services/cardService';
import { CardArtwork } from './CardArtwork';
import { CosmeticShop } from '../cosmetics/CosmeticShop';
import { ViewTabs } from '../../shared/components/ViewTabs';
import './CardCollection.css';
import { playGameSound } from '../../lib/gameSounds';

export const CardCollection = ({
  showToast,
  focusTradeId,
  refreshKey = 0,
}) => {
  const { user, refreshUser } = useAuth();
  const [data, setData] = useState(null);
  const [hub, setHub] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState(focusTradeId ? 'offers' : 'collection');
  const [filter, setFilter] = useState('all');
  const [sheet, setSheet] = useState(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [friend, setFriend] = useState('');
  const [give, setGive] = useState('');
  const [want, setWant] = useState('');
  const alive = useRef(true);
  const request = useRef(0);
  const busyRef = useRef(false);
  const offerKey = useRef(null);
  const focusDone = useRef(null);
  const userId = user._id || user.id || user.uid;

  const load = useCallback(async () => {
    const generation = ++request.current;
    try {
      const [collectionRes, hubRes] = await Promise.allSettled([
        getCardCollection(),
        getPlayHub(),
      ]);
      if (!alive.current || generation !== request.current) return;
      if (collectionRes.status === 'fulfilled') {
        setData(collectionRes.value);
        setError('');
      } else {
        setError(collectionRes.reason?.message || 'Could not load your cards');
      }
      if (hubRes.status === 'fulfilled') {
        setHub(hubRes.value);
      }
    } finally {
      if (alive.current && generation === request.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void load();
    const refresh = () => {
      if (document.visibilityState === 'visible' && !busyRef.current) void load();
    };
    const timer = setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      alive.current = false;
      request.current += 1;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load, refreshKey]);

  useEffect(() => {
    if (focusTradeId) setTab('offers');
  }, [focusTradeId]);

  useEffect(() => {
    if (
      tab !== 'offers' ||
      !data ||
      !focusTradeId ||
      focusDone.current === focusTradeId
    )
      return;
    const element = document.getElementById('card-offer-' + focusTradeId);
    if (element) {
      element.scrollIntoView({ block: 'center', behavior: 'instant' });
      element.focus({ preventScroll: true });
      focusDone.current = focusTradeId;
    }
  }, [tab, data, focusTradeId]);

  const run = async (operation, message) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setFormError('');
    request.current += 1;
    try {
      const result = await operation();
      if (!alive.current) return;
      if (result?.hub) setHub(result.hub);
      setSheet(null);
      const tradeMessage = {
        ACCEPTED: 'Charms exchanged.',
        CANCELLED: 'Offer cancelled. Your charm is back.',
        DECLINED: 'This offer was declined.',
        EXPIRED: 'This offer expired. Your reserved charm is back.',
        COUNTERED: 'A newer counter-offer replaced this one.',
      }[result?.status];
      showToast?.(tradeMessage || message, 'SUCCESS');
      await Promise.allSettled([load(), refreshUser()]);
      if (alive.current && result?.status === 'ACCEPTED') {
        playGameSound('trade', userId, result.tradeId);
      }
    } catch (err) {
      if (alive.current) {
        setFormError(err.message || 'Could not complete this action');
        if (!sheet) showToast?.(err.message || 'Could not answer this offer', 'ERROR');
        void load();
      }
    } finally {
      busyRef.current = false;
      if (alive.current) setBusy(false);
    }
  };

  const close = () => {
    if (!busyRef.current) {
      setSheet(null);
      setFormError('');
    }
  };

  const allCards = data?.cards || [];
  const perkById = Object.fromEntries((hub?.perks || []).map((item) => [item.id, item]));
  const collectibleCards = allCards
    .filter((card) => card.kind === 'STICKER' || Boolean(perkById[card.id]))
    .map((card) => ({
      ...card,
      perkInfo: perkById[card.id] || null,
      equipped: hub?.equippedCharm === card.id,
    }));
  const byId = Object.fromEntries(allCards.map((card) => [card.id, card]));
  const charmById = Object.fromEntries(collectibleCards.map((card) => [card.id, card]));
  const ownedCount = collectibleCards.filter((card) => card.owned > 0 || card.reserved > 0).length;
  const activePerk = hub?.equippedCharm ? perkById[hub.equippedCharm] : null;
  const pending = (data?.trades || []).filter((trade) => trade.status === 'PENDING');
  const selected = sheet?.cardId ? (charmById[sheet.cardId] || byId[sheet.cardId]) : null;

  const filteredCards = collectibleCards.filter((card) => {
    if (filter === 'owned') return card.owned > 0 || card.reserved > 0;
    if (filter === 'missing') return card.owned === 0 && card.reserved === 0;
    return true;
  });

  const openOffer = (cardId = '', counter = null) => {
    setGive(
      counter
        ? byId[counter.requestedCardId]?.owned
          ? counter.requestedCardId
          : ''
        : cardId,
    );
    setWant(counter ? counter.offeredCardId : '');
    setFriend(counter?.friendshipId || data?.partners?.[0]?.friendshipId || '');
    setSheet({ mode: 'offer', counter });
    setFormError('');
    offerKey.current = null;
  };

  const submitOffer = (event) => {
    event.preventDefault();
    const payload = {
      friendshipId: friend,
      offeredCardId: give,
      requestedCardId: want,
      ...(sheet.counter ? { counterOf: sheet.counter.id } : {}),
    };
    const signature = JSON.stringify(payload);
    if (offerKey.current?.signature !== signature) {
      offerKey.current = { signature, clientId: crypto.randomUUID() };
    }
    void run(
      () => createCardOffer({ ...payload, clientId: offerKey.current.clientId }),
      sheet.counter
        ? 'Counter-offer sent. Your charm is reserved.'
        : 'Offer sent. Your charm is reserved.',
    );
  };

  const toggleEquip = (card) => {
    if (!card || busyRef.current) return;
    const nextId = card.equipped ? null : card.id;
    void run(
      () => equipCollectibleCharm(nextId),
      nextId ? `${card.name} Charm equipped!` : `${card.name} Charm unequipped.`,
    );
  };

  if (loading && !data) {
    return (
      <p className="cards-loading" role="status">
        Opening your collectible charms…
      </p>
    );
  }
  if (!data) {
    return (
      <div className="cards-error" role="status">
        <p>{error}</p>
        <button onClick={() => void load()}>Retry</button>
      </div>
    );
  }

  return (
    <section className="card-collection" aria-label="Collectible charms and trades">
      <header className="collection-heading">
        <div>
          <h2>Collectible charms</h2>
          <p>
            {ownedCount} of {collectibleCards.length} collected · {data.balance} Aura
            {activePerk ? ` · Active: ${activePerk.name}` : ' · Equip 1 passive perk'}
          </p>
        </div>
        <button
          type="button"
          className="collection-new-offer"
          onClick={() => openOffer()}
          disabled={
            !collectibleCards.some((card) => card.owned > 0) || !data.partners?.length
          }
        >
          <Plus size={17} /> Offer
        </button>
      </header>
      <div
        className="collection-progress"
        style={{ '--collection-size': Math.max(collectibleCards.length, 1) }}
        role="progressbar"
        aria-label="Collectible charms collected"
        aria-valuemin={0}
        aria-valuemax={collectibleCards.length}
        aria-valuenow={ownedCount}
      >
        {collectibleCards.map((card) => (
          <span
            key={card.id}
            className={card.owned > 0 || card.reserved > 0 ? 'is-collected' : ''}
            aria-hidden="true"
          />
        ))}
      </div>
      <ViewTabs
        id="collection"
        label="Cards views"
        className="collection-tabs"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'collection', label: 'Charms' },
          { value: 'offers', label: 'Offers', count: pending.length },
          { value: 'styles', label: 'Style shop' },
        ]}
      />
      {error && (
        <div className="cards-error" role="status">
          <p>{error}</p>
          <button type="button" onClick={() => void load()}>Retry</button>
        </div>
      )}
      <div role="tabpanel" id={`collection-panel-${tab}`} aria-labelledby={`collection-tab-${tab}`}>
        {tab === 'styles' ? (
          <CosmeticShop onChanged={() => void load()} />
        ) : tab === 'collection' ? (
          <>
            <div className="collection-filters" aria-label="Filter charms">
              {[
                ['all', 'All'],
                ['owned', 'Owned'],
                ['missing', 'Missing'],
              ].map(([value, label]) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="collection-grid">
              {filteredCards.map((card) => {
                const isOwned = card.owned > 0 || card.reserved > 0;
                return (
                  <button
                    type="button"
                    key={card.id}
                    className={`collection-card is-mark ${isOwned ? 'is-discovered' : 'is-unowned'} ${card.equipped ? 'is-equipped' : ''}`}
                    onClick={() => {
                      setSheet({ mode: 'card', cardId: card.id });
                      setFormError('');
                    }}
                    aria-label={`${card.name}${card.equipped ? ', equipped' : ''}, ${card.owned} available${card.reserved ? ', ' + card.reserved + ' reserved' : ''}`}
                  >
                    <span className="collection-card-number">
                      <span>{String(card.number).padStart(2, '0')} {card.series}</span>
                      {card.equipped && (
                        <em className="collection-card-active">
                          <Check size={10} /> Active
                        </em>
                      )}
                    </span>
                    <CardArtwork cardId={card.id} />
                    <strong>{card.name}</strong>
                    <span className="collection-card-kind">
                      {card.perkInfo?.perk || card.description}
                    </span>
                    <span className="collection-card-owned">
                      {card.owned > 0 ? (
                        <>
                          <Check size={12} /> {card.owned} {card.owned === 1 ? 'copy' : 'copies'}
                        </>
                      ) : card.reserved > 0 ? (
                        'In trade offer'
                      ) : (
                        'Daily coaster drop'
                      )}
                      {card.reserved > 0 && card.owned > 0 && (
                        <small>{card.reserved} in offers</small>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
            {filter === 'owned' && ownedCount === 0 && (
              <div className="collection-empty">
                <Sparkles size={24} />
                <h3>Your first charm is waiting.</h3>
                <p>Flip today’s cafe coaster above for a free drop, or trade with a friend in your Circle.</p>
                <button type="button" onClick={() => setFilter('all')}>See all 8 charms</button>
              </div>
            )}
            {filter === 'missing' && filteredCards.length === 0 && (
              <div className="collection-empty">
                <Check size={24} />
                <h3>Full set complete!</h3>
                <p>You’ve collected all 8 passive charms. Trade your spare copies to help friends finish their set.</p>
              </div>
            )}
            <p className="collection-footnote">
              Earn collectible charms free from Daily Cafe Coaster flips, equip 1 active passive perk at a time, and trade spare copies with friends.
            </p>
          </>
        ) : (
          <div className="collection-offers">
            {!data.partners?.length && (
              <p className="collection-empty">
                Trades start with an accepted friend. Your charms are ready when your circle grows.
              </p>
            )}
            {!data.trades?.length ? (
              <div className="collection-empty">
                <ArrowLeftRight size={26} />
                <h3>No offers yet.</h3>
                <p>
                  Offer a spare charm for one you’re missing. Your friend can answer later.
                </p>
                <button
                  type="button"
                  onClick={() => openOffer()}
                  disabled={
                    !data.partners?.length || !collectibleCards.some((card) => card.owned > 0)
                  }
                >
                  Make an offer
                </button>
              </div>
            ) : (
              [...data.trades]
                .sort(
                  (a, b) =>
                    Number(b.status === 'PENDING') - Number(a.status === 'PENDING') ||
                    new Date(b.createdAt) - new Date(a.createdAt),
                )
                .map((trade) => (
                  <article
                    key={trade.id}
                    id={'card-offer-' + trade.id}
                    tabIndex={-1}
                    className={`collection-offer ${trade.status !== 'PENDING' && !trade.processing ? 'is-settled' : ''} ${trade.id === focusTradeId ? 'is-focused' : ''}`}
                  >
                    <div className="collection-offer-person">
                      <UserAvatar person={trade.partner} size="sm" decorative />
                      <div>
                        <strong>
                          {trade.mine ? 'Your offer to ' : 'From '}
                          {trade.partner.displayName}
                        </strong>
                        <small>
                          {trade.processing
                            ? 'Finishing this exchange…'
                            : trade.status === 'PENDING'
                              ? 'Open until ' +
                                new Date(trade.expiresAt).toLocaleDateString(undefined, {
                                  month: 'short',
                                  day: 'numeric',
                                })
                              : trade.status.toLowerCase()}
                        </small>
                      </div>
                    </div>
                    <div className="collection-offer-swap">
                      <span>
                        <CardArtwork cardId={trade.offeredCardId} size={64} />
                        <strong>{byId[trade.offeredCardId]?.name}</strong>
                        <small>{trade.mine ? 'You give' : 'You get'}</small>
                      </span>
                      <ArrowLeftRight size={18} />
                      <span>
                        <CardArtwork cardId={trade.requestedCardId} size={64} />
                        <strong>{byId[trade.requestedCardId]?.name}</strong>
                        <small>{trade.mine ? 'You get' : 'You give'}</small>
                      </span>
                    </div>
                    {trade.status === 'PENDING' && (
                      <>
                        <p className="collection-offer-note">
                          {trade.processing
                            ? 'Your charms are reserved while this exchange finishes. This page refreshes automatically.'
                            : trade.mine
                              ? 'Your offered copy is reserved until this closes.'
                              : !byId[trade.requestedCardId]?.owned
                                ? 'You don’t have an available copy to give. Counter or decline.'
                                : 'Accepting swaps these two copies. No Aura changes hands.'}
                        </p>
                        <div className="collection-offer-actions">
                          {trade.mine ? (
                            <button
                              type="button"
                              disabled={busy || trade.processing}
                              onClick={() =>
                                void run(
                                  () => respondToCardOffer(trade.id, 'CANCEL'),
                                  'Offer cancelled. Your charm is back.',
                                )
                              }
                            >
                              Cancel offer
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="primary"
                                disabled={
                                  busy || trade.processing || !byId[trade.requestedCardId]?.owned
                                }
                                onClick={() =>
                                  void run(
                                    () => respondToCardOffer(trade.id, 'ACCEPT'),
                                    'Charms exchanged.',
                                  )
                                }
                              >
                                Accept
                              </button>
                              <button
                                type="button"
                                disabled={
                                  busy ||
                                  trade.processing ||
                                  !collectibleCards.some((card) => card.owned > 0)
                                }
                                onClick={() => openOffer('', trade)}
                              >
                                Counter
                              </button>
                              <button
                                type="button"
                                disabled={busy || trade.processing}
                                onClick={() =>
                                  void run(
                                    () => respondToCardOffer(trade.id, 'DECLINE'),
                                    'Offer declined.',
                                  )
                                }
                              >
                                Decline
                              </button>
                            </>
                          )}
                        </div>
                      </>
                    )}
                  </article>
                ))
            )}
          </div>
        )}
        {focusTradeId &&
          tab === 'offers' &&
          !data.trades?.some((trade) => trade.id === focusTradeId) && (
            <p className="cards-error" role="status">
              This offer is no longer in your recent history.
            </p>
          )}
      </div>

      {sheet && (
        <ActionSheet
          title={
            sheet.mode === 'offer'
              ? sheet.counter
                ? 'Counter-offer'
                : 'Make an offer'
              : selected?.name || 'Charm'
          }
          onClose={close}
          footer={
            sheet.mode === 'offer' ? (
              <button
                type="submit"
                form="card-offer-form"
                className="card-primary-action"
                disabled={
                  busy ||
                  !byId[give]?.owned ||
                  !want ||
                  give === want ||
                  !friend
                }
              >
                {busy ? 'Sending…' : 'Reserve charm & send offer'}
              </button>
            ) : selected?.owned > 0 ? (
              <button
                type="button"
                className="card-primary-action"
                disabled={busy}
                onClick={() => toggleEquip(selected)}
              >
                {busy
                  ? 'Updating…'
                  : selected.equipped
                    ? `Unequip ${selected.name} Charm`
                    : `Equip ${selected.name} Charm`}
              </button>
            ) : null
          }
        >
          {sheet.mode === 'offer' ? (
            <form id="card-offer-form" onSubmit={submitOffer} className="card-form">
              <label>
                Friend
                <select
                  aria-label="Friend"
                  value={friend}
                  onChange={(event) => setFriend(event.target.value)}
                  disabled={busy || Boolean(sheet.counter)}
                >
                  <option value="">Choose a friend</option>
                  {(data.partners || []).map((person) => (
                    <option key={person.friendshipId} value={person.friendshipId}>
                      {person.displayName}
                    </option>
                  ))}
                </select>
              </label>
              <div className="card-trade-preview" aria-label="Exchange preview">
                <div>
                  {give ? <CardArtwork cardId={give} size={80} /> : <span className="card-trade-empty-art">?</span>}
                  <small>You give</small>
                  <strong>{byId[give]?.name || 'Choose a charm'}</strong>
                </div>
                <ArrowLeftRight size={20} />
                <div>
                  {want ? <CardArtwork cardId={want} size={80} /> : <span className="card-trade-empty-art">?</span>}
                  <small>You get</small>
                  <strong>{byId[want]?.name || 'Choose a charm'}</strong>
                </div>
              </div>
              <label>
                You give
                <select
                  aria-label="You give"
                  value={give}
                  onChange={(event) => setGive(event.target.value)}
                  disabled={busy}
                >
                  <option value="">Choose an available charm</option>
                  {collectibleCards
                    .filter((card) => card.owned > 0)
                    .map((card) => (
                      <option key={card.id} value={card.id}>
                        {card.name} · {card.owned} ready
                      </option>
                    ))}
                </select>
              </label>
              <label>
                You want
                <select
                  aria-label="You want"
                  value={want}
                  onChange={(event) => setWant(event.target.value)}
                  disabled={busy}
                >
                  <option value="">Choose a charm</option>
                  {collectibleCards
                    .filter((card) => card.id !== give)
                    .map((card) => (
                      <option key={card.id} value={card.id}>
                        {card.name}
                      </option>
                    ))}
                </select>
              </label>
              <p>
                Your copy stays reserved for up to seven days. Declined, cancelled and expired offers return it automatically.
                {sheet.counter && ' Sending this replaces the original offer.'}
              </p>
            </form>
          ) : selected ? (
            <div className="card-detail">
              <CardArtwork cardId={selected.id} size={132} />
              {selected.perkInfo && (
                <div className="card-charm-perk-box">
                  <span>
                    <Sparkles size={13} aria-hidden="true" /> {selected.perkInfo.title}
                  </span>
                  <strong>{selected.perkInfo.perk}</strong>
                </div>
              )}
              <p>{selected.description}</p>
              <small>
                {selected.owned} available · {selected.reserved} reserved
                {selected.equipped ? ' · Currently equipped' : ''}
              </small>
              {selected.owned === 0 && (
                <p>
                  Earn this charm free from Daily Cafe Coaster flips, or ask an accepted friend to trade a spare copy.
                </p>
              )}
              <div className="card-detail-actions">
                <button
                  type="button"
                  disabled={!selected.owned || busy || !data.partners?.length}
                  onClick={() => openOffer(selected.id)}
                >
                  Offer this charm <ArrowLeftRight size={15} />
                </button>
              </div>
            </div>
          ) : null}
          {formError && (
            <p className="card-form-error" role="status">
              {formError}
            </p>
          )}
        </ActionSheet>
      )}
    </section>
  );
};
