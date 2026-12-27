import { motion } from 'framer-motion';
import type { CSSProperties } from 'react';
import { catalogById, catalogIconUrl } from '../data/catalogItems';
import { CATEGORY_GLYPH, GRID_CELLS, GRID_COLS, GRID_ROWS, HUMAN_ID, QUALITY_NAME } from '../engine/constants';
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
 * 7×6 盲盒格子图（图鉴版）：
 * - 未定位格显示暗色十字底纹；轮廓已定位的藏品合并成一张跨格卡显示真实位置与尺寸；
 * - 揭晓时每件藏品展示本地图鉴图标、品质色底与真实价值。
 */
export function BlindBoxGrid() {
  const game = useGameStore((s) => s.game);
  const phase = useGameStore((s) => s.phase);
  const reduceMotion = useGameStore((s) => s.settings.reduceMotion);
  if (!game) return null;

  const knowledge: Knowledge = game.knowledge[game.selfId ?? HUMAN_ID] ?? {};
  const revealAll = phase === 'REVEAL' || phase === 'SETTLEMENT';

  const locatedIds = new Set<number>();
  for (const [key, ik] of Object.entries(knowledge)) {
    if (ik.cells && ik.cells.length > 0) locatedIds.add(Number(key));
  }
  const locatedCount = locatedIds.size;

  const foreground: BoxItem[] = revealAll ? game.box.items : game.box.items.filter((it) => locatedIds.has(it.id));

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
      <div
        className={`box-grid${revealAll ? ' is-revealed-all' : ''}`}
        style={{
          gridTemplateColumns: `repeat(${GRID_COLS}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${GRID_ROWS}, minmax(0, 1fr))`,
        }}
        role="img"
        aria-label={`盲盒 ${GRID_COLS}×${GRID_ROWS} 网格，共 ${game.box.items.length} 件藏品，已定位 ${locatedCount} 件`}
      >
        {Array.from({ length: GRID_CELLS }, (_, cell) => {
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
          const area = span.w * span.h;
          if (revealAll) {
            const cat = catalogById(item.catalogId);
            return (
              <motion.div
                key={`item-${item.id}`}
                className={`box-cell box-cell-span is-revealed q-${item.quality}${area <= 2 ? ' is-tiny' : ''}`}
                style={style}
                initial={reduceMotion ? false : { opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: reduceMotion ? 0 : Math.min(0.4, (item.cells[0] ?? 0) * 0.012), duration: 0.25, ease: 'easeOut' }}
                title={`${item.name} · ${QUALITY_NAME[item.quality]} · ${item.w}×${item.h} · 真实价值 ${fmtMoney(item.value)}`}
              >
                <span className="cell-q-tag">{item.quality}</span>
                {cat ? <img className="cell-icon" src={catalogIconUrl(cat.icon)} alt={item.name} draggable={false} /> : <span className="cell-glyph">{CATEGORY_GLYPH[item.category]}</span>}
                {area >= 2 ? <span className="cell-value">{fmtCompact(item.value)}</span> : null}
              </motion.div>
            );
          }

          const k = knowledge[item.id] ?? {};
          const iconCat = k.catalogId ? catalogById(k.catalogId) : undefined;
          return (
            <motion.div
              key={`loc-${item.id}`}
              className={`box-cell box-cell-span is-known is-located-card${k.quality ? ` q-${k.quality}` : ' q-unknown'}${area <= 2 ? ' is-tiny' : ''}`}
              style={style}
              initial={reduceMotion ? false : { opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              title={`${item.id} 号藏品（已定位：${span.w}×${span.h}）${iconCat ? ` · ${iconCat.name}` : ''}`}
            >
              {iconCat ? (
                <img className="cell-icon" src={catalogIconUrl(iconCat.icon)} alt={iconCat.name} draggable={false} />
              ) : (
                <span className="cell-glyph">{k.category ? CATEGORY_GLYPH[k.category] : '◇'}</span>
              )}
              <span className="cell-meta">{span.w}×{span.h}{k.quality ? `·${k.quality}` : ''}</span>
            </motion.div>
          );
        })}
      </div>
    </section>
  );
}
