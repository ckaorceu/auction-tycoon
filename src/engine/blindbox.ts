import {
  CATEGORY_FACTORS,
  CATEGORY_IDS,
  CLUE_GRADE_OF,
  EPS_MAX,
  EPS_MIN,
  FOOTPRINT_FACTORS,
  GRID_CELLS,
  GRID_COLS,
  GRID_ROWS,
  ITEM_COUNT_MAX,
  ITEM_COUNT_MIN,
  QUALITY_IDS,
  QUALITY_VALUE,
  VENUES,
  WAN,
} from './constants';
import { deriveRng, type Rng } from './rng';
import type { BlindBox, BoxItem, CategoryId, ClueFact, ClueKind, QualityId, VenueId } from './types';

export interface Tile {
  size: 1 | 2 | 4;
  cells: number[];
}

const SIZE_WEIGHT: Record<number, number> = { 4: 0.16, 2: 0.5, 1: 0.34 };

/**
 * 用回溯法把 4×3 网格完全铺满：每件藏品占 1 / 2 / 4 个连续格，
 * 4 格只能是 2×2 或 1×4，2 格只能是 1×2 或 2×1。
 */
export function tileGrid(rng: Rng): Tile[] {
  const used: boolean[] = new Array<boolean>(GRID_CELLS).fill(false);
  const result: Tile[] = [];

  const firstEmpty = (): number => {
    for (let i = 0; i < GRID_CELLS; i++) {
      if (!used[i]) return i;
    }
    return -1;
  };

  const free = (cells: number[]): boolean => cells.every((c) => !used[c]);

  const optionsAt = (idx: number): Tile[] => {
    const r = Math.floor(idx / GRID_COLS);
    const c = idx % GRID_COLS;
    const at = (rr: number, cc: number): number => rr * GRID_COLS + cc;
    const opts: Tile[] = [];

    if (r + 1 < GRID_ROWS && c + 1 < GRID_COLS) {
      const quad = [at(r, c), at(r, c + 1), at(r + 1, c), at(r + 1, c + 1)];
      if (free(quad)) opts.push({ size: 4, cells: quad });
    }
    if (c + 3 < GRID_COLS) {
      const row = [at(r, c), at(r, c + 1), at(r, c + 2), at(r, c + 3)];
      if (free(row)) opts.push({ size: 4, cells: row });
    }
    if (c + 1 < GRID_COLS) {
      const h = [at(r, c), at(r, c + 1)];
      if (free(h)) opts.push({ size: 2, cells: h });
    }
    if (r + 1 < GRID_ROWS) {
      const v = [at(r, c), at(r + 1, c)];
      if (free(v)) opts.push({ size: 2, cells: v });
    }
    opts.push({ size: 1, cells: [at(r, c)] });
    return opts;
  };

  const place = (cells: number[], v: boolean): void => {
    for (const c of cells) used[c] = v;
  };

  const rec = (): boolean => {
    const idx = firstEmpty();
    if (idx < 0) return true;
    const pool = optionsAt(idx);
    while (pool.length > 0) {
      const chosen = rng.weighted(pool.map((o) => [o, SIZE_WEIGHT[o.size] ?? 1] as const));
      pool.splice(pool.indexOf(chosen), 1);
      place(chosen.cells, true);
      result.push(chosen);
      if (rec()) return true;
      result.pop();
      place(chosen.cells, false);
    }
    return false;
  };

  rec();
  return result;
}

export function factIdOf(itemId: number, kind: ClueKind): string {
  return `${itemId}:${kind}`;
}

/** 由盒内藏品派生全部可售线索事实（每件藏品：品类 / 轮廓 / 品质 各一条） */
export function buildFacts(items: BoxItem[]): ClueFact[] {
  const facts: ClueFact[] = [];
  for (const item of items) {
    const kinds: ClueKind[] = ['category', 'footprint', 'quality'];
    for (const kind of kinds) {
      facts.push({
        id: factIdOf(item.id, kind),
        kind,
        grade: CLUE_GRADE_OF[kind],
        itemId: item.id,
      });
    }
  }
  return facts;
}

/** 把「万」为单位的数值四舍五入成「元」金额（至少 1 万） */
export function roundWanToMoney(wan: number): number {
  return Math.max(WAN, Math.round(wan) * WAN);
}

function sampleQuality(rng: Rng, venueId: VenueId): QualityId {
  const weights = VENUES[venueId].qualityWeights;
  return rng.weighted(QUALITY_IDS.map((q) => [q, weights[q]] as const));
}

function buildItemsFromTiles(rng: Rng, tiles: Tile[], venueId: VenueId): BoxItem[] {
  const venue = VENUES[venueId];
  const raw = tiles.map((tile) => {
    const category: CategoryId = rng.pick(CATEGORY_IDS);
    const quality = sampleQuality(rng, venueId);
    const eps = rng.range(EPS_MIN, EPS_MAX);
    const valueWan = venue.scale * QUALITY_VALUE[quality] * CATEGORY_FACTORS[category] * FOOTPRINT_FACTORS[tile.size] * eps;
    return {
      id: 0,
      category,
      quality,
      cells: tile.cells.slice().sort((a, b) => a - b),
      size: tile.size,
      value: roundWanToMoney(valueWan),
    };
  });
  raw.sort((a, b) => (a.cells[0] ?? 0) - (b.cells[0] ?? 0));
  raw.forEach((item, i) => {
    item.id = i + 1;
  });
  return raw;
}

/** 兜底：把一组藏品按比例缩放到参考区间中值附近，并精确修正总额落在区间内 */
function fitBoxToRange(box: BlindBox): BlindBox {
  const { lo, hi } = box.refRange;
  const target = Math.round((lo + hi) / 2 / WAN) * WAN;
  const items = box.items.map((item) => ({ ...item }));
  const rawTotal = items.reduce((s, it) => s + it.value, 0) || 1;
  let total = 0;
  for (const item of items) {
    item.value = Math.max(WAN, Math.round((item.value * target) / rawTotal / WAN) * WAN);
    total += item.value;
  }
  // 把误差摊到价值最高的藏品上
  let diff = target - total;
  if (diff !== 0) {
    let richest = items[0]!;
    for (const it of items) if (it.value > richest.value) richest = it;
    const adjusted = Math.max(WAN, richest.value + diff);
    diff = target - (total - richest.value + adjusted);
    richest.value = adjusted;
    if (diff !== 0) {
      for (const it of items) {
        if (it === richest) continue;
        const v = Math.max(WAN, it.value + diff);
        diff -= v - it.value;
        it.value = v;
        if (diff === 0) break;
      }
    }
  }
  const totalValue = items.reduce((s, it) => s + it.value, 0);
  return { ...box, items, totalValue };
}

/**
 * 生成一个盲盒：真值总额保证落在场次参考区间内，所有属性由 (seed, venue) 确定。
 */
export function generateBlindBox(venueId: VenueId, seed: number): BlindBox {
  const venue = VENUES[venueId];
  const rng = deriveRng(seed, 'blindbox', venueId);
  let lastCandidate: BlindBox | null = null;

  for (let attempt = 0; attempt < 120; attempt++) {
    const tiles = tileGrid(rng);
    if (tiles.length < ITEM_COUNT_MIN || tiles.length > ITEM_COUNT_MAX) continue;
    const items = buildItemsFromTiles(rng, tiles, venueId);
    const totalValue = items.reduce((s, it) => s + it.value, 0);
    const box: BlindBox = {
      venue: venueId,
      seed,
      items,
      totalValue,
      refRange: { lo: venue.refRange.lo, hi: venue.refRange.hi },
      facts: buildFacts(items),
    };
    if (totalValue >= venue.refRange.lo && totalValue <= venue.refRange.hi) return box;
    lastCandidate = box;
  }

  if (lastCandidate) return fitBoxToRange(lastCandidate);

  // 理论上不可达：把整个网格铺成 12 个 1 格藏品也能通过件数校验与缩放兜底
  const fallbackTiles: Tile[] = Array.from({ length: GRID_CELLS }, (_, i) => ({ size: 1 as const, cells: [i] }));
  const fallbackItems = buildItemsFromTiles(rng, fallbackTiles, venueId);
  const box: BlindBox = {
    venue: venueId,
    seed,
    items: fallbackItems,
    totalValue: fallbackItems.reduce((s, it) => s + it.value, 0),
    refRange: { lo: venue.refRange.lo, hi: venue.refRange.hi },
    facts: buildFacts(fallbackItems),
  };
  return fitBoxToRange(box);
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
