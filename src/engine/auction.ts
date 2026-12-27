import { BID_CHANCES, FINAL_PASS_CLOSE_LIMIT, WAN } from './constants';
import type { FinalAuctionState, Money, MoneyRange, PlayerId } from './types';

/** 起拍价 = 公开估值区间下限 × 60%，向下取整到 1 万 */
export function computeStartPrice(refRange: MoneyRange): Money {
  return Math.max(WAN, Math.floor((refRange.lo * 0.6) / WAN) * WAN);
}

/** 加价阶梯：按当前价动态变化 */
export function incrementFor(price: Money): Money {
  if (price < 1_000_000) return 50_000;
  if (price < 3_000_000) return 100_000;
  if (price < 5_000_000) return 200_000;
  return 300_000;
}

export function createFinalAuction(order: PlayerId[], startPrice: Money, bidChances: number = BID_CHANCES): FinalAuctionState {
  const bidsUsed: Record<PlayerId, number> = {};
  const bestBids: Record<PlayerId, number> = {};
  for (const id of order) {
    bidsUsed[id] = 0;
    bestBids[id] = 0;
  }
  return {
    startPrice,
    currentPrice: startPrice,
    highBidderId: null,
    order: order.slice(),
    turnIndex: 0,
    bestBids,
    bidsUsed,
    bidChances,
    consecutivePasses: 0,
    totalBids: 0,
    passedOut: [],
    finished: false,
    winnerId: null,
    pricePaid: 0,
  };
}

export function bidsUsedBy(state: FinalAuctionState, playerId: PlayerId): number {
  return state.bidsUsed?.[playerId] ?? 0;
}

export function bidsLeftFor(state: FinalAuctionState, playerId: PlayerId): number {
  return Math.max(0, state.bidChances - bidsUsedBy(state, playerId));
}

/** 下一口最低应价：无人出价时为起拍价；否则为当前最高出价 + 阶梯加价 */
export function nextMinBid(state: FinalAuctionState): Money {
  if (state.highBidderId === null) return state.startPrice;
  return state.currentPrice + incrementFor(state.currentPrice);
}

function listOf(state: FinalAuctionState): PlayerId[] {
  return Array.isArray(state.passedOut) ? state.passedOut : [];
}

export function hasPassedOut(state: FinalAuctionState, playerId: PlayerId): boolean {
  return listOf(state).includes(playerId);
}

export function bestBidsOf(state: FinalAuctionState): Record<PlayerId, Money> {
  const out: Record<PlayerId, number> = {};
  for (const id of state.order) out[id] = state.bestBids?.[id] ?? 0;
  if (state.highBidderId) out[state.highBidderId] = Math.max(out[state.highBidderId] ?? 0, state.currentPrice);
  return out;
}

/** 自由竞价报价榜：按个人最高有效出价从高到低排序（并列时按座位顺序） */
export function rankFinalBids(state: FinalAuctionState): { playerId: PlayerId; amount: Money; isLeader: boolean }[] {
  const best = bestBidsOf(state);
  return state.order
    .map((playerId, idx) => ({ playerId, amount: best[playerId] ?? 0, isLeader: state.highBidderId === playerId, idx }))
    .sort((a, b) => b.amount - a.amount || a.idx - b.idx)
    .map(({ playerId, amount, isLeader }) => ({ playerId, amount, isLeader }));
}

export type ActCheck =
  | { can: true }
  | {
      can: false;
      reason: 'finished' | 'passed-out' | 'is-leader' | 'no-chances' | 'insufficient-coins';
    };

/** 自由竞价：除了当前领先者、已退出者、次数耗尽或余额不足者，任何时刻都可出价，无需等回合 */
export function canPlayerAct(state: FinalAuctionState, playerId: PlayerId, coins: Money): ActCheck {
  if (state.finished) return { can: false, reason: 'finished' };
  if (hasPassedOut(state, playerId)) return { can: false, reason: 'passed-out' };
  if (state.highBidderId === playerId) return { can: false, reason: 'is-leader' };
  if (bidsLeftFor(state, playerId) <= 0) return { can: false, reason: 'no-chances' };
  if (nextMinBid(state) > coins) return { can: false, reason: 'insufficient-coins' };
  return { can: true };
}

export function anyPlayerCanAct(state: FinalAuctionState, coinsByPlayer: Record<PlayerId, Money>): boolean {
  return state.order.some((id) => canPlayerAct(state, id, coinsByPlayer[id] ?? 0).can);
}

export function contenderIds(state: FinalAuctionState, coinsByPlayer: Record<PlayerId, Money>): PlayerId[] {
  return state.order.filter((id) => canPlayerAct(state, id, coinsByPlayer[id] ?? 0).can);
}

function finish(state: FinalAuctionState): FinalAuctionState {
  return {
    ...state,
    finished: true,
    winnerId: state.highBidderId,
    pricePaid: state.highBidderId ? state.currentPrice : 0,
  };
}

function checkEarlyClose(state: FinalAuctionState, coinsByPlayer: Record<PlayerId, Money>): FinalAuctionState {
  if (state.finished) return state;
  if (contenderIds(state, coinsByPlayer).length === 0) return finish(state);
  if (state.consecutivePasses >= FINAL_PASS_CLOSE_LIMIT) return finish(state);
  return state;
}

export function alignAuctionTurn(state: FinalAuctionState, coinsByPlayer: Record<PlayerId, Money>): FinalAuctionState {
  const clean: FinalAuctionState = {
    ...state,
    passedOut: listOf(state).filter((id) => state.order.includes(id) && id !== state.highBidderId),
    bestBids: bestBidsOf(state),
  };
  return checkEarlyClose(clean, coinsByPlayer);
}

export type BidCheck = { ok: true } | { ok: false; reason: string };

export function validateFinalBid(state: FinalAuctionState, playerId: PlayerId, amount: Money, coins: Money): BidCheck {
  if (state.finished) return { ok: false, reason: '本场竞拍已经结束' };
  if (!state.order.includes(playerId)) return { ok: false, reason: '你不在本场竞拍中' };
  if (hasPassedOut(state, playerId)) return { ok: false, reason: '你已退出本场竞价，无法再出价' };
  if (state.highBidderId === playerId) return { ok: false, reason: '你已领先，无需对自己加价' };
  if (bidsLeftFor(state, playerId) <= 0) return { ok: false, reason: '本局出价机会已用完' };
  if (!Number.isFinite(amount) || !Number.isInteger(amount)) return { ok: false, reason: '请输入整数金额' };
  const min = nextMinBid(state);
  if (amount < min) return { ok: false, reason: `出价必须高于当前最高价（最低 ${min}）` };
  if (amount > coins) return { ok: false, reason: '出价不能超过可用硬币余额' };
  return { ok: true };
}

export function applyFinalBid(
  state: FinalAuctionState,
  playerId: PlayerId,
  amount: Money,
  coinsByPlayer: Record<PlayerId, Money>,
): FinalAuctionState {
  if (!validateFinalBid(state, playerId, amount, coinsByPlayer[playerId] ?? 0).ok) return state;
  const bidsUsed = { ...state.bidsUsed, [playerId]: bidsUsedBy(state, playerId) + 1 };
  const bestBids = { ...bestBidsOf(state), [playerId]: amount };
  const placed: FinalAuctionState = {
    ...state,
    highBidderId: playerId,
    currentPrice: amount,
    bestBids,
    bidsUsed,
    consecutivePasses: 0,
    totalBids: state.totalBids + 1,
  };
  return checkEarlyClose(placed, coinsByPlayer);
}

/**
 * 放弃出价：
 * - permanent = false：表示不跟价（累计连续不跟价计数，达到上限提前落槌；有新高价即清零）；
 * - permanent = true：退出本场最终竞价（加入 passedOut；若因此无人可继续出价则立即落槌）。
 */
export function applyFinalPass(
  state: FinalAuctionState,
  playerId: PlayerId,
  coinsByPlayer: Record<PlayerId, Money>,
  permanent: boolean = false,
): FinalAuctionState {
  if (state.finished || !state.order.includes(playerId)) return state;
  if (permanent) {
    if (state.highBidderId === playerId) return state;
    const passedOut = listOf(state).includes(playerId) ? listOf(state) : [...listOf(state), playerId];
    const next: FinalAuctionState = { ...state, passedOut, consecutivePasses: state.consecutivePasses + 1 };
    return checkEarlyClose(next, coinsByPlayer);
  }
  const next: FinalAuctionState = { ...state, consecutivePasses: state.consecutivePasses + 1 };
  return checkEarlyClose(next, coinsByPlayer);
}

export function forceFinish(state: FinalAuctionState): FinalAuctionState {
  return finish(state);
}

export const MAX_FINAL_AUCTION_STEPS = 4 * BID_CHANCES * 6;
