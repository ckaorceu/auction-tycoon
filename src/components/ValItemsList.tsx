import { catalogById } from '../data/catalogItems';
import { CATEGORY_NAME, HUMAN_ID } from '../engine/constants';
import type { Knowledge } from '../engine/types';
import { attrCount, boxKnowledgeGroupCount, deriveEffectiveKnowledge, estimateItemRange, hasBoxKnowledge } from '../engine/valuation';
import { useGameStore } from '../store/gameStore';
import { fmtMoney } from '../utils/format';
import { BoxKnowledgeView } from './BoxKnowledgeView';

/** 各藏品已知属性与单品估价明细列表（供估值罗盘内联显示及单品明细弹窗共用；含演绎精确价与盒级账簿展示） */
export function ValItemsList() {
  const game = useGameStore((s) => s.game);
  const phase = useGameStore((s) => s.phase);
  if (!game) return null;
  const myId = game.selfId ?? HUMAN_ID;
  const knowledge: Knowledge = game.knowledge[myId] ?? {};
  const bk = game.boxKnowledge?.[myId];
  const eff = deriveEffectiveKnowledge(game.box.items.length, knowledge, bk);
  const revealAll = phase === 'REVEAL' || phase === 'SETTLEMENT';
  const hasBk = hasBoxKnowledge(bk);
  const bkGroups = boxKnowledgeGroupCount(bk);
  const rows = game.box.items
    .map((item) => {
      const k = eff[item.id];
      return { item, k, attrs: attrCount(k) };
    })
    .filter((r) => r.attrs > 0 || r.k?.exactPrice !== undefined);

  return (
    <div className="val-items-wrap">
      {hasBk ? (
        <section className="val-box-section" aria-label="已掌握的全仓与账簿情报">
          <div className="val-subhead">全仓与账簿情报（{bkGroups} 组）</div>
          <BoxKnowledgeView />
        </section>
      ) : null}

      {rows.length === 0 ? (
        <p className="empty-note">
          {hasBk
            ? '以上盒级情报已计入当前估值区间；再获得单品品质 / 类型 / 轮廓线索即可给出逐件估价。'
            : '尚未掌握任何藏品线索。购买个人线索、留意共享线索，或在珍贵线索拍卖中出手——每一条线索都会收缩估值区间。'}
        </p>
      ) : (
        <>
          {hasBk ? <div className="val-subhead">单品估价明细（{rows.length} 件有线索）</div> : null}
          <div className="val-items">
            {rows.map(({ item, k, attrs }) => {
              const effK = k;
              const est = estimateItemRange(game.venue, effK);
              const knownItem =
                revealAll || effK?.catalogId !== undefined ? catalogById(item.catalogId) ?? { name: item.name } : undefined;
              return (
                <div className="val-item" key={item.id}>
                  <div className="val-item-head">
                    <span className="val-item-id">{knownItem ? `${item.id} 号 · ${knownItem.name}` : `${item.id} 号藏品`}</span>
                    {effK?.quality ? <span className={`attr-chip q-${effK.quality}`}>品质 {effK.quality}</span> : null}
                    {effK?.category ? <span className="attr-chip">{CATEGORY_NAME[effK.category]}</span> : null}
                    {effK?.cells ? (
                      <span className="attr-chip">轮廓 {effK.w ?? ''}×{effK.h ?? ''}</span>
                    ) : effK?.size !== undefined ? (
                      <span className="attr-chip">占格 {effK.size} 格</span>
                    ) : null}
                    {effK?.exactPrice !== undefined ? <span className="attr-chip q-S">精确价 {fmtMoney(effK.exactPrice)}</span> : null}
                    {effK?.catalogId !== undefined ? <span className="attr-chip q-Z">身份已知</span> : null}
                    {!revealAll && !effK?.cells ? <span className="attr-chip is-weak">位置未定位</span> : null}
                    {effK?.exactPrice === undefined && attrs < 2 ? (
                      <span className="attr-chip is-weak">再集 1 项出估价</span>
                    ) : null}
                  </div>
                  {est ? (
                    <div className="val-item-est">
                      {est.lo === est.hi ? (
                        <>
                          单品精确价 <b>{fmtMoney(est.lo)}</b>
                        </>
                      ) : (
                        <>
                          单品估价 <b>{fmtMoney(est.lo)} – {fmtMoney(est.hi)}</b>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="val-item-hint">再集齐 1 项属性（品质 / 品类 / 占格或轮廓任一）即可获得单品估价</div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
