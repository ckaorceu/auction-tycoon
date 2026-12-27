import { computeStartPrice } from '../engine/auction';
import { PERSONAS } from '../engine/constants';
import type { PersonaId } from '../engine/types';
import { useGameStore } from '../store/gameStore';
import { fmtCompact, fmtMoney } from '../utils/format';
import { CoinIcon } from './IndustrialBits';

/** 提前竞拍锁定阶段：展示发起者、费用与附赠线索，确认后立即进入最终拍卖 */
export function EarlyBidPanel() {
  const game = useGameStore((s) => s.game);
  const ackEarlyBid = useGameStore((s) => s.ackEarlyBid);
  const onlineActive = useGameStore((s) => s.onlineActive);
  const onlineMeta = useGameStore((s) => s.onlineMeta);
  if (!game) return null;

  const eb = game.earlyBid;
  const by = eb.by ? game.players.find((p) => p.id === eb.by) : undefined;
  const myId = game.selfId ?? 'you';
  const isHuman = eb.by === myId;
  const def = by && !by.isHuman ? PERSONAS[by.persona as PersonaId] : null;
  const startPrice = computeStartPrice(game.box.refRange);
  const extraText = eb.extraClue?.text ?? null;

  return (
    <section className="panel phase-panel early-panel ic-phase" aria-label="提前竞拍锁定">
      <div className="ic-invest-bar">
        <span>
          提前竞拍 <b><CoinIcon size={13} />{fmtCompact(eb.fee)}</b> 已锁定
        </span>
        <span className="r">第 {eb.round} 回合</span>
      </div>

      <div className="ic-early-lock-card">
        <div className="ic-wax-seal" aria-hidden="true">抢拍</div>
        <h2 className="panel-title">提前竞拍已生效</h2>
        <p className="early-who">
          {isHuman ? (
            <>
              <b>{by?.name ?? '你'}</b> 支付 {fmtMoney(eb.fee)} 锁定本局唯一抢拍权
            </>
          ) : (
            <>
              <b style={{ color: def?.color }}>{def?.typeLabel} · {by?.name}</b> 支付 {fmtMoney(eb.fee)} 锁定抢拍权
            </>
          )}
        </p>
        <div className={`early-clue-inline ic-early-clue${isHuman ? ' is-own' : ''}`}>
          <b>附赠私人线索：</b>
          <span>{isHuman ? extraText ?? '（线索池已空）' : '内容仅发起者本人可见'}</span>
          <small>其它玩家不能再发起提前竞拍；跳过后续线索回合与珍贵线索拍卖，直接进入最终拍卖。发起者自动以起拍价 {fmtMoney(startPrice)} 占 1 次机会入场。</small>
        </div>
      </div>

      <div className="ic-bottom-spacer" />
      <div className="ic-bottom-single">
        <button
          type="button"
          className="ic-pill-btn lime"
          disabled={Boolean(onlineActive && onlineMeta?.iAmReady)}
          onClick={() => ackEarlyBid()}
        >
          {onlineActive
            ? onlineMeta?.iAmReady
              ? `已确认进入最终拍卖 (${onlineMeta.readyCount}/${onlineMeta.humanCount})`
              : `确认进入最终拍卖 (${onlineMeta?.readyCount ?? 0}/${onlineMeta?.humanCount ?? 1})`
            : '进入最终拍卖 »'}
        </button>
      </div>
    </section>
  );
}
