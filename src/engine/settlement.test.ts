import { describe, expect, it } from 'vitest';
import { computeExcess, computeSettlement, splitDividend } from './settlement';
import type { Money, PlayerId, SettlementInput, SpendBreakdown } from './types';

const ORDER: PlayerId[] = ['you', 'nangong', 'kafka', 'conservative'];

function spend(partial: Partial<SpendBreakdown> = {}): SpendBreakdown {
  return { entry: 200_000, personalClue: 0, preciousClue: 0, earlyBid: 0, ...partial };
}

function input(overrides: Partial<SettlementInput> = {}): SettlementInput {
  return {
    boxValue: 5_000_000,
    pricePaid: 4_000_000,
    winnerId: 'you',
    order: ORDER,
    players: ORDER.map((id) => ({ id, spend: spend(), cumulativeBefore: 0 })),
    ...overrides,
  };
}

function rowOf(res: ReturnType<typeof computeSettlement>, id: PlayerId) {
  return res.rows.find((r) => r.playerId === id)!;
}

describe('settlement 结算与分红', () => {
  it('成交价低于盲盒价值：获拍者净收益 = 价值 − 成交价 − 入场费 − 线索费；无人分红', () => {
    const res = computeSettlement(
      input({
        pricePaid: 4_000_000,
        boxValue: 5_000_000,
        players: ORDER.map((id) => ({
          id,
          spend:
            id === 'you'
              ? spend({ personalClue: 100_000, preciousClue: 200_000, earlyBid: 300_000 })
              : id === 'kafka'
                ? spend({ personalClue: 100_000 })
                : spend(),
          cumulativeBefore: 0,
        })),
      }),
    );
    expect(res.flow).toBe('sold');
    expect(res.excess).toBe(0);
    expect(rowOf(res, 'you').net).toBe(5_000_000 - 4_000_000 - 200_000 - 100_000 - 200_000 - 300_000);
    expect(rowOf(res, 'you').net).toBe(200_000);
    expect(rowOf(res, 'you').clueSpend).toBe(300_000);
    expect(rowOf(res, 'kafka').net).toBe(-200_000 - 100_000);
    expect(rowOf(res, 'kafka').dividend).toBe(0);
    expect(rowOf(res, 'nangong').net).toBe(-200_000);
    expect(rowOf(res, 'conservative').net).toBe(-200_000);
    // 守恒：Σ净收益 = (盲盒价值 − 成交价) − Σ(入场费 + 线索费 + 提前竞拍费)
    const total = res.rows.reduce((s, r) => s + r.net, 0);
    expect(total).toBe(5_000_000 - 4_000_000 - (4 * 200_000 + 100_000 + 200_000 + 100_000 + 300_000));
  });

  it('成交价高于盲盒价值：超出部分由另外 3 名未获拍玩家均分，获拍者不返还', () => {
    const res = computeSettlement(
      input({ boxValue: 3_000_000, pricePaid: 3_900_000, winnerId: 'you' }),
    );
    expect(res.excess).toBe(900_000);
    expect(res.dividendBase).toBe(300_000);
    expect(rowOf(res, 'you').net).toBe(3_000_000 - 3_900_000 - 200_000); // −110 万
    expect(rowOf(res, 'you').dividend).toBe(0);
    for (const id of ['nangong', 'kafka', 'conservative']) {
      expect(rowOf(res, id).dividend).toBe(300_000);
      expect(rowOf(res, id).net).toBe(300_000 - 200_000);
    }
  });

  it('AI 获拍同样适用：玩家作为未获拍者可分得超额分红', () => {
    const res = computeSettlement(
      input({
        winnerId: 'nangong',
        boxValue: 4_000_000,
        pricePaid: 4_600_000,
        players: ORDER.map((id) => ({
          id,
          spend: id === 'you' ? spend({ personalClue: 100_000, preciousClue: 200_000 }) : spend(),
          cumulativeBefore: 0,
        })),
      }),
    );
    expect(res.dividendBase).toBe(200_000);
    expect(rowOf(res, 'you').dividend).toBe(200_000);
    expect(rowOf(res, 'you').net).toBe(200_000 - 200_000 - 100_000 - 200_000);
    expect(rowOf(res, 'nangong').net).toBe(4_000_000 - 4_600_000 - 200_000);
    // 守恒：Σ净收益 = −Σ费用
    const total = res.rows.reduce((s, r) => s + r.net, 0);
    expect(total).toBe(-(4 * 200_000 + 300_000));
  });

  it('超额不能整除时按座位顺序补足余数，总额精确守恒', () => {
    const wide = computeSettlement(
      input({
        winnerId: 'you',
        boxValue: 3_000_000,
        pricePaid: 3_900_001,
        players: ORDER.map((id) => ({ id, spend: spend({ entry: 0 }), cumulativeBefore: 0 })),
      }),
    );
    expect(wide.excess).toBe(900_001);
    expect(rowOf(wide, 'nangong').dividend).toBe(300_001);
    expect(rowOf(wide, 'kafka').dividend).toBe(300_000);
    expect(rowOf(wide, 'conservative').dividend).toBe(300_000);
    const sum = wide.rows.reduce((s, r) => s + r.dividend, 0);
    expect(sum).toBe(wide.excess);

    const split = splitDividend(100, ['a', 'b', 'c']);
    expect(split).toEqual({ a: 34, b: 33, c: 33 });
    expect(splitDividend(0, ['a', 'b', 'c'])).toEqual({ a: 0, b: 0, c: 0 });
    expect(computeExcess(3_900_000, 3_000_000)).toBe(900_000);
    expect(computeExcess(2_000_000, 3_000_000)).toBe(0);
  });

  it('流拍：不产生成交价与分红，所有人只承担入场费与已花线索费 / 提前竞拍费', () => {
    const res = computeSettlement(
      input({
        winnerId: null,
        pricePaid: 0,
        boxValue: 5_000_000,
        players: ORDER.map((id) => ({
          id,
          spend:
            id === 'you'
              ? spend({ personalClue: 300_000, earlyBid: 300_000 })
              : id === 'nangong'
                ? spend({ preciousClue: 200_000 })
                : spend(),
          cumulativeBefore: 0,
        })),
      }),
    );
    expect(res.flow).toBe('unsold');
    expect(res.pricePaid).toBe(0);
    expect(res.excess).toBe(0);
    expect(rowOf(res, 'you').net).toBe(-200_000 - 300_000 - 300_000);
    expect(rowOf(res, 'nangong').net).toBe(-200_000 - 200_000);
    expect(rowOf(res, 'kafka').net).toBe(-200_000);
    for (const r of res.rows) expect(r.dividend).toBe(0);
  });

  it('名次按「赛前累计 + 本局净收益」排序，净收益相同时胜场多者靠前', () => {
    const res = computeSettlement(
      input({
        winnerId: 'you',
        boxValue: 5_000_000,
        pricePaid: 3_000_000,
        players: [
          { id: 'you', spend: spend(), cumulativeBefore: 0 },
          { id: 'nangong', spend: spend(), cumulativeBefore: 1_500_000 },
          { id: 'kafka', spend: spend(), cumulativeBefore: 1_500_000, winsBefore: 2 },
          { id: 'conservative', spend: spend(), cumulativeBefore: -500_000 },
        ],
      }),
    );
    // 你：0 + 180 万；kafka：150 + (−20) = 130 万；nangong：150 − 20 = 130 万（胜场少）；conservative：−50 − 20 = −70 万
    expect(res.rankAfter).toEqual(['you', 'kafka', 'nangong', 'conservative']);
    expect(rowOf(res, 'you').net).toBe(1_800_000);
    expect(rowOf(res, 'kafka').net).toBe(-200_000);
    const netSum: Money = res.rows.reduce((s, r) => s + r.net, 0);
    expect(netSum).toBe(5_000_000 - 3_000_000 - 800_000);
  });
});
