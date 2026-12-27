import { catalogById } from '../data/catalogItems';
import { CATEGORY_NAME, HUMAN_ID } from '../engine/constants';
import type { Knowledge } from '../engine/types';
import { attrCount, estimateItemRange } from '../engine/valuation';
import { useGameStore } from '../store/gameStore';
import { fmtMoney } from '../utils/format';

/** 各藏品已知属性与单品估价明细列表（供估值罗盘内联显示及单品明细弹窗共用） */
export function ValItemsList() {
  const game = useGameStore((s) => s.game);
  const phase = useGameStore((s) => s.phase);
  if (!game) return null;
  const knowledge: Knowledge = game.knowledge[game.selfId ?? HUMAN_ID] ?? {};
  const revealAll = phase === 'REVEAL' || phase === 'SETTLEMENT';
  const rows = game.box.items
    .map((item) => ({ item, k: knowledge[item.id], attrs: attrCount(knowledge[item.id]) }))
    .filter((r) => r.attrs > 0);

  return (
    <div className="val-items">
      {rows.length === 0 ? (
        <p className="empty-note">
          尚未掌握任何藏品线索。购买个人线索、留意共享线索，或在珍贵线索拍卖中出手——每一条线索都会收缩估值区间。
        </p>
      ) : (
        rows.map(({ item, k, attrs }) => {
          const est = estimateItemRange(game.venue, k);
          const knownItem = revealAll || k?.catalogId !== undefined ? (catalogById(item.catalogId) ?? { name: item.name }) : undefined;
          return (
            <div className="val-item" key={item.id}>
              <div className="val-item-head">
                <span className="val-item-id">{knownItem ? `${item.id} 号 · ${knownItem.name}` : `${item.id} 号藏品`}</span>
                {k?.quality ? <span className={`attr-chip q-${k.quality}`}>品质 {k.quality}</span> : null}
                {k?.category ? <span className="attr-chip">{CATEGORY_NAME[k.category]}</span> : null}
                {k?.cells ? <span className="attr-chip">轮廓 {k.w ?? ''}×{k.h ?? ''}</span> : null}
                {!k?.cells && k?.size !== undefined ? <span className="attr-chip">占格 {k.size} 格</span> : null}
                {k?.exactPrice !== undefined ? <span className="attr-chip q-S">{fmtMoney(k.exactPrice)}</span> : null}
                {k?.catalogId !== undefined ? <span className="attr-chip q-Z">身份已知</span> : null}
                {!revealAll && !k?.cells ? <span className="attr-chip is-weak">位置未定位</span> : null}
                {attrs === 1 ? <span className="attr-chip is-weak">再集 1 项出估价</span> : null}
              </div>
              {est ? (
                <div className="val-item-est">
                  单品估价 <b>{fmtMoney(est.lo)} – {fmtMoney(est.hi)}</b>
                </div>
              ) : (
                <div className="val-item-hint">再集齐 1 项属性（品质 / 品类 / 轮廓任一）即可获得单品估价</div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
