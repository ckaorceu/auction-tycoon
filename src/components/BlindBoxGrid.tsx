import { motion } from 'framer-motion';
import { cellOwners } from '../engine/blindbox';
import { CATEGORY_GLYPH, CATEGORY_NAME, GRID_CELLS, HUMAN_ID, QUALITY_NAME } from '../engine/constants';
import type { Knowledge } from '../engine/types';
import { useGameStore } from '../store/gameStore';
import { fmtMoney } from '../utils/format';

/**
 * 4×3 盲盒格子图：
 * - 未揭晓：带呼吸动画的「?」格；
 * - 玩家通过轮廓线索定位的藏品：整组高亮，显示编号与已知属性；
 * - REVEAL / SETTLEMENT 阶段：逐格翻开全部藏品。
 */
export function BlindBoxGrid() {
  const game = useGameStore((s) => s.game);
  const phase = useGameStore((s) => s.phase);
  const reduceMotion = useGameStore((s) => s.settings.reduceMotion);
  if (!game) return null;

  const knowledge: Knowledge = game.knowledge[HUMAN_ID] ?? {};
  const revealAll = phase === 'REVEAL' || phase === 'SETTLEMENT';
  const owners = cellOwners(game.box);
  const knownCellOwner = new Map<number, number>();
  for (const [key, ik] of Object.entries(knowledge)) {
    if (!ik.cells) continue;
    for (const cell of ik.cells) knownCellOwner.set(cell, Number(key));
  }
  const locatedCount = new Set(knownCellOwner.values()).size;
  const cells = Array.from({ length: GRID_CELLS }, (_, i) => i);

  return (
    <section className="panel box-panel" aria-label="盲盒格子图">
      <header className="panel-head">
        <h3>
          盲盒格子图<span className="panel-sub">4×3 · 共 {game.box.items.length} 件藏品</span>
        </h3>
        {revealAll ? (
          <span className="chip chip-gold">已全部揭晓</span>
        ) : (
          <span className="chip">已定位 {locatedCount} / {game.box.items.length}</span>
        )}
      </header>
      <div
        className={`box-grid${revealAll ? ' is-revealed-all' : ''}`}
        role="img"
        aria-label={`盲盒 4×3 网格，共 ${game.box.items.length} 件藏品，已定位 ${locatedCount} 件`}
      >
        {cells.map((cell) => {
          const ownerId = owners[cell] ?? 1;
          const item = game.box.items.find((it) => it.id === ownerId)!;

          if (revealAll) {
            const isLead = item.cells[0] === cell;
            return (
              <motion.div
                key={cell}
                className={`box-cell is-revealed q-${item.quality}${isLead ? ' is-lead' : ''}`}
                initial={reduceMotion ? false : { rotateY: 90, opacity: 0, scale: 0.88 }}
                animate={{ rotateY: 0, opacity: 1, scale: 1 }}
                transition={{ delay: reduceMotion ? 0 : Math.min(0.9, cell * 0.045), duration: 0.34, ease: 'easeOut' }}
                title={`${item.id} 号藏品 · ${CATEGORY_NAME[item.category]} · ${QUALITY_NAME[item.quality]} · ${fmtMoney(item.value)}`}
              >
                <span className="cell-glyph">{CATEGORY_GLYPH[item.category]}</span>
                <span className="cell-meta">
                  {isLead ? `${item.id} 号 · ` : ''}
                  {item.quality}
                </span>
                <span className="cell-value">{fmtMoney(item.value)}</span>
              </motion.div>
            );
          }

          const knownId = knownCellOwner.get(cell);
          if (knownId !== undefined) {
            const k = knowledge[knownId] ?? {};
            const isLead = k.cells !== undefined && k.cells[0] === cell;
            return (
              <div
                key={cell}
                className={`box-cell is-known${k.quality ? ` q-${k.quality}` : ' q-unknown'}`}
                title={`${knownId} 号藏品（已通过轮廓线索定位）`}
              >
                {isLead ? <span className="cell-no">{knownId}</span> : null}
                <span className="cell-glyph">{k.category ? CATEGORY_GLYPH[k.category] : '?'}</span>
                <span className="cell-meta">
                  {k.size ? `${k.size} 格` : ''}
                  {k.quality ? ` · ${k.quality}` : ''}
                </span>
              </div>
            );
          }

          return (
            <div key={cell} className="box-cell is-covered" aria-label="未揭晓的格子">
              <span className="cell-q">?</span>
            </div>
          );
        })}
      </div>
      <p className="box-legend">
        {revealAll
          ? '全部藏品已揭晓：格内为品类代表字、品质与真实价值。'
          : '「?」= 尚未定位的格子；金边格 = 已用轮廓线索定位的藏品。品类 / 品质线索会标注「N 号藏品」，但只有轮廓线索才能确定它在网格中的位置。'}
      </p>
    </section>
  );
}
