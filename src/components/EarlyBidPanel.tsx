import { motion } from 'framer-motion';
import { computeStartPrice } from '../engine/auction';
import { CLUE_GRADE_OF, CLUE_KIND_LABEL, PERSONAS } from '../engine/constants';
import type { PersonaId } from '../engine/types';
import { useGameStore } from '../store/gameStore';
import { fmtMoney } from '../utils/format';
import { ClueCard } from './ClueCard';
import { useCompactLandscape } from '../hooks/useCompactLandscape';

/** 提前竞拍锁定阶段：锁链 + 火漆印章动画，展示发起者、费用与附赠线索 */
export function EarlyBidPanel() {
  const game = useGameStore((s) => s.game);
  const ackEarlyBid = useGameStore((s) => s.ackEarlyBid);
  const reduceMotion = useGameStore((s) => s.settings.reduceMotion);
  const compact = useCompactLandscape();
  if (!game) return null;

  const eb = game.earlyBid;
  const by = eb.by ? game.players.find((p) => p.id === eb.by) : undefined;
  const isHuman = by?.isHuman ?? false;
  const def = by && !by.isHuman ? PERSONAS[by.persona as PersonaId] : null;
  const startPrice = computeStartPrice(game.box.refRange);
  const extraKind = eb.extraClue?.kind ?? 'quality';
  const extraText = eb.extraClue?.text ?? null;

  return (
    <section className="panel phase-panel early-panel" aria-label="提前竞拍锁定">
      {!compact ? (
        <>
          <div className="early-lock" aria-hidden="true">
            <span className="chain chain-left" />
            <motion.div
              className="wax-seal"
              initial={reduceMotion ? false : { scale: 2.1, rotate: -28, opacity: 0 }}
              animate={{ scale: 1, rotate: -8, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 210, damping: 15, delay: 0.08 }}
            >
              <span className="wax-seal-inner">
                提前
                <br />
                竞拍
              </span>
            </motion.div>
            <span className="chain chain-right" />
          </div>
          <p className="kicker">第 {eb.round} 回合 · 提前竞拍锁定</p>
          <h2 className="panel-title">⚡ 提前竞拍已生效，其他人无法再发起</h2>
        </>
      ) : (
        <h2 className="panel-title early-title-inline">⚡ 第 {eb.round} 回合提前竞拍锁定</h2>
      )}

      <p className="early-who">
        {isHuman ? (
          <>
            <b>你</b> 支付 {fmtMoney(eb.fee)} 发起提前竞拍
          </>
        ) : (
          <>
            <b style={{ color: def?.color }}>{def?.typeLabel} · {by?.name}</b> 支付 {fmtMoney(eb.fee)} 发起提前竞拍
            {!compact ? <span className="early-who-side">（TA 只依据自己的线索、估值与性格做出判断）</span> : null}
          </>
        )}
      </p>

      {!compact ? (
        <>
          <ul className="early-facts">
            <li>本局唯一的提前竞拍资格已被锁定，其余玩家（含 AI）不能再发起。</li>
            <li>当前共享线索阶段收尾后<b>立即进入最终拍卖</b>，不再进行本回合的珍贵线索拍卖与后续线索回合。</li>
            <li>
              发起者额外获得 1 条私人线索，并自动以起拍价 <b>{fmtMoney(startPrice)}</b> 参与最终竞拍（占用 1 次出价机会）。
            </li>
          </ul>
          <div className="early-clue-wrap">
            <ClueCard
              kind={extraKind}
              grade={CLUE_GRADE_OF[extraKind]}
              faceUp={isHuman}
              text={isHuman ? extraText : null}
              hiddenHint={`${CLUE_KIND_LABEL[extraKind]} · AI 的私人线索，内容保密`}
              highlight={isHuman}
              className="early-clue-card"
              footer={
                <div className="shared-foot">
                  <span>{isHuman ? '你的附赠私人线索（已写入线索记录）' : `${by?.name} 的附赠私人线索 · 内容保密`}</span>
                </div>
              }
            />
          </div>
        </>
      ) : (
        <div className={`early-clue-inline${isHuman ? ' is-own' : ''}`}>
          <b>附赠私人线索：</b>
          <span>{isHuman ? extraText ?? '（线索池已空）' : '仅发起者本人可见，已写入其私人情报库'}</span>
          <small>规则：全局限 1 次，直接进入最终拍卖；发起者自动以起拍价 {fmtMoney(startPrice)} 占 1 次机会入场。</small>
        </div>
      )}

      <div className="phase-actions">
        <span className="phase-status">{compact ? `起拍价 ${fmtMoney(startPrice)} 已锁定第一口` : `起拍价 ${fmtMoney(startPrice)} · 提前竞拍者已锁定第一口价，但盲盒归属仍由最终拍卖决定。`}</span>
        <button type="button" className="btn btn-primary btn-lg" onClick={() => ackEarlyBid()}>
          进入最终拍卖 →
        </button>
      </div>
    </section>
  );
}
