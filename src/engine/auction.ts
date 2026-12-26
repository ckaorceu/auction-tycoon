import { BID_CHANCES, WAN } from './constants';
import type { FinalAuctionState, Money, MoneyRange, PlayerId } from './types';

/** 起拍价 = 公开估值区间下限 × 60%，向下取整到 1 万 */
export function computeStartPrice(refRange: MoneyRange): Money {
  return Math.max(WAN, Math.floor((refRange.lo * 0.6) / WAN) * WAN);
}

/**
 * 加价阶梯（按当前价动态变化）：
 * < 100 万 +5 万；< 300 万 +10 万；< 500 万 +20 万；否则 +30 万
 */
export function incrementFor(price: Money): Money {
  if (price < 1_000_000) return 50_000;
  if (price < 3_000_000) return 100_000;
  if (price < 5_000_000) return 200_000;
  return 300_000;
}

export function createFinalAuction(order: PlayerId[], startPrice: Money, bidChances: number = BID_CHANCES): FinalAuctionState {
  const bidsUsed: Record<PlayerId, number> = {};
  for (const id of order) bidsUsed[id] = 0;
  return {
    startPrice,
    currentPrice: startPrice,
    highBidderId: null,
    order: order.slice(),
    turnIndex: 0,
    bidsUsed,
    bidChances,
    consecutivePasses: 0,
    totalBids: 0,
    finished: false,
    winnerId: null,
    pricePaid: 0,
  };
}

export function bidsUsedBy(state: FinalAuctionState, playerId: PlayerId): number {
  return state.bidsUsed[playerId] ?? 0;
}

export function bidsLeftFor(state: FinalAuctionState, playerId: PlayerId): number {
  return Math.max(0, state.bidChances - bidsUsedBy(state, playerId));
}

/** 下一口最低应价：无人出价时为起拍价；否则为当前价 + 阶梯加价 */
export function nextMinBid(state: FinalAuctionState): Money {
  if (state.highBidderId === null) return state.startPrice;
  return state.currentPrice + incrementFor(state.currentPrice);
}

export function actorIdOf(state: FinalAuctionState): PlayerId | null {
  if (state.finished) return null;
  return state.order[state.turnIndex] ?? null;
}

export type ActCheck = { can: true } | { can: false; reason: 'finished' | 'is-leader' | 'no-chances' | 'insufficient-coins' };

/** 某玩家此刻是否还能有效出价 */
export function canPlayerAct(state: FinalAuctionState, playerId: PlayerId, coins: Money): ActCheck {
  if (state.finished) return { can: false, reason: 'finished' };
  if (state.highBidderId === playerId) return { can: false, reason: 'is-leader' };
  if (bidsLeftFor(state, playerId) <= 0) return { can: false, reason: 'no-chances' };
  if (nextMinBid(state) > coins) return { can: false, reason: 'insufficient-coins' };
  return { can: true };
}

export function anyPlayerCanAct(state: FinalAuctionState, coinsByPlayer: Record<PlayerId, Money>): boolean {
  return state.order.some((id) => canPlayerAct(state, id, coinsByPlayer[id] ?? 0).can);
}

export type BidCheck = { ok: true } | { ok: false; reason: string };

/** 校验一次出价（金额、次数、余额、领先者不可自加价） */
export function validateFinalBid(
  state: FinalAuctionState,
  playerId: PlayerId,
  amount: Money,
  coins: Money,
): BidCheck {
  if (state.finished) return { ok: false, reason: '本场竞拍已经结束' };
  if (!state.order.includes(playerId)) return { ok: false, reason: '你不在本场竞拍中' };
  if (state.highBidderId === playerId) return { ok: false, reason: '你已领先，无需再次出价' };
  if (bidsLeftFor(state, playerId) <= 0) return { ok: false, reason: '本局出价机会已用完' };
  if (!Number.isFinite(amount) || !Number.isInteger(amount)) return { ok: false, reason: '请输入整数金额' };
  const min = nextMinBid(state);
  if (amount < min) return { ok: false, reason: '出价必须高于当前最高价（不低于最低应价）' };
  if (amount > coins) return { ok: false, reason: '出价不能超过可用硬币余额' };
  return { ok: true };
}

function finish(state: FinalAuctionState): FinalAuctionState {
  return {
    ...state,
    finished: true,
    winnerId: state.highBidderId,
    pricePaid: state.highBidderId ? state.currentPrice : 0,
  };
}

function advanceAfterAction(state: FinalAuctionState, actorId: PlayerId, coinsByPlayer: Record<PlayerId, Money>): FinalAuctionState {
  if (state.finished) return state;
  // 结束判定 1：全场已无人能再出价（次数耗尽 / 余额不足）
  if (!anyPlayerCanAct(state, coinsByPlayer)) return finish(state);
  // 结束判定 2：自上次有效出价以来，全场连续放弃满一圈（含领先者无需出价）
  if (state.consecutivePasses >= state.order.length) return finish(state);
  const idx = state.order.indexOf(actorId);
  const nextIdx = idx >= 0 ? (idx + 1) % state.order.length : (state.turnIndex + 1) % state.order.length;
  return { ...state, turnIndex: nextIdx };
}

/**
 * 应用一次有效出价（消耗 1 次出价机会、重置连续放弃计数、轮转到下一座位）。
 * 不合法时原样返回 state（调用方应先用 validateFinalBid 给出反馈）。
 */
export function applyFinalBid(
  state: FinalAuctionState,
  playerId: PlayerId,
  amount: Money,
  coinsByPlayer: Record<PlayerId, Money>,
): FinalAuctionState {
  if (!validateFinalBid(state, playerId, amount, coinsByPlayer[playerId] ?? 0).ok) return state;
  const bidsUsed = { ...state.bidsUsed, [playerId]: (state.bidsUsed[playerId] ?? 0) + 1 };
  const placed: FinalAuctionState = {
    ...state,
    highBidderId: playerId,
    currentPrice: amount,
    bidsUsed,
    consecutivePasses: 0,
    totalBids: state.totalBids + 1,
  };
  return advanceAfterAction(placed, playerId, coinsByPlayer);
}

/** 应用一次放弃（当前轮到者放弃，或无法行动者被自动放弃） */
export function applyFinalPass(
  state: FinalAuctionState,
  playerId: PlayerId,
  coinsByPlayer: Record<PlayerId, Money>,
): FinalAuctionState {
  if (state.finished) return state;
  const passed: FinalAuctionState = { ...state, consecutivePasses: state.consecutivePasses + 1 };
  return advanceAfterAction(passed, playerId, coinsByPlayer);
}

/** 强制结束（兜底：例如步数达到安全上限时） */
export function forceFinish(state: FinalAuctionState): FinalAuctionState {
  return finish(state);
}

/** 防死循环安全上限：最多 4 × 5 = 20 次出价 + 每次出价后至多 4 次放弃 + 初始空转一圈 */
export const MAX_FINAL_AUCTION_STEPS = 4 * BID_CHANCES + (4 * BID_CHANCES + 1) * 4 + 8;
