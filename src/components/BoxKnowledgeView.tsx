import { CATEGORY_IDS, CATEGORY_NAME, HUMAN_ID, QUALITY_COLOR_NAME, QUALITY_IDS } from '../engine/constants';
import type { CategoryId, QualityId } from '../engine/types';
import { hasBoxKnowledge } from '../engine/valuation';
import { useGameStore } from '../store/gameStore';
import { fmtMoney } from '../utils/format';

/**
 * 盒级账簿 / 聚合线索知识展示（全仓概况、品质账簿、品类账簿、定格估价）：
 * 供估值罗盘、单品明细弹窗与线索记录弹窗共用，确保只买「均价/总账/清点」类线索时也能完整看到结果。
 */
export function BoxKnowledgeView() {
  const game = useGameStore((s) => s.game);
  if (!game) return null;
  const myId = game.selfId ?? HUMAN_ID;
  const bk = game.boxKnowledge?.[myId];
  if (!hasBoxKnowledge(bk) || !bk) return null;

  const itemCount = game.box.items.length;
  const exactTotal =
    bk.totalCells !== undefined && bk.avgCellPrice !== undefined ? bk.avgCellPrice * bk.totalCells : undefined;
  const approxItemTotal = bk.avgItemPrice !== undefined && itemCount > 0 ? bk.avgItemPrice * itemCount : undefined;
  const qEntries = QUALITY_IDS.map((q) => [q, bk.qualityStats?.[q]] as const).filter(
    (pair): pair is readonly [QualityId, NonNullable<typeof pair[1]>] => Boolean(pair[1] && Object.keys(pair[1]).length > 0),
  );
  const cEntries = CATEGORY_IDS.map((c) => [c, bk.categoryStats?.[c as CategoryId]] as const).filter(
    (pair): pair is readonly [CategoryId, NonNullable<typeof pair[1]>] => Boolean(pair[1] && Object.keys(pair[1]).length > 0),
  );
  const sizeEntries = Object.entries(bk.sizeAvgPrice ?? {});

  return (
    <div className="box-knowledge-view">
      <div className="record-row record-row-box">
        <span className="record-id">全仓情报</span>
        <span className="record-attrs">
          {bk.totalCells !== undefined ? <span className="attr-chip q-B">总占格 {bk.totalCells} 格</span> : null}
          {bk.avgCellPrice !== undefined ? <span className="attr-chip q-S">每格均价 {fmtMoney(bk.avgCellPrice)}</span> : null}
          {bk.avgItemPrice !== undefined ? <span className="attr-chip q-S">平均单价 {fmtMoney(bk.avgItemPrice)}</span> : null}
          {bk.maxQuality !== undefined ? (
            <span className={`attr-chip q-${bk.maxQuality}`}>最高品质 {bk.maxQuality}（{QUALITY_COLOR_NAME[bk.maxQuality]}）</span>
          ) : null}
          {exactTotal !== undefined ? <span className="attr-chip q-Z">精算总价≈{fmtMoney(exactTotal)}</span> : null}
          {exactTotal === undefined && approxItemTotal !== undefined ? (
            <span className="attr-chip q-A">按均价×{itemCount}件≈{fmtMoney(approxItemTotal)}</span>
          ) : null}
        </span>
      </div>

      {qEntries.length > 0 ? (
        <div className="record-row record-row-box">
          <span className="record-id">品质账簿</span>
          <span className="record-attrs">
            {qEntries.map(([q, st]) => {
              const parts: string[] = [];
              if (st.count !== undefined) parts.push(`${st.count} 件`);
              if (st.totalCells !== undefined) parts.push(`${st.totalCells} 格`);
              if (st.totalValue !== undefined) parts.push(`总账 ${fmtMoney(st.totalValue)}`);
              if (st.avgPrice !== undefined) parts.push(`均价 ${fmtMoney(st.avgPrice)}`);
              return (
                <span key={q} className={`attr-chip q-${q}`}>
                  {QUALITY_COLOR_NAME[q]}（{q}）：{parts.join(' · ')}
                </span>
              );
            })}
          </span>
        </div>
      ) : null}

      {cEntries.length > 0 ? (
        <div className="record-row record-row-box">
          <span className="record-id">品类账簿</span>
          <span className="record-attrs">
            {cEntries.map(([cat, st]) => {
              const parts: string[] = [];
              if (st.count !== undefined) parts.push(`${st.count} 件`);
              if (st.totalValue !== undefined) parts.push(`总账 ${fmtMoney(st.totalValue)}`);
              if (st.avgPrice !== undefined) parts.push(`均价 ${fmtMoney(st.avgPrice)}`);
              return (
                <span key={cat} className="attr-chip">
                  {CATEGORY_NAME[cat]}：{parts.join(' · ')}
                </span>
              );
            })}
          </span>
        </div>
      ) : null}

      {sizeEntries.length > 0 ? (
        <div className="record-row record-row-box">
          <span className="record-id">定格估价</span>
          <span className="record-attrs">
            {sizeEntries.map(([sz, price]) => (
              <span key={sz} className="attr-chip q-B">
                {sz} 格档均价 {fmtMoney(price)}
              </span>
            ))}
          </span>
        </div>
      ) : null}
    </div>
  );
}
