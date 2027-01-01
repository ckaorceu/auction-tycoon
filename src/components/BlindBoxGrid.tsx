import { motion, useReducedMotion } from 'framer-motion';
import type { CSSProperties } from 'react';
import { catalogById, catalogIconUrl } from '../data/catalogItems';
import { CATEGORY_GLYPH, GRID_CELLS, GRID_COLS, GRID_ROWS, HUMAN_ID, QUALITY_NAME } from '../engine/constants';
import type { Knowledge } from '../engine/types';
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
 * 7×6 盲盒格子图（编号对位·防位置泄露版）：
 * - 未定位藏品只在箱下「待定位编号栏」显示 N 号编号牌，绝不把编号牌放在真实左上角泄露位置；
 * - 只有轮廓/完整身份线索揭示位置后，对应编号的藏品才在箱内真实 w×h 位置展开并点亮编号；
 * - 已知品质立即染品质色，已知品类显示品类字，完整身份显示图鉴图标，价值线索直接标出精确价；
 * - 外框 1~7 列、1~6 行刻度与网格 gap 严格对齐，揭晓时全部藏品摊开图鉴图标与真实价值。
 */
export function BlindBoxGrid() {
  const game = useGameStore((s) => s.game);
  const phase = useGameStore((s) => s.phase);
  const reduceMotion = useGameStore((s) => s.settings.reduceMotion);
  const prefersReducedMotion = useReducedMotion();
  const motionOff = reduceMotion || prefersReducedMotion;
  const openModal = useGameStore((s) => s.openModal);
  if (!game) return null;

  const knowledge: Knowledge = game.knowledge[game.selfId ?? HUMAN_ID] ?? {};
  const revealAll = phase === 'REVEAL' || phase === 'SETTLEMENT';

  let locatedCount = 0;
  for (const it of game.box.items) {
    const ik = knowledge[it.id];
    if (ik?.cells && ik.cells.length > 0) locatedCount++;
  }

  const coveredCells = new Set<number>();
  if (!revealAll) {
    for (const it of game.box.items) {
      const ik = knowledge[it.id];
      if (ik?.cells) for (const c of ik.cells) coveredCells.add(c);
    }
  }

  const unlocated = game.box.items.filter((it) => {
    const ik = knowledge[it.id];
    return !(ik?.cells && ik.cells.length > 0);
  });

  return (
    <section className="panel box-panel" aria-label="盲盒格子图">
      <header className="panel-head">
        <h3>
          盲盒格子图<span className="panel-sub">{GRID_COLS}×{GRID_ROWS} 格 · 共 {game.box.items.length} 件</span>
        </h3>
        {revealAll ? (
          <span className="chip chip-gold">已全部揭晓</span>
        ) : (
          <span className="chip">已定位 {locatedCount} / {game.box.items.length}</span>
        )}
      </header>

      <div className="box-ruler-wrap">
        <div className="box-ruler-corner" aria-hidden="true">行/列</div>
        <div className="box-ruler-cols" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${GRID_COLS}, minmax(0, 1fr))` }}>
          {Array.from({ length: GRID_COLS }, (_, i) => <span key={`c-${i}`}>{i + 1}</span>)}
        </div>
        <div className="box-ruler-rows" aria-hidden="true" style={{ gridTemplateRows: `repeat(${GRID_ROWS}, minmax(0, 1fr))` }}>
          {Array.from({ length: GRID_ROWS }, (_, i) => <span key={`r-${i}`}>{i + 1}</span>)}
        </div>

        <div
          className={`box-grid${revealAll ? ' is-revealed-all' : ''}`}
          style={{
            gridTemplateColumns: `repeat(${GRID_COLS}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${GRID_ROWS}, minmax(0, 1fr))`,
          }}
          role="img"
          aria-label={`盲盒 ${GRID_COLS}×${GRID_ROWS} 网格，已定位 ${revealAll ? game.box.items.length : locatedCount} 件藏品`}
        >
          {Array.from({ length: GRID_CELLS }, (_, cell) => {
            const covered = revealAll
              ? game.box.items.some((it) => it.cells.includes(cell))
              : coveredCells.has(cell);
            return (
              <div
                key={`bg-${cell}`}
                aria-hidden="true"
                className={`box-cell box-cell-bg${covered ? ' is-filled-bg' : ''}`}
                style={{ gridColumn: `${(cell % GRID_COLS) + 1} / span 1`, gridRow: `${Math.floor(cell / GRID_COLS) + 1} / span 1` }}
              />
            );
          })}

          {game.box.items.map((item) => {
            const k = knowledge[item.id] ?? {};

            if (revealAll) {
              const span = itemSpan(item.cells);
              const style: CSSProperties = { gridColumn: `${span.col} / span ${span.w}`, gridRow: `${span.row} / span ${span.h}` };
              const area = span.w * span.h;
              const cat = catalogById(item.catalogId);
              return (
                <motion.div
                  key={`item-${item.id}`}
                  className={`box-cell box-cell-span is-revealed q-${item.quality}${area <= 2 ? ' is-tiny' : ''}`}
                  style={style}
                  layout
                  initial={motionOff ? false : { opacity: 0, scale: 0.88, y: 8 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  transition={
                    reduceMotion
                      ? { duration: 0 }
                      : {
                          type: 'spring',
                          stiffness: 360,
                          damping: 28,
                          mass: 0.72,
                          delay: Math.min(
                            0.24,
                            Math.floor((item.cells[0] ?? 0) / GRID_COLS) * 0.026 +
                              ((item.cells[0] ?? 0) % GRID_COLS) * 0.008,
                          ),
                        }
                  }
                  title={`${item.id} 号 · ${item.name} · ${QUALITY_NAME[item.quality]} · ${item.w}×${item.h} · ${fmtMoney(item.value)}`}
                >
                  <span className="cell-id-badge">{item.id}号</span>
                  <span className="cell-q-tag">{item.quality}</span>
                  {cat ? <img className="cell-icon" src={catalogIconUrl(cat.icon)} alt={item.name} loading="lazy" decoding="async" draggable={false} /> : <span className="cell-glyph">{CATEGORY_GLYPH[item.category]}</span>}
                  {area >= 2 ? <span className="cell-value">{fmtCompact(item.value)}</span> : null}
                </motion.div>
              );
            }

            const knownCells = k.cells && k.cells.length > 0 ? k.cells : null;
            if (!knownCells) return null;

            const span = itemSpan(knownCells);
            const style: CSSProperties = { gridColumn: `${span.col} / span ${span.w}`, gridRow: `${span.row} / span ${span.h}` };
            const area = span.w * span.h;
            const iconCat = k.catalogId ? catalogById(k.catalogId) : undefined;
            return (
              <motion.div
                key={`item-${item.id}`}
                className={`box-cell box-cell-span is-known is-located-card${k.quality ? ` q-${k.quality}` : ' q-unknown'}${area <= 2 ? ' is-tiny' : ''}`}
                style={style}
                layout
                initial={motionOff ? false : { opacity: 0, scale: 0.94, y: 5 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={
                  reduceMotion
                    ? { duration: 0 }
                    : { type: 'spring', stiffness: 380, damping: 30, mass: 0.7 }
                }
                title={`${item.id} 号藏品（已定位：${span.w}×${span.h}，第${span.row}~${span.row + span.h - 1}行第${span.col}~${span.col + span.w - 1}列）${iconCat ? ` · ${iconCat.name}` : ''}`}
              >
                <span className="cell-id-badge">{item.id}号</span>
                {k.quality ? <span className="cell-q-tag">{k.quality}</span> : null}
                {iconCat ? (
                  <img className="cell-icon" src={catalogIconUrl(iconCat.icon)} alt={iconCat.name} loading="lazy" decoding="async" draggable={false} />
                ) : (
                  <span className="cell-glyph">{k.category ? CATEGORY_GLYPH[k.category] : '◇'}</span>
                )}
                {k.exactPrice !== undefined && k.catalogId === undefined ? (
                  <span className="cell-exact-price">{fmtCompact(k.exactPrice)}</span>
                ) : (
                  <span className="cell-meta">{span.w}×{span.h}</span>
                )}
              </motion.div>
            );
          })}
        </div>
      </div>

      {!revealAll && unlocated.length > 0 ? (
        <div className="anchor-dock" aria-label="待定位编号栏">
          <span className="anchor-dock-label" title="未定位藏品的编号牌在此停靠，买到轮廓线索后会在网格真实位置展开">
            待定位
          </span>
          <div className="anchor-dock-chips">
            {unlocated.map((item) => {
              const k = knowledge[item.id] ?? {};
              const cleanSub = k.exactPrice !== undefined
                ? fmtCompact(k.exactPrice)
                : k.quality
                  ? `${k.quality}级`
                  : k.category
                    ? CATEGORY_GLYPH[k.category]
                    : '';
              return (
                <button
                  key={`dock-${item.id}`}
                  type="button"
                  data-item-id={item.id}
                  className={`anchor-chip${k.quality ? ` q-${k.quality}` : ''}`}
                  title={`${item.id} 号藏品编号牌（位置未定位：获得轮廓线索后揭晓所在行列与宽×高）${k.quality ? ` · 品质 ${QUALITY_NAME[k.quality]}` : ''}${k.exactPrice !== undefined ? ` · 精确价值 ${fmtMoney(k.exactPrice)}` : ''}`}
                  onClick={() => openModal('clues')}
                >
                  <b>{item.id}号</b>
                  {cleanSub ? <small>{cleanSub}</small> : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
}
