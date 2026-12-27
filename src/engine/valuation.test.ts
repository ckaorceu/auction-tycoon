import { describe, expect, it } from 'vitest';
import { generateBlindBox } from './blindbox';
import { applyFactToKnowledge, knowsFact } from './clues';
import { VENUES, VENUE_IDS, WAN } from './constants';
import { createRng } from './rng';
import type { Knowledge, VenueId } from './types';
import {
  attrCount,
  boxMoments,
  estimateItemRange,
  estimateRange,
  rangeContains,
  shrinkRatio,
  valuationMid,
  widthOf,
} from './valuation';

function knowledgeWith(box: ReturnType<typeof generateBlindBox>, factIds: string[]): Knowledge {
  let k: Knowledge = {};
  for (const id of factIds) k = applyFactToKnowledge(box, k, id);
  return k;
}

describe('valuation 估值区间', () => {
  it('没有线索时，估值区间恰好等于场次参考区间', () => {
    for (const venue of VENUE_IDS) {
      const box = generateBlindBox(venue, 1234);
      const range = estimateRange(venue, box.items.length, {});
      expect(range).toEqual(VENUES[venue].refRange);
    }
  });

  it('任意线索子集下：模型硬边界恒包含真值；估值区间落在参考区间内，并以高概率（≥ 90%）包含真值', () => {
    let total = 0;
    let contained = 0;
    for (const venue of VENUE_IDS) {
      for (let seed = 1; seed <= 12; seed++) {
        const box = generateBlindBox(venue, seed * 104729);
        const rng = createRng(`val-${venue}-${seed}`);
        const ref = VENUES[venue].refRange;
        for (let trial = 0; trial < 6; trial++) {
          const subset = rng.shuffle(box.facts.map((f) => f.id)).slice(0, rng.int(0, box.facts.length));
          const k = knowledgeWith(box, subset);
          const range = estimateRange(venue, box.items.length, k);
          expect(rangeContains(ref, range)).toBe(true);
          // 硬边界（最坏情况界）必须 100% 包含真值
          const { hardLo, hardHi } = boxMoments(venue, box.items.length, k);
          expect(box.totalValue).toBeGreaterThanOrEqual(hardLo);
          expect(box.totalValue).toBeLessThanOrEqual(hardHi);
          total += 1;
          if (box.totalValue >= range.lo && box.totalValue <= range.hi) contained += 1;
        }
      }
    }
    expect(total).toBe(216);
    expect(contained / total).toBeGreaterThanOrEqual(0.9);
  });

  it('线索越多区间越窄：逐条加入线索，区间整体显著收缩且不会大幅变宽', () => {
    const venue: VenueId = 'nouveau';
    const box = generateBlindBox(venue, 998877);
    const ref = VENUES[venue].refRange;
    const order = [
      ...box.facts.filter((f) => f.kind === 'quality'),
      ...box.facts.filter((f) => f.kind === 'footprint'),
      ...box.facts.filter((f) => f.kind === 'category'),
    ];
    let prev = estimateRange(venue, box.items.length, {});
    let k: Knowledge = {};
    expect(prev).toEqual(ref);
    let widenedSteps = 0;
    for (const fact of order) {
      k = applyFactToKnowledge(box, k, fact.id);
      const next = estimateRange(venue, box.items.length, k);
      expect(rangeContains(ref, next)).toBe(true);
      // 线索平移允许小幅波动（截尾分位模型实测单步最高约 1.30 倍），绝不允许大幅扩张
      expect(widthOf(next)).toBeLessThanOrEqual(widthOf(prev) * 1.35 + WAN);
      if (widthOf(next) > widthOf(prev)) widenedSteps += 1;
      prev = next;
    }
    // 非身份三类线索集齐后区间明显收窄（实测剩余宽比约 0.432）
    expect(shrinkRatio(prev, ref)).toBeGreaterThan(0.5);
    expect(widthOf(prev)).toBeLessThan(widthOf(ref) * 0.45);
    expect(widenedSteps).toBeLessThanOrEqual(5);
    // 继续拿完整身份线索后：区间收敛到真值所在极窄区间（≤1 万取整网格），模型硬边界全程 100% 含真值
    for (const f of box.facts.filter((x) => x.kind === 'identity')) k = applyFactToKnowledge(box, k, f.id);
    const exact = estimateRange(venue, box.items.length, k);
    expect(widthOf(exact)).toBeLessThanOrEqual(WAN);
    expect(box.totalValue).toBeGreaterThanOrEqual(exact.lo);
    expect(box.totalValue).toBeLessThanOrEqual(exact.hi);
    // 只掌握品质线索时已能明显收窄
    const qualityOnly = knowledgeWith(box, box.facts.filter((f) => f.kind === 'quality').map((f) => f.id));
    const qRange = estimateRange(venue, box.items.length, qualityOnly);
    expect(widthOf(qRange)).toBeLessThan(widthOf(ref));
  });

  it('只掌握同一属性时品质线索收缩优于品类与轮廓，且区间窄于参考区间', () => {
    const venue: VenueId = 'tycoon';
    const box = generateBlindBox(venue, 555);
    const ref = VENUES[venue].refRange;
    const qualityK = knowledgeWith(box, box.facts.filter((f) => f.kind === 'quality').map((f) => f.id));
    const categoryK = knowledgeWith(box, box.facts.filter((f) => f.kind === 'category').map((f) => f.id));
    const footprintK = knowledgeWith(box, box.facts.filter((f) => f.kind === 'footprint').map((f) => f.id));
    const q = estimateRange(venue, box.items.length, qualityK);
    const c = estimateRange(venue, box.items.length, categoryK);
    const f = estimateRange(venue, box.items.length, footprintK);
    expect(widthOf(q)).toBeLessThan(widthOf(c));
    expect(widthOf(q)).toBeLessThan(widthOf(f));
    expect(widthOf(q)).toBeLessThan(widthOf(ref) * 0.92);
  });

  it('单件藏品集齐任意两项属性才能获得估价区间', () => {
    const venue: VenueId = 'nouveau';
    const box = generateBlindBox(venue, 4242);
    const item = box.items[0]!;
    const cat = `${item.id}:category`;
    const qual = `${item.id}:quality`;
    const foot = `${item.id}:footprint`;

    expect(estimateItemRange(venue, undefined)).toBeNull();
    expect(estimateItemRange(venue, knowledgeWith(box, [cat])[item.id])).toBeNull();
    expect(estimateItemRange(venue, knowledgeWith(box, [qual])[item.id])).toBeNull();
    expect(attrCount(knowledgeWith(box, [cat, foot])[item.id])).toBe(2);

    for (const pair of [
      [cat, qual],
      [cat, foot],
      [qual, foot],
    ]) {
      const k = knowledgeWith(box, pair);
      const est = estimateItemRange(venue, k[item.id]);
      expect(est).not.toBeNull();
      expect(item.value).toBeGreaterThanOrEqual(est!.lo);
      expect(item.value).toBeLessThanOrEqual(est!.hi);
    }
    // 三项齐全时区间最窄
    const two = estimateItemRange(venue, knowledgeWith(box, [cat, qual])[item.id])!;
    const three = estimateItemRange(venue, knowledgeWith(box, [cat, qual, foot])[item.id])!;
    expect(widthOf(three)).toBeLessThanOrEqual(widthOf(two));
  });

  it('knowsFact 与估值一致，valuedMid 落在区间内并按万取整', () => {
    const venue: VenueId = 'mass';
    const box = generateBlindBox(venue, 31);
    const fact = box.facts.find((f) => f.kind === 'quality')!;
    expect(knowsFact({}, fact)).toBe(false);
    const k = applyFactToKnowledge(box, {}, fact.id);
    expect(knowsFact(k, fact)).toBe(true);
    const range = estimateRange(venue, box.items.length, k);
    const mid = valuationMid(venue, box.items.length, k);
    expect(mid).toBeGreaterThanOrEqual(range.lo);
    expect(mid).toBeLessThanOrEqual(range.hi);
    expect(mid % WAN).toBe(0);
  });
});
