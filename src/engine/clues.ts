import {
  CATEGORY_NAME,
  CLUE_GRADE_OF,
  CLUE_KINDS,
  GRID_COLS,
  QUALITY_COLOR_NAME,
  QUALITY_IDS,
  QUALITY_NAME,
  VENUES,
} from './constants';
import { factIdOf } from './blindbox';
import type { Rng } from './rng';
import type {
  BlindBox,
  BoxItem,
  BoxKnowledge,
  CategoryId,
  ClueAttr,
  ClueAuctionLot,
  ClueAuctionState,
  ClueFact,
  ClueGrade,
  ClueKind,
  ClueOffer,
  OwnedClueSource,
  GroupStatKnowledge,
  ItemKnowledge,
  Knowledge,
  Money,
  PlayerId,
  QualityId,
  StandingBid,
  VenueId,
} from './types';

export { factIdOf };

export function parseFactId(id: string): { itemId: number; kind: ClueKind } {
  const [rawItem, rawKind] = id.split(':');
  return { itemId: Number(rawItem), kind: (rawKind as ClueKind) ?? 'category' };
}

export function shapeLabel(cells: number[]): string {
  if (cells.length <= 1) return '1×1 单格';
  const rows = cells.map((c) => Math.floor(c / GRID_COLS));
  const cols = cells.map((c) => c % GRID_COLS);
  const h = Math.max(...rows) - Math.min(...rows) + 1;
  const w = Math.max(...cols) - Math.min(...cols) + 1;
  return `${w}×${h}`;
}

const BOX_CLUE_KIND_SET = new Set<ClueKind>([
  'totalCells',
  'avgCell',
  'avgItemPrice',
  'maxQuality',
  'qualityCells',
  'qualityCount',
  'categoryCount',
  'qualityTotal',
  'categoryTotal',
  'qualityAvg',
  'categoryAvg',
  'sizeAvgPrice',
]);

/** 是否为盒级聚合线索（不直接定位具体藏品，结果写入 BoxKnowledge） */
export function isBoxClueKind(kind: ClueKind): boolean {
  return BOX_CLUE_KIND_SET.has(kind);
}

/** 各线索类型默认揭示的单品属性（复合/条件目标类在 fact.attrs 中显式给出） */
export function defaultAttrsForKind(kind: ClueKind): ClueAttr[] {
  switch (kind) {
    case 'category':
      return ['category'];
    case 'quality':
    case 'batchQuality':
    case 'categoryQuality':
      return ['quality'];
    case 'footprint':
    case 'batchFootprint':
    case 'qualityFootprint':
    case 'categoryFootprint':
      return ['footprint'];
    case 'identity':
    case 'rareCategory':
      return ['identity'];
    case 'itemValue':
      return ['itemValue'];
    default:
      return [];
  }
}

export function attrsOfFact(fact: { kind: ClueKind; attrs?: ClueAttr[] }): ClueAttr[] {
  return fact.attrs && fact.attrs.length > 0 ? fact.attrs : defaultAttrsForKind(fact.kind);
}

interface FactLike {
  itemId: number;
  kind: ClueKind;
  attrs?: ClueAttr[];
  targetIds?: number[];
  paramQuality?: QualityId;
  paramCategory?: CategoryId;
  paramSize?: number;
}

/** 解析该事实实际作用的藏品编号列表 */
export function targetIdsOfFact(box: Pick<BlindBox, 'items'> | undefined, fact: FactLike): number[] {
  if (fact.targetIds && fact.targetIds.length > 0) return fact.targetIds.slice();
  if (isBoxClueKind(fact.kind)) return [];
  const attrs = attrsOfFact(fact);
  if (attrs.length === 0) return [];
  if (box && fact.kind === 'qualityFootprint' && fact.paramQuality) {
    const ids = box.items.filter((it) => it.quality === fact.paramQuality).map((it) => it.id);
    if (ids.length > 0) return ids;
  }
  if (box && (fact.kind === 'categoryFootprint' || fact.kind === 'categoryQuality') && fact.paramCategory) {
    const ids = box.items.filter((it) => it.category === fact.paramCategory).map((it) => it.id);
    if (ids.length > 0) return ids;
  }
  return fact.itemId > 0 ? [fact.itemId] : [];
}

/** 全盒藏品合计占格数 */
export function boxTotalCells(box: Pick<BlindBox, 'items'>): number {
  return box.items.reduce((s, it) => s + (it.size || it.cells.length), 0);
}

/** 盒级占格每格的均价（四舍五入到整数元） */
export function boxAvgCellPrice(box: BlindBox): number {
  const cells = Math.max(1, boxTotalCells(box));
  return Math.round(box.totalValue / cells);
}

function groupStatsOf(items: readonly BoxItem[]): Required<GroupStatKnowledge> {
  const count = items.length;
  const totalCells = items.reduce((s, it) => s + (it.size || it.cells.length), 0);
  const totalValue = items.reduce((s, it) => s + it.value, 0);
  return { count, totalCells, totalValue, avgPrice: count > 0 ? Math.round(totalValue / count) : 0 };
}

function attrKnown(ik: ItemKnowledge | undefined, attr: ClueAttr): boolean {
  if (!ik) return false;
  switch (attr) {
    case 'category':
      return ik.category !== undefined;
    case 'quality':
      return ik.quality !== undefined;
    case 'footprint':
      return ik.cells !== undefined && ik.cells.length > 0;
    case 'identity':
      return ik.catalogId !== undefined;
    case 'itemValue':
      return ik.exactPrice !== undefined || ik.catalogId !== undefined;
    case 'itemSize':
      return ik.size !== undefined || (ik.cells !== undefined && ik.cells.length > 0);
    default:
      return false;
  }
}

function boxStatKnown(bk: BoxKnowledge | undefined, fact: FactLike): boolean {
  switch (fact.kind) {
    case 'totalCells':
      return bk?.totalCells !== undefined;
    case 'avgCell':
      return bk?.avgCellPrice !== undefined;
    case 'avgItemPrice':
      return bk?.avgItemPrice !== undefined;
    case 'maxQuality':
      return bk?.maxQuality !== undefined;
    case 'qualityCells':
      return fact.paramQuality !== undefined && bk?.qualityStats?.[fact.paramQuality]?.totalCells !== undefined;
    case 'qualityCount':
      return fact.paramQuality !== undefined && bk?.qualityStats?.[fact.paramQuality]?.count !== undefined;
    case 'qualityTotal':
      return fact.paramQuality !== undefined && bk?.qualityStats?.[fact.paramQuality]?.totalValue !== undefined;
    case 'qualityAvg':
      return fact.paramQuality !== undefined && bk?.qualityStats?.[fact.paramQuality]?.avgPrice !== undefined;
    case 'categoryCount':
      return fact.paramCategory !== undefined && bk?.categoryStats?.[fact.paramCategory]?.count !== undefined;
    case 'categoryTotal':
      return fact.paramCategory !== undefined && bk?.categoryStats?.[fact.paramCategory]?.totalValue !== undefined;
    case 'categoryAvg':
      return fact.paramCategory !== undefined && bk?.categoryStats?.[fact.paramCategory]?.avgPrice !== undefined;
    case 'sizeAvgPrice':
      return fact.paramSize !== undefined && bk?.sizeAvgPrice?.[fact.paramSize] !== undefined;
    default:
      return false;
  }
}

/** 玩家是否已完全掌握某条事实所揭示的信息（重复线索不再进入候选） */
export function knowsFact(knowledge: Knowledge, fact: FactLike, boxKnowledge?: BoxKnowledge): boolean {
  if (isBoxClueKind(fact.kind)) return boxStatKnown(boxKnowledge, fact);
  const attrs = attrsOfFact(fact);
  if (attrs.length === 0) return false;
  const ids = fact.targetIds && fact.targetIds.length > 0 ? fact.targetIds : fact.itemId > 0 ? [fact.itemId] : [];
  if (ids.length === 0) return false;
  return ids.every((id) => attrs.every((a) => attrKnown(knowledge[id], a)));
}

function writeAttrsToItem(prev: ItemKnowledge | undefined, item: BoxItem, attrs: readonly ClueAttr[]): ItemKnowledge {
  const next: ItemKnowledge = { ...(prev ?? {}) };
  if (attrs.includes('identity')) {
    next.catalogId = item.catalogId;
    next.category = item.category;
    next.quality = item.quality;
    next.cells = item.cells.slice();
    next.w = item.w;
    next.h = item.h;
    next.size = item.size;
    next.exactPrice = item.value;
    return next;
  }
  for (const attr of attrs) {
    if (attr === 'category') next.category = item.category;
    else if (attr === 'quality') next.quality = item.quality;
    else if (attr === 'footprint') {
      next.cells = item.cells.slice();
      next.w = item.w;
      next.h = item.h;
      next.size = item.size;
    } else if (attr === 'itemValue') next.exactPrice = item.value;
    else if (attr === 'itemSize') next.size = item.size;
  }
  return next;
}

/** 不可变地把一条线索写进某件藏品的知识（只新增属性；完整信息线索补齐全部属性） */
export function learnFact(knowledge: Knowledge, item: BoxItem, kind: ClueKind, fact?: FactLike): Knowledge {
  const attrs = fact ? attrsOfFact(fact) : defaultAttrsForKind(kind);
  if (isBoxClueKind(kind) || attrs.length === 0) return knowledge;
  const nextItem = writeAttrsToItem(knowledge[item.id], item, attrs);
  return { ...knowledge, [item.id]: nextItem };
}

/** 轮廓范围简写（矩形藏品用起止行列表达，比逐格列坐标更清晰简短） */
export function footprintRangeLabel(cells: number[]): string {
  if (cells.length <= 1) {
    return `第${Math.floor(cells[0]! / GRID_COLS) + 1}行第${(cells[0]! % GRID_COLS) + 1}列`;
  }
  const rows = cells.map((c) => Math.floor(c / GRID_COLS) + 1);
  const cols = cells.map((c) => (c % GRID_COLS) + 1);
  const r1 = Math.min(...rows);
  const r2 = Math.max(...rows);
  const c1 = Math.min(...cols);
  const c2 = Math.max(...cols);
  const rowPart = r1 === r2 ? `第${r1}行` : `第${r1}~${r2}行`;
  const colPart = c1 === c2 ? `第${c1}列` : `第${c1}~${c2}列`;
  return `${rowPart}${colPart}`;
}

const fmtNum = (n: number): string => Math.round(n).toLocaleString('zh-CN');

function attrTextForItem(item: BoxItem, attr: ClueAttr): string {
  switch (attr) {
    case 'category':
      return `品类「${CATEGORY_NAME[item.category]}」`;
    case 'quality':
      return `品质 ${QUALITY_NAME[item.quality]}`;
    case 'footprint':
      return `位于${footprintRangeLabel(item.cells)}（${shapeLabel(item.cells)}）`;
    case 'itemValue':
      return `价值 ¥${fmtNum(item.value)}`;
    case 'itemSize':
      return `占格 ${item.size} 格`;
    case 'identity':
      return `「${item.name}」（${QUALITY_NAME[item.quality]}·${CATEGORY_NAME[item.category]}·¥${fmtNum(item.value)}，位于${footprintRangeLabel(item.cells)}）`;
    default:
      return '';
  }
}

function footprintTextForItem(item: BoxItem): string {
  return `${item.id}号 ${footprintRangeLabel(item.cells)}（${shapeLabel(item.cells)}）`;
}

/** 某条线索对某件藏品的文案（兼容原签名，额外传入 fact 可支持复合属性） */
export function clueTextForItem(item: BoxItem, kind: ClueKind, fact?: FactLike): string {
  const attrs = fact ? attrsOfFact(fact) : defaultAttrsForKind(kind);
  if (attrs.includes('identity')) return `${item.id} 号是「${item.name}」（${QUALITY_NAME[item.quality]}·价值 ¥${fmtNum(item.value)}）`;
  if (attrs.length > 1) return `${item.id} 号：${attrs.map((a) => attrTextForItem(item, a)).join(' · ')}`;
  if (attrs.length === 1) {
    const a = attrs[0]!;
    if (a === 'footprint') return `${item.id} 号位于${footprintRangeLabel(item.cells)}（${shapeLabel(item.cells)}）`;
    if (a === 'itemValue') return `${item.id} 号藏品的价值为 ¥${fmtNum(item.value)}`;
    if (a === 'category') return `${item.id} 号藏品属于「${CATEGORY_NAME[item.category]}」`;
    if (a === 'quality') return `${item.id} 号藏品的品质为 ${QUALITY_NAME[item.quality]}`;
    if (a === 'itemSize') return `${item.id} 号藏品的占格数为 ${item.size} 格`;
  }
  if (kind === 'itemValue') return `${item.id} 号藏品的价值为 ¥${fmtNum(item.value)}`;
  if (kind === 'category') return `${item.id} 号藏品属于「${CATEGORY_NAME[item.category]}」`;
  if (kind === 'quality') return `${item.id} 号藏品的品质为 ${QUALITY_NAME[item.quality]}`;
  if (isBoxClueKind(kind)) return '';
  return `${item.id} 号位于${footprintRangeLabel(item.cells)}（${shapeLabel(item.cells)}）`;
}

function findFactInBox(box: BlindBox, factId: string): ClueFact | undefined {
  return box.facts.find((f) => f.id === factId);
}

/** 由盲盒事实取真实结论文案（对齐官方 BidKing_Clue_Desc 句式，并标明具体藏品编号保证对位） */
export function clueTextForFact(box: BlindBox, fact: ClueFact): string {
  const items = box.items;
  switch (fact.kind) {
    case 'avgCell':
      return `所有藏品占格每格的均价为 ¥${fmtNum(boxAvgCellPrice(box))}。`;
    case 'totalCells':
      return `所有藏品的总占格数为${boxTotalCells(box)}格（共 42 格）。`;
    case 'avgItemPrice':
      return `所有藏品的平均单件价值为 ¥${fmtNum(Math.round(box.totalValue / Math.max(1, items.length)))}。`;
    case 'maxQuality': {
      const mq = fact.paramQuality ?? QUALITY_IDS.filter((q) => items.some((it) => it.quality === q)).pop()!;
      return `本场藏品的最高品质为 ${QUALITY_NAME[mq]}（${QUALITY_COLOR_NAME[mq]}）。`;
    }
    case 'qualityCells':
    case 'qualityCount':
    case 'qualityTotal':
    case 'qualityAvg': {
      const q = fact.paramQuality!;
      const g = groupStatsOf(items.filter((it) => it.quality === q));
      const cLabel = `${QUALITY_COLOR_NAME[q]}（${q} 级）`;
      if (fact.kind === 'qualityCells') return `所有${cLabel}藏品的总占格数为${g.totalCells}格。`;
      if (fact.kind === 'qualityCount') return `所有${cLabel}藏品的总数量为${g.count}件。`;
      if (fact.kind === 'qualityTotal') return `所有${cLabel}藏品的总价值为 ¥${fmtNum(g.totalValue)}。`;
      return `所有${cLabel}藏品的平均单件价值为 ¥${fmtNum(g.avgPrice)}。`;
    }
    case 'categoryCount':
    case 'categoryTotal':
    case 'categoryAvg': {
      const cat = fact.paramCategory!;
      const g = groupStatsOf(items.filter((it) => it.category === cat));
      const label = `${CATEGORY_NAME[cat]}类藏品`;
      if (fact.kind === 'categoryCount') return `${label}的总数量为${g.count}件。`;
      if (fact.kind === 'categoryTotal') return `${label}的总价值为 ¥${fmtNum(g.totalValue)}。`;
      return `${label}的平均单件价值为 ¥${fmtNum(g.avgPrice)}。`;
    }
    case 'sizeAvgPrice': {
      const sz = fact.paramSize!;
      const g = groupStatsOf(items.filter((it) => (it.size || it.cells.length) === sz));
      if (g.count === 0) return `本场没有占格恰好为${sz}格的藏品。`;
      return `所有占格恰好为${sz}格的藏品，其平均单件价值为 ¥${fmtNum(g.avgPrice)}。`;
    }
    default:
      break;
  }

  const ids = targetIdsOfFact(box, fact);
  const targets = ids.map((id) => items.find((it) => it.id === id)).filter((it): it is BoxItem => Boolean(it));
  if (targets.length === 0) return '未知线索';

  switch (fact.kind) {
    case 'batchFootprint':
    case 'qualityFootprint':
    case 'categoryFootprint': {
      const head =
        fact.kind === 'qualityFootprint' && fact.paramQuality
          ? `${QUALITY_COLOR_NAME[fact.paramQuality]}（${fact.paramQuality} 级）藏品共 ${targets.length} 件`
          : fact.kind === 'categoryFootprint' && fact.paramCategory
            ? `「${CATEGORY_NAME[fact.paramCategory]}」品类共 ${targets.length} 件藏品`
            : `${targets.length} 件藏品的轮廓`;
      return `${head}：${targets.map(footprintTextForItem).join('、')}。`;
    }
    case 'batchQuality':
      return `${fact.title ?? '品质鉴别'}：${targets.map((it) => `${it.id}号 ${QUALITY_NAME[it.quality]}`).join('、')}。`;
    case 'categoryQuality': {
      const catName = fact.paramCategory ? CATEGORY_NAME[fact.paramCategory] : '所选';
      return `已揭露「${catName}」品类下全部藏品的品质：${targets.map((it) => `${it.id}号 ${QUALITY_NAME[it.quality]}`).join('、')}。`;
    }
    case 'topQualityInfo':
    case 'maxSizeInfo':
    case 'topValueInfo': {
      const attrs = attrsOfFact(fact);
      const tag =
        fact.kind === 'topQualityInfo'
          ? `本场最高品质（${targets[0]!.quality} 级）`
          : fact.kind === 'maxSizeInfo'
            ? `占格最多（${targets[0]!.size} 格）`
            : '价值最高';
      return `【${tag}】${targets.map((it) => `${it.id} 号：${attrs.map((a) => attrTextForItem(it, a)).join(' · ')}`).join('；')}。`;
    }
    case 'rareCategory': {
      const catName = fact.paramCategory ? CATEGORY_NAME[fact.paramCategory] : '稀有品类';
      return `藏品数量最少的品类是「${catName}」（共 ${targets.length} 件）：${targets
        .map((it) => `${it.id}号「${it.name}」（${it.quality}级·¥${fmtNum(it.value)}，${footprintRangeLabel(it.cells)}）`)
        .join('；')}。`;
    }
    default:
      return `${targets.map((it) => clueTextForItem(it, fact.kind, fact)).join('；')}。`;
  }
}

/** 把一条事实应用到玩家的单品知识（纯盒级线索不改写单品知识） */
export function applyFactToKnowledge(box: BlindBox, knowledge: Knowledge, factId: string): Knowledge {
  const found = findFactInBox(box, factId);
  const parsed = parseFactId(factId);
  const factLike: FactLike = found ?? { itemId: parsed.itemId, kind: parsed.kind };
  if (isBoxClueKind(factLike.kind)) return knowledge;
  const attrs = attrsOfFact(factLike);
  if (attrs.length === 0) return knowledge;
  const ids = targetIdsOfFact(box, factLike);
  let next = knowledge;
  for (const id of ids) {
    const item = box.items.find((it) => it.id === id);
    if (item) next = learnFact(next, item, factLike.kind, factLike);
  }
  return next;
}

/** 把一条事实应用到玩家的盒级聚合知识（均价 / 占格 / 件数 / 总账 / 最高品质 / 定格均价） */
export function applyFactToBoxKnowledge(box: BlindBox, boxKnowledge: BoxKnowledge, factId: string): BoxKnowledge {
  const found = findFactInBox(box, factId);
  const parsed = parseFactId(factId);
  const fact: FactLike = found ?? { itemId: parsed.itemId, kind: parsed.kind };
  const mergeQ = (q: QualityId, patch: GroupStatKnowledge): BoxKnowledge => ({
    ...boxKnowledge,
    qualityStats: { ...(boxKnowledge.qualityStats ?? {}), [q]: { ...(boxKnowledge.qualityStats?.[q] ?? {}), ...patch } },
  });
  const mergeCat = (cat: CategoryId, patch: GroupStatKnowledge): BoxKnowledge => ({
    ...boxKnowledge,
    categoryStats: { ...(boxKnowledge.categoryStats ?? {}), [cat]: { ...(boxKnowledge.categoryStats?.[cat] ?? {}), ...patch } },
  });

  switch (fact.kind) {
    case 'avgCell':
      return { ...boxKnowledge, avgCellPrice: boxAvgCellPrice(box) };
    case 'totalCells':
      return { ...boxKnowledge, totalCells: boxTotalCells(box) };
    case 'avgItemPrice':
      return { ...boxKnowledge, avgItemPrice: Math.round(box.totalValue / Math.max(1, box.items.length)) };
    case 'maxQuality': {
      const mq = fact.paramQuality ?? QUALITY_IDS.filter((q) => box.items.some((it) => it.quality === q)).pop()!;
      return { ...boxKnowledge, maxQuality: mq };
    }
    case 'qualityCells':
    case 'qualityCount':
    case 'qualityTotal':
    case 'qualityAvg': {
      const q = fact.paramQuality;
      if (!q) return boxKnowledge;
      const g = groupStatsOf(box.items.filter((it) => it.quality === q));
      if (fact.kind === 'qualityCells') return mergeQ(q, { totalCells: g.totalCells });
      if (fact.kind === 'qualityCount') return mergeQ(q, { count: g.count });
      if (fact.kind === 'qualityTotal') return mergeQ(q, { totalValue: g.totalValue });
      return mergeQ(q, { avgPrice: g.avgPrice });
    }
    case 'categoryCount':
    case 'categoryTotal':
    case 'categoryAvg': {
      const cat = fact.paramCategory;
      if (!cat) return boxKnowledge;
      const g = groupStatsOf(box.items.filter((it) => it.category === cat));
      if (fact.kind === 'categoryCount') return mergeCat(cat, { count: g.count });
      if (fact.kind === 'categoryTotal') return mergeCat(cat, { totalValue: g.totalValue });
      return mergeCat(cat, { avgPrice: g.avgPrice });
    }
    case 'sizeAvgPrice': {
      const sz = fact.paramSize;
      if (!sz) return boxKnowledge;
      const g = groupStatsOf(box.items.filter((it) => (it.size || it.cells.length) === sz));
      return { ...boxKnowledge, sizeAvgPrice: { ...(boxKnowledge.sizeAvgPrice ?? {}), [sz]: g.avgPrice } };
    }
    default:
      return boxKnowledge;
  }
}

/** 一次性把事实应用到某玩家（同时返回单品知识与盒级聚合知识） */
export function applyFactForPlayer(
  box: BlindBox,
  knowledge: Knowledge,
  boxKnowledge: BoxKnowledge | undefined,
  factId: string,
): { knowledge: Knowledge; boxKnowledge: BoxKnowledge } {
  return {
    knowledge: applyFactToKnowledge(box, knowledge, factId),
    boxKnowledge: applyFactToBoxKnowledge(box, boxKnowledge ?? {}, factId),
  };
}

/** 把一条已学到的线索原文追加到该玩家的私有原文档案（按 factId 去重，上限 80 条防存档膨胀） */
export function appendClueJournal(
  journal: Record<PlayerId, import('./types').OwnedClueEntry[]> | undefined,
  playerId: PlayerId,
  box: BlindBox,
  factId: string,
  source: OwnedClueSource,
  round: number,
): Record<PlayerId, import('./types').OwnedClueEntry[]> {
  const prev = journal ?? {};
  const list = prev[playerId] ?? [];
  if (list.some((e) => e.factId === factId)) return prev;
  const fact = box.facts.find((f) => f.id === factId);
  if (!fact) return prev;
  const entry = {
    factId,
    kind: fact.kind,
    ...(fact.title ? { title: fact.title } : {}),
    ...(fact.stars !== undefined ? { stars: fact.stars } : {}),
    text: clueTextForFact(box, fact),
    source,
    round,
  };
  return { ...prev, [playerId]: [...list, entry].slice(-80) };
}

/**
 * 把一条事实包装成对外可见的线索报价单。
 * 注意：报价单 ID 必须是「不透明」的（不能包含 factId / 藏品编号），
 * 否则通过 UI key、AI 观察等公开渠道会泄露线索指向哪件藏品。
 */
export function offerFromFact(fact: ClueFact, opaqueId: string, venueId: VenueId): ClueOffer {
  const grade = fact.grade ?? CLUE_GRADE_OF[fact.kind];
  return {
    id: opaqueId,
    factId: fact.id,
    kind: fact.kind,
    grade,
    price: VENUES[venueId].cluePrices[grade],
    title: fact.title,
    preview: fact.preview,
    stars: fact.stars,
  };
}

/**
 * 个人线索候选：从线索池抽该玩家尚未掌握的事实（已购买/已公示的已不在 pool 中，天然不会再出现）。
 * 优先抽取「不同藏品 + 不同类型」的候选组合，避免 3 条候选全挤在同一藏品或同一类型上。
 * 支持 excludeIds（补抽替换时避开已展示事实）与 makeId（生成唯一不透明报价单 ID）。
 */
export function drawPersonalOffers(
  pool: ClueFact[],
  knowledge: Knowledge,
  venueId: VenueId,
  rng: Rng,
  count = 3,
  opts?: { excludeIds?: ReadonlySet<string>; makeId?: (index: number) => string; boxKnowledge?: BoxKnowledge; minStars?: number },
): ClueOffer[] {
  const baseCandidates = pool.filter(
    (f) => !knowsFact(knowledge, f, opts?.boxKnowledge) && !(opts?.excludeIds?.has(f.id) ?? false),
  );
  const minStars = opts?.minStars ?? 0;
  const highGrade = minStars > 0 ? baseCandidates.filter((f) => (f.stars ?? 0) >= minStars) : [];
  // 挽昼·高阶线索：只保留 >= 指定星级的候选；线索池见底时用剩余候选补齐，避免无牌可买
  const candidates = highGrade.length > 0 ? highGrade : baseCandidates;
  const shuffled = rng.shuffle(candidates);
  const picked: ClueFact[] = [];
  const usedItems = new Set<number>();
  const usedKinds = new Set<ClueKind>();
  const usedTitles = new Set<string>();

  // 第一轮：新主目标 + 新类型 + 新官方线索名；第二轮：新主目标 + 新线索名；第三轮：池子见底时补齐
  for (const mode of ['both', 'item', 'any'] as const) {
    for (const f of shuffled) {
      if (picked.length >= count) break;
      if (picked.includes(f)) continue;
      if (mode === 'both' && (usedItems.has(f.itemId) || usedKinds.has(f.kind) || (f.title && usedTitles.has(f.title)))) continue;
      if (mode === 'item' && (usedItems.has(f.itemId) || (f.title && usedTitles.has(f.title)))) continue;
      picked.push(f);
      usedItems.add(f.itemId);
      usedKinds.add(f.kind);
      if (f.title) usedTitles.add(f.title);
    }
    if (picked.length >= count) break;
  }

  return picked.slice(0, count).map((f, i) => offerFromFact(f, opts?.makeId ? opts.makeId(i) : `personal-${i + 1}`, venueId));
}

/** 官方规则：珍贵线索是否还有任何玩家能提出有效加价（正在领先某条的人不能切换也不能自加价） */
export function canAnyoneBidOnClues(
  auction: ClueAuctionState,
  venueId: VenueId,
  players: { id: PlayerId; coins: Money }[],
): boolean {
  if (auction.finished) return false;
  for (const p of players) {
    if (playerLeadingLot(auction, p.id)) continue; // 正在领先某条线索 → 无法提出任何新报价
    for (const lot of auction.lots) {
      if (lot.leaderId === p.id) continue;
      if (lotMinBid(venueId, lot) <= p.coins) return true;
    }
  }
  return false;
}

/** 共享线索：优先公示「所有玩家都还不知道」的事实 */
export function drawSharedClue(pool: ClueFact[], knowers: Knowledge[], rng: Rng, boxKnowers?: (BoxKnowledge | undefined)[]): ClueFact | null {
  if (pool.length === 0) return null;
  const score = (f: ClueFact): number => knowers.reduce((s, k, i) => s + (knowsFact(k, f, boxKnowers?.[i]) ? 1 : 0), 0);
  const minScore = Math.min(...pool.map(score));
  const finalists = pool.filter((f) => score(f) === minScore);
  return rng.pick(finalists);
}

/** 珍贵线索：每种类型优先各取 1 条「知情者最少」的事实 */
export function drawPreciousLots(
  pool: ClueFact[],
  knowers: Knowledge[],
  venueId: VenueId,
  rng: Rng,
  count = 3,
  boxKnowers?: (BoxKnowledge | undefined)[],
): ClueOffer[] {
  const score = (f: ClueFact): number => knowers.reduce((s, k, i) => s + (knowsFact(k, f, boxKnowers?.[i]) ? 1 : 0), 0);
  const shuffled = rng.shuffle(pool);
  const picked: ClueFact[] = [];

  const kinds = rng.shuffle(CLUE_KINDS);
  for (const kind of kinds) {
    if (picked.length >= count) break;
    const cands = shuffled.filter((f) => f.kind === kind && !picked.includes(f));
    if (cands.length === 0) continue;
    const minScore = Math.min(...cands.map(score));
    picked.push(rng.pick(cands.filter((f) => score(f) === minScore)));
  }
  if (picked.length < count) {
    const rest = shuffled.filter((f) => !picked.includes(f)).sort((a, b) => score(a) - score(b));
    for (const f of rest) {
      if (picked.length >= count) break;
      picked.push(f);
    }
  }
  return picked.map((f, i) => offerFromFact(f, `lot-${i + 1}`, venueId));
}

/* ------------------------------ 珍贵线索竞价 ------------------------------ */

export function lotMinBid(venueId: VenueId, lot: Pick<ClueAuctionLot, 'currentBid' | 'price'>): Money {
  const step = VENUES[venueId].clueStep;
  return lot.currentBid === 0 ? lot.price : lot.currentBid + step;
}

/** 某玩家当前正在领先的线索（没有则 null） */
export function playerLeadingLot(auction: ClueAuctionState, playerId: PlayerId): ClueAuctionLot | null {
  const lot = auction.lots.find((l) => l.leaderId === playerId);
  return lot ?? null;
}

export type BidCheck = { ok: true } | { ok: false; reason: string };

export function validateClueBid(
  auction: ClueAuctionState,
  venueId: VenueId,
  playerId: PlayerId,
  lotId: string,
  amount: Money,
  coins: Money,
): BidCheck {
  if (auction.finished) return { ok: false, reason: '线索竞价已结束' };
  const lot = auction.lots.find((l) => l.id === lotId);
  if (!lot) return { ok: false, reason: '该线索不存在' };
  if (lot.leaderId === playerId) return { ok: false, reason: '你正在该线索上领先，不能对自己加价' };
  const leading = playerLeadingLot(auction, playerId);
  if (leading && leading.id !== lotId) {
    return { ok: false, reason: '你正在另一条线索上领先，领先期间不能切换' };
  }
  if (!Number.isInteger(amount)) return { ok: false, reason: '出价必须为整数金额' };
  const min = lotMinBid(venueId, lot);
  if (amount < min) return { ok: false, reason: `出价不得低于最低加价` };
  if (amount > coins) return { ok: false, reason: '出价不能超过可用硬币余额' };
  return { ok: true };
}

/**
 * 应用一次线索出价：
 * - 领先中的玩家不能切换到别的线索（校验已拦截）；
 * - 若把原领先者顶掉，原领先者的 standing 清空，可重新选择（再次出价或换一条线索）；
 * - 被顶掉的那条线索之前若有非领先的 standing，会在新报价写入时被覆盖。
 */
export function applyClueBid(
  auction: ClueAuctionState,
  venueId: VenueId,
  playerId: PlayerId,
  lotId: string,
  amount: Money,
): ClueAuctionState {
  const check = validateClueBid(auction, venueId, playerId, lotId, amount, Number.POSITIVE_INFINITY);
  if (!check.ok) return auction;

  const standing: Record<PlayerId, StandingBid | null> = { ...auction.standing };
  let displaced: PlayerId | null = null;
  const lots = auction.lots.map((l) => {
    if (l.id !== lotId) return l;
    if (l.leaderId && l.leaderId !== playerId) {
      displaced = l.leaderId;
    }
    return { ...l, currentBid: amount, leaderId: playerId };
  });
  if (displaced) {
    const old: StandingBid | null = standing[displaced] ?? null;
    if (old && old.lotId === lotId) standing[displaced] = null;
  }
  standing[playerId] = { lotId, amount };
  return { ...auction, lots, standing, events: auction.events + 1 };
}

export interface ClueAuctionWin {
  lot: ClueAuctionLot;
  winnerId: PlayerId;
  amount: Money;
}

/** 结束线索竞价：每条线索由当前领先者按其报价成交 */
export function finalizeClueAuction(auction: ClueAuctionState): ClueAuctionWin[] {
  const wins: ClueAuctionWin[] = [];
  for (const lot of auction.lots) {
    if (lot.leaderId && lot.currentBid > 0) {
      wins.push({ lot, winnerId: lot.leaderId, amount: lot.currentBid });
    }
  }
  return wins;
}

/** 线索池里剩余的事实 ID 列表（移除已消费的事实） */
export function removeFactsFromPool(pool: ClueFact[], factIds: string[]): ClueFact[] {
  if (factIds.length === 0) return pool;
  const set = new Set(factIds);
  return pool.filter((f) => !set.has(f.id));
}

export function gradeOf(kind: ClueKind): ClueGrade {
  return CLUE_GRADE_OF[kind];
}
