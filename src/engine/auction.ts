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

/** 下一口最低应价：无人出价时为起拍价；否则为当前价 + 阶梯加价 */
export function nextMinBid(state: FinalAuctionState): Money {
  if (state.highBidderId === null) return state.startPrice;
  return state.currentPrice + incrementFor(state.currentPrice);
}

function listOf(state: FinalAuctionState): PlayerId[] {
  return Array.isArray(state.passedOut) ? state.passedOut : [];
}

/** 某人是否永久退出了本件盲盒的竞价 */
export function hasPassedOut(state: FinalAuctionState, playerId: PlayerId): boolean {
  return listOf(state).includes(playerId);
}

export function actorIdOf(state: FinalAuctionState): PlayerId | null {
  if (state.finished) return null;
  return state.order[state.turnIndex] ?? null;
}

export type ActCheck = {
  can: true;
} | {
  can: false;
  reason: 'finished' | 'passed-out' | 'is-leader' | 'no-chances' | 'insufficient-coins';
};

/** 某玩家此刻是否能有效出价 */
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

/**
 * 当前「还有能力继续抬价的竞争者」：非当前领先者、未永久退出、还有出价次数且出得起最低应价。
 */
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

/**
 * 统一的轮转与结束判定：
 * - 回合只交给「当前能出价的竞争者」（自动跳过当前领先者、已永久退出者、次数耗尽者与余额不足者）；
 * - 没有任何能继续抬价的对手时立即结束（有人领先则成交，无人应价则流拍）；
 * - 自上次有效出价以来，连续放弃本轮出价的竞争者人数 ≥ 当前竞争者总数时也结束；
 *   一旦有人出价，计数清零且原领先者重新成为竞争者（可反拍）。
 */
function advanceAfterAction(state: FinalAuctionState, actorId: PlayerId, coinsByPlayer: Record<PlayerId, Money>): FinalAuctionState {
  if (state.finished) return state;
  const contenders = contenderIds(state, coinsByPlayer);
  if (contenders.length === 0) return finish(state);
  if (state.consecutivePasses >= contenders.length) return finish(state);

  const idx = state.order.indexOf(actorId);
  const startIdx = idx >= 0 ? (idx + 1) % state.order.length : 0;
  for (let step = 0; step < state.order.length; step++) {
    const i = (startIdx + step) % state.order.length;
    if (contenders.includes(state.order[i]!)) {
      return { ...state, turnIndex: i };
    }
  }
  return finish(state);
}

/** 建拍卖后（或恢复存档后）对齐一次回合位置，保证 turnIndex 落在合法可出价者上 */
export function alignAuctionTurn(state: FinalAuctionState, coinsByPlayer: Record<PlayerId, Money>): FinalAuctionState {
  const clean: FinalAuctionState = {
    ...state,
    passedOut: listOf(state).filter((id) => state.order.includes(id) && id !== state.highBidderId),
  };
  const contenders = contenderIds(clean, coinsByPlayer);
  if (contenders.length === 0 || clean.consecutivePasses >= contenders.length) return finish(clean);
  const current = actorIdOf(clean);
  if (current !== null && contenders.includes(current)) return clean;
  const startIdx = ((clean.turnIndex % clean.order.length) + clean.order.length) % clean.order.length;
  for (let step = 0; step < clean.order.length; step++) {
    const i = (startIdx + step) % clean.order.length;
    if (contenders.includes(clean.order[i]!)) return { ...clean, turnIndex: i };
  }
  return finish(clean);
}

export type BidCheck = { ok: true } | { ok: false; reason: string };

/** 校验一次出价（金额、次数、余额、退出状态、领先者不可自加价） */
export function validateFinalBid(
  state: FinalAuctionState,
  playerId: PlayerId,
  amount: Money,
  coins: Money,
): BidCheck {
  if (state.finished) return { ok: false, reason: '本场竞拍已经结束' };
  if (!state.order.includes(playerId)) return { ok: false, reason: '你不在本场竞拍中' };
  if (hasPassedOut(state, playerId)) return { ok: false, reason: '你已退出本场竞价，无法再出价' };
  if (state.highBidderId === playerId) return { ok: false, reason: '你已领先，无需再次出价' };
  if (bidsLeftFor(state, playerId) <= 0) return { ok: false, reason: '本局出价机会已用完' };
  if (!Number.isFinite(amount) || !Number.isInteger(amount)) return { ok: false, reason: '请输入整数金额' };
  const min = nextMinBid(state);
  if (amount < min) return { ok: false, reason: '出价必须高于当前最高价（不低于最低应价）' };
  if (amount > coins) return { ok: false, reason: '出价不能超过可用硬币余额' };
  return { ok: true };
}

/**
 * 应用一次有效出价（消耗 1 次出价机会、重置连续跳过计数、轮转到下一位可出价者）。
 * 不合法时原样返回 state。
 */
export function applyFinalBid(
  state: FinalAuctionState,
  playerId: PlayerId,
  amount: Money,
  coinsByPlayer: Record<PlayerId, Money>,
): FinalAuctionState {
  if (!validateFinalBid(state, playerId, amount, coinsByPlayer[playerId] ?? 0).ok) return state;
  const bidsUsed = { ...state.bidsUsed, [playerId]: bidsUsedBy(state, playerId) + 1 };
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

/**
 * 应用一次放弃：
 * - permanent = false（本轮不出价 / 跳过本轮）：仅当该玩家当前本可出价时累计 consecutivePasses，稍后可再次出价；
 * - permanent = true（退出本场竞价）：加入 passedOut（领先者不可弃标退出），之后不再被轮到。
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
    const next: FinalAuctionState = { ...state, passedOut };
    return advanceAfterAction(next, playerId, coinsByPlayer);
  }
  const canActNow = canPlayerAct(state, playerId, coinsByPlayer[playerId] ?? 0).can;
  const consecutivePasses = canActNow ? state.consecutivePasses + 1 : state.consecutivePasses;
  const next: FinalAuctionState = { ...state, consecutivePasses };
  return advanceAfterAction(next, playerId, coinsByPlayer);
}

/** 强制结束（兜底：例如步数达到安全上限时） */
export function forceFinish(state: FinalAuctionState): FinalAuctionState {
  return finish(state);
}

/** 防死循环安全上限：最多 20 次出价，每次出价后最多跳过 4 人 × 4 轮，加上富余缓冲 */
export const MAX_FINAL_AUCTION_STEPS = 4 * BID_CHANCES + (4 * BID_CHANCES + 1) * 4 + 8;
