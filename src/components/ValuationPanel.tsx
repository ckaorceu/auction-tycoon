import { motion } from 'framer-motion';
import {
  CATEGORY_NAME,
  HUMAN_ID,
  VENUES,
} from '../engine/constants';
import type { Knowledge } from '../engine/types';
import {
  attrCount,
  estimateItemRange,
  estimateRange,
  midOf,
  shrinkRatio,
  widthOf,
} from '../engine/valuation';
import { useGameStore } from '../store/gameStore';
import { fmtMoney } from '../utils/format';

/** 估值罗盘：参考区间、当前估值区间（随线索收缩）与各藏品估价 */
export function ValuationPanel() {
  const game = useGameStore((s) => s.game);
  const phase = useGameStore((s) => s.phase);
  const reduceMotion = useGameStore((s) => s.settings.reduceMotion);
  if (!game) return null;

  const venue = VENUES[game.venue];
  const ref = venue.refRange;
  const knowledge: Knowledge = game.knowledge[HUMAN_ID] ?? {};
  const range = estimateRange(game.venue, game.box.items.length, knowledge);
  const shrink = shrinkRatio(range, ref);
  const total = Math.max(1, ref.hi - ref.lo);
  const leftPct = Math.max(0, Math.min(100, ((range.lo - ref.lo) / total) * 100));
  const widthPct = Math.max(1.5, Math.min(100 - leftPct, ((range.hi - range.lo) / total) * 100));
  const midPct = Math.max(0, Math.min(100, (((range.lo + range.hi) / 2 - ref.lo) / total) * 100));

  const rows = game.box.items
    .map((item) => ({ item, k: knowledge[item.id], attrs: attrCount(knowledge[item.id]) }))
    .filter((r) => r.attrs > 0);

  return (
    <section className="panel val-panel" aria-label="估值罗盘">
      <header className="panel-head">
        <h3>
          估值罗盘<span className="panel-sub">线索越多，区间越窄</span>
        </h3>
        <span className={`chip${shrink > 0 ? ' chip-gold' : ''}`}>已收缩 {Math.round(shrink * 100)}%</span>
      </header>

      <div className="val-current">
        <span className="lbl">当前估值区间</span>
        <div className="val-range">
          <b>{fmtMoney(range.lo)}</b>
          <span className="val-dash">—</span>
          <b>{fmtMoney(range.hi)}</b>
        </div>
      </div>

      <div className="val-bar" aria-hidden="true">
        <div className="val-bar-track" />
        <motion.div
          className="val-bar-fill"
          initial={false}
          animate={{ left: `${leftPct}%`, width: `${widthPct}%` }}
          transition={reduceMotion ? { duration: 0 } : { duration: 0.5, ease: 'easeOut' }}
        />
        <motion.div
          className="val-bar-mid"
          initial={false}
          animate={{ left: `${midPct}%` }}
          transition={reduceMotion ? { duration: 0 } : { duration: 0.5, ease: 'easeOut' }}
        />
      </div>
      <div className="val-scale">
        <span>{fmtMoney(ref.lo)}</span>
        <span className="val-mid-label">中值 {fmtMoney(midOf(range))}</span>
        <span>{fmtMoney(ref.hi)}</span>
      </div>
      <div className="val-width">
        参考区间 <b>{fmtMoney(ref.lo)} – {fmtMoney(ref.hi)}</b> · 区间宽度 <b>{fmtMoney(widthOf(range))}</b>
      </div>

      <div className="val-items">
        {rows.length === 0 ? (
          <p className="empty-note">
            尚未掌握任何藏品线索。购买个人线索、留意共享线索，或在珍贵线索拍卖中出手——每一条线索都会收缩上面的区间。
          </p>
        ) : (
          rows.map(({ item, k, attrs }) => {
            const est = estimateItemRange(game.venue, k);
            return (
              <div className="val-item" key={item.id}>
                <div className="val-item-head">
                  <span className="val-item-id">{item.id} 号藏品</span>
                  {k?.quality ? <span className={`attr-chip q-${k.quality}`}>品质 {k.quality}</span> : null}
                  {k?.category ? <span className="attr-chip">{CATEGORY_NAME[k.category]}</span> : null}
                  {k?.cells ? <span className="attr-chip">轮廓 {k.size} 格</span> : null}
                  {!(phase === 'REVEAL' || phase === 'SETTLEMENT') && !k?.cells ? <span className="attr-chip is-weak">位置未定位</span> : null}
                  {attrs === 1 ? <span className="attr-chip is-weak">1 / 2 项</span> : null}
                </div>
                {est ? (
                  <div className="val-item-est">
                    单品估价 <b>{fmtMoney(est.lo)} – {fmtMoney(est.hi)}</b>
                  </div>
                ) : (
                  <div className="val-item-hint">再集齐 1 项属性即可获得单品估价</div>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
