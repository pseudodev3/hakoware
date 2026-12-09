import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { getCardCollection, getPlayHub } from '../../services/cardService';
import { CardArtwork } from '../cards/CardArtwork';
import './HomePlay.css';

export const HomePlay = ({ user, onNavigate }) => {
  const [collection, setCollection] = useState(null);
  const [hub, setHub] = useState(null);

  useEffect(() => {
    let alive = true;
    let running = false;
    const load = async () => {
      if (running || document.visibilityState === 'hidden') return;
      running = true;
      try {
        const [nextCollection, nextHub] = await Promise.allSettled([
          getCardCollection(),
          getPlayHub(),
        ]);
        if (!alive) return;
        if (nextCollection.status === 'fulfilled') setCollection(nextCollection.value);
        if (nextHub.status === 'fulfilled') setHub(nextHub.value);
      } finally {
        running = false;
      }
    };
    void load();
    const timer = window.setInterval(load, 60000);
    document.addEventListener('visibilitychange', load);
    return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', load); };
  }, [user._id, user.uid, user.id]);

  const charms = (collection?.cards || []).filter((card) => card.kind === 'STICKER');
  const ownedCharms = charms.filter((card) => card.owned > 0 || card.reserved > 0);
  const equippedId = hub?.equippedCharm || null;
  const orderedOwned = [...ownedCharms].sort((a, b) => Number(b.id === equippedId) - Number(a.id === equippedId));
  const shelf = (orderedOwned.length ? orderedOwned : charms).slice(0, 2);
  const balance = collection?.balance ?? user.auraBalance;
  const received = collection?.trades?.filter((trade) => trade.status === 'PENDING' && !trade.mine).length || 0;
  const openCollection = () => onNavigate('arena', { section: 'cards' });

  return (
    <section className="home-play crew-collection" aria-label="Collectible charms and exchanges">
      <div className="home-play-heading">
        <h2>Charms</h2>
        <button type="button" onClick={openCollection}>Collection </button>
      </div>
      <p className="home-play-copy">
        {collection ? `${ownedCharms.length} of ${charms.length} charms collected` : 'Collectible charms'}
        {Number.isFinite(Number(balance)) && balance != null ? ` · ${Number(balance)} Aura` : ''}
      </p>
      {received > 0 && (
        <button
          type="button"
          className="home-play-offers"
          onClick={() => onNavigate('arena', { section: 'cards', focusTradeId: collection.trades.find((trade) => trade.status === 'PENDING' && !trade.mine).id })}
        >
          {received} trade offer{received === 1 ? '' : 's'} waiting
        </button>
      )}
      <div className={`home-play-tiles ${shelf.length === 1 ? 'has-one' : ''}`}>
        {shelf.map((card) => (
          <button
            type="button"
            key={card.id}
            className="home-play-tool"
            aria-label={`${card.name}. Open your collectible charms`}
            onClick={openCollection}
          >
            <span className="home-play-tool-surface">
              <span className="home-play-tool-number">
                {String(card.number).padStart(2, '0')} {card.series}
              </span>
              <span className="home-play-tool-content">
                <CardArtwork cardId={card.id} size={92} />
                <span>
                  <strong>{card.name}</strong>
                  <small>
                    {card.id === equippedId
                      ? 'Active power-up charm'
                      : card.owned === 0 && card.reserved > 0
                        ? 'Reserved for trade'
                        : card.owned > 0
                          ? `${card.owned} in your collection`
                          : 'Daily coaster drop'}
                  </small>
                </span>
              </span>
            </span>
          </button>
        ))}
      </div>
      {!shelf.length && (
        <button type="button" className="home-play-empty" onClick={openCollection}>
          <Sparkles size={26} strokeWidth={1.5} aria-hidden="true" />
          <span>
            <strong>Collectible charms</strong>
            <small>Flip today’s coaster to collect passive power-ups &amp; trade spares.</small>
          </span>
        </button>
      )}
    </section>
  );
};
