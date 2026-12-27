import { CATALOG_ITEMS, type CatalogItem } from '../data/catalogItems';
import { GRID_COLS, VENUES, WAN } from './constants';
import type { ItemKnowledge, Knowledge, Money, MoneyRange, VenueId } from './types';

/**
 * 图鉴估值模型（纯函数，AI 与玩家共用）：
 * 某件藏品在知识 k 下的候选集合 = 图鉴中满足已知 完整身份 / 品质 / 品类 / 精确宽×高 的全部物资。
 * - 单件与整盒的候选硬边界 [min, max] 100% 包含真值（因为真值就是图鉴标价）；
 * - 估值区间取 参考区间 ∩ 硬边界 ∩ [μ − zσ, μ + zσ]，按 1 万取整落在参考区间内；
 * - 集齐更多线索 → 候选集合变小 → 分布与区间显著收窄。
 */

export const CONFIDENCE_Z = 1.8;
/** 截尾上限分位：削平图鉴里少数 400 万天价长尾对整盒方差的放大，让每条品质/轮廓线索都能灵敏收窄区间 */
export const WINSOR_CAP_Q = 0.92;

export interface Moments {
  mean: number;
  variance: number;
}

export type KnownAttrKey = 'category' | 'quality' | 'footprint' | 'identity';

export function knownDimsFromCells(cells: number[]): { w: number; h: number } | null {
  if (!cells || cells.length === 0) return null;
  const cols = cells.map((c) => c % GRID_COLS);
  const rows = cells.map((c) => Math.floor(c / GRID_COLS));
  return {
    w: Math.max(...cols) - Math.min(...cols) + 1,
    h: Math.max(...rows) - Math.min(...rows) + 1,
  };
}

export function attrCount(k: ItemKnowledge | undefined): number {
  if (!k) return 0;
  let n = 0;
  if (k.category !== undefined) n++;
  if (k.quality !== undefined) n++;
  if (k.cells !== undefined || k.size !== undefined || k.w !== undefined) n++;
  if (k.catalogId !== undefined) n++;
  return n;
}

export function knownAttributes(k: ItemKnowledge | undefined): KnownAttrKey[] {
  const list: KnownAttrKey[] = [];
  if (!k) return list;
  if (k.category !== undefined) list.push('category');
  if (k.quality !== undefined) list.push('quality');
  if (k.cells !== undefined || k.size !== undefined || k.w !== undefined) list.push('footprint');
  if (k.catalogId !== undefined) list.push('identity');
  return list;
}

export function candidateCatalogForKnowledge(_venueId: VenueId, k: ItemKnowledge | undefined): CatalogItem[] {
  if (k?.catalogId !== undefined) {
    const exact = CATALOG_ITEMS.filter((c) => c.id === k.catalogId);
    if (exact.length > 0) return exact;
  }

  const dims: { w: number; h: number } | null =
    k?.w && k?.h ? { w: k.w, h: k.h } : k?.cells ? knownDimsFromCells(k.cells) : null;
  const out = CATALOG_ITEMS.filter((c) => {
    if (k?.quality && c.quality !== k.quality) return false;
    if (k?.category && c.category !== k.category) return false;
    if (dims) {
      if (c.w !== dims.w || c.h !== dims.h) return false;
    } else if (k?.size !== undefined && c.w * c.h !== k.size) return false;
    return true;
  });
  return out.length > 0 ? out : CATALOG_ITEMS;
}

const COUNT_BY_QUALITY: Record<string, number> = Object.fromEntries(
  ['C', 'B', 'A', 'S', 'Z'].map((q) => [q, CATALOG_ITEMS.filter((c) => c.quality === q).length]),
);

function candidateWeight(venueId: VenueId, c: CatalogItem, qualityKnown: boolean): number {
  if (qualityKnown) return 1;
  const w = VENUES[venueId].qualityWeights[c.quality];
  return (w > 0 ? w : 0.005) / Math.max(1, COUNT_BY_QUALITY[c.quality] ?? 1);
}

/** 单件藏品的候选硬边界（元）：候选图鉴物资真实价格 min/max，100% 包含真值 */
export function itemRange(venueId: VenueId, k: ItemKnowledge | undefined): MoneyRange {
  const cands = candidateCatalogForKnowledge(venueId, k);
  let lo = Number.POSITIVE_INFINITY;
  let hi = 0;
  for (const c of cands) {
    if (c.price < lo) lo = c.price;
    if (c.price > hi) hi = c.price;
  }
  if (!Number.isFinite(lo)) lo = 0;
  return { lo, hi: Math.max(lo, hi) };
}

export function itemMoments(venueId: VenueId, k: ItemKnowledge | undefined): Moments {
  const cands = candidateCatalogForKnowledge(venueId, k);
  let wSum = 0;
  let m1 = 0;
  let m2 = 0;
  for (const c of cands) {
    const w = candidateWeight(venueId, c, Boolean(k?.quality));
    wSum += w;
    m1 += w * c.price;
    m2 += w * c.price * c.price;
  }
  if (wSum <= 0) return { mean: 0, variance: 0 };
  const mean = m1 / wSum;
  const variance = Math.max(0, m2 / wSum - mean * mean);
  return { mean, variance };
}

export interface BoxMoments {
  mean: Money;
  sd: number;
  hardLo: Money;
  hardHi: Money;
}

/** 单件截尾矩（按品质先验权重求候选 q92 加权分位，把高于它的价格按该分位计权），硬边界 min/max 仍用真实值 */
function itemWinsorMoments(venueId: VenueId, k: ItemKnowledge | undefined): Moments {
  const cands = candidateCatalogForKnowledge(venueId, k);
  const list = cands.map((c) => ({ p: c.price, w: candidateWeight(venueId, c, Boolean(k?.quality)) })).sort((a, b) => a.p - b.p);
  const tot = list.reduce((s, x) => s + x.w, 0);
  let cap = list.length > 0 ? list[list.length - 1]!.p : 0;
  let acc = 0;
  for (const x of list) {
    acc += x.w;
    if (tot > 0 && acc / tot >= WINSOR_CAP_Q) {
      cap = x.p;
      break;
    }
  }
  let wSum = 0;
  let m1 = 0;
  let m2 = 0;
  for (const x of list) {
    const p = Math.min(x.p, cap);
    wSum += x.w;
    m1 += x.w * p;
    m2 += x.w * p * p;
  }
  if (wSum <= 0) return { mean: 0, variance: 0 };
  const mean = m1 / wSum;
  return { mean, variance: Math.max(0, m2 / wSum - mean * mean) };
}

export function boxMoments(venueId: VenueId, itemCount: number, knowledge: Knowledge): BoxMoments {
  let mean = 0;
  let variance = 0;
  let hardLo = 0;
  let hardHi = 0;
  for (let i = 1; i <= itemCount; i++) {
    const k = knowledge[i];
    const m = itemWinsorMoments(venueId, k);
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

export function estimateRange(venueId: VenueId, itemCount: number, knowledge: Knowledge): MoneyRange {
  const venue = VENUES[venueId];
  const ref = venue.refRange;
  if (!hasAnyKnowledge(itemCount, knowledge)) return { ...ref };

  const { mean: muI, sd, hardLo, hardHi } = boxMoments(venueId, itemCount, knowledge);
  // 贝叶斯精度融合：盲盒总价本身已被场次参考区间约束，先验 (refMid, refVar) 与物品线索似然 (μ, σ²) 融合，
  // 避免少量天价 Z 级候选把未截断均值推到参考区间外而触发满宽回退。
  const varI = Math.max(1, sd * sd);
  const refMid = (ref.lo + ref.hi) / 2;
  const refVar = ((ref.hi - ref.lo) * (ref.hi - ref.lo)) / 12;
  const varPost = 1 / (1 / varI + 1 / refVar);
  const muPost = varPost * (muI / varI + refMid / refVar);
  const sdPost = Math.sqrt(varPost);
  const ciLo = muPost - CONFIDENCE_Z * sdPost;
  const ciHi = muPost + CONFIDENCE_Z * sdPost;
  let loRaw = Math.max(ref.lo, hardLo, ciLo);
  let hiRaw = Math.min(ref.hi, hardHi, ciHi);
  if (loRaw > hiRaw) {
    loRaw = Math.max(ref.lo, hardLo);
    hiRaw = Math.min(ref.hi, hardHi);
  }
  // 向外取整到万：绝不让四舍五入把已知真值挤出区间（尤其候选收敛到单点、价差不足 1 万时）
  let lo = Math.floor(loRaw / WAN) * WAN;
  let hi = Math.ceil(hiRaw / WAN) * WAN;
  lo = Math.max(ref.lo, Math.min(ref.hi, lo));
  hi = Math.max(lo, Math.min(ref.hi, hi));
  return { lo, hi };
}

/** 单件藏品估价区间：集齐任意两项属性或已知完整身份后给出；使用候选硬边界保证恒包含单件真值 */
export function estimateItemRange(venueId: VenueId, k: ItemKnowledge | undefined): MoneyRange | null {
  if (k?.catalogId === undefined && attrCount(k) < 2) return null;
  return itemRange(venueId, k);
}

export function midOf(r: MoneyRange): Money {
  return Math.round((r.lo + r.hi) / 2 / WAN) * WAN;
}

export function widthOf(r: MoneyRange): Money {
  return Math.max(0, r.hi - r.lo);
}

export function shrinkRatio(current: MoneyRange, base: MoneyRange): number {
  const bw = widthOf(base);
  if (bw <= 0) return 0;
  return Math.max(0, Math.min(1, 1 - widthOf(current) / bw));
}

export function rangeContains(outer: MoneyRange, inner: MoneyRange): boolean {
  return inner.lo >= outer.lo && inner.hi <= outer.hi;
}

export function itemMidValue(venueId: VenueId, k: ItemKnowledge | undefined, favoriteCategory?: string, favoriteBonus = 0): Money {
  const m = itemMoments(venueId, k).mean;
  const bonus = favoriteCategory && k?.category === favoriteCategory ? 1 + favoriteBonus : 1;
  return m * bonus;
}

export function valuationMid(venueId: VenueId, itemCount: number, knowledge: Knowledge, favoriteCategory?: string, favoriteBonus = 0): Money {
  let sum = 0;
  for (let i = 1; i <= itemCount; i++) {
    sum += itemMidValue(venueId, knowledge[i], favoriteCategory, favoriteBonus);
  }
  const raw = Math.round(sum / WAN) * WAN;
  if (!hasAnyKnowledge(itemCount, knowledge)) {
    return Math.max(VENUES[venueId].refRange.lo, Math.min(VENUES[venueId].refRange.hi, raw));
  }
  const range = estimateRange(venueId, itemCount, knowledge);
  return Math.max(range.lo, Math.min(range.hi, raw));
}
