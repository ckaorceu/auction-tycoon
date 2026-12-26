/**
 * 可复现的伪随机工具：全部随机数都由种子派生（mulberry32），
 * 游戏内禁止散落使用 Math.random；整局的所有随机行为都能由 (seed, 标签) 复现。
 */

/** FNV-1a 32 位字符串哈希（再做一次雪崩混合） */
export function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return h >>> 0;
}

/** mulberry32：返回 [0, 1) 的确定序列生成器 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Rng {
  /** [0, 1) */
  next(): number;
  /** [min, max] 闭区间整数 */
  int(min: number, max: number): number;
  /** [min, max) 浮点 */
  range(min: number, max: number): number;
  chance(p: number): boolean;
  pick<T>(items: readonly T[]): T;
  shuffle<T>(items: readonly T[]): T[];
  weighted<T>(entries: readonly (readonly [T, number])[]): T;
}

export function createRng(seed: number | string): Rng {
  const numeric = typeof seed === 'number' ? seed >>> 0 : hashString(seed);
  const next = mulberry32(numeric === 0 ? 0x9e3779b9 : numeric);

  const rng: Rng = {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    range: (min, max) => min + next() * (max - min),
    chance: (p) => next() < p,
    pick: <T,>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T,
    shuffle: <T,>(items: readonly T[]): T[] => {
      const arr = items.slice();
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        const tmp = arr[i] as T;
        arr[i] = arr[j] as T;
        arr[j] = tmp;
      }
      return arr;
    },
    weighted: <T,>(entries: readonly (readonly [T, number])[]): T => {
      let total = 0;
      for (const [, w] of entries) total += w;
      let x = next() * total;
      for (const [value, w] of entries) {
        x -= w;
        if (x < 0) return value;
      }
      return entries[entries.length - 1]![0];
    },
  };
  return rng;
}

/** 由根种子 + 若干标签派生一个独立子种子（同一组输入永远得到同一结果） */
export function deriveSeed(root: number | string, ...tags: (string | number)[]): number {
  return hashString([String(root), ...tags.map((t) => String(t))].join('|'));
}

/** 由根种子 + 标签派生独立的随机流 */
export function deriveRng(root: number | string, ...tags: (string | number)[]): Rng {
  return createRng(deriveSeed(root, ...tags));
}

/** 把本地日期格式化为 YYYY-MM-DD（每日挑战的种子来源） */
export function dateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 每日种子：同一天（本地时区）永远得到相同种子 */
export function dailySeed(dateStr: string): number {
  return hashString(`auction-tycoon-daily|${dateStr}`);
}

/** 非法日期字符串时回退到「按字符串本身取种子」 */
export function dailySeedSafe(dateStr: string): number {
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : dateKey(new Date());
  return dailySeed(normalized);
}

/**
 * 生成一个新的普通对局根种子。
 * 这是游戏中唯一允许的熵来源：优先 crypto，其次 Date.now()。
 */
export function freshSeed(): number {
  try {
    const g = globalThis as { crypto?: { getRandomValues?: (arr: Uint32Array) => Uint32Array } };
    if (g.crypto && typeof g.crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      g.crypto.getRandomValues(buf);
      return (buf[0] as number) >>> 0;
    }
  } catch {
    /* 降级到时间种子 */
  }
  return hashString(`seed|${Date.now()}|${Math.floor(performance.now() * 1000)}`);
}
