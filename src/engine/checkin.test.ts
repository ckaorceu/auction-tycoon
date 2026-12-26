import { describe, expect, it } from 'vitest';
import {
  CHECKIN_CYCLE_TOTAL,
  CHECKIN_REWARDS,
  canCheckin,
  checkinDayCards,
  defaultCheckin,
  isValidDateStr,
  normalizeCheckin,
  performCheckin,
  prevDateStr,
  previewNextCheckin,
} from './checkin';

describe('checkin 每日签到纯函数', () => {
  it('首次签到：领取第 1 天 2 万奖励，连续与累计天数均为 1，输入状态不可变', () => {
    const init = defaultCheckin();
    const snap = JSON.stringify(init);
    const res = performCheckin(init, '2026-12-26');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.reward).toBe(20_000);
    expect(res.cycleDay).toBe(1);
    expect(res.state).toEqual({ lastDate: '2026-12-26', streak: 1, totalDays: 1 });
    expect(JSON.stringify(init)).toBe(snap);
  });

  it('同一天重复签到被拒绝，理由明确', () => {
    const s = performCheckin(defaultCheckin(), '2026-12-26');
    if (!s.ok) throw new Error('first failed');
    expect(canCheckin(s.state, '2026-12-26').ok).toBe(false);
    const again = performCheckin(s.state, '2026-12-26');
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.reason).toContain('今日已签到');
  });

  it('连续签到按 7 天循环递增：第 7 天 12 万大奖，第 8 天回到第 1 档但连续天数继续累加', () => {
    let state = defaultCheckin();
    let sum = 0;
    for (let day = 1; day <= 7; day++) {
      const res = performCheckin(state, `2026-12-${String(18 + day).padStart(2, '0')}`);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      state = res.state;
      expect(res.cycleDay).toBe(day);
      sum += res.reward;
    }
    expect(sum).toBe(CHECKIN_CYCLE_TOTAL);
    expect(CHECKIN_CYCLE_TOTAL).toBe(400_000);
    expect(state.streak).toBe(7);

    // 第 8 天（2026-12-26）回到第 1 天奖励，但 streak = 8
    const day8 = performCheckin(state, '2026-12-26');
    expect(day8.ok).toBe(true);
    if (!day8.ok) return;
    expect(day8.cycleDay).toBe(1);
    expect(day8.reward).toBe(CHECKIN_REWARDS[0]);
    expect(day8.state.streak).toBe(8);
    expect(day8.state.totalDays).toBe(8);
  });

  it('中断一天（或隔天以上再签）连续天数重置为 1，累计天数不丢', () => {
    let state = defaultCheckin();
    const r1 = performCheckin(state, '2026-12-24');
    if (r1.ok) state = r1.state;
    // 跳过了 12-25，12-26 再签
    const r3 = performCheckin(state, '2026-12-26');
    expect(r3.ok).toBe(true);
    if (!r3.ok) return;
    expect(r3.state.streak).toBe(1);
    expect(r3.state.totalDays).toBe(2);
    expect(r3.cycleDay).toBe(1);
  });

  it('跨月、跨年与闰年边界的「前一天」计算正确', () => {
    expect(prevDateStr('2026-12-26')).toBe('2026-12-25');
    expect(prevDateStr('2027-01-01')).toBe('2026-12-31');
    expect(prevDateStr('2026-03-01')).toBe('2026-02-28');
    expect(prevDateStr('2028-03-01')).toBe('2028-02-29');

    const s1 = performCheckin(defaultCheckin(), '2026-12-31');
    if (!s1.ok) throw new Error('fail');
    const next = previewNextCheckin(s1.state, '2027-01-01');
    expect(next.streak).toBe(2);
    expect(next.cycleDay).toBe(2);
  });

  it('防刷：系统日期早于上次签到日期时拒绝领取', () => {
    const s1 = performCheckin(defaultCheckin(), '2026-12-26');
    if (!s1.ok) throw new Error('fail');
    const gate = canCheckin(s1.state, '2026-12-25');
    expect(gate.ok).toBe(false);
    expect(gate.reason).toContain('系统日期');
    expect(performCheckin(s1.state, '2026-12-25').ok).toBe(false);
  });

  it('严格日期校验：拒绝 2 月 30 日、13 月、非标准分隔符与空串', () => {
    expect(isValidDateStr('2026-12-26')).toBe(true);
    expect(isValidDateStr('2026-02-30')).toBe(false);
    expect(isValidDateStr('2026-13-01')).toBe(false);
    expect(isValidDateStr('2026/12/26')).toBe(false);
    expect(isValidDateStr('')).toBe(false);
    expect(canCheckin(defaultCheckin(), '2026-02-30').ok).toBe(false);
  });

  it('七日卡片状态：未签时今天位置高亮，签后对应天数标记为已领', () => {
    const r1 = performCheckin(defaultCheckin(), '2026-12-25');
    if (!r1.ok) throw new Error('fail');
    // 12-26 连续签到第 2 天：卡片 1 已领，卡片 2 今日可领
    const before = checkinDayCards(r1.state, '2026-12-26');
    expect(before.map((c) => c.status)).toEqual(['claimed', 'today', 'upcoming', 'upcoming', 'upcoming', 'upcoming', 'upcoming']);
    const r2 = performCheckin(r1.state, '2026-12-26');
    if (!r2.ok) throw new Error('fail2');
    const after = checkinDayCards(r2.state, '2026-12-26');
    expect(after.map((c) => c.status)).toEqual(['claimed', 'claimed', 'upcoming', 'upcoming', 'upcoming', 'upcoming', 'upcoming']);
  });

  it('normalizeCheckin 对脏数据安全恢复：非对象、坏日期、负连签、累计小于连签', () => {
    expect(normalizeCheckin(null)).toEqual(defaultCheckin());
    expect(normalizeCheckin('x')).toEqual(defaultCheckin());
    expect(normalizeCheckin({ lastDate: 'bad', streak: 5, totalDays: 2 })).toEqual(defaultCheckin());
    expect(normalizeCheckin({ lastDate: '2026-12-26', streak: -3, totalDays: 1 })).toEqual({
      lastDate: '2026-12-26',
      streak: 1,
      totalDays: 1,
    });
  });
});
