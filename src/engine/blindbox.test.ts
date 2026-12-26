import { describe, expect, it } from 'vitest';
import { generateBlindBox, tileGrid } from './blindbox';
import {
  CATEGORY_IDS,
  GRID_CELLS,
  ITEM_COUNT_MAX,
  ITEM_COUNT_MIN,
  QUALITY_IDS,
  VENUES,
  VENUE_IDS,
  WAN,
} from './constants';
import { createRng } from './rng';
import type { VenueId } from './types';

function checkInvariants(venue: VenueId, seed: number): void {
  const box = generateBlindBox(venue, seed);
  const venueDef = VENUES[venue];

  // 12 格被完全铺满，不重叠、不越界
  const covered = new Array<number>(GRID_CELLS).fill(0);
  for (const item of box.items) {
    expect(item.cells.length).toBe(item.size);
    expect(item.cells.every((c) => Number.isInteger(c) && c >= 0 && c < GRID_CELLS)).toBe(true);
    expect(new Set(item.cells).size).toBe(item.size);
    for (const c of item.cells) covered[c] += 1;
  }
  expect(covered.every((n) => n === 1)).toBe(true);

  // 件数 6~9，编号连续，属性合法，占格形状为合法矩形
  expect(box.items.length).toBeGreaterThanOrEqual(ITEM_COUNT_MIN);
  expect(box.items.length).toBeLessThanOrEqual(ITEM_COUNT_MAX);
  box.items.forEach((item, i) => {
    expect(item.id).toBe(i + 1);
    expect(CATEGORY_IDS).toContain(item.category);
    expect(QUALITY_IDS).toContain(item.quality);
    expect([1, 2, 4]).toContain(item.size);
    expect(item.value).toBeGreaterThan(0);
    expect(item.value % WAN).toBe(0);
    const rows = item.cells.map((c) => Math.floor(c / 4));
    const cols = item.cells.map((c) => c % 4);
    const h = Math.max(...rows) - Math.min(...rows) + 1;
    const w = Math.max(...cols) - Math.min(...cols) + 1;
    expect(h * w).toBe(item.size);
  });

  // 真值 = 各藏品价值之和，且落在参考区间内
  const sum = box.items.reduce((s, it) => s + it.value, 0);
  expect(box.totalValue).toBe(sum);
  expect(box.totalValue).toBeGreaterThanOrEqual(venueDef.refRange.lo);
  expect(box.totalValue).toBeLessThanOrEqual(venueDef.refRange.hi);
  expect(box.refRange).toEqual(venueDef.refRange);

  // 每个藏品对应 3 条线索事实
  expect(box.facts.length).toBe(box.items.length * 3);
  expect(new Set(box.facts.map((f) => f.id)).size).toBe(box.facts.length);
}

describe('blindbox 盲盒生成', () => {
  it('同一种子与场次生成完全相同的盲盒；不同种子不同', () => {
    const a = generateBlindBox('nouveau', 20261226);
    const b = generateBlindBox('nouveau', 20261226);
    const c = generateBlindBox('nouveau', 20261227);
    expect(a).toEqual(b);
    expect(a.totalValue === c.totalValue && JSON.stringify(a.items) === JSON.stringify(c.items)).toBe(false);
  });

  it('三个场次在大量种子下都满足网格铺满、件数、价值区间等硬约束', () => {
    for (const venue of VENUE_IDS) {
      for (let seed = 1; seed <= 60; seed++) {
        checkInvariants(venue, seed * 7919 + 13);
      }
    }
  });

  it('tileGrid 只用合法矩形铺满 4×3 网格', () => {
    for (let i = 0; i < 40; i++) {
      const tiles = tileGrid(createRng(i + 1));
      const cells = tiles.flatMap((t) => t.cells).sort((a, b) => a - b);
      expect(cells).toEqual(Array.from({ length: GRID_CELLS }, (_, k) => k));
      for (const t of tiles) expect([1, 2, 4]).toContain(t.size);
    }
  });
});
