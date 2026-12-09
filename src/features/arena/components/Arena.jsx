import React, { useEffect, useMemo, useState } from 'react';
import { Clock3, Flame, Plus, Search, ShieldCheck, Sword, Target, Zap } from 'lucide-react';
import { Button } from '../../../shared/components/Button';
import { UserAvatar } from '../../../shared/components/UserAvatar';
import { CreateBountyModal } from './CreateBountyModal';
import { PressureMoveModal } from './PressureMoveModal';
import { huntBounty, sendBountyPressure } from '../../../services/bountyService';
import { useAuth } from '../../../contexts/AuthContext';
import { calculateDebt } from '../../../hooks/useDebt';
import { getArenaSnapshot, peekArenaSnapshot } from '../../../services/prefetchService';
import { CardCollection } from '../../cards/CardCollection';
import { DailyCoasterHub } from '../../cards/DailyCoasterHub';
import { PageHeading } from '../../../shared/components/PageHeading';
import { ViewTabs } from '../../../shared/components/ViewTabs';
import { DuelSpace } from '../../duels/DuelSpace';
import './Arena.css';

const hunterBondFor = (amount) => Math.max(5, Math.min(50, Math.ceil((Number(amount) || 0) * 0.1)));

const timeLeft = (date) => {
  if (!date) return null;
  const ms = new Date(date).getTime() - Date.now();
  if (ms <= 0) return 'closing';
  const hours = Math.floor(ms / 3600000);
  const minutes = Math.floor((ms % 3600000) / 60000);
  return hours > 0 ? `${hours}h ${minutes}m left` : `${Math.max(1, minutes)}m left`;
};

const grudgeTimeLeft = (date) => {
  const ms = new Date(date).getTime() - Date.now();
  if (ms <= 0) return 'ending';
  const days = Math.floor(ms / 86400000);
  const hours = Math.floor((ms % 86400000) / 3600000);
  return days > 0 ? `${days}d ${hours}h left` : `${Math.max(1, hours)}h left`;
};

export const Arena = ({ friendships, showToast, onNavigate, focusTradeId, focusDuelId, initialView = 'duels' }) => {
  const { user, refreshUser } = useAuth();
  const cachedArena = peekArenaSnapshot();
  const [tab, setTab] = useState(initialView);
  const [bounties, setBounties] = useState(cachedArena?.bounties || []);
  const [shame, setShame] = useState(cachedArena?.shame || []);
  const [grudges, setGrudges] = useState(cachedArena?.grudges || []);
  const [hunterProfile, setHunterProfile] = useState(cachedArena?.hunterProfile || { rep: 0, rank: 'Rookie Hunter', successfulHunts: 0, attempts: 0, conversionRate: 0, auraCollected: 0, activeHunts: 0 });
  const [meta, setMeta] = useState(cachedArena?.meta || { pressureMoves: [], huntWindowHours: 12 });
  const [loading, setLoading] = useState(!cachedArena);
  const [search, setSearch] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [pressureBounty, setPressureBounty] = useState(null);
  const [pressureLoading, setPressureLoading] = useState(false);
  const [collectionRefresh, setCollectionRefresh] = useState(0);
  const userId = String(user.uid || user.id || user._id);

  const loadArenaData = async ({ force = true, silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const snapshot = await getArenaSnapshot({ force });
      setBounties(snapshot.bounties || []);
      setShame(snapshot.shame || []);
      setHunterProfile(snapshot.hunterProfile || {});
      setMeta(snapshot.meta || { pressureMoves: [], huntWindowHours: 12 });
      setGrudges(snapshot.grudges || []);
    } catch (error) {
      console.error('Failed to load Arena:', error);
      if (!silent) showToast?.(error.message || 'Could not load Arena', 'ERROR');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const warm = Boolean(peekArenaSnapshot());
    void loadArenaData({ force: warm, silent: warm });
  }, []);

  useEffect(() => { setTab(focusTradeId ? 'cards' : initialView); }, [initialView, focusTradeId]);

  const filtered = useMemo(
    () => bounties.filter((bounty) => bounty.targetName?.toLowerCase().includes(search.toLowerCase())),
    [bounties, search]
  );
  const bankruptFriendships = useMemo(
    () => friendships.filter((friendship) => {
      if (friendship.season?.status === 'COMPLETE') return false;
      const isUser1 = String(friendship.user1?._id || friendship.user1) === userId;
      const targetPerspective = isUser1 ? friendship.user2Perspective : friendship.user1Perspective;
      return calculateDebt(targetPerspective)?.isBankrupt;
    }),
    [friendships, userId]
  );
  const bountyPool = bounties.reduce((total, bounty) => total + (bounty.amount || 0), 0);
  const activeAnomalies = friendships.filter((friendship) => friendship.chaos?.activeEvent).length;
  const openTargets = bounties.filter((bounty) => bounty.status === 'ACTIVE').length;

  const hunt = async (bounty) => {
    try {
      const result = await huntBounty(bounty._id || bounty.id);
      const bond = result?.hunterBond || hunterBondFor(bounty.amount);
      showToast?.(`Hunt started · ${bond} Aura staked. Send pressure next.`, 'SUCCESS');
      await Promise.all([loadArenaData({ force: true }), refreshUser()]);
    } catch (error) {
      showToast?.(error.message || 'Could not start hunt', 'ERROR');
    }
  };

  const sendPressure = async (moveId) => {
    if (!pressureBounty) return;
    setPressureLoading(true);
    try {
      await sendBountyPressure(pressureBounty._id || pressureBounty.id, moveId);
      showToast?.('Pressure sent · proof armed', 'SUCCESS');
      setPressureBounty(null);
      await loadArenaData({ force: true });
    } catch (error) {
      showToast?.(error.message || 'Could not send pressure', 'ERROR');
    } finally {
      setPressureLoading(false);
    }
  };

  return (
    <div className="arena-view">
      {!(tab === 'duels' && focusDuelId) && <PageHeading title="Arena">
        {tab === 'bounties' && bankruptFriendships.length > 0 && (
          <Button variant="danger" icon={Plus} onClick={() => setShowCreateModal(true)}>
            Place bounty
          </Button>
        )}
      </PageHeading>}


      {!['cards', 'duels'].includes(tab) && <div className="arena-meta-line" aria-label="Arena summary">
        <span><b>{hunterProfile.rank || 'Rookie Hunter'}</b> ({hunterProfile.rep || 0} Rep)</span>
        <span><b>{openTargets}</b> open target{openTargets === 1 ? '' : 's'}</span>
        <span><b>{bountyPool}</b> Aura on the board</span>
        {grudges.length > 0 && <span><b>{grudges.length}</b> grudge{grudges.length === 1 ? '' : 's'}</span>}
        {activeAnomalies > 0 && <span className="danger"><b>{activeAnomalies}</b> live anomal{activeAnomalies === 1 ? 'y' : 'ies'}</span>}
      </div>}

      {!(tab === 'duels' && focusDuelId) && <ViewTabs id="arena" label="Arena views" className="arena-tabs" value={tab} onChange={(value) => { setTab(value); onNavigate?.('arena', { section: value }); }} items={[{ value: 'duels', label: 'Duels' }, { value: 'cards', label: 'Cards' }, { value: 'bounties', label: 'Bounties' }, { value: 'grudges', label: 'Grudges', count: grudges.length }, { value: 'shame', label: 'Shame', count: shame.length }]} />}

      <div role={tab === 'duels' && focusDuelId ? 'region' : 'tabpanel'} id={`arena-panel-${tab}`} aria-label={tab === 'duels' && focusDuelId ? 'Card duel' : undefined} aria-labelledby={tab === 'duels' && focusDuelId ? undefined : `arena-tab-${tab}`}>
      {tab === 'duels' ? <DuelSpace key={`${userId}:${focusDuelId || 'lobby'}`} focusDuelId={focusDuelId} onNavigate={onNavigate} /> : tab === 'cards' ? <><DailyCoasterHub showCharms={false} onReward={() => setCollectionRefresh((k) => k + 1)} showToast={showToast} /><CardCollection showToast={showToast} focusTradeId={focusTradeId} refreshKey={collectionRefresh} /></> : tab === 'bounties' ? (
        <section className="arena-panel">
          <div className="arena-panel-head">
            <div><Target size={18} strokeWidth={1.8} /><strong>Live hunts</strong></div>
            {bounties.length > 6 && (
              <label className="arena-search"><Search size={15} /><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a target" /></label>
            )}
          </div>
          <div className="arena-list">
            {loading ? <div className="arena-empty">Loading Arena…</div> : filtered.length === 0 ? <div className="arena-empty">{search ? 'No matching targets.' : 'No active bounties.'}</div> : filtered.map((bounty) => {
              const isTarget = bounty.viewerRole ? bounty.viewerRole === 'TARGET' : String(bounty.targetId) === userId;
              const isSender = bounty.viewerRole ? bounty.viewerRole === 'SENDER' : String(bounty.senderId) === userId;
              const isHunter = bounty.viewerRole ? bounty.viewerRole === 'HUNTER' : String(bounty.hunterId || '') === userId;
              const proofArmed = bounty.status === 'PRESSURE_SENT';
              const hunting = bounty.status === 'HUNTING' || proofArmed;
              const window = timeLeft(bounty.huntExpiresAt);
              const bond = hunterBondFor(bounty.amount);
              const isPartner = bounty.viewerRole === 'PARTNER';
              const wantedLabel = bounty.wantedState === 'MOST_WANTED'
                ? 'Most wanted'
                : bounty.wantedState === 'WANTED'
                  ? 'Wanted'
                  : null;
              const exposureLabel = wantedLabel
                ? `${wantedLabel}${bounty.targetBankrupt ? ', Bankrupt' : ''}`
                : bounty.targetBankrupt
                  ? 'Bankrupt'
                  : null;
              const fundingBreakdown = bounty.chaosAmount > 0
                ? `${bounty.chaosAmount} Chaos${bounty.partnerAmount > 0 ? ` + ${bounty.partnerAmount} Partner` : ''}`
                : null;

              return (
                <article className={`arena-target-card ${proofArmed ? 'proof-armed-item' : hunting ? 'hunting-item' : ''} ${wantedLabel ? 'wanted-item' : ''}`} key={bounty._id || bounty.id}>
                  <UserAvatar
                    person={{ displayName: bounty.targetName, avatar: bounty.targetAvatar, masked: bounty.targetMasked, maskSeed: bounty.targetMaskSeed }}
                    size="lg"
                    className="arena-target-avatar"
                    decorative
                  />

                  <div className="arena-target-main">
                    <div className="arena-target-title">
                      <strong>{bounty.targetName}</strong>
                      <span className={`bounty-status ${proofArmed ? 'proof' : hunting ? 'hunting' : wantedLabel ? 'wanted' : 'open'}`}>
                        {proofArmed ? 'Proof armed' : hunting ? 'Hunter assigned' : exposureLabel || 'Open'}
                      </span>
                    </div>

                    <p>{bounty.message || (wantedLabel ? 'Check in to escape.' : 'Public bounty is live.')}</p>

                    <div className="arena-target-meta">
                      {bounty.targetMasked && <span>Veiled player</span>}
                      {fundingBreakdown && <span>{fundingBreakdown}</span>}
                      {hunting && <span><Clock3 size={12} /> {bounty.hunterName || 'Hunter'} ({window || `${meta.huntWindowHours || 12}h window`})</span>}
                    </div>
                  </div>

                  <div className="arena-target-side">
                    <div className="arena-target-reward" aria-label={`${bounty.amount} Aura bounty`}>
                      <Zap size={14} strokeWidth={1.8} />
                      <strong>{bounty.amount}</strong>
                      <small>Aura</small>
                    </div>

                    {bounty.status === 'ACTIVE' && !isTarget && !isSender && !isPartner ? (
                      <button className="arena-target-cta danger" onClick={() => hunt(bounty)} aria-label={`Hunt ${bounty.targetName} for ${bounty.amount} Aura`}>
                        <Sword size={15} strokeWidth={1.8} />
                        <span>Hunt ({bond})</span>
                      </button>
                    ) : isHunter && bounty.status === 'HUNTING' ? (
                      <button className="arena-target-cta" onClick={() => setPressureBounty(bounty)}>
                        <Target size={15} strokeWidth={1.8} />
                        <span>Pressure</span>
                      </button>
                    ) : isHunter && proofArmed ? (
                      <div className="arena-target-state"><ShieldCheck size={15} /><span>Waiting</span></div>
                    ) : isTarget ? (
                      <div className={`arena-target-state ${proofArmed ? 'danger' : ''}`}>{proofArmed ? 'Pressure on you' : hunting ? 'Being hunted' : 'On you'}</div>
                    ) : isSender ? (
                      <div className="arena-target-state">{bounty.chaosAmount > 0 ? 'Your boost' : 'Your bounty'}</div>
                    ) : isPartner ? (
                      <div className="arena-target-state">Your contract</div>
                    ) : hunting ? (
                      <div className="arena-target-state"><ShieldCheck size={15} /><span>{proofArmed ? 'Proof armed' : bounty.hunterName || 'Hunting'}</span></div>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : tab === 'grudges' ? (
        <section className="arena-panel">
          <div className="arena-panel-head"><div><Flame size={18} strokeWidth={1.8} /><strong>Public grudges</strong></div><span className="arena-privacy-note">Strangers stay veiled until you connect</span></div>
          <div className="arena-list">
            {loading ? <div className="arena-empty">Loading beef…</div> : grudges.length === 0 ? <div className="arena-empty">No public Grudges.</div> : grudges.map((grudge) => (
              <article className="arena-grudge-card" key={`${grudge.friendshipId || grudge.claimantName}:${grudge.createdAt}`}>
                <div className="arena-grudge-avatars" aria-hidden="true">
                  <UserAvatar
                    person={{ displayName: grudge.victimName, avatar: grudge.victimAvatar, masked: grudge.victimMasked, maskSeed: grudge.victimMaskSeed }}
                    size="lg"
                    className="arena-grudge-avatar victim"
                    decorative
                  />
                  <UserAvatar
                    person={{ displayName: grudge.claimantName, avatar: grudge.claimantAvatar, masked: grudge.claimantMasked, maskSeed: grudge.claimantMaskSeed }}
                    size="sm"
                    className="arena-grudge-avatar claimant"
                    decorative
                  />
                </div>

                <div className="arena-grudge-main">
                  <div className="arena-target-title">
                    <strong>{grudge.victimName}</strong>
                    <span className="bounty-status proof">Grudge</span>
                  </div>
                  <p><b>{grudge.claimantName}</b> took {grudge.originalClaimAmount} Aura.</p>
                  <span><Clock3 size={12} /> {grudgeTimeLeft(grudge.expiresAt)} — revenge if {grudge.claimantName} goes bankrupt</span>
                </div>

                <div className="arena-grudge-amount">
                  <Flame size={14} strokeWidth={1.8} />
                  <strong>{grudge.originalClaimAmount}</strong>
                  <small>Aura claimed</small>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : (
        <section className="arena-panel">
          <div className="arena-panel-head"><div><Target size={18} strokeWidth={1.8} /><strong>Most overdue</strong></div><span className="arena-privacy-note">Top 50, strangers veiled by default</span></div>
          <div className="arena-list shame-list-new">
            {loading ? <div className="arena-empty">Loading board…</div> : shame.length === 0 ? <div className="arena-empty">Nobody is bankrupt right now.</div> : shame.map((person, index) => (
              <article className="shame-item-new" key={person._id || person.username || `${person.displayName}:${index}`}>
                <span className="shame-rank">{String(index + 1).padStart(2, '0')}</span>
                <UserAvatar person={person} size="sm" className="bounty-avatar user-avatar-round" decorative />
                <div className="bounty-copy"><strong>{person.displayName}</strong><span>{person.masked ? 'Veiled player' : (person.username ? `@${person.username}` : 'Hakoware player')}</span></div>
                <strong className="shame-debt">{person.totalDebt} debt</strong>
              </article>
            ))}
          </div>
        </section>
      )}

      </div>
      <CreateBountyModal isOpen={showCreateModal} onClose={() => setShowCreateModal(false)} friendships={bankruptFriendships} onRefresh={loadArenaData} showToast={showToast} />
      <PressureMoveModal bounty={pressureBounty} moves={meta.pressureMoves || []} loading={pressureLoading} onClose={() => setPressureBounty(null)} onSend={sendPressure} />
    </div>
  );
};
