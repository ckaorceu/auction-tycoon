import { HUMAN_ID, PHASE_LABEL, VENUES } from '../engine/constants';
import type { Money } from '../engine/types';
import { normalizeSave, parseSaveString, type LoadStatus, type StorageLike } from './storage';
import type { SaveData } from './types';

/** 手动存档位（固定 3 个），自动存档仍使用 storage.ts 的 SAVE_KEY */
export const MANUAL_SLOTS = [1, 2, 3] as const;
export type ManualSlot = (typeof MANUAL_SLOTS)[number];

/** 导入文件大小上限（8 MB），防止超大文本把主线程卡死 */
export const MAX_IMPORT_CHARS = 8 * 1024 * 1024;

export function isManualSlot(n: number): n is ManualSlot {
  return (MANUAL_SLOTS as readonly number[]).includes(n);
}

export function slotStorageKey(slot: ManualSlot): string {
  return `auction-tycoon-save-slot-${slot}`;
}

/* ------------------------------ 存档摘要 ------------------------------ */

export interface SaveSummary {
  savedAt: number;
  phaseLabel: string;
  detailLabel: string;
  venueLabel: string;
  cumulative: Money;
  gamesText: string;
  achievementsCount: number;
  checkinStreak: number;
}

export function summarizeSave(save: SaveData): SaveSummary {
  const human = save.season.players[HUMAN_ID];
  const phaseLabel = PHASE_LABEL[save.phase] ?? save.phase;
  const detailLabel = save.game
    ? save.game.mode === 'daily'
      ? '每日挑战'
      : save.game.totalGames > 0
        ? `赛季 ${save.season.seasonId} · 第 ${save.game.gameNumber}/${save.game.totalGames} 局`
        : `赛季 ${save.season.seasonId} · 第 ${save.game.gameNumber} 局`
    : `赛季 ${save.season.seasonId} · 大厅`;
  return {
    savedAt: save.savedAt,
    phaseLabel,
    detailLabel,
    venueLabel: save.game ? VENUES[save.game.venue]?.name ?? save.game.venue : '—',
    cumulative: human ? human.cumulative : 0,
    gamesText: `已战 ${save.season.gamesPlayed} 局`,
    achievementsCount: Object.keys(save.achievements).length,
    checkinStreak: save.checkin?.streak ?? 0,
  };
}

/* ------------------------------ 槽位读写 ------------------------------ */

export interface SlotSaveResult {
  save: SaveData | null;
  status: LoadStatus;
}

export function readSlotSave(storage: StorageLike | null, slot: ManualSlot, now: number): SlotSaveResult {
  if (!isManualSlot(slot) || !storage) return { save: null, status: 'empty' };
  try {
    return parseSaveString(storage.getItem(slotStorageKey(slot)), now);
  } catch {
    return { save: null, status: 'corrupt' };
  }
}

export interface SlotInfo {
  slot: ManualSlot;
  hasData: boolean;
  status: LoadStatus;
  summary: SaveSummary | null;
}

export function readSlotInfo(storage: StorageLike | null, slot: ManualSlot, now: number): SlotInfo {
  const { save, status } = readSlotSave(storage, slot, now);
  if (!save) return { slot, hasData: false, status, summary: null };
  return { slot, hasData: true, status, summary: summarizeSave(save) };
}

export function writeSlotSave(storage: StorageLike | null, slot: ManualSlot, save: SaveData): boolean {
  if (!isManualSlot(slot) || !storage) return false;
  try {
    storage.setItem(slotStorageKey(slot), JSON.stringify(save));
    return true;
  } catch {
    return false;
  }
}

export function removeSlotSave(storage: StorageLike | null, slot: ManualSlot): boolean {
  if (!isManualSlot(slot) || !storage) return false;
  try {
    storage.removeItem(slotStorageKey(slot));
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------ 导入 / 导出 ------------------------------ */

export function serializeSaveJson(save: SaveData): string {
  return JSON.stringify(save, null, 2);
}

export function exportFileName(now: number): string {
  const dt = new Date(now);
  const y = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const mi = String(dt.getMinutes()).padStart(2, '0');
  return `auction-tycoon-save-${y}${mm}${dd}-${hh}${mi}.json`;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * 宽松入口校验：必须看起来像本游戏的存档（防止把 `{}` 或无关 JSON 导入后
 * 变成一份空存档覆盖玩家进度），随后再交给 normalizeSave 做严格字段修复。
 */
function isPlausibleSavePayload(v: unknown): v is Record<string, unknown> {
  if (!isObj(v)) return false;
  return typeof v.version === 'number' && typeof v.phase === 'string' && isObj(v.season) && isObj(v.season.players);
}


export type ImportResult =
  | { ok: true; save: SaveData; recovered: boolean }
  | { ok: false; reason: string };

export function parseImportedSave(text: string, now: number): ImportResult {
  if (typeof text !== 'string' || text.trim() === '') return { ok: false, reason: '文件内容为空' };
  if (text.length > MAX_IMPORT_CHARS) return { ok: false, reason: '文件过大（超过 8 MB），不是有效的游戏存档' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: '文件不是有效的 JSON 格式' };
  }
  if (!isPlausibleSavePayload(parsed)) {
    return { ok: false, reason: '文件缺少版本、阶段或赛季字段，不是《拍卖大亨》的存档文件' };
  }
  const norm = normalizeSave(parsed, now);
  if (!norm) return { ok: false, reason: '存档内容无法解析' };
  return { ok: true, save: norm.save, recovered: norm.recovered };
}
