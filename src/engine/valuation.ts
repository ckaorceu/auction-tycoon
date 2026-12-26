import {
  C_RANGE,
  CATEGORY_FACTORS,
  CATEGORY_IDS,
  EPS_MAX,
  EPS_MIN,
  F_RANGE,
  FOOTPRINT_FACTORS,
  Q_RANGE,
  QUALITY_IDS,
  QUALITY_VALUE,
  VENUES,
  WAN,
} from './constants';
import type { ItemKnowledge, Knowledge, Money, MoneyRange, VenueId } from './types';

/**
 * 估值模型（纯函数，AI 与玩家共用）：
 *
 *   单件藏品价值（万） = scale × Q(quality) × C(category) × F(footprint) × ε
 *   - Q：品质基准价值（B 38 / A 60 / Z 95 / S 150），未知时按场次品质权重取先验；
 *   - C：品类乘数（0.92 ~ 1.09），未知时在 5 个品类上均匀；
 *   - F：占格乘数（1 格 0.90 / 2 格 1.00 / 4 格 1.10），未知时按铺格先验 {1:0.34, 2:0.50, 4:0.16}；
 *   - ε：隐藏扰动，均匀分布于 [0.95, 1.05]。
 *
 * 线索是硬约束：已知属性直接固定为单点，未知属性保留先验分布。
 * 由条件独立可得单件的条件均值与方差，整盒 = 各件之和：
 *   μ = Σ μ_i，σ = sqrt(Σ var_i)
 * 当前估值区间 = 参考区间 ∩ 模型硬边界 ∩ [μ − zσ, μ + zσ]（z = 2.6，约 99% 高置信）。
 * 模型硬边界 [Σ lo, Σ hi] 恒包含真值；叠加的置信区间让「每一条线索」都能移动均值或收窄方差。
 */

export const CONFIDENCE_Z = 2.6;

/** 铺格先验（与盲盒铺格权重一致：1 格 34%、2 格 50%、4 格 16%） */
export const FOOTPRINT_PRIOR: readonly (readonly [1 | 2 | 4, number])[] = [
  [1, 0.34],
  [2, 0.5],
  [4, 0.16],
];

const EPS_MEAN = (EPS_MIN + EPS_MAX) / 2;
const EPS_SECOND = (EPS_MAX ** 3 - EPS_MIN ** 3) / (3 * (EPS_MAX - EPS_MIN));

export interface Moments {
  /** 均值（元） */
  mean: number;
  /** 方差（元²） */
  variance: number;
}

/** 某件藏品已被玩家确认的属性数量（品类 / 品质 / 轮廓） */
export function attrCount(k: ItemKnowledge | undefined): number {
  if (!k) return 0;
  let n = 0;
  if (k.category !== undefined) n++;
  if (k.quality !== undefined) n++;
  if (k.cells !== undefined && k.size !== undefined) n++;
  return n;
}

/** 已确认的属性列表（用于 UI 展示） */
export function knownAttributes(k: ItemKnowledge | undefined): ('category' | 'quality' | 'footprint')[] {
  const list: ('category' | 'quality' | 'footprint')[] = [];
  if (!k) return list;
  if (k.category !== undefined) list.push('category');
  if (k.quality !== undefined) list.push('quality');
  if (k.cells !== undefined && k.size !== undefined) list.push('footprint');
  return list;
}

/**
 * 单件藏品在当前知识下的价值【硬边界】（元，最坏情况界）。
 * 始终满足：lo ≤ 真值 ≤ hi（对同一场次、任意合法知识集合成立）。
 */
export function itemRange(venueId: VenueId, k: ItemKnowledge | undefined): MoneyRange {
  const scale = VENUES[venueId].scale;
  const qLo = k?.quality ? QUALITY_VALUE[k.quality] : Q_RANGE[0];
  const qHi = k?.quality ? QUALITY_VALUE[k.quality] : Q_RANGE[1];
  const cLo = k?.category ? CATEGORY_FACTORS[k.category] : C_RANGE[0];
  const cHi = k?.category ? CATEGORY_FACTORS[k.category] : C_RANGE[1];
  const fLo = k?.size ? FOOTPRINT_FACTORS[k.size] : F_RANGE[0];
  const fHi = k?.size ? FOOTPRINT_FACTORS[k.size] : F_RANGE[1];

  const lo = Math.max(WAN, Math.floor(scale * qLo * cLo * fLo * EPS_MIN) * WAN);
  const hi = Math.max(lo, Math.ceil(scale * qHi * cHi * fHi * EPS_MAX) * WAN);
  return { lo, hi };
}

/** 单件藏品的条件均值与方差（元 / 元²），仅依赖场次与该藏品已知属性 */
export function itemMoments(venueId: VenueId, k: ItemKnowledge | undefined): Moments {
  const venue = VENUES[venueId];
  const scale = venue.scale;

  let qMean = 0;
  let qSecond = 0;
  if (k?.quality) {
    qMean = QUALITY_VALUE[k.quality];
    qSecond = qMean * qMean;
  } else {
    for (const q of QUALITY_IDS) {
      const w = venue.qualityWeights[q];
      qMean += QUALITY_VALUE[q] * w;
      qSecond += QUALITY_VALUE[q] * QUALITY_VALUE[q] * w;
    }
  }

  let cMean = 0;
  let cSecond = 0;
  if (k?.category) {
    cMean = CATEGORY_FACTORS[k.category];
    cSecond = cMean * cMean;
  } else {
    for (const c of CATEGORY_IDS) {
      const f = CATEGORY_FACTORS[c];
      cMean += f / CATEGORY_IDS.length;
      cSecond += (f * f) / CATEGORY_IDS.length;
    }
  }

  let fMean = 0;
  let fSecond = 0;
  if (k?.size) {
    fMean = FOOTPRINT_FACTORS[k.size];
    fSecond = fMean * fMean;
  } else {
    for (const [size, w] of FOOTPRINT_PRIOR) {
      const f = FOOTPRINT_FACTORS[size];
      fMean += f * w;
      fSecond += f * f * w;
    }
  }

  const meanWan = scale * qMean * cMean * fMean * EPS_MEAN;
  const secondWan = scale * scale * qSecond * cSecond * fSecond * EPS_SECOND;
  const varianceWan = Math.max(0, secondWan - meanWan * meanWan);
  return { mean: meanWan * WAN, variance: varianceWan * WAN * WAN };
}

export interface BoxMoments {
  mean: Money;
  /** 标准差（元） */
  sd: number;
  /** 模型硬边界（Σ lo, Σ hi），恒包含真值 */
  hardLo: Money;
  hardHi: Money;
}

/** 整盒的条件均值 / 标准差 / 硬边界（仅依赖场次、藏品件数与知识） */
export function boxMoments(venueId: VenueId, itemCount: number, knowledge: Knowledge): BoxMoments {
  let mean = 0;
  let variance = 0;
  let hardLo = 0;
  let hardHi = 0;
  for (let i = 1; i <= itemCount; i++) {
    const k = knowledge[i];
    const m = itemMoments(venueId, k);
    mean += m.mean;
    variance += m.variance;
    const hard = itemRange(venueId, k);
    hardLo += hard.lo;
    hardHi += hard.hi;
  }
  return { mean, sd: Math.sqrt(variance), hardLo, hardHi };
}

export function hasAnyKnowledge(itemCount: number, knowledge: Knowledge): boolean {
  for (let i = 1; i <= itemCount; i++) {
    if (attrCount(knowledge[i]) > 0) return true;
  }
  return false;
}

/**
 * 当前估值区间：
 * - 尚无任何线索时，等于场次参考区间（玩家初始只知道参考区间）；
 * - 有一条及以上线索后 = 参考区间 ∩ 硬边界 ∩ 高置信区间 [μ − zσ, μ + zσ]。
 * 每条线索都会移动均值或收窄方差：总体显著收缩，局部可能随预期修正略有平移。
 */
export function estimateRange(venueId: VenueId, itemCount: number, knowledge: Knowledge): MoneyRange {
  const venue = VENUES[venueId];
  const ref = venue.refRange;
  if (!hasAnyKnowledge(itemCount, knowledge)) return { ...ref };

  const { mean, sd, hardLo, hardHi } = boxMoments(venueId, itemCount, knowledge);
  const ciLo = Math.floor((mean - CONFIDENCE_Z * sd) / WAN) * WAN;
  const ciHi = Math.ceil((mean + CONFIDENCE_Z * sd) / WAN) * WAN;
  let lo = Math.max(ref.lo, hardLo, ciLo);
  let hi = Math.min(ref.hi, hardHi, ciHi);
  if (lo > hi) {
    // 极端保护：信息异常时退化为均值附近 ±1 万，仍落在参考区间内
    const mid = Math.max(ref.lo, Math.min(ref.hi, Math.floor(mean / WAN) * WAN));
    lo = Math.max(ref.lo, mid - WAN);
    hi = Math.min(ref.hi, mid + WAN);
  }
  return { lo, hi };
}

/**
 * 单件藏品估价区间：需集齐任意两项属性（品质 + 轮廓/品类 中任意两项）。
 * 同样使用「硬边界 ∩ 高置信区间 [μ_i ± zσ_i]」。
 */
export function estimateItemRange(venueId: VenueId, k: ItemKnowledge | undefined): MoneyRange | null {
  if (attrCount(k) < 2) return null;
  const hard = itemRange(venueId, k);
  const { mean, variance } = itemMoments(venueId, k);
  const sd = Math.sqrt(variance);
  const lo = Math.max(hard.lo, Math.floor((mean - CONFIDENCE_Z * sd) / WAN) * WAN);
  const hi = Math.min(hard.hi, Math.ceil((mean + CONFIDENCE_Z * sd) / WAN) * WAN);
  if (lo >= hi) return hard;
  return { lo: Math.max(WAN, lo), hi };
}

export function midOf(r: MoneyRange): Money {
  return Math.round((r.lo + r.hi) / 2 / WAN) * WAN;
}

export function widthOf(r: MoneyRange): Money {
  return Math.max(0, r.hi - r.lo);
}

/** 区间已收缩的比例（0..1） */
export function shrinkRatio(current: MoneyRange, base: MoneyRange): number {
  const bw = widthOf(base);
  if (bw <= 0) return 0;
  return Math.max(0, Math.min(1, 1 - widthOf(current) / bw));
}

/** 检查 inner 是否完全包含于 outer（测试与断言用） */
export function rangeContains(outer: MoneyRange, inner: MoneyRange): boolean {
  return inner.lo >= outer.lo && inner.hi <= outer.hi;
}

/**
 * 单件藏品在某玩家眼中的期望价值（条件均值），
 * 收藏家对已知的心仪品类按 favoriteBonus 上浮。
 */
export function itemMidValue(venueId: VenueId, k: ItemKnowledge | undefined, favoriteCategory?: string, favoriteBonus = 0): Money {
  const m = itemMoments(venueId, k).mean;
  const bonus = favoriteCategory && k?.category === favoriteCategory ? 1 + favoriteBonus : 1;
  return m * bonus;
}

/**
 * 整盒在某玩家眼中的期望价值（条件期望 μ = Σ μ_i，可带收藏家偏好），
 * 四舍五入到 1 万，并钳制在场次参考区间内。
 */
export function valuationMid(venueId: VenueId, itemCount: number, knowledge: Knowledge, favoriteCategory?: string, favoriteBonus = 0): Money {
  const venue = VENUES[venueId];
  let sum = 0;
  for (let i = 1; i <= itemCount; i++) {
    sum += itemMidValue(venueId, knowledge[i], favoriteCategory, favoriteBonus);
  }
  const clamped = Math.max(venue.refRange.lo, Math.min(venue.refRange.hi, sum));
  return Math.max(WAN, Math.round(clamped / WAN) * WAN);
}
