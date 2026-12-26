import type { Money } from './types';

/**
 * 每日签到（纯函数模块）：
 * - 日期统一使用「本地时区 YYYY-MM-DD」（由调用方通过 rng.dateKey(new Date()) 传入）；
 * - 7 天为一个奖励循环，连续签到递增 streak，断签后 streak 归 1；
 * - 防刷规则：同一天只能领一次；若系统时间被调到上次签到日期之前，拒绝领取。
 */

export interface CheckinState {
  /** 上次签到的本地日期键（YYYY-MM-DD），从未签到为 null */
  lastDate: string | null;
  /** 当前连续签到天数 */
  streak: number;
  /** 历史累计签到次数 */
  totalDays: number;
}

/** 7 天循环奖励（直接计入赛季累计硬币，助力解锁与赛季排名）：2 / 3 / 4 / 5 / 6 / 8 / 12 万 */
export const CHECKIN_REWARDS: readonly Money[] = [20_000, 30_000, 40_000, 50_000, 60_000, 80_000, 120_000];
export const CHECKIN_CYCLE_DAYS = 7;
export const CHECKIN_CYCLE_TOTAL: Money = CHECKIN_REWARDS.reduce((s, v) => s + v, 0);

export function defaultCheckin(): CheckinState {
  return { lastDate: null, streak: 0, totalDays: 0 };
}

/** 校验严格的公历日期字符串 YYYY-MM-DD（拒绝 2026-02-30 等伪日期） */
export function isValidDateStr(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const y = Number(s.slice(0, 4));
  const m = Number(s.slice(5, 7));
  const d = Number(s.slice(8, 10));
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1970 || y > 9999) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** 给定 YYYY-MM-DD 的前一天（基于 UTC 毫秒运算，不受夏令时影响） */
export function prevDateStr(dateStr: string): string {
  const y = Number(dateStr.slice(0, 4));
  const m = Number(dateStr.slice(5, 7));
  const d = Number(dateStr.slice(8, 10));
  const dt = new Date(Date.UTC(y, m - 1, d) - 86_400_000);
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${mm}-${dd}`;
}

function intInRange(v: unknown, lo: number, hi: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.floor(v))) : fallback;
}

/** 存档读取时的安全规范化：字段缺失/脏值一律收敛为合法状态 */
export function normalizeCheckin(raw: unknown): CheckinState {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return defaultCheckin();
  const r = raw as Record<string, unknown>;
  const lastDate = isValidDateStr(r.lastDate) ? r.lastDate : null;
  if (!lastDate) return defaultCheckin();
  const streak = intInRange(r.streak, 1, 100_000, 1);
  const totalDays = intInRange(r.totalDays, streak, 1_000_000, streak);
  return { lastDate, streak, totalDays };
}

export function canCheckin(state: CheckinState, todayStr: string): { ok: boolean; reason: string } {
  if (!isValidDateStr(todayStr)) return { ok: false, reason: '系统日期格式无效' };
  if (state.lastDate === todayStr) return { ok: false, reason: '今日已签到，明天再来吧' };
  if (state.lastDate !== null && todayStr < state.lastDate) {
    return { ok: false, reason: '检测到系统日期早于上次签到日期，请校准系统时间后再签到' };
  }
  return { ok: true, reason: '' };
}

export interface CheckinPreview {
  streak: number;
  /** 本次签到在 7 天循环中的位置（1..7） */
  cycleDay: number;
  reward: Money;
}

export function previewNextCheckin(state: CheckinState, todayStr: string): CheckinPreview {
  const continues = isValidDateStr(todayStr) && state.lastDate === prevDateStr(todayStr);
  const streak = continues ? state.streak + 1 : 1;
  const cycleDay = ((streak - 1) % CHECKIN_CYCLE_DAYS) + 1;
  return { streak, cycleDay, reward: CHECKIN_REWARDS[cycleDay - 1]! };
}

export type CheckinResult =
  | { ok: true; state: CheckinState; reward: Money; cycleDay: number }
  | { ok: false; reason: string };

export function performCheckin(state: CheckinState, todayStr: string): CheckinResult {
  const gate = canCheckin(state, todayStr);
  if (!gate.ok) return { ok: false, reason: gate.reason };
  const next = previewNextCheckin(state, todayStr);
  return {
    ok: true,
    state: { lastDate: todayStr, streak: next.streak, totalDays: state.totalDays + 1 },
    reward: next.reward,
    cycleDay: next.cycleDay,
  };
}

export type CheckinDayStatus = 'claimed' | 'today' | 'upcoming';

export interface CheckinDayCard {
  day: number;
  reward: Money;
  status: CheckinDayStatus;
}

/** 生成 7 张签到日历卡片：已领 / 今日可领 / 未达成 */
export function checkinDayCards(state: CheckinState, todayStr: string): CheckinDayCard[] {
  const checkedToday = state.lastDate !== null && state.lastDate === todayStr;
  let doneCount = 0;
  let todayDay = -1;
  if (checkedToday) {
    doneCount = ((Math.max(1, state.streak) - 1) % CHECKIN_CYCLE_DAYS) + 1;
  } else {
    const next = previewNextCheckin(state, todayStr);
    doneCount = next.cycleDay - 1;
    todayDay = next.cycleDay;
  }
  return CHECKIN_REWARDS.map((reward, i) => {
    const day = i + 1;
    const status: CheckinDayStatus = day <= doneCount ? 'claimed' : day === todayDay ? 'today' : 'upcoming';
    return { day, reward, status };
  });
}
