import { CATALOG_ITEMS, type CatalogItem } from '../data/catalogItems';
import { BASE_ITEM_CLUE_KINDS, CLUE_GRADE_OF, GRID_CELLS, GRID_COLS, GRID_ROWS, ITEM_VALUE_TOP_COUNT, QUALITY_IDS, VENUES } from './constants';
import { deriveRng, type Rng } from './rng';
import type { BlindBox, BoxItem, ClueFact, ClueKind, QualityId, VenueId } from './types';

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

export function factIdOf(itemId: number, kind: ClueKind): string {
  return `${itemId}:${kind}`;
}

/** 由盒内藏品派生全部可售线索事实：每件 4 类基础线索 + 最高价前 3 的价值线索 + 盒级总占格 / 均价线索 */
export function buildFacts(items: Pick<BoxItem, 'id' | 'value'>[]): ClueFact[] {
  const facts: ClueFact[] = [];
  for (const item of items) {
    for (const kind of BASE_ITEM_CLUE_KINDS) {
      facts.push({
        id: factIdOf(item.id, kind),
        kind,
        grade: CLUE_GRADE_OF[kind],
        itemId: item.id,
      });
    }
  }
  const topItems = [...items].sort((a, b) => b.value - a.value || a.id - b.id).slice(0, ITEM_VALUE_TOP_COUNT);
  for (const item of topItems) {
    facts.push({
      id: factIdOf(item.id, 'itemValue'),
      kind: 'itemValue',
      grade: CLUE_GRADE_OF.itemValue,
      itemId: item.id,
    });
  }
  for (const kind of ['totalCells', 'avgCell'] as const) {
    facts.push({ id: factIdOf(0, kind), kind, grade: CLUE_GRADE_OF[kind], itemId: 0 });
  }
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
    facts: buildFacts(items),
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
