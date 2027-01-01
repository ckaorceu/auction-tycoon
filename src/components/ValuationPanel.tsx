import { motion } from 'framer-motion';
import { HUMAN_ID, VENUES } from '../engine/constants';
import type { Knowledge } from '../engine/types';
import { attrCount, boxKnowledgeGroupCount, estimateRange, midOf, shrinkRatio, widthOf } from '../engine/valuation';
import { useGameStore } from '../store/gameStore';
import { useCompactLandscape } from '../hooks/useCompactLandscape';
import { fmtMoney } from '../utils/format';
import { ValItemsList } from './ValItemsList';

/** 估值罗盘：参考区间、当前估值区间（随线索收缩）与各藏品估价 */
export function ValuationPanel() {
  const game = useGameStore((s) => s.game);
  const compact = useCompactLandscape();
  const openModal = useGameStore((s) => s.openModal);
  const reduceMotion = useGameStore((s) => s.settings.reduceMotion);
  if (!game) return null;

  const venue = VENUES[game.venue];
  const ref = venue.refRange;
  const myId = game.selfId ?? HUMAN_ID;
  const knowledge: Knowledge = game.knowledge[myId] ?? {};
  // 优先使用 store 维护的单调估值区间（含价值/均价/占格锚点），与顶栏铭牌保持一致
  const range = game.estRange ?? estimateRange(game.venue, game.box.items.length, knowledge, game.boxKnowledge?.[myId]);
  const shrink = shrinkRatio(range, ref);
  const total = Math.max(1, ref.hi - ref.lo);
  const leftPct = Math.max(0, Math.min(100, ((range.lo - ref.lo) / total) * 100));
  const widthPct = Math.max(1.5, Math.min(100 - leftPct, ((range.hi - range.lo) / total) * 100));
  const midPct = Math.max(0, Math.min(100, (((range.lo + range.hi) / 2 - ref.lo) / total) * 100));

  const itemWithClues = game.box.items.filter((item) => attrCount(knowledge[item.id]) > 0).length;
  const bkGroups = boxKnowledgeGroupCount(game.boxKnowledge?.[myId]);

  return (
    <section className="panel val-panel" aria-label="估值罗盘">
      <header className="panel-head">
        <h3>
          估值罗盘<span className="panel-sub">线索越多，区间越窄</span>
        </h3>
        <span className={`chip${shrink > 0 ? ' chip-gold' : ''}`}>已收缩 {Math.round(shrink * 100)}%</span>
      </header>

      <div className="val-current">
        <span className="lbl">{range.lo === range.hi ? '当前估值（精确）' : '当前估值区间'}</span>
        <div className="val-range">
          <b>{fmtMoney(range.lo)}</b>
          {range.lo === range.hi ? null : (
            <>
              <span className="val-dash">—</span>
              <b>{fmtMoney(range.hi)}</b>
            </>
          )}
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

      {compact ? (
        <button type="button" className="btn btn-sm val-detail-btn" onClick={() => openModal('valDetail')}>
          {bkGroups > 0 ? `明细（${itemWithClues}件 · ${bkGroups}组账簿）` : `各藏品明细（${itemWithClues} 件有线索）`} →
        </button>
      ) : (
        <ValItemsList />
      )}
    </section>
  );
}
