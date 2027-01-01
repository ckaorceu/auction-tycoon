import { HUMAN_ID, VENUES } from '../engine/constants';
import type { Knowledge } from '../engine/types';
import { estimateRange, shrinkRatio } from '../engine/valuation';
import { useGameStore } from '../store/gameStore';
import { useCompactLandscape } from '../hooks/useCompactLandscape';
import { fmtCompact, fmtMoney } from '../utils/format';
import { BlindBoxGrid } from './BlindBoxGrid';
import { CoinIcon } from './IndustrialBits';

/** 中央浅灰金属盲盒设备舱：顶部压边估值铭牌 + 7×6 网格 + 底部收纳胶囊 */
export function GridChassis() {
  const game = useGameStore((s) => s.game);
  const phase = useGameStore((s) => s.phase);
  const openModal = useGameStore((s) => s.openModal);
  const compact = useCompactLandscape();
  if (!game) return null;

  const venue = VENUES[game.venue];
  const myId = game.selfId ?? HUMAN_ID;
  const knowledge: Knowledge = game.knowledge[myId] ?? {};
  const range = game.estRange ?? estimateRange(game.venue, game.box.items.length, knowledge, game.boxKnowledge?.[myId]);
  const ref = venue.refRange;
  const shrink = shrinkRatio(range, ref);
  const revealAll = phase === 'REVEAL' || phase === 'SETTLEMENT';
  const inFinal = phase === 'FINAL_AUCTION' || revealAll;

  let earlyLabel = '';
  if (inFinal || game.earlyBid.used) earlyLabel = game.earlyBid.used ? '抢拍已锁定' : '抢拍未使用';
  else if (game.round < 2) earlyLabel = '抢拍 R2 开放';
  else if (phase === 'CLUE_SHARED') earlyLabel = '本阶段可发起抢拍';

  return (
    <div className="ic-grid-zone">
      <div className="ic-chassis ic-grid-chassis">
        <span className="ic-rivet tl" aria-hidden="true" />
        <span className="ic-rivet tr" aria-hidden="true" />
        <span className="ic-rivet bl" aria-hidden="true" />
        <span className="ic-rivet br" aria-hidden="true" />

        <div className="ic-est-plaque" title={`参考区间 ${fmtMoney(ref.lo)} ~ ${fmtMoney(ref.hi)}`}>
          <small>{revealAll ? '盲盒真实价值' : compact ? '参考估值' : `参考估值 · 已收缩 ${Math.round(shrink * 100)}%`}</small>
          <b>
            <CoinIcon size={16} />
            {revealAll || range.lo === range.hi ? fmtCompact(revealAll ? game.box.totalValue : range.lo) : `${fmtCompact(range.lo)} ~ ${fmtCompact(range.hi)}`}
          </b>
        </div>

        <BlindBoxGrid />
        <span className="ic-lot-sticker" aria-hidden="true">LOT · 7×6</span>
      </div>

      <div className="ic-under-pills">
        <button type="button" className="ic-pill-btn" onClick={() => openModal('valDetail')}>
          {revealAll ? '藏品明细' : '估值明细'}
        </button>
        <button type="button" className="ic-pill-btn" onClick={() => openModal('logDetail')}>
          竞价日志{compact ? '' : ` (${game.log.length})`}
        </button>
        {earlyLabel ? <span className="ic-float-status">{earlyLabel}</span> : null}
      </div>
    </div>
  );
}
