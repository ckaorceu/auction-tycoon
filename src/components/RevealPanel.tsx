import { motion } from 'framer-motion';
import { HUMAN_ID } from '../engine/constants';
import { CATEGORY_GLYPH, CATEGORY_NAME, QUALITY_FULL_NAME, QUALITY_NAME } from '../engine/constants';
import { useCompactLandscape } from '../hooks/useCompactLandscape';
import { useGameStore } from '../store/gameStore';
import { fmtCompact, fmtMoney } from '../utils/format';
import { Avatar } from './Avatar';

/** 盲盒揭晓：展示全部藏品、真实价值、成交价与获拍者 */
export function RevealPanel() {
  const game = useGameStore((s) => s.game);
  const goSettlement = useGameStore((s) => s.goSettlement);
  const reduceMotion = useGameStore((s) => s.settings.reduceMotion);
  const compact = useCompactLandscape();
  const myId = game?.selfId ?? HUMAN_ID;
  if (!game) return null;

  const fa = game.finalAuction;
  const winner = fa?.winnerId ? game.players.find((p) => p.id === fa.winnerId) : undefined;
  const price = fa?.pricePaid ?? 0;
  const value = game.box.totalValue;
  const diff = winner ? value - price : 0;

  return (
    <section className="panel phase-panel reveal-panel" aria-label="盲盒揭晓">
      <header className="phase-head">
        <div>
          <p className="kicker">盲盒揭晓 · 所有藏品真实价值公开</p>
          <h2 className="panel-title">{winner ? '落槌成交' : '本场流拍'}</h2>
        </div>
        <span className="chip chip-gold">真实价值 {fmtMoney(value)}</span>
      </header>

      <div className={`reveal-hero${winner ? '' : ' is-unsold'}`}>
        {winner ? (
          <>
            <Avatar persona={winner.persona} size={42} />
            <div className="reveal-hero-text">
              <b>{winner.id === myId ? '你' : winner.name}</b> 以 <b>{fmtMoney(price)}</b> 拍得盲盒，真实价值 <b>{fmtMoney(value)}</b>
              <span className={diff >= 0 ? 'pos' : 'neg'}>
                {diff >= 0 ? `账面浮盈 +${fmtMoney(diff)}` : `买贵了 ${fmtMoney(-diff)}`}
              </span>
            </div>
          </>
        ) : (
          <div className="reveal-hero-text">无人应价：不产生成交价与分红，四人只承担各自的入场费与已花线索费 / 提前竞拍费。</div>
        )}
      </div>

      <div className={`reveal-items${compact ? ' is-compact-2col' : ''}`}>
        {game.box.items.map((item, i) => (
          <motion.div
            key={item.id}
            className={`reveal-item q-${item.quality}`}
            initial={reduceMotion ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: reduceMotion ? 0 : Math.min(0.25, i * 0.03), duration: 0.2, ease: 'easeOut' }}
          >
            <span className="reveal-glyph">{CATEGORY_GLYPH[item.category]}</span>
            <div className="reveal-item-main">
              <b>
                {compact ? `${item.id}号·${CATEGORY_NAME[item.category]}` : `${item.id} 号藏品 · ${CATEGORY_NAME[item.category]}`}
              </b>
              <span>
                {compact ? `${QUALITY_NAME[item.quality]}·${item.size}格` : `${QUALITY_FULL_NAME[item.quality]} · 占 ${item.size} 格`}
              </span>
            </div>
            <span className="reveal-value">{compact ? fmtCompact(item.value) : fmtMoney(item.value)}</span>
          </motion.div>
        ))}
      </div>

      {!compact ? (
        <div className="reveal-total">
          <span>盲盒真实价值（{game.box.items.length} 件藏品之和）</span>
          <b>{fmtMoney(value)}</b>
        </div>
      ) : null}

      <div className="phase-actions">
        <span className="phase-status">下一步：按规则结算净收益、分红与累计硬币。</span>
        <button type="button" className="btn btn-primary btn-lg" onClick={() => goSettlement()}>
          查看结算 →
        </button>
      </div>
    </section>
  );
}
