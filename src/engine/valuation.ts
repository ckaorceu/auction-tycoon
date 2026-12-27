import { CATALOG_ITEMS, type CatalogItem } from '../data/catalogItems';
import { CATEGORY_IDS, GRID_COLS, QUALITY_IDS, VENUES, WAN } from './constants';
import type { BoxKnowledge, CategoryId, ItemKnowledge, Knowledge, Money, MoneyRange, QualityId, VenueId } from './types';

/**
 * 图鉴估值模型（纯函数，AI 与玩家共用）：
 * 某件藏品在知识 k 下的候选集合 = 图鉴中满足已知 完整身份 / 品质 / 品类 / 精确宽×高 的全部物资。
 * - 单件与整盒的候选硬边界 [min, max] 100% 包含真值（因为真值就是图鉴标价）；
 * - 估值区间取 参考区间 ∩ 硬边界 ∩ [μ − zσ, μ + zσ]，按 1 万取整落在参考区间内；
 * - 集齐更多线索 → 候选集合变小 → 分布与区间显著收窄。
 */

export const GAMMA_Z_LO = 2.1;
export const GAMMA_Z_HI = 1.75;
export const AVG_CELL_Z = 1.6;
/** 截尾上限分位：削平图鉴里少数 400 万天价长尾对整盒方差的放大，让每条品质/轮廓线索都能灵敏收窄区间 */
export const WINSOR_CAP_Q = 0.92;

export interface Moments {
  mean: number;
  variance: number;
}

export type KnownAttrKey = 'category' | 'quality' | 'footprint' | 'identity' | 'itemValue';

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
  if (k.exactPrice !== undefined) n++;
  return n;
}

export function knownAttributes(k: ItemKnowledge | undefined): KnownAttrKey[] {
  const list: KnownAttrKey[] = [];
  if (!k) return list;
  if (k.category !== undefined) list.push('category');
  if (k.quality !== undefined) list.push('quality');
  if (k.cells !== undefined || k.size !== undefined || k.w !== undefined) list.push('footprint');
  if (k.catalogId !== undefined) list.push('identity');
  if (k.exactPrice !== undefined) list.push('itemValue');
  return list;
}

export function candidateCatalogForKnowledge(_venueId: VenueId, k: ItemKnowledge | undefined): CatalogItem[] {
  if (k?.catalogId !== undefined) {
    const exact = CATALOG_ITEMS.filter((c) => c.id === k.catalogId);
    if (exact.length > 0) return exact;
  }

  const dims: { w: number; h: number } | null =
    k?.w && k?.h ? { w: k.w, h: k.h } : k?.cells ? knownDimsFromCells(k.cells) : null;
  if (k?.exactPrice !== undefined) {
    const exactPriceCands = CATALOG_ITEMS.filter((c) => {
      if (c.price !== k.exactPrice) return false;
      if (k.quality && c.quality !== k.quality) return false;
      if (k.category && c.category !== k.category) return false;
      if (dims && (c.w !== dims.w || c.h !== dims.h)) return false;
      return true;
    });
    if (exactPriceCands.length > 0) return exactPriceCands;
    return CATALOG_ITEMS.filter((c) => c.price === k.exactPrice);
  }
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
  if (k?.exactPrice !== undefined) return { lo: k.exactPrice, hi: k.exactPrice };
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

/** 账簿/件数/最高品质线索推导出的候选排除与剩余名额约束（全部为真信息，绝不误排真值） */
export interface CandidateFilter {
  excludedQ: Set<QualityId>;
  excludedCat: Set<CategoryId>;
  unknownForbidQ: Set<QualityId>;
  unknownForbidCat: Set<CategoryId>;
  requiredQ?: QualityId;
  requiredCat?: CategoryId;
}

export function buildCandidateFilter(itemCount: number, knowledge: Knowledge, bk?: BoxKnowledge): CandidateFilter {
  const excludedQ = new Set<QualityId>();
  const excludedCat = new Set<CategoryId>();
  const maxRank = bk?.maxQuality ? QUALITY_IDS.indexOf(bk.maxQuality) : -1;
  for (const q of QUALITY_IDS) {
    if (bk?.qualityStats?.[q]?.count === 0 || (maxRank >= 0 && QUALITY_IDS.indexOf(q) > maxRank)) excludedQ.add(q);
  }
  for (const cat of CATEGORY_IDS as CategoryId[]) {
    if (bk?.categoryStats?.[cat]?.count === 0) excludedCat.add(cat);
  }

  let unknownQCount = 0;
  for (let i = 1; i <= itemCount; i++) if (knowledge[i]?.quality === undefined) unknownQCount++;
  const unknownForbidQ = new Set<QualityId>();
  let requiredQ: QualityId | undefined;
  for (const q of QUALITY_IDS) {
    const stCount = bk?.qualityStats?.[q]?.count;
    if (stCount === undefined || excludedQ.has(q)) continue;
    let knownQ = 0;
    for (let i = 1; i <= itemCount; i++) if (knowledge[i]?.quality === q) knownQ++;
    const remQ = stCount - knownQ;
    if (remQ <= 0) unknownForbidQ.add(q);
    else if (remQ === unknownQCount && unknownQCount > 0) requiredQ = q;
  }

  let unknownCatCount = 0;
  for (let i = 1; i <= itemCount; i++) if (knowledge[i]?.category === undefined) unknownCatCount++;
  const unknownForbidCat = new Set<CategoryId>();
  let requiredCat: CategoryId | undefined;
  for (const cat of CATEGORY_IDS as CategoryId[]) {
    const stCount = bk?.categoryStats?.[cat]?.count;
    if (stCount === undefined || excludedCat.has(cat)) continue;
    let knownCat = 0;
    for (let i = 1; i <= itemCount; i++) if (knowledge[i]?.category === cat) knownCat++;
    const remCat = stCount - knownCat;
    if (remCat <= 0) unknownForbidCat.add(cat);
    else if (remCat === unknownCatCount && unknownCatCount > 0) requiredCat = cat;
  }

  return { excludedQ, excludedCat, unknownForbidQ, unknownForbidCat, requiredQ, requiredCat };
}

function candsFor(venueId: VenueId, k: ItemKnowledge | undefined, filter?: CandidateFilter): CatalogItem[] {
  const base = candidateCatalogForKnowledge(venueId, k);
  if (!filter) return base;
  const out = base.filter((c) => {
    if (filter.excludedQ.has(c.quality) || filter.excludedCat.has(c.category)) return false;
    if (k?.quality === undefined) {
      if (filter.unknownForbidQ.has(c.quality)) return false;
      if (filter.requiredQ && c.quality !== filter.requiredQ) return false;
    }
    if (k?.category === undefined) {
      if (filter.unknownForbidCat.has(c.category)) return false;
      if (filter.requiredCat && c.category !== filter.requiredCat) return false;
    }
    return true;
  });
  return out.length > 0 ? out : base;
}

export function itemMoments(venueId: VenueId, k: ItemKnowledge | undefined, filter?: CandidateFilter): Moments {
  if (k?.exactPrice !== undefined) return { mean: k.exactPrice, variance: 0 };
  const cands = candsFor(venueId, k, filter);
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

function qualityRankOf(q: QualityId): number {
  return QUALITY_IDS.indexOf(q);
}

/** 应用全仓最高品质上限筛选（maxQuality 线索为真信息，过滤掉高于该品质的所有候选，不损失真值） */
function applyMaxQualityCap(cands: CatalogItem[], maxQ?: QualityId): CatalogItem[] {
  if (!maxQ) return cands;
  const cap = qualityRankOf(maxQ);
  const out = cands.filter((c) => qualityRankOf(c.quality) <= cap);
  return out.length > 0 ? out : cands;
}

/** 把已掌握的分组均价（品质均价 / 专类均价 / 定格均价）作为软锚点融合进单件期望与方差 */
function groupAvgAnchors(k: ItemKnowledge | undefined, bk?: BoxKnowledge): { value: number; weight: number }[] {
  if (!k || !bk || k.exactPrice !== undefined || k.catalogId !== undefined) return [];
  const out: { value: number; weight: number }[] = [];
  if (k.quality && bk.qualityStats?.[k.quality]?.avgPrice !== undefined) {
    out.push({ value: bk.qualityStats[k.quality]!.avgPrice!, weight: 0.75 });
  }
  if (k.category && bk.categoryStats?.[k.category]?.avgPrice !== undefined) {
    out.push({ value: bk.categoryStats[k.category]!.avgPrice!, weight: 0.65 });
  }
  const sz = k.size ?? (k.w && k.h ? k.w * k.h : undefined);
  if (sz !== undefined && bk.sizeAvgPrice?.[sz] !== undefined) {
    out.push({ value: bk.sizeAvgPrice[sz]!, weight: 0.85 });
  }
  return out;
}

/** 单件截尾矩（按品质先验权重求候选 q92 加权分位，把高于它的价格按该分位计权），硬边界 min/max 仍用真实值 */
function itemWinsorMoments(
  venueId: VenueId,
  k: ItemKnowledge | undefined,
  boxKnowledge?: BoxKnowledge,
  filter?: CandidateFilter,
): Moments {
  if (k?.exactPrice !== undefined) return { mean: k.exactPrice, variance: 0 };
  const cands = applyMaxQualityCap(
    candsFor(venueId, k, filter),
    k?.quality === undefined ? boxKnowledge?.maxQuality : undefined,
  );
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
  let mean = m1 / wSum;
  let variance = Math.max(0, m2 / wSum - mean * mean);
  const anchors = groupAvgAnchors(k, boxKnowledge);
  if (anchors.length > 0) {
    let wTotal = 0.8;
    let mAcc = 0.8 * mean;
    let prec = 1;
    for (const a of anchors) {
      wTotal += a.weight;
      mAcc += a.weight * a.value;
      prec += a.weight * 1.2;
    }
    mean = mAcc / wTotal;
    variance = variance / prec;
  }
  return { mean, variance };
}

/** 若某品质/品类的件数已知恰好为 1，且总账已知，则唯一一件该组藏品的价值即等于总账（精确演绎） */
export function deriveEffectiveKnowledge(itemCount: number, knowledge: Knowledge, boxKnowledge?: BoxKnowledge): Knowledge {
  if (!boxKnowledge) return knowledge;
  let out: Knowledge | null = null;
  const ensureOut = (): Knowledge => {
    if (!out) out = { ...knowledge };
    return out;
  };
  for (let i = 1; i <= itemCount; i++) {
    const k = knowledge[i];
    if (!k || k.exactPrice !== undefined) continue;
    const q = k.quality;
    if (q && boxKnowledge.qualityStats?.[q]?.count === 1 && boxKnowledge.qualityStats[q]?.totalValue !== undefined) {
      ensureOut()[i] = { ...k, exactPrice: boxKnowledge.qualityStats[q]!.totalValue };
      continue;
    }
    const cat = k.category;
    if (cat && boxKnowledge.categoryStats?.[cat]?.count === 1 && boxKnowledge.categoryStats[cat]?.totalValue !== undefined) {
      ensureOut()[i] = { ...k, exactPrice: boxKnowledge.categoryStats[cat]!.totalValue };
    }
  }
  return out ?? knowledge;
}

export function boxMoments(
  venueId: VenueId,
  itemCount: number,
  knowledge: Knowledge,
  boxKnowledge?: BoxKnowledge,
): BoxMoments {
  const eff = deriveEffectiveKnowledge(itemCount, knowledge, boxKnowledge);
  const filter = buildCandidateFilter(itemCount, knowledge, boxKnowledge);
  let mean = 0;
  let variance = 0;
  let hardLo = 0;
  let hardHi = 0;
  for (let i = 1; i <= itemCount; i++) {
    const k = eff[i];
    const m = itemWinsorMoments(venueId, k, boxKnowledge, filter);
    mean += m.mean;
    variance += m.variance;
    const cands =
      k?.exactPrice !== undefined
        ? null
        : applyMaxQualityCap(candsFor(venueId, k, filter), k?.quality === undefined ? boxKnowledge?.maxQuality : undefined);
    if (cands) {
      let lo = Number.POSITIVE_INFINITY;
      let hi = 0;
      for (const c of cands) {
        if (c.price < lo) lo = c.price;
        if (c.price > hi) hi = c.price;
      }
      hardLo += Number.isFinite(lo) ? lo : 0;
      hardHi += hi;
    } else {
      hardLo += k!.exactPrice!;
      hardHi += k!.exactPrice!;
    }
  }
  return { mean, sd: Math.sqrt(variance), hardLo, hardHi };
}

/** 玩家是否已掌握任意盒级账簿/均价/最高品质知识 */
export function hasBoxKnowledge(bk?: BoxKnowledge): boolean {
  return hasBoxClueKnowledge(bk);
}

/** 统计盒级账簿情报的分组数（用于按钮计数展示：1 组全仓概况 + 各品质/品类/占格档） */
export function boxKnowledgeGroupCount(bk?: BoxKnowledge): number {
  if (!bk) return 0;
  let n = 0;
  if (bk.totalCells !== undefined || bk.avgCellPrice !== undefined || bk.avgItemPrice !== undefined || bk.maxQuality !== undefined) n++;
  n += Object.keys(bk.qualityStats ?? {}).length;
  n += Object.keys(bk.categoryStats ?? {}).length;
  n += Object.keys(bk.sizeAvgPrice ?? {}).length;
  return n;
}

export function hasAnyKnowledge(itemCount: number, knowledge: Knowledge): boolean {
  for (let i = 1; i <= itemCount; i++) {
    if (attrCount(knowledge[i]) > 0) return true;
  }
  return false;
}

/** 单件候选占格数的概率分布（键为格数） */
function itemSizePmf(venueId: VenueId, k: ItemKnowledge | undefined, filter?: CandidateFilter): Map<number, number> {
  const cands = candsFor(venueId, k, filter);
  const m = new Map<number, number>();
  let wSum = 0;
  for (const c of cands) {
    const w = candidateWeight(venueId, c, Boolean(k?.quality));
    const sz = c.w * c.h;
    m.set(sz, (m.get(sz) ?? 0) + w);
    wSum += w;
  }
  for (const [sz, w] of m) m.set(sz, wSum > 0 ? w / wSum : 1 / m.size);
  return m;
}

/** 全盒总占格数的精确一维分布（0..42 格卷积） */
function totalCellsPrior(itemCount: number, venueId: VenueId, knowledge: Knowledge, filter?: CandidateFilter): { mean: number; variance: number } {
  let dist = new Map<number, number>([[0, 1]]);
  for (let i = 1; i <= itemCount; i++) {
    const sp = itemSizePmf(venueId, knowledge[i], filter);
    const next = new Map<number, number>();
    for (const [s1, p1] of dist) {
      for (const [s2, p2] of sp) next.set(s1 + s2, (next.get(s1 + s2) ?? 0) + p1 * p2);
    }
    dist = next;
  }
  let tot = 0;
  let m1 = 0;
  for (const [s, p] of dist) {
    tot += p;
    m1 += p * s;
  }
  if (tot <= 0) return { mean: itemCount * 2, variance: itemCount };
  const mean = m1 / tot;
  let m2 = 0;
  for (const [s, p] of dist) m2 += p * (s - mean) * (s - mean);
  return { mean, variance: Math.max(1, m2 / tot) };
}

function hasBoxClueKnowledge(bk?: BoxKnowledge): boolean {
  if (!bk) return false;
  return Boolean(
    bk.totalCells !== undefined ||
      bk.avgCellPrice !== undefined ||
      bk.avgItemPrice !== undefined ||
      bk.maxQuality !== undefined ||
      (bk.qualityStats && Object.keys(bk.qualityStats).length > 0) ||
      (bk.categoryStats && Object.keys(bk.categoryStats).length > 0) ||
      (bk.sizeAvgPrice && Object.keys(bk.sizeAvgPrice).length > 0),
  );
}

/** 候选集合中某品质/品类的权重占比（用于估计某分组在当前知识下的期望总账） */
function groupPriorStats(
  venueId: VenueId,
  itemCount: number,
  knowledge: Knowledge,
  match: (c: CatalogItem) => boolean,
  filter?: CandidateFilter,
): { expectedCount: number; expectedValue: number } {
  let expectedCount = 0;
  let expectedValue = 0;
  for (let i = 1; i <= itemCount; i++) {
    const k = knowledge[i];
    // 精确价已知的藏品同样按候选图鉴的概率归属计入分组期望，避免「分组总账 − 分组期望」把已知件价值重复算作增量
    const cands = candsFor(venueId, k, filter);
    let wSum = 0;
    let mW = 0;
    let hitW = 0;
    for (const c of cands) {
      const w = candidateWeight(venueId, c, Boolean(k?.quality));
      wSum += w;
      mW += w * c.price;
      if (match(c)) hitW += w;
    }
    if (wSum > 0) {
      const p = hitW / wSum;
      expectedCount += p;
      expectedValue += (mW / wSum) * p;
    }
  }
  return { expectedCount, expectedValue };
}

/** 保持区间只缩不扩的宽度包络（中心跟随最新估计，宽度取 min(新区间宽, 旧区间宽)） */
export function applyMonotoneEnvelope(next: MoneyRange, prev: MoneyRange | undefined, ref: MoneyRange): MoneyRange {
  if (!prev) return next;
  const refLoU = Math.round(ref.lo / WAN);
  const refHiU = Math.round(ref.hi / WAN);
  const prevWU = Math.max(1, Math.round((prev.hi - prev.lo) / WAN));
  const nextWU = Math.max(1, Math.round((next.hi - next.lo) / WAN));
  const wU = Math.min(refHiU - refLoU, prevWU, nextWU);
  // 右偏价格分布下给下沿保留轻微保护偏移（上限为新宽度 20%，避免精算/单点区间被偏移推离真值）
  const shiftU = Math.min((prevWU - wU) * 0.06, wU * 0.2);
  const midU = (next.lo + next.hi) / 2 / WAN - shiftU;
  let loU = Math.round(midU - wU / 2);
  let hiU = loU + wU;
  if (loU < refLoU) {
    loU = refLoU;
    hiU = loU + wU;
  }
  if (hiU > refHiU) {
    hiU = refHiU;
    loU = hiU - wU;
  }
  loU = Math.max(refLoU, loU);
  return { lo: loU * WAN, hi: hiU * WAN };
}

/**
 * 估值区间：
 * - 单件候选矩求和给出总期望 μ 与总方差 σ²；精确价线索（itemValue）方差直接归零；
 * - 单格均价线索（avgCell）把总价锚定到「均价 × 总占格数分布」，总占格数线索（totalCells）进一步收紧格数不确定度；
 * - 与硬边界 [Σ候选最低, Σ候选最高] 及场次参考区间取交集；可选 prevRange 保证玩家已见区间只缩不扩。
 */
export function estimateRange(
  venueId: VenueId,
  itemCount: number,
  knowledge: Knowledge,
  boxKnowledge?: BoxKnowledge,
  prevRange?: MoneyRange,
): MoneyRange {
  const venue = VENUES[venueId];
  const ref = venue.refRange;
  const hasK = hasAnyKnowledge(itemCount, knowledge);
  if (!hasK && !hasBoxClueKnowledge(boxKnowledge)) return { ...ref };

  const refForEnvelope = ref;

  if (boxKnowledge?.avgCellPrice !== undefined && boxKnowledge.totalCells !== undefined && boxKnowledge.totalCells > 0) {
    const cells = boxKnowledge.totalCells;
    const mid = boxKnowledge.avgCellPrice * cells;
    const half = Math.ceil(cells / 2) + 1;
    const lo = Math.floor(Math.max(ref.lo, mid - half) / WAN) * WAN;
    const hi = Math.ceil(Math.min(ref.hi, mid + half) / WAN) * WAN;
    return applyMonotoneEnvelope({ lo, hi: Math.max(lo, hi) }, prevRange, refForEnvelope);
  }

  // 全仓平均单件价值（avgItemPrice = round(V / N)）→ 总价精确落在 avgItemPrice × N ± (⌈N/2⌉+1) 内。
  if (boxKnowledge?.avgItemPrice !== undefined && itemCount > 0) {
    const n = itemCount;
    const mid = boxKnowledge.avgItemPrice * n;
    const half = Math.ceil(n / 2) + 2;
    const lo = Math.floor(Math.max(ref.lo, mid - half) / WAN) * WAN;
    const hi = Math.ceil(Math.min(ref.hi, mid + half) / WAN) * WAN;
    return applyMonotoneEnvelope({ lo, hi: Math.max(lo, hi) }, prevRange, refForEnvelope);
  }

  // 使用加权截尾矩计算候选总价矩，与真实场次先验（盲盒生成已按参考区间拒绝采样）做精度融合。
  // 盲盒总价分布右偏（低价多、天价尾部少但长），采用 Gamma 分布 Wilson–Hilferty 立方根分位近似而非对称高斯：
  // 区间中心与下沿更贴近典型总价，且融合后标准差严格小于先验标准差。
  const effKnowledge = deriveEffectiveKnowledge(itemCount, knowledge, boxKnowledge);
  const { mean: muI, sd, hardLo, hardHi } = boxMoments(venueId, itemCount, effKnowledge, boxKnowledge);
  const priorSdRatio = venueId === 'mass' ? 0.2739 : venueId === 'nouveau' ? 0.2746 : 0.2679;
  const priorMuRatio = venueId === 'mass' ? 1.0813 : venueId === 'nouveau' ? 1.3036 : 1.3679;
  const refWidth = ref.hi - ref.lo;
  const priorSd = priorSdRatio * refWidth;
  const priorMu = priorMuRatio * refWidth;
  const varI = Math.max(1, sd * sd);
  const varPrior = priorSd * priorSd;
  const varPost = 1 / (1 / varI + 1 / varPrior);
  const muPost = varPost * (muI / varI + priorMu / varPrior);
  const sdPost = Math.sqrt(varPost);
  const shape = Math.max(0.5, (muPost / sdPost) * (muPost / sdPost));
  const scale = muPost / shape;
  const gq = (z: number): number => {
    const t = Math.max(0.1, 1 - 1 / (9 * shape) + z / (3 * Math.sqrt(shape)));
    return shape * scale * t * t * t;
  };
  let loRaw = gq(-GAMMA_Z_LO);
  let hiRaw = gq(GAMMA_Z_HI);

  // 分组总账 / 均价（品质总账、专类总账、品质均价、专类均价）作为附加条件修正整盒估计中心与宽度。
  // 已知分组总价值 T 与当前模型对该组的期望 E[G] 之差反映整盒的盈亏方向；软融合避免把候选偏差误当硬边界。
  let deltaSum = 0;
  let widthMult = 1;
  const filter = buildCandidateFilter(itemCount, effKnowledge, boxKnowledge);
  const applyGroupStat = (st: { totalValue?: Money; avgPrice?: Money; count?: number; totalCells?: number }, match: (c: CatalogItem) => boolean): void => {
    const ps = groupPriorStats(venueId, itemCount, effKnowledge, match, filter);
    if (st.totalValue !== undefined) {
      const diff = st.totalValue - ps.expectedValue;
      deltaSum += 0.55 * diff;
      widthMult *= 0.93;
    } else if (st.avgPrice !== undefined && ps.expectedCount > 0.4) {
      const nG = st.count !== undefined ? st.count : ps.expectedCount;
      const impliedTotal = st.avgPrice * nG;
      const diff = impliedTotal - ps.expectedValue;
      deltaSum += (st.count !== undefined ? 0.6 : 0.45) * diff;
      widthMult *= st.count !== undefined ? 0.9 : 0.95;
    } else if (st.totalCells !== undefined) {
      // 品质测绘（某品质总占格数）：提供该组占格规模约束，进一步收窄总价分布方差（不强行偏移价格中心）
      widthMult *= 0.93;
    } else if (st.count !== undefined) {
      // 件数清点本身也减少组合不确定度（count=0 的候选排除已在上游 candsFor 中硬生效）
      widthMult *= st.count === 0 ? 0.95 : 0.97;
    }
  };
  if (boxKnowledge?.qualityStats) {
    for (const q of QUALITY_IDS) {
      const st = boxKnowledge.qualityStats[q];
      if (st && (st.totalValue !== undefined || st.avgPrice !== undefined || st.totalCells !== undefined || st.count !== undefined)) {
        applyGroupStat(st, (c) => c.quality === q);
      }
    }
  }
  if (boxKnowledge?.categoryStats) {
    for (const cat of CATEGORY_IDS as CategoryId[]) {
      const st = boxKnowledge.categoryStats[cat];
      if (st && (st.totalValue !== undefined || st.avgPrice !== undefined || st.count !== undefined)) {
        applyGroupStat(st, (c) => c.category === cat);
      }
    }
  }
  if (deltaSum !== 0 || widthMult < 1) {
    const center0 = (loRaw + hiRaw) / 2;
    const half0 = (hiRaw - loRaw) / 2;
    const baseHalf = (hiRaw - loRaw) / 2;
    const clampedDelta = Math.max(-0.35 * baseHalf, Math.min(0.35 * baseHalf, deltaSum));
    const nextHalf = half0 * Math.max(0.6, widthMult);
    const center = center0 + clampedDelta;
    loRaw = center - nextHalf;
    hiRaw = center + nextHalf;
  }

  if (boxKnowledge?.avgCellPrice !== undefined) {
    const { mean: muC, variance: varC } = totalCellsPrior(itemCount, venueId, effKnowledge, filter);
    const sdC = Math.sqrt(varC);
    const avg = boxKnowledge.avgCellPrice;
    loRaw = Math.max(loRaw, avg * (muC - AVG_CELL_Z * sdC));
    hiRaw = Math.min(hiRaw, avg * (muC + AVG_CELL_Z * sdC));
  }
  if (boxKnowledge?.totalCells !== undefined) {
    // 已知精确总占格数后，格数不确定性已消除，区间中心围绕当前 μ 收紧
    const half = (hiRaw - loRaw) * 0.4;
    const mid = (loRaw + hiRaw) / 2;
    loRaw = Math.max(loRaw, mid - half);
    hiRaw = Math.min(hiRaw, mid + half);
  }

  let lo = Math.max(ref.lo, hardLo, loRaw);
  let hi = Math.min(ref.hi, hardHi, hiRaw);
  if (loRaw > hiRaw || lo > hi) {
    lo = Math.max(ref.lo, hardLo);
    hi = Math.min(ref.hi, hardHi);
  }
  lo = Math.floor(lo / WAN) * WAN;
  hi = Math.ceil(hi / WAN) * WAN;
  lo = Math.max(ref.lo, Math.min(ref.hi, lo));
  hi = Math.max(lo, Math.min(ref.hi, hi));
  return applyMonotoneEnvelope({ lo, hi }, prevRange, refForEnvelope);
}

/** 单件藏品估价区间：集齐任意两项属性或已知完整身份后给出；使用候选硬边界保证恒包含单件真值 */
export function estimateItemRange(venueId: VenueId, k: ItemKnowledge | undefined): MoneyRange | null {
  if (k?.exactPrice !== undefined || k?.catalogId !== undefined) return itemRange(venueId, k);
  if (attrCount(k) < 2) return null;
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

export function itemMidValue(
  venueId: VenueId,
  k: ItemKnowledge | undefined,
  favoriteCategory?: string,
  favoriteBonus = 0,
  boxKnowledge?: BoxKnowledge,
  filter?: CandidateFilter,
): Money {
  const base = k?.exactPrice !== undefined ? k.exactPrice : itemMoments(venueId, k, filter).mean;
  const anchors = groupAvgAnchors(k, boxKnowledge);
  let m = base;
  if (anchors.length > 0) {
    let wSum = 0.8;
    let acc = 0.8 * base;
    for (const a of anchors) {
      wSum += a.weight;
      acc += a.weight * a.value;
    }
    m = acc / wSum;
  }
  const bonus = favoriteCategory && k?.category === favoriteCategory ? 1 + favoriteBonus : 1;
  return m * bonus;
}

export function valuationMid(venueId: VenueId, itemCount: number, knowledge: Knowledge, favoriteCategory?: string, favoriteBonus = 0, boxKnowledge?: BoxKnowledge): Money {
  const eff = deriveEffectiveKnowledge(itemCount, knowledge, boxKnowledge);
  const filter = buildCandidateFilter(itemCount, knowledge, boxKnowledge);
  let sum = 0;
  for (let i = 1; i <= itemCount; i++) {
    sum += itemMidValue(venueId, eff[i], favoriteCategory, favoriteBonus, boxKnowledge, filter);
  }
  const raw = Math.round(sum / WAN) * WAN;
  if (!hasAnyKnowledge(itemCount, knowledge) && !hasBoxClueKnowledge(boxKnowledge)) {
    return Math.max(VENUES[venueId].refRange.lo, Math.min(VENUES[venueId].refRange.hi, raw));
  }
  const range = estimateRange(venueId, itemCount, eff, boxKnowledge);
  if (hasBoxClueKnowledge(boxKnowledge)) {
    return Math.round((range.lo + range.hi) / 2 / WAN) * WAN;
  }
  return Math.max(range.lo, Math.min(range.hi, raw));
}
