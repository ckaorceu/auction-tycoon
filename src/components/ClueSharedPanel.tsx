import { computeStartPrice } from '../engine/auction';
import { MAX_ROUNDS, SHARED_CLUE_DURATION_MS, VENUES } from '../engine/constants';
import { useCluePhaseClock } from '../hooks/useCluePhaseClock';
import { useGameStore } from '../store/gameStore';
import { fmtCompact, fmtMoney } from '../utils/format';
import { GradeChip } from './ClueCard';
import { ClueEmblemTile, CoinIcon } from './IndustrialBits';

/** 阶段二：共享线索公示 + 提前竞拍入口（第 2 回合起） */
export function ClueSharedPanel() {
  const onlineActive = useGameStore((s) => s.onlineActive);
  const onlineMeta = useGameStore((s) => s.onlineMeta);
  const game = useGameStore((s) => s.game);
  const tryEarlyBidHuman = useGameStore((s) => s.tryEarlyBidHuman);
  const skipShared = useGameStore((s) => s.skipShared);
  const { seconds, pct } = useCluePhaseClock(SHARED_CLUE_DURATION_MS);
  if (!game) return null;

  const venue = VENUES[game.venue];
  const myId = game.selfId ?? 'you';
  const human = game.players.find((p) => p.id === myId)!;
  const round = game.round;
  const fee = venue.earlyBidFees[round] ?? null;
  const startPrice = computeStartPrice(game.box.refRange);
  const earlyOpen = round >= 2 && round <= MAX_ROUNDS && !game.earlyBid.used;
  const canAfford = fee !== null && human.coins >= fee + startPrice;
  const shared = game.shared;
  const sharedFact = shared ? game.box.facts.find((f) => f.id === shared.factId) : undefined;
  const spent = human.spend.entry + human.spend.personalClue + human.spend.preciousClue + human.spend.earlyBid;

  return (
    <section className="panel phase-panel shared-panel ic-phase" aria-label="共享线索公示">
      <div className="ic-invest-bar">
        <span>
          本局投入 <b><CoinIcon size={13} />{fmtCompact(spent)}</b>
        </span>
        <span className="r">
          <b className={`clue-cd-inline${seconds <= 8 ? ' is-low' : ''}`}>⏱ {seconds}s</b> · 全场免费 · 可用 {game.godMode ? '∞' : fmtCompact(human.coins)}
        </span>
      </div>
      <div className="clue-phase-cd is-shared" aria-label="公共线索倒计时">
        <div className="clue-phase-cd-track">
          <div className={`clue-phase-cd-fill${seconds <= 8 ? ' is-low' : ''}`} style={{ width: `${pct}%` }} />
        </div>
      </div>

      {shared ? (
        <div className="ic-shared-card">
          <ClueEmblemTile kind={shared.kind} grade={shared.grade ?? sharedFact?.grade ?? 'common'} hint="FREE" />
          <div className="ic-shared-body">
            <div className="ic-shared-title-row">
              <em>{shared.title ?? sharedFact?.title ?? '公共线索'}</em>
              {shared.stars ?? sharedFact?.stars ? <span className="clue-stars">★{shared.stars ?? sharedFact?.stars}</span> : null}
            </div>
            <div className="ic-shared-text">{shared.text}</div>
            <div className="ic-shared-meta">
              <GradeChip grade={shared.grade ?? sharedFact?.grade ?? 'common'} small />
              <span>全场免费公示 · 已写入你的估值</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="ic-empty-box">线索池已空，本回合没有共享线索可公示。</div>
      )}

      {earlyOpen && fee !== null ? (
        <div className="ic-early-box">
          <div className="ic-early-head">
            <b>提前竞拍</b>
            <span>锁定抢拍 + 私线索 + 起拍价自动入场</span>
          </div>
          <div className="ic-offer-act">
            <span className="ic-price-pill" title={`费用 ${fmtMoney(fee)} + 起拍价 ${fmtMoney(startPrice)}`}>
              <CoinIcon size={13} />
              {fmtCompact(fee)}
            </span>
            <button
              type="button"
              className={`ic-pill-btn ic-early-btn${canAfford ? ' lime' : ''}`}
              disabled={!canAfford}
              onClick={() => tryEarlyBidHuman()}
              title={canAfford ? '立即发起提前竞拍，直接锁定唯一抢拍权' : '余额不足以支付费用并按起拍价应价'}
            >
              发起提前竞拍
            </button>
          </div>
          <div className={`ic-afford-note${canAfford ? '' : ' is-bad'}`}>
            {canAfford
              ? `需余额 ≥ ${fmtCompact(fee + startPrice)}（含起拍价 ${fmtCompact(startPrice)}）`
              : `余额不足：需 ≥ ${fmtCompact(fee + startPrice)}（费用+起拍价）`}
          </div>
        </div>
      ) : (
        <div className="ic-early-locked">
          {round < 2
            ? `第 2 回合开放 · 费用 R2 ${fmtCompact(venue.earlyBidFees[2] ?? 0)} / R3 ${fmtCompact(venue.earlyBidFees[3] ?? 0)} / R4 ${fmtCompact(venue.earlyBidFees[4] ?? 0)}`
            : '本局提前竞拍已被发起并锁定'}
        </div>
      )}

      <div className="ic-bottom-spacer" />
      <div className="ic-bottom-single">
        <button
          type="button"
          className="ic-pill-btn lime"
          disabled={Boolean(onlineActive && onlineMeta?.iAmReady)}
          onClick={() => skipShared()}
          title={onlineActive ? '标记本轮不抢拍并就绪；全员就绪后由 AI 依次判断是否抢拍，或超时自动推进' : (round >= 2 && !game.earlyBid.used ? '不抢拍的话，将由 AI 依次判断是否抢先发起' : '进入下一阶段：珍贵线索拍卖')}
        >
          {onlineActive && onlineMeta?.iAmReady
            ? `已就绪 (${onlineMeta.readyCount}/${onlineMeta.humanCount})`
            : onlineActive
              ? (round >= 2 && !game.earlyBid.used ? '不抢拍，就绪 »' : '就绪进入竞拍 »')
              : (round >= 2 && !game.earlyBid.used ? '不抢拍，继续 »' : '进入珍贵线索拍卖 »')}
        </button>
      </div>
    </section>
  );
}
