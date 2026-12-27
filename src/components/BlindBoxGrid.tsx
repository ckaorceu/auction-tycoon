import { motion } from 'framer-motion';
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
 * 7×6 盲盒格子图（编号对位版）：
 * - 开局箱内所有 N 件藏品都有可见的「编号牌」，放在其真实左上角锚点格上并标明「N 号」；
 * - 外框带 1~7 列、1~6 行刻度，线索里的「N 号」「第几行第几列」都能在箱子上直接找到；
 * - 已定位（买到轮廓/完整线索）的藏品展开成真实 w×h 跨格卡并标注编号；
 * - 已知品质立即给对应编号牌染品质色，已知品类显示品类字，完整身份显示图鉴图标；
 * - 揭晓时全部藏品摊开图鉴图标与真实价值。
 */
export function BlindBoxGrid() {
  const game = useGameStore((s) => s.game);
  const phase = useGameStore((s) => s.phase);
  const reduceMotion = useGameStore((s) => s.settings.reduceMotion);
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
        <div className="box-ruler-corner" aria-hidden="true">行\列</div>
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
          aria-label={`盲盒 ${GRID_COLS}×${GRID_ROWS} 网格，共 ${game.box.items.length} 件藏品，每件均标有编号`}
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
                  key={`rev-${item.id}`}
                  className={`box-cell box-cell-span is-revealed q-${item.quality}${area <= 2 ? ' is-tiny' : ''}`}
                  style={style}
                  initial={reduceMotion ? false : { opacity: 0, scale: 0.92 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: reduceMotion ? 0 : Math.min(0.4, (item.cells[0] ?? 0) * 0.012), duration: 0.25, ease: 'easeOut' }}
                  title={`${item.id} 号 · ${item.name} · ${QUALITY_NAME[item.quality]} · ${item.w}×${item.h} · ${fmtMoney(item.value)}`}
                >
                  <span className="cell-id-badge">{item.id}号</span>
                  <span className="cell-q-tag">{item.quality}</span>
                  {cat ? <img className="cell-icon" src={catalogIconUrl(cat.icon)} alt={item.name} draggable={false} /> : <span className="cell-glyph">{CATEGORY_GLYPH[item.category]}</span>}
                  {area >= 2 ? <span className="cell-value">{fmtCompact(item.value)}</span> : null}
                </motion.div>
              );
            }

            const knownCells = k.cells && k.cells.length > 0 ? k.cells : null;
            if (knownCells) {
              const span = itemSpan(knownCells);
              const style: CSSProperties = { gridColumn: `${span.col} / span ${span.w}`, gridRow: `${span.row} / span ${span.h}` };
              const area = span.w * span.h;
              const iconCat = k.catalogId ? catalogById(k.catalogId) : undefined;
              return (
                <motion.div
                  key={`loc-${item.id}`}
                  className={`box-cell box-cell-span is-known is-located-card${k.quality ? ` q-${k.quality}` : ' q-unknown'}${area <= 2 ? ' is-tiny' : ''}`}
                  style={style}
                  initial={reduceMotion ? false : { opacity: 0.5, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.22, ease: 'easeOut' }}
                  title={`${item.id} 号藏品（已定位：${span.w}×${span.h}，第${span.row}~${span.row + span.h - 1}行第${span.col}~${span.col + span.w - 1}列）${iconCat ? ` · ${iconCat.name}` : ''}`}
                >
                  <span className="cell-id-badge">{item.id}号</span>
                  {k.quality ? <span className="cell-q-tag">{k.quality}</span> : null}
                  {iconCat ? (
                    <img className="cell-icon" src={catalogIconUrl(iconCat.icon)} alt={iconCat.name} draggable={false} />
                  ) : (
                    <span className="cell-glyph">{k.category ? CATEGORY_GLYPH[k.category] : '◇'}</span>
                  )}
                  <span className="cell-meta">{span.w}×{span.h}</span>
                </motion.div>
              );
            }

            // 未定位：在真实左上角锚点格放 1×1 编号牌（位置公开、w×h 尺寸不泄露）
            const anchor = item.cells[0] ?? 0;
            const r = Math.floor(anchor / GRID_COLS) + 1;
            const c = (anchor % GRID_COLS) + 1;
            const anchorStyle: CSSProperties = { gridColumn: `${c} / span 1`, gridRow: `${r} / span 1` };
            return (
              <motion.div
                key={`anchor-${item.id}`}
                data-item-id={item.id}
                className={`box-cell box-cell-anchor${k.quality ? ` q-${k.quality} has-quality` : ' q-unknown'}${k.category ? ' has-cat' : ''}`}
                style={anchorStyle}
                initial={reduceMotion ? false : { opacity: 0.6 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.2 }}
                title={`${item.id} 号藏品编号牌 · 位于第 ${r} 行第 ${c} 列（未买轮廓前尺寸待揭示）${k.quality ? ` · 品质 ${QUALITY_NAME[k.quality]}` : ''}${k.category ? ' · 品类已知' : ''}`}
              >
                <span className="anchor-id">{item.id}<small>号</small></span>
                <span className="anchor-sub">{k.quality ? `${k.quality}级` : k.category ? `${CATEGORY_GLYPH[k.category]}·已知` : '未定位'}</span>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
