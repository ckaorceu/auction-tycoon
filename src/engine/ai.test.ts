import { describe, expect, it } from 'vitest';
import {
  aiEstimate,
  clueWillingness,
  decideClueMarketAction,
  decideEarlyBid,
  decideFinalBid,
  decidePersonalClue,
  finalBidCap,
  knowsFavorite,
} from './ai';
import { createFinalAuction, nextMinBid } from './auction';
import { VENUES, WAN } from './constants';
import { createRng, deriveRng } from './rng';
import type { AiObservation, ClueMarketView, FinalAuctionView, Knowledge, PersonaId } from './types';

function makeObs(over: Partial<AiObservation> = {}): AiObservation {
  const venue = over.venue ?? 'nouveau';
  return {
    selfId: 'nangong',
    persona: 'nangong',
    venue,
    round: 2,
    itemCount: 7,
    refRange: VENUES[venue].refRange,
    knowledge: {},
    coins: 30_000_000,
    cumulative: 0,
    cumulativeRank: 2,
    playerCount: 4,
    aiSkill: VENUES[venue].aiSkill,
    startPrice: 1_800_000,
    clueStep: VENUES[venue].clueStep,
    earlyBidUsed: false,
    earlyBidFee: 300_000,
    earlyBidAffordable: true,
    hostility: 0.5,
    ownCluesAcquired: 0,
    clueSpend: 0,
    clueBudget: 400_000,
    humanId: 'you',
    ...over,
  };
}

function finalView(over: Partial<FinalAuctionView> = {}): FinalAuctionView {
  return {
    startPrice: 1_800_000,
    currentPrice: 1_800_000,
    highBidderId: null,
    nextMinBid: 1_800_000,
    totalBids: 0,
    consecutivePasses: 0,
    totalPassesAllowed: 4,
    bidsUsed: { you: 0, nangong: 0, kafka: 0, conservative: 0 },
    bidChances: 5,
    playerCoins: { you: 3_000_000, nangong: 3_000_000, kafka: 3_000_000, conservative: 3_000_000 },
    playerCumulative: { you: 0, nangong: 0, kafka: 0, conservative: 0 },
    highBidderIsHuman: false,
    ...over,
  };
}

describe('ai AI 估值与心理上限', () => {
  it('出价上限严格等于性格比例 × 自身估值（保守 75% / 卡芙卡 92% / 收藏家 95% / 南宫 96%）', () => {
    const expected: Record<PersonaId, number> = {
      conservative: 0.75,
      kafka: 0.92,
      collector: 0.95,
      nangong: 0.96,
    };
    for (const persona of Object.keys(expected) as PersonaId[]) {
      const obs = makeObs({ persona, selfId: persona });
      const est = aiEstimate(obs);
      // 无任何线索时的期望价值 = 模型先验均值（新贵场 7 件藏品约 450 万），应落在参考区间内
      expect(est.value).toBeGreaterThan(VENUES.nouveau.refRange.lo);
      expect(est.value).toBeLessThan(VENUES.nouveau.refRange.hi);
      expect(est.value % WAN).toBe(0);
      const cap = finalBidCap(obs);
      expect(cap).toBe(Math.floor((est.value * expected[persona]) / WAN) * WAN);
    }
  });

  it('情绪修正：落后时上限比例 +5 个百分点，领先时 −5 个百分点，且不超过可用余额', () => {
    const neutral = makeObs({ persona: 'conservative', selfId: 'conservative', cumulativeRank: 2 });
    const trailing = makeObs({ persona: 'conservative', selfId: 'conservative', cumulativeRank: 4 });
    const leading = makeObs({ persona: 'conservative', selfId: 'conservative', cumulativeRank: 1 });
    const v = aiEstimate(neutral).value;
    // 保守型 75% → 落后 80% / 领先 70%
    expect(finalBidCap(neutral)).toBe(Math.floor((v * 0.75) / WAN) * WAN);
    expect(finalBidCap(trailing)).toBe(Math.floor((v * 0.8) / WAN) * WAN);
    expect(finalBidCap(leading)).toBe(Math.floor((v * 0.7) / WAN) * WAN);
    // 余额封顶
    const broke = makeObs({ persona: 'nangong', coins: 1_234_567 });
    expect(finalBidCap(broke)).toBeLessThanOrEqual(1_234_567);
    expect(finalBidCap(broke) % WAN).toBe(0);
  });

  it('收藏家对已知的心仪品类估值 +20%；敌意只在玩家领先时抬高出价上限', () => {
    const knowledge: Knowledge = { 1: { category: 'jewelry', quality: 'Z' } };
    const nangong = makeObs({ persona: 'nangong', knowledge });
    const collector = makeObs({ persona: 'collector', selfId: 'collector', knowledge, favoriteCategory: 'jewelry' });
    expect(knowsFavorite(collector)).toBe(true);
    expect(aiEstimate(collector).value).toBeGreaterThan(aiEstimate(nangong).value);

    const calm = makeObs({ persona: 'nangong', hostility: 0, finalAuction: finalView({ highBidderIsHuman: true }) });
    const angry = makeObs({ persona: 'nangong', hostility: 1, finalAuction: finalView({ highBidderIsHuman: true }) });
    expect(finalBidCap(angry)).toBeGreaterThan(finalBidCap(calm));
    // 玩家没领先时敌意不起作用
    const calm2 = makeObs({ persona: 'nangong', hostility: 0, finalAuction: finalView({ highBidderIsHuman: false }) });
    const angry2 = makeObs({ persona: 'nangong', hostility: 1, finalAuction: finalView({ highBidderIsHuman: false }) });
    expect(finalBidCap(angry2)).toBe(finalBidCap(calm2));
  });

  it('线索越多 AI 估值越精确：区间变窄但不读取真值', () => {
    const empty = makeObs({ knowledge: {} });
    const labeled: Knowledge = {
      1: { category: 'digital', quality: 'S' },
      2: { category: 'books', quality: 'B' },
      3: { category: 'painting', quality: 'A' },
    };
    const informed = makeObs({ knowledge: labeled });
    const r1 = aiEstimate(empty).range;
    const r2 = aiEstimate(informed).range;
    expect(r2.hi - r2.lo).toBeLessThan(r1.hi - r1.lo);
    // 估值只由 knowledge 决定：两个不同 knowledge 得到不同估值，相同则相同
    expect(aiEstimate(makeObs({ knowledge: labeled })).value).toBe(aiEstimate(informed).value);
  });
});

describe('ai 最终拍卖决策', () => {
  it('出价金额永不超过上限与余额；次数用尽 / 已领先 / 价格超上限 / 余额不足时必放弃', () => {
    for (const persona of ['nangong', 'kafka', 'conservative', 'collector'] as PersonaId[]) {
      const base = { persona, selfId: persona };
      const cap = finalBidCap(makeObs({ ...base, finalAuction: finalView() }));
      for (let seed = 1; seed <= 60; seed++) {
        const obs = makeObs({ ...base, finalAuction: finalView({ nextMinBid: 1_800_000 }) });
        const d = decideFinalBid(obs, createRng(seed));
        if (d.type === 'bid') {
          expect(d.amount).toBeGreaterThanOrEqual(1_800_000);
          expect(d.amount).toBeLessThanOrEqual(cap);
          expect(d.amount).toBeLessThanOrEqual(obs.coins);
        }
        // 次数用尽
        const exhausted = decideFinalBid(
          makeObs({ ...base, finalAuction: finalView({ bidsUsed: { you: 0, nangong: 5, kafka: 5, conservative: 5, collector: 5 } }) }),
          createRng(seed),
        );
        expect(exhausted.type).toBe('pass');
        // 已领先
        const leader = decideFinalBid(makeObs({ ...base, finalAuction: finalView({ highBidderId: persona }) }), createRng(seed));
        expect(leader.type).toBe('pass');
        // 余额不足
        const poor = decideFinalBid(makeObs({ ...base, coins: 1_000_000, finalAuction: finalView() }), createRng(seed));
        expect(poor.type).toBe('pass');
      }
    }
    // 价格超过上限
    const obs = makeObs({ persona: 'conservative', selfId: 'conservative', finalAuction: finalView({ nextMinBid: 4_000_000 }) });
    for (let seed = 1; seed <= 40; seed++) {
      expect(decideFinalBid(obs, createRng(seed)).type).toBe('pass');
    }
  });

  it('南宫型：空场有概率大额加价诈唬（金额高于最低应价且 ≤ 上限），也有按兵不动的时候', () => {
    let bluffs = 0;
    let holds = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const obs = makeObs({ persona: 'nangong', finalAuction: finalView() });
      const d = decideFinalBid(obs, createRng(seed));
      if (d.type === 'bid' && d.flavor === 'bluff') {
        bluffs += 1;
        expect(d.amount).toBeGreaterThan(1_800_000);
        expect(d.amount).toBeLessThanOrEqual(finalBidCap(obs));
      }
      if (d.type === 'pass' && d.reason === 'hold') holds += 1;
    }
    expect(bluffs).toBeGreaterThan(10);
    expect(holds).toBeGreaterThan(10);
    // 诈唬金额不超过 2 倍起拍价
    const obs2 = makeObs({ persona: 'nangong', finalAuction: finalView() });
    for (let seed = 1; seed <= 100; seed++) {
      const d = decideFinalBid(obs2, createRng(seed));
      if (d.type === 'bid' && d.flavor === 'bluff') expect(d.amount).toBeLessThanOrEqual(3_600_000);
    }
  });

  it('卡芙卡型首次出手更果断：首回合出价概率显著高于保守型', () => {
    const count = (persona: PersonaId): number => {
      let bids = 0;
      for (let seed = 1; seed <= 300; seed++) {
        const obs = makeObs({
          persona,
          selfId: persona,
          cumulativeRank: 2,
          finalAuction: finalView({ nextMinBid: 2_400_000, currentPrice: 2_300_000, highBidderId: 'you', highBidderIsHuman: true, totalBids: 3 }),
        });
        const d = decideFinalBid(obs, createRng(seed));
        if (d.type === 'bid') bids += 1;
      }
      return bids;
    };
    expect(count('kafka')).toBeGreaterThan(count('conservative'));
  });
});

describe('ai 提前竞拍 / 线索 / 个人线索决策', () => {
  it('提前竞拍唯一性：已被发起后任何 AI 都不再触发；余额不足不触发', () => {
    for (let seed = 1; seed <= 80; seed++) {
      expect(decideEarlyBid(makeObs({ earlyBidUsed: true, round: 2 }), createRng(seed))).toBe(false);
      expect(decideEarlyBid(makeObs({ earlyBidAffordable: false, round: 2 }), createRng(seed))).toBe(false);
      expect(decideEarlyBid(makeObs({ round: 1 }), createRng(seed))).toBe(false);
    }
  });

  it('南宫型会在第 2 回合基于较低的估值也抢拍（诈唬/锁定）；卡芙卡型需要前两回合信息优势', () => {
    let nangongTriggers = 0;
    for (let seed = 1; seed <= 100; seed++) {
      if (decideEarlyBid(makeObs({ persona: 'nangong', selfId: 'nangong', round: 2 }), deriveRng(seed, 'early'))) {
        nangongTriggers += 1;
      }
    }
    expect(nangongTriggers).toBeGreaterThan(15);
    expect(nangongTriggers).toBeLessThan(85);

    // 卡芙卡型第 2 回合若手里不足 2 条线索，绝不抢拍
    for (let seed = 1; seed <= 120; seed++) {
      const obs = makeObs({ persona: 'kafka', selfId: 'kafka', round: 2, ownCluesAcquired: 1, earlyBidFee: 300_000 });
      expect(decideEarlyBid(obs, createRng(seed))).toBe(false);
    }
    // 有信息优势时，卡芙卡型会以一定概率抢拍
    let kafkaTriggers = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const obs = makeObs({ persona: 'kafka', selfId: 'kafka', round: 2, ownCluesAcquired: 2 });
      if (decideEarlyBid(obs, createRng(seed))) kafkaTriggers += 1;
    }
    expect(kafkaTriggers).toBeGreaterThan(5);

    // 保守型：起拍价高于其估值下沿 1.2 倍时绝不抢拍
    for (let seed = 1; seed <= 120; seed++) {
      const obs = makeObs({ persona: 'conservative', selfId: 'conservative', startPrice: 4_000_000, coins: 10_000_000 });
      expect(decideEarlyBid(obs, createRng(seed))).toBe(false);
    }
  });

  it('AI 观察对象不包含盲盒真值字段；决策只依赖观察与种子', () => {
    const obs = makeObs({ finalAuction: finalView() });
    const json = JSON.stringify(obs);
    expect(json).not.toContain('totalValue');
    expect(json).not.toContain('items');
    expect(json).not.toContain('box');
    expect(Object.keys(obs)).not.toContain('box');
    expect(Object.keys(obs)).not.toContain('boxValue');

    const r1 = decideFinalBid(obs, createRng('same-seed'));
    const r2 = decideFinalBid(makeObs({ finalAuction: finalView() }), createRng('same-seed'));
    expect(r1).toEqual(r2);
  });

  it('线索竞价决策：领先中不出手；出价不超过心理价位与余额；保守型比南宫型更吝啬', () => {
    const lots = [
      { id: 'l1', kind: 'quality' as const, grade: 'epic' as const, currentBid: 0, minBid: 300_000, leaderId: null, price: 300_000 },
      { id: 'l2', kind: 'category' as const, grade: 'common' as const, currentBid: 0, minBid: 100_000, leaderId: null, price: 100_000 },
    ];
    const market: ClueMarketView = { lots, myLeadingLotId: 'l1', myLeadingAmount: 300_000 };
    for (let seed = 1; seed <= 20; seed++) {
      expect(decideClueMarketAction(makeObs({ persona: 'nangong', selfId: 'nangong', clueMarket: market }), createRng(seed))).toBeNull();
    }
    const openMarket: ClueMarketView = { lots, myLeadingLotId: null, myLeadingAmount: 0 };
    let actions = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const obs = makeObs({ persona: 'kafka', selfId: 'kafka', clueMarket: openMarket });
      const act = decideClueMarketAction(obs, createRng(seed));
      if (act) {
        actions += 1;
        const lot = lots.find((l) => l.id === act.lotId)!;
        expect(act.amount).toBe(lot.minBid);
        expect(act.amount).toBeLessThanOrEqual(clueWillingness(obs, lot));
      }
    }
    expect(actions).toBeGreaterThan(5);
    const nangongWilling = clueWillingness(makeObs({ persona: 'nangong', selfId: 'nangong' }), { kind: 'quality', grade: 'epic' });
    const conservativeWilling = clueWillingness(makeObs({ persona: 'conservative', selfId: 'conservative' }), { kind: 'quality', grade: 'epic' });
    expect(nangongWilling).toBeGreaterThan(conservativeWilling);
    // 余额极少时心理价位被余额比例封顶
    expect(clueWillingness(makeObs({ coins: 100_000 }), { kind: 'quality', grade: 'epic' })).toBe(0);
  });

  it('个人线索购买：优先买得起的最优品级；余额不足时不买；卡芙卡前两回合购买概率更高', () => {
    const offers = [
      { id: 'o1', kind: 'category' as const, grade: 'common' as const, price: 100_000 },
      { id: 'o2', kind: 'quality' as const, grade: 'epic' as const, price: 300_000 },
      { id: 'o3', kind: 'footprint' as const, grade: 'rare' as const, price: 200_000 },
    ];
    for (let seed = 1; seed <= 40; seed++) {
      const obs = makeObs({ persona: 'kafka', selfId: 'kafka', round: 1, personalOffers: offers });
      const idx = decidePersonalClue(obs, createRng(seed));
      if (idx !== null) expect(idx).toBe(1); // 总是选珍稀
      expect(decidePersonalClue(makeObs({ persona: 'kafka', selfId: 'kafka', round: 1, coins: 0, personalOffers: offers }), createRng(seed))).toBeNull();
    }
    let kafkaBuys = 0;
    let conservativeBuys = 0;
    for (let seed = 1; seed <= 200; seed++) {
      if (decidePersonalClue(makeObs({ persona: 'kafka', selfId: 'kafka', round: 1, personalOffers: offers }), createRng(seed)) !== null) kafkaBuys += 1;
      if (decidePersonalClue(makeObs({ persona: 'conservative', selfId: 'conservative', round: 1, personalOffers: offers }), createRng(seed)) !== null) conservativeBuys += 1;
    }
    expect(kafkaBuys).toBeGreaterThan(conservativeBuys * 2);
    expect(kafkaBuys).toBeGreaterThan(150);
  });
});

describe('ai 引擎边界', () => {
  it('决策函数不修改传入的观察对象（不可变）', () => {
    const fa = createFinalAuction(['you', 'nangong', 'kafka', 'conservative'], 1_800_000, 5);
    const obs = makeObs({ finalAuction: { ...finalView(), nextMinBid: nextMinBid(fa) } });
    const snapshot = JSON.stringify(obs);
    for (let seed = 1; seed <= 20; seed++) decideFinalBid(obs, createRng(seed));
    decideEarlyBid(obs, createRng(1));
    decidePersonalClue(makeObs({ personalOffers: [{ id: 'x', kind: 'category', grade: 'common', price: 100_000 }] }), createRng(2));
    expect(JSON.stringify(obs)).toBe(snapshot);
  });
});
