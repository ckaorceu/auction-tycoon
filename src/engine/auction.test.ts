import { describe, expect, it } from 'vitest';
import {
  MAX_FINAL_AUCTION_STEPS,
  alignAuctionTurn,
  contenderIds,
  forceFinish,
  rankFinalBids,
  applyFinalBid,
  applyFinalPass,
  bidsLeftFor,
  canPlayerAct,
  computeStartPrice,
  createFinalAuction,
  incrementFor,
  nextMinBid,
  validateFinalBid,
} from './auction';
import { WAN } from './constants';
import { createRng } from './rng';
import type { FinalAuctionState, Money, PlayerId } from './types';

const ORDER: PlayerId[] = ['you', 'nangong', 'kafka', 'conservative'];
const RICH: Record<PlayerId, Money> = {
  you: 30_000_000,
  nangong: 30_000_000,
  kafka: 30_000_000,
  conservative: 30_000_000,
};

function newAuction(start = 1_800_000, order: PlayerId[] = ORDER): FinalAuctionState {
  return createFinalAuction(order, start, 5);
}

describe('auction 最终拍卖引擎', () => {
  it('起拍价 = 公开估值区间下限 × 60%，取整到 1 万', () => {
    expect(computeStartPrice({ lo: 3_000_000, hi: 7_000_000 })).toBe(1_800_000);
    expect(computeStartPrice({ lo: 1_400_000, hi: 3_400_000 })).toBe(840_000);
    expect(computeStartPrice({ lo: 7_000_000, hi: 15_000_000 })).toBe(4_200_000);
    expect(computeStartPrice({ lo: 1_450_000, hi: 2_000_000 }) % WAN).toBe(0);
  });

  it('加价阶梯按当前价动态变化：<100 万 +5 万，<300 万 +10 万，<500 万 +20 万，否则 +30 万', () => {
    expect(incrementFor(840_000)).toBe(50_000);
    expect(incrementFor(999_999)).toBe(50_000);
    expect(incrementFor(1_000_000)).toBe(100_000);
    expect(incrementFor(2_999_999)).toBe(100_000);
    expect(incrementFor(3_000_000)).toBe(200_000);
    expect(incrementFor(4_999_999)).toBe(200_000);
    expect(incrementFor(5_000_000)).toBe(300_000);
    expect(incrementFor(12_000_000)).toBe(300_000);
  });

  it('最低应价：无人出价时为起拍价，之后为当前价 + 阶梯', () => {
    let fa = newAuction(1_800_000);
    expect(nextMinBid(fa)).toBe(1_800_000);
    fa = applyFinalBid(fa, 'you', 1_800_000, RICH);
    expect(nextMinBid(fa)).toBe(1_900_000);
    fa = applyFinalBid(fa, 'nangong', 3_000_000, RICH);
    expect(nextMinBid(fa)).toBe(3_200_000);
    fa = applyFinalBid(fa, 'kafka', 5_000_000, RICH);
    expect(nextMinBid(fa)).toBe(5_300_000);
  });

  it('校验出价：必须高于当前最高价、不超过余额、不能自加价、次数耗尽不可出价', () => {
    const fa = newAuction(1_800_000);
    expect(validateFinalBid(fa, 'you', 1_790_000, RICH.you).ok).toBe(false);
    expect(validateFinalBid(fa, 'you', 1_800_000, RICH.you).ok).toBe(true);
    expect(validateFinalBid(fa, 'you', 1_800_000, 1_799_999)).toEqual({
      ok: false,
      reason: '出价不能超过可用硬币余额',
    });
    expect(validateFinalBid(fa, 'you', 1_800_000.5, RICH.you).ok).toBe(false);
    const afterYou = applyFinalBid(fa, 'you', 1_800_000, RICH);
    expect(validateFinalBid(afterYou, 'you', 1_900_000, RICH.you).ok).toBe(false);
    expect(validateFinalBid(afterYou, 'nangong', 2_000_000, RICH.nangong).ok).toBe(true);
    // 出价未超过当前价
    expect(validateFinalBid(afterYou, 'nangong', 1_850_000, RICH.nangong).ok).toBe(false);
  });

  it('自由竞价无需等回合：非领先者可连续即时反超，报价榜按个人最高出价排序', () => {
    let fa = newAuction(1_800_000);
    fa = applyFinalBid(fa, 'you', 1_800_000, RICH);
    expect(fa.highBidderId).toBe('you');
    // nangong 无需等待轮转即可出价
    expect(canPlayerAct(fa, 'nangong', RICH.nangong).can).toBe(true);
    fa = applyFinalBid(fa, 'nangong', 2_000_000, RICH);
    fa = applyFinalBid(fa, 'kafka', 2_500_000, RICH);
    expect(fa.highBidderId).toBe('kafka');
    expect(fa.totalBids).toBe(3);
    expect(validateFinalBid(fa, 'kafka', 3_000_000, RICH.kafka).ok).toBe(false); // 领先者不能自加价
    const ranks = rankFinalBids(fa);
    expect(ranks[0]).toEqual({ playerId: 'kafka', amount: 2_500_000, isLeader: true });
    expect(ranks.map((r) => r.playerId)).toEqual(['kafka', 'nangong', 'you', 'conservative']);
  });

  it('每位玩家每局最多 5 次出价：自由交替出价直至次数耗尽自动落槌', () => {
    let fa = newAuction(840_000, ['you', 'nangong']);
    for (let i = 0; i < 5; i++) {
      const a1 = nextMinBid(fa);
      expect(validateFinalBid(fa, 'you', a1, RICH.you).ok).toBe(true);
      fa = applyFinalBid(fa, 'you', a1, RICH);
      if (i < 4) {
        const a2 = nextMinBid(fa);
        expect(validateFinalBid(fa, 'nangong', a2, RICH.nangong).ok).toBe(true);
        fa = applyFinalBid(fa, 'nangong', a2, RICH);
      }
    }
    expect(fa.bidsUsed['you']).toBe(5);
    expect(fa.bidsUsed['nangong']).toBe(4);
    fa = applyFinalBid(fa, 'nangong', nextMinBid(fa), RICH);
    expect(fa.finished).toBe(true); // 两人 5 次全部用完，无人可再出价
    expect(fa.bidsUsed['nangong']).toBe(5);
    expect(fa.totalBids).toBe(10);
    expect(bidsLeftFor(fa, 'you')).toBe(0);
    expect(fa.winnerId).toBe('nangong');
    expect(fa.pricePaid).toBe(fa.currentPrice);
  });

  it('无人出价：连续不跟价达到兜底上限即流拍；直接超时强制落槌也流拍', () => {
    let fa = newAuction(1_800_000);
    for (let i = 0; i < 4; i++) fa = applyFinalPass(fa, ORDER[i]!, RICH);
    expect(fa.finished).toBe(true);
    expect(fa.winnerId).toBeNull();
    expect(fa.pricePaid).toBe(0);
    expect(fa.totalBids).toBe(0);
    expect(fa.consecutivePasses).toBe(4);

    let f2 = newAuction(1_800_000);
    f2 = forceFinish(f2);
    expect(f2.finished).toBe(true);
    expect(f2.winnerId).toBeNull();
  });

  it('非永久不跟价不淘汰：跳过仍可随时出价；新出价后连续不跟价计数清零', () => {
    let fa = newAuction(1_800_000);
    fa = applyFinalPass(fa, 'you', RICH);
    expect(fa.passedOut ?? []).toEqual([]);
    expect(canPlayerAct(fa, 'you', RICH.you).can).toBe(true);
    fa = applyFinalBid(fa, 'nangong', 1_800_000, RICH);
    expect(fa.consecutivePasses).toBe(0);
    fa = applyFinalPass(fa, 'kafka', RICH);
    fa = applyFinalPass(fa, 'conservative', RICH);
    expect(canPlayerAct(fa, 'you', RICH.you).can).toBe(true);
    fa = applyFinalBid(fa, 'you', 1_900_000, RICH);
    expect(fa.highBidderId).toBe('you');
    expect(fa.consecutivePasses).toBe(0);
  });

  it('永久退出本场（permanent=true）：加入 passedOut 后出价被拒；领先者不可弃标退出', () => {
    let fa = newAuction(1_800_000);
    fa = applyFinalPass(fa, 'you', RICH, true);
    expect(fa.passedOut).toEqual(['you']);
    expect(canPlayerAct(fa, 'you', RICH.you)).toEqual({ can: false, reason: 'passed-out' });
    const rejected = applyFinalBid(fa, 'you', 2_000_000, RICH);
    expect(rejected).toBe(fa); // 未发生任何状态改变
    fa = applyFinalBid(fa, 'nangong', 1_800_000, RICH);
    fa = applyFinalBid(fa, 'kafka', 1_900_000, RICH);
    expect(fa.highBidderId).toBe('kafka');
    const before = fa.passedOut;
    fa = applyFinalPass(fa, 'kafka', RICH, true);
    expect(fa.passedOut).toEqual(before);
    expect(fa.highBidderId).toBe('kafka');
  });

  it('退出后竞争者集合收缩：退出 + 次数耗尽不影响「仍在出价者」计数，仅剩领先者时立即结束', () => {
    let fa = newAuction(1_800_000);
    fa = applyFinalPass(fa, 'you', RICH, true);
    fa = applyFinalPass(fa, 'kafka', RICH, true);
    expect(contenderIds(fa, RICH)).toEqual(['nangong', 'conservative']);
    fa = applyFinalBid(fa, 'nangong', 1_800_000, RICH);
    expect(contenderIds(fa, RICH)).toEqual(['conservative']);
    fa = applyFinalPass(fa, 'conservative', RICH, true);
    expect(fa.finished).toBe(true);
    expect(fa.winnerId).toBe('nangong');
    expect(fa.pricePaid).toBe(1_800_000);
  });

  it('alignAuctionTurn：无人可出价时直接流拍结束；仍有人可出价时保持未结束', () => {
    const poor: Record<PlayerId, Money> = { you: 0, nangong: 5_000_000, kafka: 0, conservative: 0 };
    let fa = createFinalAuction(ORDER, 1_800_000);
    fa = alignAuctionTurn(fa, poor);
    expect(fa.finished).toBe(false);
    expect(canPlayerAct(fa, 'nangong', poor.nangong).can).toBe(true);
    fa = applyFinalPass(fa, 'nangong', poor, true);
    expect(fa.finished).toBe(true);
    expect(fa.winnerId).toBeNull();
  });

  it('余额不足或次数耗尽的玩家无法行动；全场无人能出价时立即结束', () => {
    const poor: Record<PlayerId, Money> = { you: 1_799_999, nangong: 0, kafka: 0, conservative: 0 };
    let fa = newAuction(1_800_000);
    expect(canPlayerAct(fa, 'you', poor.you)).toEqual({ can: false, reason: 'insufficient-coins' });
    fa = applyFinalPass(fa, 'you', poor);
    expect(fa.finished).toBe(true);
    expect(fa.winnerId).toBeNull();
    expect(fa.pricePaid).toBe(0);
  });

  it('随机自由竞价 120 局总能在安全步数内结束，且结束状态自洽', () => {
    for (let g = 0; g < 120; g++) {
      const rng = createRng(`auction-fuzz-${g}`);
      const start = [840_000, 1_800_000, 4_200_000][g % 3]!;
      let fa = newAuction(start);
      let steps = 0;
      while (!fa.finished && steps < MAX_FINAL_AUCTION_STEPS) {
        const actor = rng.pick(ORDER);
        const check = canPlayerAct(fa, actor, RICH[actor]!);
        if (check.can && rng.chance(0.6)) {
          const bump = rng.chance(0.15) ? WAN : 0;
          fa = applyFinalBid(fa, actor, nextMinBid(fa) + bump, RICH);
        } else {
          fa = applyFinalPass(fa, actor, RICH);
        }
        steps += 1;
      }
      expect(fa.finished).toBe(true);
      expect(steps).toBeLessThan(MAX_FINAL_AUCTION_STEPS);
      for (const id of ORDER) {
        expect(fa.bidsUsed[id]!).toBeGreaterThanOrEqual(0);
        expect(fa.bidsUsed[id]!).toBeLessThanOrEqual(5);
      }
      if (fa.winnerId) {
        expect(fa.pricePaid).toBe(fa.currentPrice);
        expect(fa.highBidderId).toBe(fa.winnerId);
        expect(fa.totalBids).toBeGreaterThan(0);
      } else {
        expect(fa.pricePaid).toBe(0);
        expect(fa.totalBids).toBe(0);
      }
    }
  });
});
