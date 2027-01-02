import { WAN } from '../engine/constants';
import type { Money } from '../engine/types';

/** 金额格式化：整万显示为「¥300 万」，带零头显示为精确元金额「¥300,001」 */
export function fmtMoney(money: Money): string {
  const sign = money < 0 ? '-' : '';
  const abs = Math.abs(Math.round(money));
  if (abs >= WAN && abs % WAN === 0) {
    return `${sign}¥${(abs / WAN).toLocaleString('en-US')} 万`;
  }
  return `${sign}¥${abs.toLocaleString('en-US')}`;
}

/** 紧凑金额（用于窄列/小格，避免折行）：整万写 180万，非整万保留 1 位小数 */
export function fmtCompact(money: Money): string {
  const sign = money < 0 ? '-' : '';
  const abs = Math.abs(Math.round(money));
  if (abs >= WAN) {
    const wan = Math.round((abs / WAN) * 10) / 10;
    return `${sign}${Number.isInteger(wan) ? wan.toLocaleString('en-US') : wan.toFixed(1)}万`;
  }
  return `${sign}${abs.toLocaleString('en-US')}`;
}

export function fmtCompactSigned(money: Money): string {
  const r = Math.round(money);
  return r > 0 ? `+${fmtCompact(r)}` : fmtCompact(r);
}

/** 带正负号的金额：+¥30 万 / -¥5 万 */
export function fmtSigned(money: Money): string {
  const rounded = Math.round(money);
  if (rounded > 0) return `+${fmtMoney(rounded)}`;
  return fmtMoney(rounded);
}

/** 纯「万」数字（不带 ¥ 与 万），例如输入框提示与区间滑条 */
export function wanNumber(money: Money): number {
  return Math.round(money / WAN);
}

/** 解析玩家输入的出价金额：支持「2300000」「230 万」「230w」「230万」 */
export function parseBidInput(raw: string): number | null {
  const text = raw.trim().replace(/[,，\s]/g, '');
  if (!text) return null;
  const m = /^(\d+(?:\.\d+)?)(万|w|W)?$/.exec(text);
  if (!m) return null;
  const base = Number(m[1]);
  if (!Number.isFinite(base)) return null;
  const value = m[2] ? base * WAN : base;
  if (!Number.isFinite(value)) return null;
  return Math.round(value);
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** 剩余毫秒 → mm:ss */
export function fmtClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${pad2(m)}:${pad2(s)}`;
}

/** 剩余毫秒 → 人类可读的倒计时：2 天 3 小时 / 5 小时 20 分 / 12 分 08 秒 */
export function fmtDuration(ms: number): string {
  if (ms <= 0) return '已结束';
  const totalSec = Math.floor(ms / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const sec = totalSec % 60;
  if (d > 0) return `${d} 天 ${h} 小时`;
  if (h > 0) return `${h} 小时 ${m} 分`;
  if (m > 0) return `${m} 分 ${pad2(sec)} 秒`;
  return `${sec} 秒`;
}

/** 日期范围（本地日期，含首尾）：2026-12-28 ~ 2027-01-03 */
export function fmtDateRange(startsAt: number, endsAt: number): string {
  const fmt = (t: number) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  };
  return `${fmt(startsAt)} ~ ${fmt(endsAt - 1)}`;
}

/** 种子展示：8 位十六进制 */
export function fmtSeed(seed: number): string {
  return (seed >>> 0).toString(16).padStart(8, '0').toUpperCase();
}
