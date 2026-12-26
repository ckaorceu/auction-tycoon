import { computeStartPrice } from '../engine/auction';
import { MAX_ROUNDS, VENUES } from '../engine/constants';
import { useGameStore } from '../store/gameStore';
import { fmtMoney } from '../utils/format';
import { ClueCard, GradeChip } from './ClueCard';
import { useCompactLandscape } from '../hooks/useCompactLandscape';

/** 阶段二：共享线索公示 + 提前竞拍入口（第 2 回合起） */
export function ClueSharedPanel() {
  const game = useGameStore((s) => s.game);
  const tryEarlyBidHuman = useGameStore((s) => s.tryEarlyBidHuman);
  const skipShared = useGameStore((s) => s.skipShared);
  const compact = useCompactLandscape();
  if (!game) return null;

  const venue = VENUES[game.venue];
  const human = game.players.find((p) => p.isHuman)!;
  const round = game.round;
  const fee = venue.earlyBidFees[round] ?? null;
  const startPrice = computeStartPrice(game.box.refRange);
  const earlyOpen = round >= 2 && round <= MAX_ROUNDS && !game.earlyBid.used;
  const canAfford = fee !== null && human.coins >= fee + startPrice;
  const shared = game.shared;
  const sharedFact = shared ? game.box.facts.find((f) => f.id === shared.factId) : undefined;

  return (
    <section className="panel phase-panel shared-panel" aria-label="共享线索公示">
      <header className="phase-head">
        <div>
          <p className="kicker">
            第 {round} / {MAX_ROUNDS} 回合
          </p>
          <h2 className="panel-title">共享线索公示</h2>
        </div>
        <span className="chip">全场可见 · 免费</span>
      </header>
      <p className="phase-note">
        {compact
          ? '全场共享 1 条免费线索（已从线索池移除，不再进入后续候选）。'
          : '这条线索会同时进入你与三名 AI 的情报库，所有人看到的内容一致。它已从线索池移除，不会再出现在后续候选或拍卖中。'}
      </p>

      {shared ? (
        <ClueCard
          kind={shared.kind}
          grade={sharedFact?.grade ?? 'common'}
          faceUp
          text={shared.text}
          className="shared-card"
          footer={
            <div className="shared-foot">
              <GradeChip grade={sharedFact?.grade ?? 'common'} small />
              <span>已同步给全场 4 位玩家 · 共享线索</span>
            </div>
          }
        />
      ) : (
        <div className="shared-empty">线索池已空，本回合没有共享线索可公示。</div>
      )}

      {earlyOpen && fee !== null ? (
        <div className="early-box">
          <div className="early-box-head">
            <h3>
              ⚡ 提前竞拍<span>每局最多成功发起 1 次</span>
            </h3>
            <span className="early-fee">{fmtMoney(fee)}</span>
          </div>
          {compact ? (
            <p className="early-compact-line">付费锁定唯一抢拍权 + 附赠 1 私线索 + 按起拍价自动入场，随即进入最终拍卖。</p>
          ) : (
          <ul className="early-bullets">
            <li>立即支付 {fmtMoney(fee)}，锁定本局唯一的提前竞拍资格，其他玩家（含 AI）无法再发起。</li>
            <li>额外获得 <b>1 条私人线索</b>（内容仅发起者可见），帮你更准地估值。</li>
            <li>自动以起拍价 <b>{fmtMoney(startPrice)}</b> 参与最终竞拍（消耗 1 次出价机会），但仍需与其他玩家竞争盲盒。</li>
            <li>本阶段收尾后<b>立即进入最终拍卖</b>，跳过后续线索回合与珍贵线索拍卖。</li>
          </ul>
          )}
          <div className="early-actions">
            <button
              type="button"
              className="btn btn-primary btn-lg early-btn"
              disabled={!canAfford}
              onClick={() => tryEarlyBidHuman()}
              title={canAfford ? '发起提前竞拍' : '余额不足以支付费用并按起拍价应价'}
            >
              ⚡ 发起提前竞拍 · {fmtMoney(fee)}
            </button>
            <span className="early-afford">
              {compact
                ? canAfford
                  ? `需 ≥ ${fmtMoney(fee + startPrice)}（余额 ${fmtMoney(human.coins)}）`
                  : `余额不足（需 ≥ ${fmtMoney(fee + startPrice)}）`
                : canAfford
                  ? `发起后余额需至少覆盖「费用 + 起拍价」= ${fmtMoney(fee + startPrice)}；你的余额 ${fmtMoney(human.coins)}`
                  : `余额不足：发起提前竞拍至少需要 ${fmtMoney(fee + startPrice)}（费用 ${fmtMoney(fee)} + 起拍价 ${fmtMoney(startPrice)}），你的余额为 ${fmtMoney(human.coins)}`}
            </span>
          </div>
          {!compact ? <p className="early-warn">如果你选择不抢拍，三名 AI 会依次按各自线索、性格与概率判断是否抢先发起——一旦被抢，将直接进入最终拍卖。</p> : null}
        </div>
      ) : (
        <div className="early-locked-note">
          {round < 2
            ? `⚡ 提前竞拍将于第 2 回合的共享线索公示阶段开放（本场费用：R2 ${fmtMoney(venue.earlyBidFees[2] ?? 0)} → R3 ${fmtMoney(venue.earlyBidFees[3] ?? 0)} → R4 ${fmtMoney(venue.earlyBidFees[4] ?? 0)}，逐回合递减）。`
            : '本局提前竞拍已被发起并锁定，无法再次发起。'}
        </div>
      )}

      <div className="phase-actions">
        <span className="phase-status">
          {round >= 2 && !game.earlyBid.used ? '不抢拍的话，将由 AI 依次判断是否抢先发起。' : '进入下一阶段：珍贵线索拍卖。'}
        </span>
        <button type="button" className="btn btn-primary btn-lg" onClick={() => skipShared()}>
          {round >= 2 && !game.earlyBid.used ? '不抢拍，继续 →' : '进入珍贵线索拍卖 →'}
        </button>
      </div>
    </section>
  );
}
