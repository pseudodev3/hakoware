import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, Bookmark, Check, Layers, Palette, Sparkles, Zap } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { COSMETIC_PACKS, collectionFor } from '../../lib/cosmetics';
import { getStyleShop, saveStyleCollection, unlockStyleWithAura } from '../../services/cosmeticService';
import { saveProfilePresentation } from '../../services/presentationService';
import { trackShopEvent } from '../../services/growthService';
import { PlayingCardBack } from '../cards/PlayingCardBack';
import { CardArtwork } from '../cards/CardArtwork';
import { UserAvatar } from '../../shared/components/UserAvatar';
import { Button } from '../../shared/components/Button';
import { ViewTabs } from '../../shared/components/ViewTabs';
import { useLanguage } from '../../i18n/LanguageContext';
import '../../shared/components/ProfileDecoration.css';
import './CosmeticShop.css';

const CARDS = [['ORBIT', 'Orbit'], ['EMBER', 'Ember'], ['OATH', 'Oath'], ['WATCHER', 'Watcher']];
const BUNDLE_CARDS = ['ORBIT', 'EMBER', 'OATH', 'WATCHER', 'SIGNAL_FLARE', 'PURIFY', 'ECHO'];
const PackArt = ({ pack }) => {
  const editions = collectionFor(pack);
  const fan = pack.bundle ? editions.slice(0, 5) : editions;
  return <div className={`shop-pack-art ${pack.bundle ? 'is-bundle' : ''}`} data-shop-edition={pack.id} aria-hidden="true">
    {fan.map((edition, index) => <CardArtwork key={edition.id} cardId={pack.bundle ? BUNDLE_CARDS[index % BUNDLE_CARDS.length] : 'ORBIT'} finishId={edition.finishId} size={pack.bundle ? 64 : 114} />)}
    {!pack.bundle && <><span className="shop-art-rule" /><small>{pack.number} HAKOWARE EDITIONS</small></>}
  </div>;
};

export const CosmeticShop = ({ onChanged, onBusyChange, returnOrderId, onClearReturn }) => {
  const { user, refreshUser } = useAuth();
  const { isZh, t } = useLanguage();
  const userId = String(user?.uid || user?.id || user?._id || '');
  const uid = useId().replaceAll(':', '');
  const [shop, setShop] = useState(null), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [filter, setFilter] = useState('all'), [selectedId, setSelectedId] = useState(null), [editionId, setEditionId] = useState('nocturne');
  const [previewCard, setPreviewCard] = useState('ORBIT'), [busy, setBusy] = useState(null), [notice, setNotice] = useState('');
  const [commerceBusy, setCommerceBusy] = useState(false);
  const commerceRef = useRef(false);
  const commercePending = useCallback(value => { commerceRef.current = value; setCommerceBusy(value); }, []);
  const root = useRef(null), detailHeading = useRef(null), previous = useRef(null);
  const alive = useRef(true), request = useRef(0), owner = useRef({ userId }), busyRef = useRef(false);
  const load = useCallback(async () => {
    const current = ++request.current;
    try { const data = await getStyleShop(); if (alive.current && current === request.current) { setShop(data); setError(''); } }
    catch (failure) { if (alive.current && current === request.current) setError(failure.message || 'Could not confirm your saved collections.'); }
    finally { if (alive.current && current === request.current) setLoading(false); }
  }, []);
  useEffect(() => {
    alive.current = true; owner.current = { userId }; busyRef.current = false; setBusy(null); setShop(null); setLoading(true); setError(''); setNotice(''); setSelectedId(null); setFilter('all'); void load(); void trackShopEvent('SHOP_VIEW');
    return () => { alive.current = false; request.current += 1; };
  }, [userId, load]);
  useEffect(() => { onBusyChange?.(Boolean(busy) || commerceBusy); return () => onBusyChange?.(false); }, [busy, commerceBusy, onBusyChange]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (selectedId) { detailHeading.current?.focus({ preventScroll: true }); detailHeading.current?.scrollIntoView({ block: 'nearest' }); }
      else if (previous.current) (root.current?.querySelector(`[data-open-pack="${previous.current}"]`) || root.current?.querySelector('[role="tab"][aria-selected="true"]'))?.focus();
      previous.current = selectedId;
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedId]);
  const packs = shop?.packs || COSMETIC_PACKS;
  const selected = packs.find(pack => pack.id === selectedId);
  const edition = collectionFor(selected).find(pack => pack.id === editionId) || collectionFor(selected)[0];
  const savedCount = packs.filter(pack => pack.saved).length;
  const ownedCount = packs.filter(pack => pack.owned).length;
  const visible = filter === 'saved' ? packs.filter(pack => pack.saved) : filter === 'owned' ? packs.filter(pack => pack.owned) : packs;
  const locked = Boolean(busy) || commerceBusy;
  const changed = async () => { await onChanged?.(); await load(); };
  const open = pack => { if (busyRef.current || commerceRef.current) return; setSelectedId(pack.id); setEditionId(collectionFor(pack)[0].id); setPreviewCard('ORBIT'); if (shop) setError(''); setNotice(''); void trackShopEvent('SHOP_PREVIEW', pack.id); };
  const wish = async pack => {
    if (busyRef.current || commerceRef.current || !shop) return;
    const actor = owner.current; busyRef.current = true; request.current += 1; setBusy({ kind: 'save', id: pack.id }); setError(''); setNotice('');
    try {
      const result = await saveStyleCollection(pack.id, !pack.saved);
      if (!alive.current || actor !== owner.current) return;
      setShop(result.shop); setNotice(pack.saved ? `${pack.name} removed from your list.` : shop.checkoutAvailable ? `${pack.name} saved to your list.` : `${pack.name} saved for launch.`);
    } catch (failure) {
      if (alive.current && actor === owner.current) { setError(failure.message || 'Could not confirm your saved collections.'); void load(); }
    } finally { if (actor === owner.current) { busyRef.current = false; if (alive.current) setBusy(null); } }
  };
  const apply = async () => {
    if (busyRef.current || commerceRef.current || !selected?.owned || !edition) return;
    const actor = owner.current; busyRef.current = true; setBusy({ kind: 'apply', id: selected.id }); setError('');
    try {
      await saveProfilePresentation({ avatarFrame: edition.frameId, cardFinish: edition.finishId, profileDecoration: edition.decorationId, cardBack: edition.id });
      if (!alive.current || actor !== owner.current) return;
      const account = await refreshUser();
      if (!alive.current || actor !== owner.current) return;
      if (!account.success) throw new Error('Your style is saved. Refresh your profile to see it.');
      await onChanged?.();
      if (alive.current && actor === owner.current) setNotice(`${edition.name} is now your signature.`);
    } catch (failure) { if (alive.current && actor === owner.current) setError(failure.message || 'Could not apply that edition.'); }
    finally { if (actor === owner.current) { busyRef.current = false; if (alive.current) setBusy(null); } }
  };
  const auraCostFor = (pack) => {
    if (typeof pack?.effectiveAuraCost === 'number') return pack.effectiveAuraCost;
    if (!pack?.bundle) return Number(pack?.auraCost || 220);
    const unowned = packs.filter(item => !item.bundle && !item.owned);
    if (!unowned.length) return 0;
    const remainingSum = unowned.reduce((sum, item) => sum + Number(item.auraCost || 220), 0);
    return Math.max(100, Math.round((remainingSum * 0.75) / 10) * 10);
  };
  const bundleSavingFor = (pack) => {
    if (!pack?.bundle || pack.owned) return 0;
    if (typeof pack.savedAura === 'number') return pack.savedAura;
    const unowned = packs.filter(item => !item.bundle && !item.owned);
    const remainingSum = unowned.reduce((sum, item) => sum + Number(item.auraCost || 220), 0);
    return Math.max(0, remainingSum - auraCostFor(pack));
  };
  const unlockWithAura = async (pack) => {
    if (busyRef.current || commerceRef.current || !pack || pack.owned) return;
    const actor = owner.current; busyRef.current = true; setBusy({ kind: 'unlock', id: pack.id }); setError(''); setNotice('');
    try {
      const result = await unlockStyleWithAura(pack.id);
      if (!alive.current || actor !== owner.current) return;
      if (result.shop) setShop(result.shop);
      await refreshUser();
      await onChanged?.();
      if (alive.current && actor === owner.current) setNotice(`${pack.name} unlocked with Aura! Tap below to wear it.`);
    } catch (failure) {
      if (alive.current && actor === owner.current) setError(failure.message || 'Could not unlock this theme with Aura.');
    } finally {
      if (actor === owner.current) { busyRef.current = false; if (alive.current) setBusy(null); }
    }
  };
  const saveButton = pack => <button type="button" className={`shop-save ${pack.saved ? 'is-saved' : ''}`} aria-pressed={Boolean(pack.saved)} aria-label={pack.name} disabled={!shop || locked} onClick={() => void wish(pack)}><Bookmark size={17} fill={pack.saved ? 'currentColor' : 'none'} /><span>{busy?.kind === 'save' && busy.id === pack.id ? t('Saving…') : pack.saved ? t('Saved') : t('Wishlist')}</span></button>;
  return <section ref={root} className="cosmetic-shop" aria-label={t('Style shop')} aria-busy={locked}>
    {!selected ? <>
      <div className="shop-hero"><div className="shop-hero-copy"><h2>{t('Unlock with Aura.')}</h2><p>{t('Matching cards, backs, frames and profile backdrops, earned purely by showing up and playing.')}</p><span className="shop-launch-note"><Zap size={14} aria-hidden="true" />{isZh ? `当前余额：${Number(user?.auraBalance || 0)} 光环值 · 零付费墙` : `Your balance: ${Number(user?.auraBalance || 0)} Aura · Zero real-money paywalls`}</span></div><div className="shop-hero-art" aria-hidden="true"><CardArtwork cardId="OATH" finishId="lacquer" size={90} /><CardArtwork cardId="ORBIT" finishId="nocturne" size={112} /><CardArtwork cardId="EMBER" finishId="blueprint" size={90} /></div></div>
      <ViewTabs id={`shop-${uid}`} label={t('Collections')} className="shop-tabs" value={filter} onChange={value => { if (!busyRef.current && !commerceRef.current) setFilter(value); }} items={[{ value: 'all', label: t('Collections') }, { value: 'saved', label: t('Saved'), count: savedCount }, { value: 'owned', label: t('Owned'), count: ownedCount }]} />
      <div role="tabpanel" id={`shop-${uid}-panel-${filter}`} aria-labelledby={`shop-${uid}-tab-${filter}`}>
        {visible.length ? <div className="shop-grid">{visible.map(pack => {
          const cost = auraCostFor(pack);
          const saving = bundleSavingFor(pack);
          const editionCount = collectionFor(pack).length;
          return <article key={pack.id} className="shop-pack" style={{ '--shop-accent': pack.accent }}>
            <button type="button" className="shop-pack-preview" data-open-pack={pack.id} aria-label={pack.name} onClick={() => open(pack)}><PackArt pack={pack} /></button>
            <div className="shop-pack-caption"><span>{pack.bundle ? t('THE FULL COLLECTION') : `EDITION ${pack.number}`}</span>{pack.owned && <small><Check size={12} />{t('Owned')}</small>}</div><h3>{pack.name}</h3><p>{pack.headline}</p><small className="shop-pack-includes">{pack.bundle ? `${editionCount} finishes · ${editionCount} card backs · ${editionCount} frames · ${editionCount} backdrops` : 'Deck finish · Card back · Frame · Backdrop'}</small>{!pack.owned && <p className="shop-pack-price"><Zap size={15} aria-hidden="true" /> {cost} {t('Aura')} <small>{saving > 0 ? t('saves {amount} Aura', { amount: saving }) : t('permanent unlock')}</small></p>}
            <div className="shop-pack-actions"><button type="button" onClick={() => open(pack)}>{pack.owned ? t('Wear this edition') : t('Preview & unlock')}</button>{!pack.owned && saveButton(pack)}</div>
          </article>;
        })}</div> : <div className="shop-empty"><Bookmark size={26} /><h3>{filter === 'owned' ? t('Your collection starts here.') : t('Keep your favourites here.')}</h3><p>{filter === 'owned' ? t('Unlock any theme using normal Aura earned from check-ins, daily coasters, and games.') : t('Bookmark a theme to track your next Aura goal.')}</p><button type="button" onClick={() => setFilter('all')}>{t('Browse collections')}</button></div>}
      </div>
      <p className="shop-footnote">{t('Every theme is permanently unlockable with regular Aura. Earn Aura from hangouts, check-ins, Daily Coaster flips, mini-games, and card duels.')}</p>
    </> : <>
      <button className="shop-back" type="button" disabled={locked} onClick={() => setSelectedId(null)}><ArrowLeft size={17} />{t('All collections')}</button>
      <div className="shop-detail-heading"><p className="eyebrow">{selected.bundle ? t('THE COMPLETE SET') : `EDITION ${selected.number}`}</p><h2 ref={detailHeading} tabIndex={-1}>{selected.name}</h2><p>{selected.description}</p></div>
      {selected.bundle && <div className="shop-edition-switch" role="group" aria-label={t('Collections')}>{collectionFor(selected).map(pack => <button type="button" key={pack.id} aria-pressed={edition.id === pack.id} onClick={() => setEditionId(pack.id)}>{pack.name}</button>)}</div>}
      <div className="shop-detail-grid"><div className={`shop-card-stage edition-${edition.id}`}><div className="shop-card-pair"><PlayingCardBack backId={edition.id} size={126} decorative /><CardArtwork cardId={previewCard} finishId={edition.finishId} size={176} /></div><span>{edition.name}</span></div><div className="shop-detail-copy">
        <div className="shop-aura-unlock-box">
          <div className="shop-aura-unlock-meta">
            <span>{selected.owned ? t('Unlocked permanently') : t('Unlock with normal Aura')}</span>
            <strong><Zap size={15} aria-hidden="true" /> {selected.owned ? t('Owned') : `${auraCostFor(selected)} ${t('Aura')}`}</strong>
          </div>
          {!selected.owned && <small>{isZh ? `当前余额：${Number(user?.auraBalance || 0)} 光环值${Number(user?.auraBalance || 0) < auraCostFor(selected) ? ` · 还差 ${auraCostFor(selected) - Number(user?.auraBalance || 0)}` : ' · 可直接解锁'}` : `Your balance: ${Number(user?.auraBalance || 0)} Aura${Number(user?.auraBalance || 0) < auraCostFor(selected) ? ` · Need ${auraCostFor(selected) - Number(user?.auraBalance || 0)} more` : ' · Ready to unlock'}`}</small>}
          <div className="shop-detail-actions">
            {selected.owned ? (
              <Button variant="aura" disabled={locked} loading={busy?.kind === 'apply'} onClick={() => void apply()}>{t('Wear {name}', { name: edition.name })}</Button>
            ) : (
              <>
                <Button variant="aura" icon={Zap} disabled={locked || Number(user?.auraBalance || 0) < auraCostFor(selected)} loading={busy?.kind === 'unlock'} onClick={() => void unlockWithAura(selected)}>
                  {t('Unlock for {cost} Aura', { cost: auraCostFor(selected) })}
                </Button>
                {saveButton(selected)}
              </>
            )}
          </div>
        </div>
        <fieldset className="shop-card-picker"><legend>{t('Try it on a card')}</legend><div>{CARDS.map(([id,name]) => <button type="button" key={id} aria-label={name} aria-pressed={previewCard === id} disabled={locked} onClick={() => setPreviewCard(id)}><CardArtwork cardId={id} finishId={edition.finishId} size={40} /><span>{name}</span></button>)}</div></fieldset>
        <div className="shop-profile-preview" data-profile-decoration={edition.decorationId}><UserAvatar person={{ ...user, avatarFrame: edition.frameId }} size="lg" decorative /><span><strong>{user.displayName}</strong><small>{user.username ? '@' + user.username : t('Your profile')}<br />{edition.name}</small></span></div>
        <div className="shop-included"><h3>{t('In the collection')}</h3><p><Layers size={16} />{selected.bundle ? `All ${collectionFor(selected).length} finishes for your whole collection` : 'A finish for every card in your collection'}</p><p><Layers size={16} />{selected.bundle ? `${collectionFor(selected).length} matching card backs, visible across the table` : 'A matching card back, visible across the table'}</p><p><Sparkles size={16} />{selected.bundle ? `All ${collectionFor(selected).length} signature avatar frames` : 'A signature avatar frame'}</p><p><Palette size={16} />{selected.bundle ? `All ${collectionFor(selected).length} profile backdrops` : 'A matching profile backdrop'}</p><p><Check size={16} />{t('Permanent unlock with Aura')}</p></div>
      </div></div>
    </>}
    {loading && <p className="shop-status" role="status">{t('Loading…')}</p>}
    {notice && <p className="shop-status" role="status">{notice}</p>}
    {error && <p className="shop-error" role="alert">{error}<button type="button" disabled={Boolean(busy)} onClick={() => void load()}>{t('Refresh shop')}</button></p>}
  </section>;
};
