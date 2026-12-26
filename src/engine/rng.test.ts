import { describe, expect, it } from 'vitest';
import { createRng, dailySeed, dateKey, deriveRng, deriveSeed, hashString, mulberry32 } from './rng';

describe('rng 种子随机', () => {
  it('同一个种子生成完全相同的序列', () => {
    const a = createRng(12345);
    const b = createRng(12345);
    const seqA = Array.from({ length: 20 }, () => a.next());
    const seqB = Array.from({ length: 20 }, () => b.next());
    expect(seqA).toEqual(seqB);
    expect(new Set(seqA).size).toBeGreaterThan(15);
    for (const x of seqA) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  it('不同种子 / 不同标签派生出不同的随机流，且可复现', () => {
    const a = deriveRng(777, 'blindbox', 'mass');
    const b = deriveRng(777, 'blindbox', 'nouveau');
    const c = deriveRng(777, 'blindbox', 'mass');
    const aVals = Array.from({ length: 10 }, () => a.next());
    const bVals = Array.from({ length: 10 }, () => b.next());
    const cVals = Array.from({ length: 10 }, () => c.next());
    expect(aVals).not.toEqual(bVals);
    expect(aVals).toEqual(cVals);
    expect(deriveSeed(777, 'x', 1)).toBe(deriveSeed(777, 'x', 1));
    expect(deriveSeed(777, 'x', 1)).not.toBe(deriveSeed(777, 'x', 2));
    expect(deriveSeed('seed', 1)).toBe(deriveSeed('seed', 1));
  });

  it('int / pick / shuffle / weighted 边界正确且确定', () => {
    const rng = createRng('shuffle-test');
    const items = [1, 2, 3, 4, 5, 6, 7, 8];
    const s1 = rng.shuffle(items);
    const s2 = createRng('shuffle-test').shuffle(items);
    expect(s1).toEqual(s2);
    expect(s1.slice().sort((x, y) => x - y)).toEqual(items);
    expect(items).toEqual([1, 2, 3, 4, 5, 6, 7, 8]); // 不修改原数组

    const r = createRng(99);
    for (let i = 0; i < 200; i++) {
      const v = r.int(3, 7);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(7);
      expect(Number.isInteger(v)).toBe(true);
    }
    // weighted 只返回给定条目
    const choices = new Set<string>();
    for (let i = 0; i < 50; i++) choices.add(r.weighted([['a', 0], ['b', 1], ['c', 0]] as const));
    expect([...choices]).toEqual(['b']);
  });

  it('每日种子只由日期字符串决定（可复现），mulberry32 与 hashString 稳定', () => {
    expect(dailySeed('2026-12-26')).toBe(dailySeed('2026-12-26'));
    expect(dailySeed('2026-12-26')).not.toBe(dailySeed('2026-12-27'));
    expect(dateKey(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(hashString('abc')).toBe(hashString('abc'));
    const f1 = mulberry32(42);
    const f2 = mulberry32(42);
    expect([f1(), f1(), f1()]).toEqual([f2(), f2(), f2()]);
  });
});
