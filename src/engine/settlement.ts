import type {
  Money,
  PlayerId,
  SettlementInput,
  SettlementResult,
  SettlementRow,
} from './types';

/** 成交价高于盲盒价值的超出部分（用于未获拍者分红） */
export function computeExcess(pricePaid: Money, boxValue: Money): Money {
  return Math.max(0, pricePaid - boxValue);
}

/**
 * 把超出部分均分给未获拍玩家；不能整除时，先按座位顺序给前几位各多分 1 元，保证总额精确守恒。
 */
export function splitDividend(excess: Money, nonWinners: PlayerId[]): Record<PlayerId, Money> {
  const result: Record<PlayerId, Money> = {};
  for (const id of nonWinners) result[id] = 0;
  if (excess <= 0 || nonWinners.length === 0) return result;
  const base = Math.floor(excess / nonWinners.length);
  const remainder = excess - base * nonWinners.length;
  nonWinners.forEach((id, i) => {
    result[id] = base + (i < remainder ? 1 : 0);
  });
  return result;
}

/**
 * 结算规则（纯函数）：
 * - 获拍者净收益 = 盲盒真实价值 − 成交价 − 入场费 − 个人线索费 − 珍贵线索费 − 提前竞拍费
 * - 成交价 > 盲盒价值时，超出部分由其余 3 名未获拍玩家均分（获拍者不返还）
 * - 未获拍玩家净收益 = 均分分红 − 入场费 − 线索费用 − 提前竞拍费（若有）
 * - 流拍：不产生成交价与分红，所有人仅承担入场费与已花线索费 / 提前竞拍费
 */
export function computeSettlement(input: SettlementInput): SettlementResult {
  const { boxValue, pricePaid, winnerId, players, order } = input;
  const sold = winnerId !== null;
  const effectivePrice = sold ? pricePaid : 0;
  const excess = sold ? computeExcess(effectivePrice, boxValue) : 0;
  const nonWinners = order.filter((id) => id !== winnerId);
  const dividend = splitDividend(excess, nonWinners);

  const rows: SettlementRow[] = players.map((p) => {
    const s = p.spend;
    const clueSpend = s.personalClue + s.preciousClue;
    const isWinner = winnerId !== null && p.id === winnerId;
    const div = dividend[p.id] ?? 0;
    const net = isWinner
      ? boxValue - effectivePrice - s.entry - s.personalClue - s.preciousClue - s.earlyBid
      : div - s.entry - s.personalClue - s.preciousClue - s.earlyBid;
    return {
      playerId: p.id,
      entryFee: s.entry,
      personalClue: s.personalClue,
      preciousClue: s.preciousClue,
      earlyBidFee: s.earlyBid,
      clueSpend,
      pricePaid: isWinner ? effectivePrice : 0,
      boxValue: isWinner ? boxValue : 0,
      dividend: div,
      net,
    };
  });

  const netById: Record<PlayerId, Money> = {};
  const cumBefore: Record<PlayerId, Money> = {};
  const winsBefore: Record<PlayerId, number> = {};
  for (const p of players) {
    netById[p.id] = 0;
    cumBefore[p.id] = p.cumulativeBefore;
    winsBefore[p.id] = p.winsBefore ?? 0;
  }
  for (const r of rows) netById[r.playerId] = r.net;

  const rankAfter = players
    .map((p) => p.id)
    .sort((a, b) => {
      const ca = cumBefore[a]! + netById[a]!;
      const cb = cumBefore[b]! + netById[b]!;
      if (cb !== ca) return cb - ca;
      const wa = winsBefore[a]! + (winnerId === a ? 1 : 0);
      const wb = winsBefore[b]! + (winnerId === b ? 1 : 0);
      if (wb !== wa) return wb - wa;
      return order.indexOf(a) - order.indexOf(b);
    });

  return {
    winnerId,
    pricePaid: effectivePrice,
    boxValue,
    excess,
    dividendBase: nonWinners.length > 0 && excess > 0 ? Math.floor(excess / nonWinners.length) : 0,
    flow: sold ? 'sold' : 'unsold',
    rows,
    rankAfter,
  };
}

/** 结算后玩家的可用硬币（含破产保护下限；不影响累计硬币排名） */
export function coinsWithFloor(currentCoins: Money, net: Money, floor: Money): Money {
  return Math.max(floor, currentCoins + net);
}
