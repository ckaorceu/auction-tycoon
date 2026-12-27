import { CATALOG_ITEMS, type CatalogItem } from '../data/catalogItems';
import {
  BASE_ITEM_CLUE_KINDS,
  CATEGORY_IDS,
  CATEGORY_NAME,
  CLUE_GRADE_OF,
  GRID_CELLS,
  GRID_COLS,
  GRID_ROWS,
  ITEM_VALUE_TOP_COUNT,
  QUALITY_COLOR_NAME,
  QUALITY_IDS,
  VENUES,
} from './constants';
import { deriveRng, hashString, type Rng } from './rng';
import type {
  BlindBox,
  BoxItem,
  ClueAttr,
  ClueFact,
  ClueGrade,
  ClueKind,
  QualityId,
  VenueId,
} from './types';

const BY_QUALITY = new Map<QualityId, CatalogItem[]>(
  QUALITY_IDS.map((q) => [q, CATALOG_ITEMS.filter((c) => c.quality === q)]),
);

function rectCells(r: number, c: number, w: number, h: number): number[] {
  const cells: number[] = [];
  for (let rr = r; rr < r + h; rr++) {
    for (let cc = c; cc < c + w; cc++) cells.push(rr * GRID_COLS + cc);
  }
  return cells;
}

export interface Placement {
  r: number;
  c: number;
  cells: number[];
}

/** 在网格箱中无重叠地摆放给定的图鉴矩形藏品；放不下返回 null */
export function placeCatalogItems(rng: Rng, items: CatalogItem[]): Placement[] | null {
  const used = new Array<boolean>(GRID_CELLS).fill(false);
  const order = items
    .map((it, idx) => ({ it, idx, area: it.w * it.h }))
    .sort((a, b) => b.area - a.area || a.idx - b.idx);
  const out: { idx: number; placement: Placement }[] = [];

  for (const entry of order) {
    const { w, h } = entry.it;
    const spots: Placement[] = [];
    for (let r = 0; r + h <= GRID_ROWS; r++) {
      for (let c = 0; c + w <= GRID_COLS; c++) {
        const cells = rectCells(r, c, w, h);
        if (cells.every((cell) => !used[cell])) spots.push({ r, c, cells });
      }
    }
    if (spots.length === 0) return null;
    const chosen = rng.pick(spots);
    for (const cell of chosen.cells) used[cell] = true;
    out.push({ idx: entry.idx, placement: chosen });
  }

  // 按输入数组原始下标返回，保证 placements[i] 对应 picks[i]
  out.sort((a, b) => a.idx - b.idx);
  return out.map((x) => x.placement);
}

export function factIdOf(itemId: number, kind: ClueKind, suffix?: string): string {
  return suffix ? `${itemId}:${kind}:${suffix}` : `${itemId}:${kind}`;
}

/** 官方定格估价格数名称（对齐 BidKing_Clue_Name_67~71） */
const SIZE_CN_LABEL: Record<number, string> = { 1: '一格', 2: '两格', 3: '三格', 4: '四格', 6: '六格' };
const QUALITY_FOOTPRINT_TITLE: Record<QualityId, string> = {
  C: '翠光显形',
  B: '蓝光显形',
  A: '紫色鉴影',
  S: '金色鉴影',
  Z: '红色鉴影',
};

function comboLabelOf(attrs: readonly ClueAttr[]): string {
  const hasQ = attrs.includes('quality');
  const hasF = attrs.includes('footprint');
  const hasC = attrs.includes('category');
  if (hasQ && hasF && hasC) return '轮廓、品质和类型';
  if (hasQ && hasF) return '品质和轮廓';
  if (hasF && hasC) return '轮廓和类型';
  if (hasQ && hasC) return '品质和类型';
  if (hasQ) return '品质';
  if (hasF) return '轮廓';
  return '类型';
}

/**
 * 由盒内藏品派生全部可售线索事实（全部真实信息，由 (seed, items) 完全确定）：
 * 1) 每件 4 类基础线索 + 最高价前 3 的价值线索 + 全仓测绘 / 全仓格价；
 * 2) 对齐官方 BidKing_Clue 表（3.4 TextMap 原文模板）扩充的 20 类官方线索族：
 *    轮廓扫描/品质鉴别批量版、复合属性、品质鉴影、专类鉴影、品类探光、
 *    顶阶寻踪/量尺/估价/现身、巨物寻踪/鉴品/估价、最高价值轮廓/头筹现身、稀类现身，
 *    以及顶阶探测、品质测绘/清点/总账/均价、专类清点/总账/均价、定格估价、全仓均价。
 */
export function buildFacts(
  items: Pick<BoxItem, 'id' | 'value' | 'category' | 'quality' | 'size'>[],
  seed?: number,
): ClueFact[] {
  const facts: ClueFact[] = [];
  const seenIds = new Set<string>();
  const fallbackSeed = hashString(items.map((i) => `${i.id}.${i.value}.${i.quality}.${i.category}.${i.size}`).join('|'));
  const rng: Rng = deriveRng(seed ?? fallbackSeed, 'official-clue-facts-v2');

  const push = (f: ClueFact): void => {
    let id = f.id;
    let n = 2;
    while (seenIds.has(id)) {
      id = `${f.id}~${n++}`;
    }
    seenIds.add(id);
    facts.push({ ...f, id });
  };

  const meta = (title: string, preview: string, stars: number) => ({
    title,
    preview,
    stars,
  });
  const mkItemFact = (
    itemId: number,
    kind: ClueKind,
    grade: ClueGrade,
    title: string,
    preview: string,
    stars: number,
    extra?: Partial<ClueFact>,
    suffix?: string,
  ): void => {
    push({ id: factIdOf(itemId, kind, suffix), kind, grade, itemId, ...meta(title, preview, stars), ...extra });
  };
  const mkBoxFact = (
    kind: ClueKind,
    grade: ClueGrade,
    title: string,
    preview: string,
    stars: number,
    suffix: string,
    extra?: Partial<ClueFact>,
  ): void => {
    push({ id: factIdOf(0, kind, suffix), kind, grade, itemId: 0, ...meta(title, preview, stars), ...extra });
  };

  // 1. 基础单品线索（保留原有 ID 格式 `${itemId}:${kind}`，兼容存档与既有规则）
  const basePreview: Record<string, { title: string; preview: string; stars: number }> = {
    category: { title: '类型鉴别', preview: '显示1件藏品的类型。', stars: 3 },
    quality: { title: '品质鉴别·一件', preview: '随机显示1件藏品的品质。', stars: 3 },
    footprint: { title: '轮廓扫描·一件', preview: '随机显示1件藏品的轮廓。', stars: 3 },
    identity: { title: '随机抽检·一件', preview: '随机显示1件藏品的完整信息。', stars: 5 },
  };
  for (const item of items) {
    for (const kind of BASE_ITEM_CLUE_KINDS) {
      const m = basePreview[kind]!;
      push({
        id: factIdOf(item.id, kind),
        kind,
        grade: CLUE_GRADE_OF[kind],
        itemId: item.id,
        ...meta(m.title, m.preview, m.stars),
      });
    }
  }
  const topItems = [...items].sort((a, b) => b.value - a.value || a.id - b.id).slice(0, ITEM_VALUE_TOP_COUNT);
  for (const item of topItems) {
    mkItemFact(item.id, 'itemValue', CLUE_GRADE_OF.itemValue, '头筹估价', '显示1件高价藏品的价值为?。', 4);
  }
  mkBoxFact('totalCells', CLUE_GRADE_OF.totalCells, '全仓测绘', '所有藏品的总占格数为?格。', 4, '', { id: factIdOf(0, 'totalCells') });
  mkBoxFact('avgCell', CLUE_GRADE_OF.avgCell, '全仓格价', '所有藏品占格每格的均价为?。', 6, '', { id: factIdOf(0, 'avgCell') });

  // 2. 批量轮廓：轮廓扫描·三件 / 四象窥影 / 轮廓扫描·五件
  const shuffledItems = rng.shuffle(items);
  const fpCounts: { n: number; title: string; grade: ClueGrade; stars: number }[] = [
    { n: 3, title: '轮廓扫描·三件', grade: 'rare', stars: 3 },
    { n: 4, title: '四象窥影', grade: 'rare', stars: 4 },
    { n: 5, title: '轮廓扫描·五件', grade: 'rare', stars: 4 },
  ];
  for (const v of fpCounts) {
    const n = Math.min(v.n, items.length);
    const targetIds = shuffledItems.slice(0, n).map((i) => i.id).sort((a, b) => a - b);
    mkItemFact(targetIds[0] ?? 0, 'batchFootprint', v.grade, v.title, `随机显示${n}件藏品的轮廓。`, v.stars, { targetIds, attrs: ['footprint'] }, String(v.n));
  }

  // 3. 批量品质：品质鉴别·三件 / 五件
  for (const v of [
    { n: 3, title: '品质鉴别·三件', grade: 'common' as ClueGrade, stars: 3 },
    { n: 5, title: '品质鉴别·五件', grade: 'rare' as ClueGrade, stars: 4 },
  ]) {
    const n = Math.min(v.n, items.length);
    const targetIds = rng.shuffle(items).slice(0, n).map((i) => i.id).sort((a, b) => a - b);
    mkItemFact(targetIds[0] ?? 0, 'batchQuality', v.grade, v.title, `随机显示${n}件藏品的品质。`, v.stars, { targetIds, attrs: ['quality'] }, String(v.n));
  }

  // 4. 复合鉴别（官方 2302 / 2501 / 2702 / 2602 系列）
  const combos: { n: number; attrs: ClueAttr[]; tag: string; grade: ClueGrade; stars: number }[] = [
    { n: 2, attrs: ['quality', 'footprint'], tag: 'qf2', grade: 'rare', stars: 4 },
    { n: 1, attrs: ['footprint', 'category'], tag: 'fc1', grade: 'rare', stars: 3 },
    { n: 2, attrs: ['quality', 'category'], tag: 'qc2', grade: 'common', stars: 3 },
    { n: 2, attrs: ['footprint', 'quality', 'category'], tag: 'fqc2', grade: 'epic', stars: 5 },
  ];
  for (const c of combos) {
    const n = Math.min(c.n, items.length);
    const targetIds = rng.shuffle(items).slice(0, n).map((i) => i.id).sort((a, b) => a - b);
    const label = comboLabelOf(c.attrs);
    const title = c.tag === 'qf2' ? '随机2件·品质和轮廓' : c.tag === 'fc1' ? '随机1件·轮廓和类型' : c.tag === 'qc2' ? '随机2件·品质和类型' : '随机2件·轮廓、品质和类型';
    mkItemFact(
      targetIds[0] ?? 0,
      'comboScan',
      c.grade,
      title,
      `随机显示${n}件藏品的${label}。`,
      c.stars,
      { targetIds, attrs: c.attrs },
      c.tag,
    );
  }

  // 5. 品质鉴影：显示所有 X 色藏品的轮廓（C 翠光显形 / B 蓝光显形 / A 紫色鉴影 / S 金色鉴影 / Z 红色鉴影）
  const presentQualities = QUALITY_IDS.filter((q) => items.some((i) => i.quality === q));
  for (const q of presentQualities) {
    const targetIds = items.filter((i) => i.quality === q).map((i) => i.id).sort((a, b) => a - b);
    const grade: ClueGrade = q === 'C' || q === 'B' ? 'common' : q === 'A' ? 'rare' : 'epic';
    const stars = grade === 'common' ? 3 : grade === 'rare' ? 4 : q === 'Z' ? 6 : 5;
    mkItemFact(
      targetIds[0] ?? 0,
      'qualityFootprint',
      grade,
      QUALITY_FOOTPRINT_TITLE[q],
      `显示所有${QUALITY_COLOR_NAME[q]}藏品的轮廓。`,
      stars,
      { targetIds, paramQuality: q, attrs: ['footprint'] },
      q,
    );
  }

  // 6. 专类鉴影（4 个品类）与 品类探光·一类（3 个品类）
  const presentCategories = CATEGORY_IDS.filter((c) => items.some((i) => i.category === c));
  const fpCats = rng.shuffle(presentCategories).slice(0, Math.min(4, presentCategories.length));
  for (const cat of fpCats) {
    const targetIds = items.filter((i) => i.category === cat).map((i) => i.id).sort((a, b) => a - b);
    mkItemFact(
      targetIds[0] ?? 0,
      'categoryFootprint',
      'common',
      '专类鉴影',
      `显示${CATEGORY_NAME[cat]}类藏品的轮廓。`,
      4,
      { targetIds, paramCategory: cat, attrs: ['footprint'] },
      cat,
    );
  }
  const probeCats = rng.shuffle(presentCategories).slice(0, Math.min(3, presentCategories.length));
  for (const cat of probeCats) {
    const targetIds = items.filter((i) => i.category === cat).map((i) => i.id).sort((a, b) => a - b);
    mkItemFact(
      targetIds[0] ?? 0,
      'categoryQuality',
      'rare',
      '品类探光·一类',
      '随机选择1种品类，显示所选品类全部藏品的品质。',
      4,
      { targetIds, paramCategory: cat, attrs: ['quality'] },
      cat,
    );
  }

  // 7. 顶阶情报（最高品质藏品）：顶阶寻踪 / 顶阶量尺 / 顶阶估价 / 顶阶现身
  const maxQ = [...presentQualities].sort((a, b) => QUALITY_IDS.indexOf(a) - QUALITY_IDS.indexOf(b)).pop()!;
  const maxQItems = items.filter((i) => i.quality === maxQ);
  const topQVariants: { attrs: ClueAttr[]; title: string; preview: string; grade: ClueGrade; stars: number; tag: string }[] = [
    { attrs: ['footprint'], title: '顶阶寻踪', preview: '随机显示1件最高品质藏品的轮廓。', grade: 'rare', stars: 4, tag: 'fp' },
    { attrs: ['itemSize'], title: '顶阶量尺', preview: '随机1件最高品质藏品的占格数为?格。', grade: 'rare', stars: 4, tag: 'sz' },
    { attrs: ['itemValue'], title: '顶阶估价', preview: '随机1件最高品质藏品的价值为?。', grade: 'rare', stars: 4, tag: 'val' },
    { attrs: ['identity'], title: '顶阶现身', preview: '随机显示1件最高品质的藏品的完整信息。', grade: 'epic', stars: 5, tag: 'id' },
  ];
  for (const v of topQVariants) {
    const chosen = rng.pick(maxQItems);
    mkItemFact(
      chosen.id,
      'topQualityInfo',
      v.grade,
      v.title,
      v.preview,
      v.stars,
      { targetIds: [chosen.id], attrs: v.attrs, paramQuality: maxQ },
      v.tag,
    );
  }

  // 8. 巨物情报（占格最多藏品）：巨物寻踪 / 巨物鉴品 / 巨物估价
  const maxSize = Math.max(...items.map((i) => i.size));
  const maxSizeItems = items.filter((i) => i.size === maxSize);
  const maxVariants: { attrs: ClueAttr[]; title: string; preview: string; grade: ClueGrade; stars: number; tag: string }[] = [
    { attrs: ['footprint'], title: '巨物寻踪', preview: '随机显示1件占格最多藏品的轮廓。', grade: 'rare', stars: 4, tag: 'fp' },
    { attrs: ['quality'], title: '巨物鉴品', preview: '随机显示1件占格最多藏品的品质。', grade: 'rare', stars: 3, tag: 'q' },
    { attrs: ['itemValue'], title: '巨物估价', preview: '随机1件占格最多藏品的价值为?。', grade: 'rare', stars: 4, tag: 'val' },
  ];
  for (const v of maxVariants) {
    const chosen = rng.pick(maxSizeItems);
    mkItemFact(chosen.id, 'maxSizeInfo', v.grade, v.title, v.preview, v.stars, { targetIds: [chosen.id], attrs: v.attrs }, v.tag);
  }

  // 9. 最高价值：最高价值·轮廓 / 头筹现身
  const maxValue = Math.max(...items.map((i) => i.value));
  const maxValueItems = items.filter((i) => i.value === maxValue);
  const bestValFp = rng.pick(maxValueItems);
  mkItemFact(
    bestValFp.id,
    'topValueInfo',
    'rare',
    '最高价值·轮廓',
    '随机显示1件价值最高藏品的轮廓。',
    4,
    { targetIds: [bestValFp.id], attrs: ['footprint'] },
    'fp',
  );
  const bestValId = rng.pick(maxValueItems);
  mkItemFact(
    bestValId.id,
    'topValueInfo',
    'epic',
    '头筹现身',
    '显示1件最高价值的藏品的完整信息。',
    5,
    { targetIds: [bestValId.id], attrs: ['identity'] },
    'id',
  );

  // 10. 稀类现身：显示藏品数量最少的品类中的所有藏品的完整信息（在已出现的品类中取数量最少）
  const minCatCount = Math.min(...presentCategories.map((c) => items.filter((i) => i.category === c).length));
  const rareCats = presentCategories.filter((c) => items.filter((i) => i.category === c).length === minCatCount);
  const rareCat = rng.pick(rareCats);
  const rareIds = items.filter((i) => i.category === rareCat).map((i) => i.id).sort((a, b) => a - b);
  mkItemFact(
    rareIds[0] ?? 0,
    'rareCategory',
    'epic',
    '稀类现身',
    '显示藏品数量最少的品类中的所有藏品的完整信息。',
    5,
    { targetIds: rareIds, paramCategory: rareCat, attrs: ['identity'] },
  );

  // 11. 顶阶探测：本场藏品的最高品质为 X（盒级）
  mkBoxFact('maxQuality', 'common', '顶阶探测', '本场藏品的最高品质为?。', 3, 'max', { paramQuality: maxQ });

  // 12. 品质测绘 / 品质清点 / 品质总账 / 品质均价（官方颜色话术 + 对应官方线索名）
  const pickedCellQs = rng.shuffle(presentQualities).slice(0, Math.min(3, presentQualities.length));
  for (const q of pickedCellQs) {
    const grade: ClueGrade = q === 'C' || q === 'B' ? 'common' : q === 'Z' || q === 'S' ? 'epic' : 'rare';
    mkBoxFact(
      'qualityCells',
      grade,
      `${QUALITY_COLOR_NAME[q]}测绘`,
      `所有${QUALITY_COLOR_NAME[q]}藏品的总占格数为?格。`,
      grade === 'common' ? 3 : grade === 'rare' ? 4 : 5,
      q,
      { paramQuality: q },
    );
  }

  // 品质清点：必含最高品质档，另抽 2 档（允许该品质数量为 0，0 件本身就是重要信息）
  const otherQs = rng.shuffle(QUALITY_IDS.filter((q) => q !== maxQ)).slice(0, 2);
  for (const q of [maxQ, ...otherQs]) {
    const grade: ClueGrade = q === 'C' || q === 'B' ? 'common' : q === 'Z' ? 'epic' : 'rare';
    mkBoxFact(
      'qualityCount',
      grade,
      `${QUALITY_COLOR_NAME[q]}清点`,
      `所有${QUALITY_COLOR_NAME[q]}藏品的总数量为?件。`,
      grade === 'common' ? 3 : grade === 'rare' ? 4 : 5,
      q,
      { paramQuality: q },
    );
  }

  const pickedTotalQs = rng.shuffle(presentQualities).slice(0, Math.min(2, presentQualities.length));
  for (const q of pickedTotalQs) {
    const grade: ClueGrade = q === 'S' || q === 'Z' ? 'epic' : q === 'A' ? 'rare' : 'common';
    mkBoxFact(
      'qualityTotal',
      grade,
      `${QUALITY_COLOR_NAME[q]}总账`,
      `所有${QUALITY_COLOR_NAME[q]}藏品的总价值为?。`,
      grade === 'common' ? 3 : grade === 'rare' ? 4 : 5,
      q,
      { paramQuality: q },
    );
  }

  const avgQsPool = presentQualities.filter((q) => q === 'A' || q === 'S' || q === 'Z');
  const pickedAvgQs = rng.shuffle(avgQsPool.length >= 2 ? avgQsPool : presentQualities).slice(0, 2);
  for (const q of pickedAvgQs) {
    const grade: ClueGrade = q === 'S' || q === 'Z' ? 'epic' : 'rare';
    mkBoxFact(
      'qualityAvg',
      grade,
      `${QUALITY_COLOR_NAME[q]}均价`,
      `所有${QUALITY_COLOR_NAME[q]}藏品的平均单件价值为?。`,
      grade === 'epic' ? 5 : 4,
      q,
      { paramQuality: q },
    );
  }

  // 13. 专类清点 / 专类总账 / 专类均价
  for (const cat of rng.shuffle(presentCategories).slice(0, Math.min(2, presentCategories.length))) {
    mkBoxFact('categoryCount', 'common', '专类清点', `${CATEGORY_NAME[cat]}类藏品的总数量为?件。`, 3, cat, { paramCategory: cat });
  }
  for (const cat of rng.shuffle(presentCategories).slice(0, Math.min(2, presentCategories.length))) {
    mkBoxFact('categoryTotal', 'rare', '专类总账', `${CATEGORY_NAME[cat]}类藏品的总价值为?。`, 4, cat, { paramCategory: cat });
  }
  for (const cat of rng.shuffle(presentCategories).slice(0, Math.min(2, presentCategories.length))) {
    mkBoxFact('categoryAvg', 'rare', '专类均价', `${CATEGORY_NAME[cat]}类藏品的平均单件价值为?。`, 4, cat, { paramCategory: cat });
  }

  // 14. 定格估价：1/2/4/6 格（图鉴实际存在这些占格档位；仅抽取本盒真实存在的格数档）
  const candidateSizes = [1, 2, 4, 6].filter((sz) => items.some((i) => i.size === sz));
  for (const sz of rng.shuffle(candidateSizes).slice(0, Math.min(3, candidateSizes.length))) {
    mkBoxFact(
      'sizeAvgPrice',
      'rare',
      `定格估价·${SIZE_CN_LABEL[sz]}`,
      `所有占格恰好为${sz}格的藏品，其平均单件价值为?。`,
      sz === 1 || sz === 2 ? 5 : 4,
      String(sz),
      { paramSize: sz },
    );
  }

  // 15. 全仓均价（官方 ID 58）：所有藏品的平均单件价值
  mkBoxFact('avgItemPrice', 'rare', '全仓均价', '所有藏品的平均单件价值为?。', 4, 'all', {});

  return facts;
}

/** 按场次品质权重随机抽取 n 件图鉴物资（允许同种物资多件出现） */
function sampleCatalog(rng: Rng, venueId: VenueId, count: number): CatalogItem[] {
  const weights = VENUES[venueId].qualityWeights;
  const entries = QUALITY_IDS.filter((q) => weights[q] > 0).map((q) => [q, weights[q]] as const);
  const picked: CatalogItem[] = [];
  for (let i = 0; i < count; i++) {
    const q = rng.weighted(entries);
    picked.push(rng.pick(BY_QUALITY.get(q)!));
  }
  return picked;
}

/**
 * 生成一个图鉴盲盒：全部属性由 (seed, venue) 确定。
 * 每件藏品真值 = 图鉴标准标价，抽中并在 7×6 网格内无重叠摆放后，整盒总价落在场次参考区间内。
 */
export function generateBlindBox(venueId: VenueId, seed: number): BlindBox {
  const venue = VENUES[venueId];
  const rng = deriveRng(seed, 'blindbox', venueId);
  let fallback: { picks: CatalogItem[]; placements: Placement[] } | null = null;
  let bestDist = Number.POSITIVE_INFINITY;

  for (let attempt = 0; attempt < 320; attempt++) {
    const targetCount = rng.int(venue.itemCountRange[0], venue.itemCountRange[1]);
    const picks = sampleCatalog(rng, venueId, targetCount);
    const placements = placeCatalogItems(rng, picks);
    if (!placements) continue;

    const total = picks.reduce((s, it) => s + it.price, 0);
    if (total >= venue.refRange.lo && total <= venue.refRange.hi) {
      return buildBoxFromPlacements(venueId, seed, picks, placements);
    }
    const mid = (venue.refRange.lo + venue.refRange.hi) / 2;
    const dist = Math.abs(total - mid);
    if (dist < bestDist) {
      bestDist = dist;
      fallback = { picks, placements };
    }
  }

  // 极低概率兜底：不篡改任何图鉴标价，只把本盒参考区间扩到包含真值
  if (fallback) {
    const box = buildBoxFromPlacements(venueId, seed, fallback.picks, fallback.placements);
    return {
      ...box,
      refRange: {
        lo: Math.min(venue.refRange.lo, box.totalValue),
        hi: Math.max(venue.refRange.hi, box.totalValue),
      },
    };
  }

  // 理论不可达兜底：1×1 物件一定能放进网格
  const tiny = CATALOG_ITEMS.filter((it) => it.w === 1 && it.h === 1);
  const pool = tiny.length > 0 ? tiny : CATALOG_ITEMS.slice(0, 12);
  const picks = Array.from({ length: 12 }, () => rng.pick(pool));
  const placements = placeCatalogItems(rng, picks)!;
  const box = buildBoxFromPlacements(venueId, seed, picks, placements);
  return { ...box, refRange: { lo: Math.min(box.refRange.lo, box.totalValue), hi: Math.max(box.refRange.hi, box.totalValue) } };
}

function buildBoxFromPlacements(venueId: VenueId, seed: number, picks: CatalogItem[], placements: Placement[]): BlindBox {
  const items: BoxItem[] = picks.map((cat, i) => {
    const p = placements[i]!;
    return {
      id: i + 1,
      catalogId: cat.id,
      name: cat.name,
      category: cat.category,
      quality: cat.quality,
      cells: p.cells.slice(),
      w: cat.w,
      h: cat.h,
      size: cat.w * cat.h,
      value: cat.price,
    };
  });
  return {
    venue: venueId,
    seed,
    items,
    totalValue: items.reduce((s, it) => s + it.value, 0),
    refRange: { ...VENUES[venueId].refRange },
    facts: buildFacts(items, seed),
  };
}

/** 取盒内某件藏品（越界时抛错，便于尽早暴露数据错误） */
export function getBoxItem(box: BlindBox, itemId: number): BoxItem {
  const item = box.items.find((it) => it.id === itemId);
  if (!item) throw new Error(`盲盒中不存在 ${itemId} 号藏品`);
  return item;
}

/** 网格每个格子的归属（揭晓 / 线索用） */
export function cellOwners(box: BlindBox): number[] {
  const owners = new Array<number>(GRID_CELLS).fill(0);
  for (const item of box.items) {
    for (const c of item.cells) owners[c] = item.id;
  }
  return owners;
}
