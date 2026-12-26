import { CLUE_GRADE_LABEL, CLUE_KIND_LABEL, HUMAN_ID, MAX_ROUNDS, VENUES } from '../engine/constants';
import { lotMinBid } from '../engine/clues';
import { useGameStore } from '../store/gameStore';
import { fmtMoney } from '../utils/format';
import { Avatar } from './Avatar';
import { ClueCard } from './ClueCard';
import { useCompactLandscape } from '../hooks/useCompactLandscape';

/** 阶段三：珍贵线索拍卖（每条线索同时只能有 1 个有效报价 / 每人只能领先 1 条 / 领先期间不可切换） */
export function ClueAuctionPanel() {
  const game = useGameStore((s) => s.game);
  const humanClueBid = useGameStore((s) => s.humanClueBid);
  const endClueAuction = useGameStore((s) => s.endClueAuction);
  const compact = useCompactLandscape();
  if (!game || !game.clueAuction) return null;

  const auction = game.clueAuction;
  const venue = VENUES[game.venue];
  const human = game.players.find((p) => p.isHuman)!;
  const leadingLot = auction.lots.find((l) => l.leaderId === HUMAN_ID) ?? null;
  const standing = auction.standing[HUMAN_ID] ?? null;

  return (
    <section className="panel phase-panel auction-panel" aria-label="珍贵线索拍卖">
      <header className="phase-head">
        <div>
          <p className="kicker">
            第 {game.round} / {MAX_ROUNDS} 回合
          </p>
          <h2 className="panel-title">珍贵线索拍卖</h2>
        </div>
        <div className="fa-head-chips">
          <span className="chip">可用余额 {fmtMoney(human.coins)}</span>
          <span className="chip chip-gold">自动竞价中 · 静默 {auction.quietRounds ?? 0}/2 轮</span>
        </div>
      </header>
      <p className="phase-note">
        {compact
          ? `步长 ${fmtMoney(venue.clueStep)} · AI 自动竞价，静默 2 轮自动成交；领先不可切换。`
          : `所有人可见线索的品级与类型，具体内容仅拍得者可见；每次加价 ${fmtMoney(venue.clueStep)}。AI 会自动轮番出价，连续 2 轮无人加价将自动按当前报价成交。每人同一时间只能领先 1 条：领先期间不能切换；被超过后可重新选择。`}
      </p>

      <div className="lot-grid">
        {auction.lots.map((lot) => {
          const min = lotMinBid(game.venue, lot);
          const leader = lot.leaderId ? game.players.find((p) => p.id === lot.leaderId) : undefined;
          const myLead = lot.leaderId === HUMAN_ID;
          const otherLead = leadingLot !== null && leadingLot.id !== lot.id;
          const tooPoor = human.coins < min;
          let reason = '';
          if (myLead) reason = '你正在该线索上领先：若不再被加价，数秒内自动成交';
          else if (otherLead) reason = `你正在领先其它线索，领先期间不能切换（${CLUE_GRADE_LABEL[leadingLot!.grade]}·${CLUE_KIND_LABEL[leadingLot!.kind]}）`;
          else if (tooPoor) reason = '余额不足以出价';
          const disabled = reason !== '';

          return (
            <ClueCard
              key={lot.id}
              kind={lot.kind}
              grade={lot.grade}
              faceUp={false}
              highlight={myLead}
              hiddenHint={compact ? "拍得后可见" : "具体内容仅拍得者可见"}
              className="lot-card"
              footer={
                <>
                  <button
                    type="button"
                    className={`btn btn-sm ${myLead ? 'btn-soft' : 'btn-primary'} lot-bid-btn`}
                    disabled={disabled}
                    onClick={() => humanClueBid(lot.id)}
                  >
                    {myLead ? '✓ 领先中' : leader ? `加价至 ${fmtMoney(min)}` : `出价 ${fmtMoney(min)}`}
                  </button>
                  {!compact && reason ? <div className="lot-reason">{reason}</div> : null}
                </>
              }
            >
              <div className="lot-state">
                <div className="lot-leader">
                  {leader ? (
                    <>
                      <Avatar persona={leader.persona} size={20} />
                      <span>
                        <b>{leader.isHuman ? '你' : leader.name}</b>
                        {!compact ? ' 领先' : ''}
                      </span>
                    </>
                  ) : (
                    <span className="lot-empty">暂无出价</span>
                  )}
                </div>
                <b className={`lot-price${myLead ? ' is-pulse' : ''}`}>{leader ? fmtMoney(lot.currentBid) : '—'}</b>
              </div>
              {!compact ? (
                <div className="lot-min">
                  最低出价 <b>{fmtMoney(min)}</b>
                  <span>{leader ? `（当前价 + ${fmtMoney(venue.clueStep)}）` : `（起拍价）`}</span>
                </div>
              ) : null}
            </ClueCard>
          );
        })}
      </div>

      <div className="phase-actions">
        <span className="phase-status">
          {leadingLot
            ? `你正在领先【${CLUE_GRADE_LABEL[leadingLot.grade]}·${CLUE_KIND_LABEL[leadingLot.kind]}】线索（${fmtMoney(
                standing?.amount ?? leadingLot.currentBid,
              )}）；若 AI 不再顶价会自动成交，也可立即结算。`
            : 'AI 正在自动竞价；你可以出价参与，或立即按当前报价结算。'}
        </span>
        <button type="button" className="btn btn-primary" onClick={() => endClueAuction()}>
          立即按当前报价结算 →
        </button>
      </div>
    </section>
  );
}
