import {
  AI_PARAMS,
  CLUE_GRADE_ORDER,
  CLUE_MAX_STEPS,
  VENUES,
  WAN,
} from './constants';
import { estimateRange, valuationMid } from './valuation';
import type { Rng } from './rng';
import type {
  AiObservation,
  ClueGrade,
  ClueKind,
  Money,
  MoneyRange,
  PersonaId,
} from './types';

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
export function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

/** 场次强度对 AI 行为概率的修正：大众场更弱（0.84 左右），富豪场更强（1.13 左右） */
export function skillProbMult(aiSkill: number): number {
  return clamp(aiSkill * 0.9 + 0.1, 0.6, 1.25);
}

/** 收藏家是否已经知道某件心仪品类藏品 */
export function knowsFavorite(obs: AiObservation): boolean {
  if (!obs.favoriteCategory) return false;
  return Object.values(obs.knowledge).some((k) => k.category === obs.favoriteCategory);
}

/** AI 的估值：区间来自自身线索，期望价值按区间中值；收藏家对已知心仪品类 +20% */
export function aiEstimate(obs: AiObservation): { range: MoneyRange; value: Money } {
  const range = estimateRange(obs.venue, obs.itemCount, obs.knowledge, obs.ownBoxKnowledge);
  const p = AI_PARAMS[obs.persona];
  const value = valuationMid(
    obs.venue,
    obs.itemCount,
    obs.knowledge,
    obs.persona === 'collector' ? obs.favoriteCategory : undefined,
    obs.persona === 'collector' ? p.favoriteBonus : 0,
    obs.ownBoxKnowledge,
  );
  return { range, value };
}

/**
 * 最终拍卖的单次出价上限：
 * 自身估值 × 性格比例（保守 75% / 收藏家 95% / 卡芙卡 92% / 南宫 96%）
 * × 情绪修正（落后 +5%，领先 −5%）
 * × 敌意修正（玩家当前领先时，上限按敌意最多 +6%）
 * × 可用余额封顶。
 */
export function finalBidCap(obs: AiObservation): Money {
  const p = AI_PARAMS[obs.persona];
  const est = aiEstimate(obs);
  let ratio = p.baseCap;
  if (obs.cumulativeRank === obs.playerCount) ratio += 0.05;
  else if (obs.cumulativeRank === 1) ratio -= 0.05;
  let cap = est.value * ratio;
  const fa = obs.finalAuction;
  if (fa && fa.highBidderIsHuman) cap *= 1 + 0.06 * clamp01(obs.hostility);
  cap = Math.min(cap, obs.coins);
  return Math.max(0, Math.floor(cap / WAN) * WAN);
}

export type FinalDecision =
  | { type: 'bid'; amount: Money; flavor: 'min' | 'bluff' | 'chase' | 'starter' }
  | { type: 'pass'; reason: 'no-context' | 'is-leader' | 'exhausted' | 'no-chance' | 'cap' | 'hold' | 'conservative' | 'random' };

/**
 * AI 在最终拍卖中的决策（纯函数）：仅依赖 obs 与 rng。
 * - 出价次数 ≤ 5 由 fa.bidsUsed / fa.bidChances 硬约束；
 * - 出价金额永不超过自身上限与可用余额。
 */
export function decideFinalBid(obs: AiObservation, rng: Rng): FinalDecision {
  const fa = obs.finalAuction;
  if (!fa) return { type: 'pass', reason: 'no-context' };
  if (fa.highBidderId === obs.selfId) return { type: 'pass', reason: 'is-leader' };
  if ((fa.bidsUsed[obs.selfId] ?? 0) >= fa.bidChances) return { type: 'pass', reason: 'exhausted' };
  const min = fa.nextMinBid;
  if (min > obs.coins) return { type: 'pass', reason: 'no-chance' };

  const p = AI_PARAMS[obs.persona];
  let cap = finalBidCap(obs);
  const loves = obs.persona === 'collector' && knowsFavorite(obs);
  if (loves && rng.chance(p.chaseProb)) {
    cap = Math.min(obs.coins, Math.floor((cap * p.chaseMult) / WAN) * WAN);
  }
  if (min > cap) return { type: 'pass', reason: 'cap' };

  const room = (cap - min) / Math.max(cap, 1);

  // 南宫型：空场起手可能直接大额加价（诈唬），跳到 2 倍最低应价，仍不超过自己的上限
  if (obs.persona === 'nangong' && fa.totalBids === 0 && rng.chance(p.bluffJumpProb)) {
    const jump = Math.min(obs.coins, cap, Math.ceil((min * 2) / WAN) * WAN);
    if (jump > min) return { type: 'bid', amount: jump, flavor: 'bluff' };
  }

  // 南宫型：前期按兵不动（价格还便宜时高概率放过，等对手先消耗机会）
  if (obs.persona === 'nangong' && fa.totalBids <= 1 && room > 0.3 && rng.chance(p.holdPassProb)) {
    return { type: 'pass', reason: 'hold' };
  }

  let prob = clamp(0.35 + room * 1.35, 0.32, 0.97);
  if (obs.persona === 'conservative') {
    if (room < 0.18 && rng.chance(0.5)) return { type: 'pass', reason: 'conservative' };
    prob *= 0.86;
  }
  // 卡芙卡型：本局第一次出手高概率直接跟上（快攻）
  if (obs.persona === 'kafka' && (fa.bidsUsed[obs.selfId] ?? 0) === 0) {
    prob = Math.max(prob, 0.86);
  }
  // 对玩家的敌意：玩家领先时更愿意抬价
  if (fa.highBidderIsHuman) prob += 0.1 * clamp01(obs.hostility);
  if (room < 0.05) prob *= 0.6;

  if (!rng.chance(clamp(prob, 0, 0.98))) return { type: 'pass', reason: 'random' };

  // 出价金额：AI 不会只加「最小一口」——那会在 5 次机会用尽时远未到达心理价位。
  // 每次出价直接跳到「当前最低应价 + 剩余心理空间 × 跳跃系数（带随机）」，
  // 但仍严格不超过自身上限与可用余额，且为 1 万的整数倍。
  const roomToCap = cap - min;
  const jumpBase = obs.persona === 'nangong' ? 0.5 : obs.persona === 'kafka' ? 0.55 : obs.persona === 'collector' ? 0.45 : 0.3;
  const jumpFactor = jumpBase * rng.range(0.75, 1.05);
  // 当最低应价已经逼近心理上限（剩余空间 < 20%）时，直接「顶到上限」，不再零敲碎打
  const targetWan = room < 0.2 ? cap : min + roomToCap * jumpFactor;
  let amount: Money = Math.min(cap, Math.max(min, Math.floor(targetWan / WAN) * WAN));
  amount = Math.min(amount, obs.coins);
  if (amount < min) amount = min;
  const flavor = loves ? 'chase' : fa.totalBids === 0 || fa.highBidderId === null ? 'starter' : 'min';
  return { type: 'bid', amount, flavor };
}

/** 个人线索购买决策：返回候选线索下标，或 null 表示不买 */
export function decidePersonalClue(obs: AiObservation, rng: Rng): number | null {
  const offers = obs.personalOffers ?? [];
  if (offers.length === 0) return null;
  const p = AI_PARAMS[obs.persona];
  const base =
    obs.persona === 'kafka'
      ? obs.round <= 2
        ? (p.clueBuyEarly ?? 0)
        : (p.clueBuyLate ?? 0)
      : (p.clueBuy ?? 0);
  const prob = Math.min(0.97, base * skillProbMult(obs.aiSkill));
  if (!rng.chance(prob)) return null;

  // 预算：单条线索不超过可用余额的 6%，且受本局线索总预算约束（避免把竞拍资金烧光）
  const remainingBudget = Math.max(0, obs.clueBudget - obs.clueSpend);
  const budget = Math.min(obs.coins * 0.06, remainingBudget);
  const affordable = offers
    .map((o, i) => ({ o, i }))
    .filter((x) => x.o.price <= budget && x.o.price > 0);
  if (affordable.length === 0) return null;

  const topGrade = Math.max(...affordable.map((x) => CLUE_GRADE_ORDER[x.o.grade]));
  const best = affordable.filter((x) => CLUE_GRADE_ORDER[x.o.grade] === topGrade);
  return rng.pick(best).i;
}

/**
 * 提前竞拍决策（纯函数）：
 * 发起者须支付费用并以起拍价自动参与最终竞拍，因此要求「付完费用后余额仍 ≥ 起拍价」。
 * 南宫型可能基于较低估值也抢拍（诈唬/锁定局面）；卡芙卡型依靠前两回合信息优势才出手。
 */
export function decideEarlyBid(obs: AiObservation, rng: Rng): boolean {
  if (obs.earlyBidUsed || obs.earlyBidFee === null) return false;
  if (obs.round < 2 || obs.round > 4) return false;
  if (!obs.earlyBidAffordable) return false;
  const p = AI_PARAMS[obs.persona];
  const base = p.earlyBidProbs[obs.round] ?? 0;
  if (base <= 0) return false;
  const prob = Math.min(0.95, base * skillProbMult(obs.aiSkill));
  const est = aiEstimate(obs);
  const start = obs.startPrice;
  if (start <= 0) return false;

  switch (obs.persona) {
    case 'nangong':
      // 只要估值上沿明显高于起拍价就可能抢拍（并不需要很高的估值）
      if (est.range.hi < start * 1.05) return false;
      return rng.chance(prob);
    case 'kafka':
      // 需要信息优势：第 2 回合至少已持有 2 条线索，且估值下沿接近起拍价
      if (obs.round === 2 && obs.ownCluesAcquired < 2) return false;
      if (est.range.lo < start * 0.95) return false;
      return rng.chance(prob);
    case 'conservative':
      if (est.range.lo < start * 1.2) return false;
      return rng.chance(prob);
    case 'collector':
      if (est.range.lo < start * 0.9) return false;
      return rng.chance(Math.min(0.95, prob * (knowsFavorite(obs) ? 1.3 : 1)));
    default:
      return false;
  }
}

const CLUE_KIND_WEIGHT: Record<ClueKind, number> = {
  identity: 1.3,
  itemValue: 1.35,
  avgCell: 1.45,
  quality: 1.05,
  footprint: 1.0,
  totalCells: 1.05,
  category: 0.85,
  batchFootprint: 1.2,
  batchQuality: 1.05,
  comboScan: 1.18,
  qualityFootprint: 1.35,
  categoryFootprint: 1.15,
  categoryQuality: 1.0,
  topQualityInfo: 1.15,
  maxSizeInfo: 0.95,
  topValueInfo: 1.25,
  rareCategory: 1.35,
  maxQuality: 0.85,
  qualityCells: 1.2,
  qualityCount: 1.1,
  categoryCount: 0.85,
  qualityTotal: 1.35,
  categoryTotal: 1.2,
  qualityAvg: 1.25,
  categoryAvg: 1.15,
  sizeAvgPrice: 1.3,
  avgItemPrice: 1.35,
};

/**
 * AI 对某条珍贵线索的最高心理价位（以场次线索步长为单位的取整）。
 * 品级越高越肯出价；前两回合卡芙卡型更激进；
 * 同时受三重硬约束：本局线索预算剩余额度、单条线索不超过可用余额的 10%。
 */
export function clueWillingness(obs: AiObservation, lot: { kind: ClueKind; grade: ClueGrade }): Money {
  const p = AI_PARAMS[obs.persona];
  const venue = VENUES[obs.venue];
  const roundMult = obs.round <= 2 ? (obs.persona === 'kafka' ? 1.45 : 1.1) : obs.round === 4 ? 0.85 : 1.0;
  const steps = Math.floor(
    CLUE_MAX_STEPS[lot.grade] * p.clueCapMult * roundMult * CLUE_KIND_WEIGHT[lot.kind] * skillProbMult(obs.aiSkill),
  );
  const remainingBudget = Math.max(0, obs.clueBudget - obs.clueSpend);
  let cap = steps * venue.clueStep;
  cap = Math.min(cap, Math.floor(remainingBudget / venue.clueStep) * venue.clueStep);
  cap = Math.min(cap, Math.floor((obs.coins * 0.1) / venue.clueStep) * venue.clueStep);
  return Math.max(0, cap);
}

/**
 * AI 在珍贵线索竞价中的一次行动：返回要出价的线索与金额（最低加价），或 null 表示按兵不动。
 * 规则：领先中的线索不可切换（直接返回 null）；被顶掉后可重新选择任意线索。
 */
export function decideClueMarketAction(obs: AiObservation, rng: Rng): { lotId: string; amount: Money } | null {
  const m = obs.clueMarket;
  if (!m) return null;
  const venue = VENUES[obs.venue];
  if (m.myLeadingLotId !== null) return null;

  const options = m.lots.filter(
    (l) =>
      l.leaderId !== obs.selfId &&
      l.minBid <= obs.coins &&
      l.minBid <= clueWillingness(obs, l),
  );
  if (options.length === 0) return null;

  const scored = options.map((l) => ({
    l,
    score:
      CLUE_GRADE_ORDER[l.grade] * 10 +
      CLUE_KIND_WEIGHT[l.kind] * 4 +
      ((l.leaderIsHuman ?? l.leaderId === obs.humanId) ? 1.5 : 0) -
      l.minBid / (venue.clueStep * 4),
  }));
  scored.sort((a, b) => b.score - a.score);
  const pick = scored[0]!.l;

  let prob = 0.62;
  const pickLeaderIsHuman = pick.leaderIsHuman ?? pick.leaderId === obs.humanId;
  if (pickLeaderIsHuman) prob = 0.7 + 0.2 * clamp01(obs.hostility);
  if (pick.leaderId === null) prob *= 0.85;
  if (obs.persona === 'conservative') prob *= 0.7;
  if (obs.persona === 'kafka' && obs.round <= 2) prob = Math.min(1, prob * 1.25);
  prob *= skillProbMult(obs.aiSkill);

  if (!rng.chance(clamp(prob, 0, 0.95))) return null;
  return { lotId: pick.id, amount: pick.minBid };
}

/** 种子派生的收藏家心仪品类（与盲盒无关，仅由对局种子决定） */
export function favoriteCategoryFromRng(rng: Rng, categories: readonly string[]): string {
  return rng.pick(categories);
}

/** 供 UI 展示的性格说明（静态） */
export const PERSONA_IDS_FOR_AI: PersonaId[] = ['nangong', 'kafka', 'conservative', 'collector'];
