import { motion } from 'framer-motion';
import type { CSSProperties } from 'react';
import { CATEGORY_GLYPH, CATEGORY_NAME, GRID_CELLS, GRID_COLS, HUMAN_ID, QUALITY_NAME } from '../engine/constants';
import type { BoxItem, Knowledge } from '../engine/types';
import { useGameStore } from '../store/gameStore';
import { fmtCompact, fmtMoney } from '../utils/format';

function itemSpan(cells: number[]): { col: number; row: number; w: number; h: number } {
  const cols = cells.map((c) => c % GRID_COLS);
  const rows = cells.map((c) => Math.floor(c / GRID_COLS));
  const minC = Math.min(...cols);
  const minR = Math.min(...rows);
  const w = Math.max(...cols) - minC + 1;
  const h = Math.max(...rows) - minR + 1;
  return { col: minC + 1, row: minR + 1, w, h };
}

/**
 * 4×3 盲盒格子图：
 * - 底层固定 12 个格位（未定位的格子为暗色十字格），网格框线整齐；
 * - 一件藏品只占「一张跨格大卡」：已用轮廓线索定位时按真实形状合并显示；揭晓时每件藏品一张大卡，
 *   编号、品质与价值只显示一次，不会随占格数重复出现。
 */
export function BlindBoxGrid() {
  const game = useGameStore((s) => s.game);
  const phase = useGameStore((s) => s.phase);
  const reduceMotion = useGameStore((s) => s.settings.reduceMotion);
  if (!game) return null;

  const knowledge: Knowledge = game.knowledge[game.selfId ?? HUMAN_ID] ?? {};
  const revealAll = phase === 'REVEAL' || phase === 'SETTLEMENT';
  const cells = Array.from({ length: GRID_CELLS }, (_, i) => i);

  const locatedIds = new Set<number>();
  for (const [key, ik] of Object.entries(knowledge)) {
    if (ik.cells && ik.cells.length > 0) locatedIds.add(Number(key));
  }
  const locatedCount = locatedIds.size;

  const foreground: BoxItem[] = revealAll
    ? game.box.items
    : game.box.items.filter((it) => locatedIds.has(it.id));

  return (
    <section className="panel box-panel" aria-label="盲盒格子图">
      <header className="panel-head">
        <h3>
          盲盒格子图<span className="panel-sub">4×3 格 · 共 {game.box.items.length} 件</span>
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
          const coveredByFront = foreground.some((it) => it.cells.includes(cell));
          return (
            <div
              key={`bg-${cell}`}
              aria-hidden="true"
              className={`box-cell box-cell-bg${!coveredByFront ? ' is-covered' : ''}`}
              style={{ gridColumn: `${(cell % GRID_COLS) + 1} / span 1`, gridRow: `${Math.floor(cell / GRID_COLS) + 1} / span 1` }}
            >
              {!coveredByFront ? <span className="cell-cross" aria-hidden="true" /> : null}
            </div>
          );
        })}

        {foreground.map((item) => {
          const span = itemSpan(item.cells);
          const style: CSSProperties = {
            gridColumn: `${span.col} / span ${span.w}`,
            gridRow: `${span.row} / span ${span.h}`,
          };
          if (revealAll) {
            return (
              <motion.div
                key={`item-${item.id}`}
                className={`box-cell box-cell-span is-revealed q-${item.quality}`}
                style={style}
                initial={reduceMotion ? false : { opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: reduceMotion ? 0 : Math.min(0.5, (item.cells[0] ?? 0) * 0.035), duration: 0.3, ease: 'easeOut' }}
                title={`${item.id} 号藏品 · ${CATEGORY_NAME[item.category]} · ${QUALITY_NAME[item.quality]} · 占 ${item.size} 格 · ${fmtMoney(item.value)}`}
              >
                <span className="cell-no">{item.id}号</span>
                <span className="cell-glyph">{CATEGORY_GLYPH[item.category]}</span>
                <span className="cell-meta">
                  {item.quality} · {item.size}格
                </span>
                <span className="cell-value">{fmtCompact(item.value)}</span>
              </motion.div>
            );
          }

          const k = knowledge[item.id] ?? {};
          return (
            <motion.div
              key={`loc-${item.id}`}
              className={`box-cell box-cell-span is-known is-located-card${k.quality ? ` q-${k.quality}` : ' q-unknown'}`}
              style={style}
              initial={reduceMotion ? false : { opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              title={`${item.id} 号藏品（轮廓线索定位：${k.size ?? item.size} 格）`}
            >
              <span className="cell-no">{item.id}</span>
              <span className="cell-glyph">{k.category ? CATEGORY_GLYPH[k.category] : '◇'}</span>
              <span className="cell-meta">
                {k.size ?? item.size} 格{k.quality ? ` · ${k.quality}` : ''}
              </span>
            </motion.div>
          );
        })}
      </div>
      <p className="box-legend">
        {revealAll
          ? `共 ${game.box.items.length} 件藏品：一张大卡代表一件藏品（跨 N 格即占 N 格），每件价值只计一次。`
          : '暗色十字格 = 位置未知；彩色边框块 = 已通过轮廓线索定位的藏品（占几格连成多大）。品质/品类线索对应的「N 号藏品」在「估值明细 / 线索记录」查看。'}
      </p>
    </section>
  );
}
