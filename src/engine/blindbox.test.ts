import { describe, expect, it } from 'vitest';
import { catalogById } from '../data/catalogItems';
import { generateBlindBox } from './blindbox';
import { CATEGORY_IDS, GRID_CELLS, GRID_COLS, QUALITY_IDS, VENUES, VENUE_IDS } from './constants';
import type { VenueId } from './types';

function checkInvariants(venue: VenueId, seed: number): void {
  const box = generateBlindBox(venue, seed);
  const venueDef = VENUES[venue];

  // 42 格内无重叠、不越界（图鉴盒子允许留有空格，不要求铺满）
  const covered = new Array<number>(GRID_CELLS).fill(0);
  for (const item of box.items) {
    expect(item.cells.length).toBe(item.size);
    expect(item.cells.length).toBe(item.w * item.h);
    expect(item.cells.every((c) => Number.isInteger(c) && c >= 0 && c < GRID_CELLS)).toBe(true);
    expect(new Set(item.cells).size).toBe(item.size);
    for (const c of item.cells) covered[c] += 1;
  }
  expect(covered.every((n) => n <= 1)).toBe(true);

  // 件数符合场次区间，编号连续，对应真实图鉴物品，真值 = 图鉴标价
  expect(box.items.length).toBeGreaterThanOrEqual(venueDef.itemCountRange[0]);
  expect(box.items.length).toBeLessThanOrEqual(venueDef.itemCountRange[1]);
  box.items.forEach((item, i) => {
    expect(item.id).toBe(i + 1);
    expect(CATEGORY_IDS).toContain(item.category);
    expect(QUALITY_IDS).toContain(item.quality);
    expect(QUALITY_IDS).toEqual(['C', 'B', 'A', 'S', 'Z']); // 五档品质顺序 Z 最高
    const cat = catalogById(item.catalogId);
    expect(cat).toBeDefined();
    expect(item.name).toBe(cat!.name);
    expect(item.category).toBe(cat!.category);
    expect(item.quality).toBe(cat!.quality);
    expect(item.w).toBe(cat!.w);
    expect(item.h).toBe(cat!.h);
    expect(item.value).toBe(cat!.price);
    const rows = item.cells.map((c) => Math.floor(c / GRID_COLS));
    const cols = item.cells.map((c) => c % GRID_COLS);
    const h = Math.max(...rows) - Math.min(...rows) + 1;
    const w = Math.max(...cols) - Math.min(...cols) + 1;
    expect(w).toBe(item.w);
    expect(h).toBe(item.h);
  });

  const sum = box.items.reduce((s, it) => s + it.value, 0);
  expect(box.totalValue).toBe(sum);
  expect(box.totalValue).toBeGreaterThanOrEqual(box.refRange.lo);
  expect(box.totalValue).toBeLessThanOrEqual(box.refRange.hi);
  expect(box.totalValue).toBeGreaterThanOrEqual(venueDef.refRange.lo);
  expect(box.totalValue).toBeLessThanOrEqual(venueDef.refRange.hi);

  // 每件藏品 4 条基础线索事实 + 前 3 高价价值线索 + 全仓测绘/格价 + 官方扩充线索族（池规模显著大于 4N+5）
  expect(box.facts.length).toBeGreaterThan(box.items.length * 4 + 5);
  expect(box.facts.some((f) => f.kind === 'avgCell')).toBe(true);
  expect(box.facts.some((f) => f.kind === 'totalCells')).toBe(true);
  expect(new Set(box.facts.map((f) => f.id)).size).toBe(box.facts.length);
}

describe('blindbox 图鉴盲盒生成', () => {
  it('同一种子与场次生成完全相同的盲盒；不同种子不同', () => {
    const a = generateBlindBox('nouveau', 20261226);
    const b = generateBlindBox('nouveau', 20261226);
    const c = generateBlindBox('nouveau', 20261227);
    expect(a).toEqual(b);
    expect(a.totalValue === c.totalValue && JSON.stringify(a.items) === JSON.stringify(c.items)).toBe(false);
  });

  it('三个场次在大量种子下均满足无重叠摆放、图鉴标价与价值区间约束', () => {
    for (const venue of VENUE_IDS) {
      for (let seed = 1; seed <= 80; seed++) checkInvariants(venue, seed * 7919 + 13);
    }
  });
});
