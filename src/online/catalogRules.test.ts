import { describe, expect, it } from 'vitest';
import { generateBlindBox } from '../engine/blindbox';
import { applyFactToKnowledge, knowsFact } from '../engine/clues';
import { applyRoomAction, startRoomMatch, tickRoom } from './mpFlow';
import { projectGameForViewer } from './mpProjection';
import { CLUE_GRADE_OF, CLUE_KIND_LABEL, FINAL_AUCTION_DURATION_MS, VENUES } from '../engine/constants';
import { estimateItemRange, itemRange } from '../engine/valuation';
import { createRoomDoc } from './mpFlow';
import { computeStartPrice } from '../engine/auction';
import type { MpDoc } from './mpTypes';

function makeDoc(venue: 'mass' | 'nouveau' | 'tycoon' = 'mass'): { doc: MpDoc; now: number } {
  const now = 1_800_000_000_000;
  let doc = createRoomDoc({ roomId: 'cat-room', code: 'CAT234', venue, hostUid: 'u1', hostNickname: '甲', seed: 777001, publicSeed: 24680, now });
  for (let i = 0; i < 3; i++) {
    doc.seats[i]!.uid = `u${i + 1}`;
    doc.seats[i]!.isHuman = true;
    doc.seats[i]!.nickname = `玩家${i + 1}`;
    doc.seats[i]!.lastSeenAt = now;
  }
  return { doc, now };
}

describe('图鉴完整线索与自由竞价扩展规则', () => {
  it('完整身份线索直接锁定单件图鉴与价格；其他玩家的投影不含该物品真名与真值', () => {
    const box = generateBlindBox('mass', 777001);
    const item = box.items.find((it) => it.name.length >= 2)!;
    const fact = box.facts.find((f) => f.itemId === item.id && f.kind === 'identity')!;
    expect(CLUE_KIND_LABEL[fact.kind]).toBe('完整线索');
    expect(CLUE_GRADE_OF.identity).toBe('epic');

    const k = applyFactToKnowledge(box, {}, fact.id);
    expect(knowsFact(k, fact)).toBe(true);
    const ir = itemRange('mass', k[item.id]);
    expect(ir.lo).toBe(item.value);
    expect(ir.hi).toBe(item.value);
    expect(estimateItemRange('mass', k[item.id])).toEqual({ lo: item.value, hi: item.value });

    // 构造文档并把 identity 线索作为 p1 已购个人线索，检查 p2 投影不泄露名称
    const { doc: base, now } = makeDoc('mass');
    const st = startRoomMatch(base, 'u1', now);
    if (!st.ok) throw new Error(st.error);
    const doc = st.doc;
    doc.game = { ...doc.game!, box };
    // 投影直接读取 knowledge 与 doc，构造 p1 掌握 identity 的视图测试
    doc.game = {
      ...doc.game,
      knowledge: { ...doc.game.knowledge, p1: k },
    };
    doc.onlinePersonal = {
      p1: { offers: [{ id: 'offer-x', factId: fact.id, kind: fact.kind, grade: fact.grade, price: 1000 }], boughtOfferId: 'offer-x' },
    } as unknown as MpDoc['onlinePersonal'];

    const projP1 = projectGameForViewer(doc, 'p1')!;
    const projP2 = projectGameForViewer(doc, 'p2')!;
    expect(JSON.stringify(projP1)).toContain(item.name);
    expect(JSON.stringify(projP2)).not.toContain(item.name);
    const p2Item = projP2.box.items.find((x) => x.id === item.id)!;
    expect(p2Item.value).toBe(0);
    expect(projP2.box.totalValue).toBe(0);
  });

  it('联机最终拍卖自由竞价：两人无需轮流即可连续出价，领先者不能自加价，倒计时到点自动落槌', () => {
    const { doc: base, now } = makeDoc('mass');
    const started = startRoomMatch(base, 'u1', now);
    if (!started.ok) throw new Error(started.error);
    let doc = started.doc;
    // 直接推进进入最终拍卖：跳完 4 回合个人/共享线索或多次 tick
    let t = now;
    for (let i = 0; i < 200 && doc.phase !== 'FINAL_AUCTION'; i++) {
      t += 50_000;
      const ticked = tickRoom(doc, t);
      doc = ticked.doc;
    }
    expect(doc.phase).toBe('FINAL_AUCTION');
    const fa0 = doc.game!.finalAuction!;
    const start = fa0.startPrice;
    expect(start).toBe(computeStartPrice(doc.game!.box.refRange));

    // p2（座位 2）与 p3（座位 3）不等轮流连续出价
    const r1 = applyRoomAction(doc, 'p2', 'finalBid', { amount: start }, t);
    expect(r1.ok).toBe(true);
    doc = r1.doc;
    const dlBefore = doc.game!.turnDeadline;
    const r2 = applyRoomAction(doc, 'p3', 'finalBid', { amount: start + 100_000 }, t + 100);
    expect(r2.ok).toBe(true);
    doc = r2.doc;
    expect(doc.game!.finalAuction!.highBidderId).toBe('p3');
    expect(doc.game!.turnDeadline).toBe(dlBefore); // 全局 30 秒倒计时不被重置

    // 当前领先者 p3 自加价被拒
    const selfBid = applyRoomAction(doc, 'p3', 'finalBid', { amount: start + 300_000 }, t + 200);
    expect(selfBid.ok).toBe(false);

    // 未到截止时间 tick 不收口；到点 tick 后进入 REVEAL
    const beforeEnd = tickRoom(doc, (dlBefore ?? 0) - 1);
    expect(beforeEnd.doc.phase).toBe('FINAL_AUCTION');
    const afterEnd = tickRoom(doc, (dlBefore ?? 0) + 1);
    expect(afterEnd.changed).toBe(true);
    expect(afterEnd.doc.phase).toBe('REVEAL');
    expect(afterEnd.doc.game!.finalAuction!.finished).toBe(true);
    expect(afterEnd.doc.game!.finalAuction!.winnerId).toBe('p3');
    expect(FINAL_AUCTION_DURATION_MS).toBe(30_000);
    expect(VENUES.mass.itemCountRange[0]).toBeGreaterThanOrEqual(8);
  });
});
