import { CLUE_GRADE_LABEL, CLUE_KIND_LABEL, HUMAN_ID, VENUES } from '../engine/constants';
import { lotMinBid } from '../engine/clues';
import { useGameStore } from '../store/gameStore';
import { fmtCompact, fmtMoney } from '../utils/format';
import { ClueEmblemTile, CoinIcon } from './IndustrialBits';

/** 阶段三：珍贵线索拍卖（每条线索同时只能有 1 个有效报价 / 每人只能领先 1 条 / 领先期间不可切换） */
export function ClueAuctionPanel() {
  const onlineActive = useGameStore((s) => s.onlineActive);
  const openModal = useGameStore((s) => s.openModal);
  const game = useGameStore((s) => s.game);
  const humanClueBid = useGameStore((s) => s.humanClueBid);
  const endClueAuction = useGameStore((s) => s.endClueAuction);
  if (!game || !game.clueAuction) return null;

  const auction = game.clueAuction;
  const venue = VENUES[game.venue];
  const myId = game.selfId ?? HUMAN_ID;
  const human = game.players.find((p) => p.id === myId)!;
  const leadingLot = auction.lots.find((l) => l.leaderId === myId) ?? null;
  const spent = human.spend.entry + human.spend.personalClue + human.spend.preciousClue + human.spend.earlyBid;

  return (
    <section className="panel phase-panel auction-panel ic-phase" aria-label="珍贵线索拍卖">
      <div className="ic-invest-bar">
        <span>
          本局投入 <b><CoinIcon size={13} />{fmtCompact(spent)}</b>
        </span>
        <span className="r">步长 {fmtCompact(venue.clueStep)} · 可用 {fmtCompact(human.coins)}</span>
      </div>

      <div className="ic-offer-list">
        {auction.lots.map((lot) => {
          const min = lotMinBid(game.venue, lot);
          const leader = lot.leaderId ? game.players.find((p) => p.id === lot.leaderId) : undefined;
          const myLead = lot.leaderId === myId;
          const otherLead = leadingLot !== null && leadingLot.id !== lot.id;
          const tooPoor = human.coins < min;
          let reason = '';
          let shortReason = '';
          if (myLead) {
            reason = '你正在该线索上领先：若不再被加价，数秒内自动成交';
            shortReason = '领先保护';
          } else if (otherLead) {
            reason = `你正在领先其它线索，领先期间不能切换（${CLUE_GRADE_LABEL[leadingLot!.grade]}·${CLUE_KIND_LABEL[leadingLot!.kind]}）`;
            shortReason = '不可切换';
          } else if (tooPoor) {
            reason = '余额不足以出价';
            shortReason = '余额不足';
          }
          const disabled = reason !== '';

          return (
            <div key={lot.id} className={`ic-offer-row ic-lot-row${myLead ? ' is-bought' : ''}${disabled && !myLead ? ' is-dim' : ''}`}>
              <ClueEmblemTile kind={lot.kind} grade={lot.grade} hint="BID" />
              <div className="ic-offer-body">
                <div className="ic-offer-q">
                  {CLUE_GRADE_LABEL[lot.grade]} · <em>{CLUE_KIND_LABEL[lot.kind]}</em>
                  <span className="ic-lot-cur">{leader ? `当前 ${fmtCompact(lot.currentBid)}` : '起拍未出价'}</span>
                </div>
                <div className="ic-offer-act">
                  <span className="ic-price-pill" title={`最低出价 ${fmtMoney(min)}`}>
                    <CoinIcon size={13} />
                    {fmtCompact(min)}
                  </span>
                  <span className={`ic-offer-inline-note${shortReason ? ' is-warn' : ''}`} title={reason || (leader ? `${leader.id === myId ? '你' : leader.name} 正在领先` : '暂无出价')}>
                    {shortReason || (leader ? `${leader.id === myId ? '你' : leader.name}领先` : '未出价')}
                  </span>
                  <button
                    type="button"
                    className={`ic-pill-btn ic-buy-btn${!disabled ? ' lime' : ''}`}
                    disabled={disabled}
                    title={reason || `加价至 ${fmtMoney(min)}`}
                    onClick={() => humanClueBid(lot.id)}
                  >
                    {myLead ? '领先中' : leader ? '加价' : '出价'}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="ic-quota-line">
        {onlineActive ? '全场 5 秒无人加价自动落槌 · 出价重置计时' : `自动竞价中 · 静默 ${auction.quietRounds ?? 0}/2 轮`}
      </div>
      <div className="ic-bottom-single">
        {onlineActive ? (
          <button type="button" className="ic-pill-btn" onClick={() => openModal('clues')}>
            查看我的线索记录 ({Object.keys(game.knowledge[myId] ?? {}).length})
          </button>
        ) : (
          <button type="button" className="ic-pill-btn lime" onClick={() => endClueAuction()}>
            立即按当前报价结算 »
          </button>
        )}
      </div>
    </section>
  );
}
