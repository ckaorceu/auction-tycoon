import { describe, expect, it } from 'vitest';
import { generateBlindBox } from './blindbox';
import {
  applyClueBid,
  applyFactToKnowledge,
  drawPersonalOffers,
  drawPreciousLots,
  drawSharedClue,
  finalizeClueAuction,
  knowsFact,
  learnFact,
  lotMinBid,
  parseFactId,
  playerLeadingLot,
  removeFactsFromPool,
  validateClueBid,
} from './clues';
import { VENUES, VENUE_IDS } from './constants';
import { createRng } from './rng';
import type { ClueAuctionState, ClueOffer, Knowledge, PlayerId, VenueId } from './types';

function makeAuction(lots: ClueOffer[]): ClueAuctionState {
  const ids: PlayerId[] = ['you', 'nangong', 'kafka', 'conservative'];
  return {
    lots: lots.map((o) => ({ ...o, currentBid: 0, leaderId: null })),
    standing: Object.fromEntries(ids.map((id) => [id, null])),
    events: 0,
    finished: false,
  };
}

describe('clues 线索池与抽取', () => {
  it('个人线索候选过滤掉玩家已掌握的事实，且 3 条互不重复、价格符合场次', () => {
    const box = generateBlindBox('nouveau', 2026);
    const venueId: VenueId = 'nouveau';
    const qualityFacts = box.facts.filter((f) => f.kind === 'quality').slice(0, 3);
    let k: Knowledge = {};
    for (const f of qualityFacts) k = applyFactToKnowledge(box, k, f.id);

    const offers = drawPersonalOffers(box.facts, k, venueId, createRng('offers'), 3);
    expect(offers.length).toBe(3);
    expect(new Set(offers.map((o) => o.factId)).size).toBe(3);
    for (const o of offers) {
      const fact = box.facts.find((f) => f.id === o.factId)!;
      expect(knowsFact(k, fact)).toBe(false);
      expect(o.price).toBe(VENUES[venueId].cluePrices[o.grade]);
    }
    // 已知的事实不会出现在候选中
    const knownIds = new Set(qualityFacts.map((f) => f.id));
    expect(offers.some((o) => knownIds.has(o.factId))).toBe(false);
  });

  it('已购买 / 已公示的线索从线索池移除后，不会再进入后续候选', () => {
    const box = generateBlindBox('mass', 77);
    const venueId: VenueId = 'mass';
    const rng = createRng('dedupe');
    const first = drawPersonalOffers(box.facts, {}, venueId, rng, 3);
    const bought = first[0]!;
    const poolAfter = removeFactsFromPool(box.facts, [bought.factId]);
    expect(poolAfter.some((f) => f.id === bought.factId)).toBe(false);
    for (let i = 0; i < 30; i++) {
      const offers = drawPersonalOffers(poolAfter, {}, venueId, rng, 3);
      expect(offers.some((o) => o.factId === bought.factId)).toBe(false);
    }
    // 线索池不会出现重复事实
    expect(new Set(poolAfter.map((f) => f.id)).size).toBe(poolAfter.length);
  });

  it('共享线索优先公示「所有人都还不知道」的事实；珍贵线索尽量三类齐全且知情者少', () => {
    const box = generateBlindBox('nouveau', 404);
    // 让所有玩家都知道所有品质线索
    let kAll: Knowledge = {};
    for (const f of box.facts.filter((x) => x.kind === 'quality')) kAll = applyFactToKnowledge(box, kAll, f.id);
    const pool = box.facts.filter((f) => f.kind !== 'quality');
    const shared = drawSharedClue(pool, [kAll, kAll, kAll, kAll], createRng('shared'));
    expect(shared).not.toBeNull();
    expect(shared!.kind).not.toBe('quality');

    const lots = drawPreciousLots(box.facts, [{}, {}, {}, {}], 'nouveau', createRng('lots'), 3);
    expect(lots.length).toBe(3);
    expect(new Set(lots.map((l) => l.kind)).size).toBe(3);
    expect(new Set(lots.map((l) => l.id)).size).toBe(3);
    for (const l of lots) {
      expect(l.price).toBe(VENUES.nouveau.cluePrices[l.grade]);
      expect(parseFactId(l.factId).kind).toBe(l.kind);
    }
    // 线索池不足 3 条时，不返回重复线索
    const few = drawPreciousLots(box.facts.slice(0, 2), [{}, {}, {}, {}], 'nouveau', createRng('few'), 3);
    expect(few.length).toBe(2);
  });

  it('learnFact 不可变地写入属性；线索文案包含藏品编号与关键信息', () => {
    const box = generateBlindBox('nouveau', 808);
    const item = box.items[0]!;
    const k0: Knowledge = {};
    const k1 = learnFact(k0, item, 'category');
    const k2 = learnFact(k1, item, 'quality');
    expect(k0[item.id]).toBeUndefined();
    expect(k2[item.id]!.category).toBe(item.category);
    expect(k2[item.id]!.quality).toBe(item.quality);
    expect(knowsFact(k2, { itemId: item.id, kind: 'footprint' })).toBe(false);
    const k3 = learnFact(k2, item, 'footprint');
    expect(k3[item.id]!.cells).toEqual(item.cells);
    expect(k3[item.id]!.size).toBe(item.size);
    expect(k3[item.id]!.cells).not.toBe(item.cells); // 拷贝，避免共享引用
  });
});

describe('clues 珍贵线索竞价规则', () => {
  const venueId: VenueId = 'nouveau';
  const lots: ClueOffer[] = [
    { id: 'a', factId: '1:category', kind: 'category', grade: 'common', price: 50_000 },
    { id: 'b', factId: '1:footprint', kind: 'footprint', grade: 'rare', price: 100_000 },
    { id: 'c', factId: '1:quality', kind: 'quality', grade: 'epic', price: 150_000 },
  ];

  it('最低加价：首次出价为起拍价，之后按步长加价', () => {
    let a = makeAuction(lots);
    expect(lotMinBid(venueId, a.lots[0]!)).toBe(50_000);
    expect(lotMinBid(venueId, a.lots[2]!)).toBe(150_000);
    a = applyClueBid(a, venueId, 'you', 'a', 50_000);
    expect(lotMinBid(venueId, a.lots[0]!)).toBe(100_000);
    expect(lotMinBid(venueId, a.lots[1]!)).toBe(100_000);
    expect(playerLeadingLot(a, 'you')?.id).toBe('a');
    expect(a.events).toBe(1);
  });

  it('领先中的玩家不能切换线索、不能对自己加价；被顶掉后可重新选择', () => {
    let a = makeAuction(lots);
    a = applyClueBid(a, venueId, 'you', 'a', 50_000);
    // 领先时不能去顶别的线索
    expect(applyClueBid(a, venueId, 'you', 'b', 100_000)).toBe(a);
    // 不能对自己领先的线索加价
    expect(validateClueBid(a, venueId, 'you', 'a', 100_000, 10_000_000).ok).toBe(false);

    // AI 顶掉玩家：玩家的 standing 被清空，可以重新选择
    a = applyClueBid(a, venueId, 'nangong', 'a', 100_000);
    expect(playerLeadingLot(a, 'you')).toBeNull();
    expect(a.standing['you']).toBeNull();
    expect(a.standing['nangong']).toEqual({ lotId: 'a', amount: 100_000 });
    expect(playerLeadingLot(a, 'nangong')?.id).toBe('a');

    // 南宫已领先，不能切换到 b
    expect(validateClueBid(a, venueId, 'nangong', 'b', 100_000, 10_000_000).ok).toBe(false);

    // 被顶掉的玩家可切换到另一条线索
    a = applyClueBid(a, venueId, 'you', 'b', 100_000);
    expect(playerLeadingLot(a, 'you')?.id).toBe('b');
    expect(a.standing['you']).toEqual({ lotId: 'b', amount: 100_000 });
    // 卡芙卡加价夺回 a，南宫的报价失效
    const a2 = applyClueBid(a, venueId, 'kafka', 'a', 150_000);
    expect(playerLeadingLot(a2, 'kafka')?.id).toBe('a');
    expect(a2.standing['nangong']).toBeNull();
    expect(a2.standing['you']).toEqual({ lotId: 'b', amount: 100_000 });
  });

  it('余额不足、出价低于最低加价、非整数均被拒绝', () => {
    let a = makeAuction(lots);
    expect(validateClueBid(a, venueId, 'you', 'c', 150_000, 149_999)).toEqual({
      ok: false,
      reason: '出价不能超过可用硬币余额',
    });
    expect(validateClueBid(a, venueId, 'you', 'c', 149_999, 10_000_000).ok).toBe(false);
    expect(validateClueBid(a, venueId, 'you', 'c', 150_000.5, 10_000_000).ok).toBe(false);
    expect(validateClueBid(a, venueId, 'you', 'c', 150_000, 150_000).ok).toBe(true);
    a = applyClueBid(a, venueId, 'kafka', 'c', 150_000);
    // kafka 领先 c 后，他人出价必须 ≥ 150_000 + 50_000（步长 5 万）
    expect(validateClueBid(a, venueId, 'you', 'c', 180_000, 10_000_000).ok).toBe(false);
    expect(validateClueBid(a, venueId, 'you', 'c', 200_000, 10_000_000).ok).toBe(true);
  });

  it('线索竞价收尾：每条线索由当前领先者按报价成交，无人出价的线索不成交', () => {
    let a = makeAuction(lots);
    a = applyClueBid(a, venueId, 'you', 'a', 50_000);
    a = applyClueBid(a, venueId, 'kafka', 'b', 100_000);
    a = applyClueBid(a, venueId, 'nangong', 'c', 150_000);
    a = applyClueBid(a, venueId, 'you', 'a', 100_000); // 自己对自己加价应无效
    expect(a.lots.find((l) => l.id === 'a')!.currentBid).toBe(50_000);
    const wins = finalizeClueAuction(a);
    expect(wins.map((w) => [w.lot.id, w.winnerId, w.amount])).toEqual([
      ['a', 'you', 50_000],
      ['b', 'kafka', 100_000],
      ['c', 'nangong', 150_000],
    ]);

    let empty = makeAuction(lots);
    empty = applyClueBid(empty, venueId, 'you', 'a', 50_000);
    empty = applyClueBid(empty, venueId, 'nangong', 'a', 100_000);
    const wins2 = finalizeClueAuction(empty);
    expect(wins2.length).toBe(1);
    expect(wins2[0]!.winnerId).toBe('nangong');
    expect(wins2[0]!.amount).toBe(100_000);
  });

  it('各场次线索价格各不相同，按场次缩放', () => {
    for (const v of VENUE_IDS) {
      expect(VENUES[v].cluePrices.common).toBeLessThan(VENUES[v].cluePrices.rare);
      expect(VENUES[v].cluePrices.rare).toBeLessThan(VENUES[v].cluePrices.epic);
    }
    expect(VENUES.mass.cluePrices.epic).toBeLessThan(VENUES.nouveau.cluePrices.epic);
    expect(VENUES.nouveau.cluePrices.epic).toBeLessThan(VENUES.tycoon.cluePrices.epic);
  });
});
