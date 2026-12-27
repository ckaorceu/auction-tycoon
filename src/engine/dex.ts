import { CATALOG_ITEMS, catalogById } from '../data/catalogItems';

/** 藏品图鉴收录状态：记录首次发现时间与累计揭晓次数（跨赛季保留） */
export interface DexEntry {
  firstAt: number;
  times: number;
}

export interface DexState {
  /** 键为图鉴 ID 字符串 */
  seen: Record<string, DexEntry>;
}

export const DEX_TOTAL = CATALOG_ITEMS.length;

export function defaultDex(): DexState {
  return { seen: {} };
}

export function normalizeDex(raw: unknown): DexState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaultDex();
  const src = (raw as { seen?: unknown }).seen;
  if (!src || typeof src !== 'object' || Array.isArray(src)) return defaultDex();
  const seen: Record<string, DexEntry> = {};
  for (const [k, v] of Object.entries(src as Record<string, unknown>)) {
    const id = Number(k);
    if (!Number.isInteger(id) || !catalogById(id)) continue;
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
    const e = v as Record<string, unknown>;
    const firstAt = typeof e.firstAt === 'number' && Number.isFinite(e.firstAt) ? e.firstAt : 0;
    const times = typeof e.times === 'number' && Number.isFinite(e.times) ? Math.max(1, Math.floor(e.times)) : 1;
    seen[String(id)] = { firstAt, times };
  }
  return { seen };
}

/** 盲盒揭晓时把本局全部藏品写入图鉴：首次出现计入 added，重复出现只累加次数 */
export function recordDex(dex: DexState, items: { catalogId: number }[], now: number): { dex: DexState; added: number } {
  const seen = { ...dex.seen };
  let added = 0;
  for (const it of items) {
    if (!catalogById(it.catalogId)) continue;
    const key = String(it.catalogId);
    const prev = seen[key];
    if (prev) {
      seen[key] = { firstAt: prev.firstAt, times: prev.times + 1 };
    } else {
      seen[key] = { firstAt: now, times: 1 };
      added += 1;
    }
  }
  return added > 0 ? { dex: { seen }, added } : { dex, added: 0 };
}

export function dexCount(dex: DexState): number {
  return Object.keys(dex.seen).length;
}

export function dexHas(dex: DexState, catalogId: number): boolean {
  return Boolean(dex.seen[String(catalogId)]);
}
