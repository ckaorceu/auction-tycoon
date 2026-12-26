import { describe, expect, it } from 'vitest';
import {
  MAX_FINAL_AUCTION_STEPS,
  actorIdOf,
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

  it('每位玩家每局 5 次出价机会：每次有效出价消耗 1 次，第 6 次被拒绝', () => {
    let fa = newAuction(840_000, ['you', 'nangong']);
    for (let i = 0; i < 5; i++) {
      const actor = actorIdOf(fa)!;
      const amount = nextMinBid(fa);
      expect(validateFinalBid(fa, actor, amount, RICH[actor]!).ok).toBe(true);
      fa = applyFinalBid(fa, actor, amount, RICH);
    }
    expect(fa.bidsUsed['you']).toBe(3);
    expect(fa.bidsUsed['nangong']).toBe(2);
    // 继续直到两人次数都用完
    let guard = 0;
    while (!fa.finished && guard++ < 20) {
      const actor = actorIdOf(fa)!;
      if (canPlayerAct(fa, actor, RICH[actor]!).can) {
        fa = applyFinalBid(fa, actor, nextMinBid(fa), RICH);
      } else {
        fa = applyFinalPass(fa, actor, RICH);
      }
    }
    expect(fa.finished).toBe(true);
    expect(fa.bidsUsed['you']).toBe(5);
    expect(fa.bidsUsed['nangong']).toBe(5);
    expect(fa.totalBids).toBe(10);
    expect(bidsLeftFor(fa, 'you')).toBe(0);
    expect(fa.winnerId).not.toBeNull();
    expect(fa.pricePaid).toBe(fa.currentPrice);
  });

  it('无人出价：全场连续放弃一圈即流拍，成交价为 0', () => {
    let fa = newAuction(1_800_000);
    for (let i = 0; i < 4; i++) {
      const actor = actorIdOf(fa)!;
      fa = applyFinalPass(fa, actor, RICH);
    }
    expect(fa.finished).toBe(true);
    expect(fa.winnerId).toBeNull();
    expect(fa.pricePaid).toBe(0);
    expect(fa.totalBids).toBe(0);
    expect(fa.consecutivePasses).toBe(4);
  });

  it('有出价时：其余玩家全放弃且领先者无需出价，满一圈后落槌给领先者', () => {
    let fa = newAuction(1_800_000);
    fa = applyFinalBid(fa, 'you', 1_800_000, RICH); // 你 领先
    expect(fa.finished).toBe(false);
    expect(fa.consecutivePasses).toBe(0);
    fa = applyFinalPass(fa, 'nangong', RICH);
    fa = applyFinalPass(fa, 'kafka', RICH);
    fa = applyFinalPass(fa, 'conservative', RICH);
    expect(fa.finished).toBe(false); // 还差领先者本人这一席
    fa = applyFinalPass(fa, 'you', RICH);
    expect(fa.finished).toBe(true);
    expect(fa.winnerId).toBe('you');
    expect(fa.pricePaid).toBe(1_800_000);
  });

  it('放弃不淘汰：放弃过的玩家轮到时仍可再次出价；有人加价则放弃计数清零', () => {
    let fa = newAuction(1_800_000);
    fa = applyFinalPass(fa, 'you', RICH);
    fa = applyFinalBid(fa, 'nangong', 1_800_000, RICH);
    expect(fa.consecutivePasses).toBe(0);
    fa = applyFinalPass(fa, 'kafka', RICH);
    fa = applyFinalPass(fa, 'conservative', RICH);
    expect(actorIdOf(fa)).toBe('you');
    // 你之前放弃过，但此刻仍可出价
    expect(canPlayerAct(fa, 'you', RICH.you).can).toBe(true);
    fa = applyFinalBid(fa, 'you', 1_900_000, RICH);
    expect(fa.highBidderId).toBe('you');
    expect(fa.consecutivePasses).toBe(0);
  });

  it('余额不足或次数耗尽的玩家无法行动；全场无人能出价时立即结束', () => {
    const poor: Record<PlayerId, Money> = { you: 1_799_999, nangong: 0, kafka: 0, conservative: 0 };
    let fa = newAuction(1_800_000);
    expect(canPlayerAct(fa, 'you', poor.you)).toEqual({ can: false, reason: 'insufficient-coins' });
    fa = applyFinalPass(fa, 'you', poor); // 一次放弃后任何玩家都不能出价 → 立即流拍
    expect(fa.finished).toBe(true);
    expect(fa.winnerId).toBeNull();
    expect(fa.pricePaid).toBe(0);
  });

  it('随机策略对局总能在安全步数内结束，且结束状态自洽', () => {
    for (let g = 0; g < 120; g++) {
      const rng = createRng(`auction-fuzz-${g}`);
      const start = [840_000, 1_800_000, 4_200_000][g % 3]!;
      let fa = newAuction(start);
      let steps = 0;
      while (!fa.finished && steps < MAX_FINAL_AUCTION_STEPS) {
        const actor = actorIdOf(fa)!;
        const check = canPlayerAct(fa, actor, RICH[actor]!);
        if (check.can && rng.chance(0.55)) {
          const bump = rng.chance(0.15) ? WAN : 0;
          const amount = nextMinBid(fa) + bump;
          fa = applyFinalBid(fa, actor, amount, RICH);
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
