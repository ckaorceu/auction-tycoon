import { beforeEach, describe, expect, it } from 'vitest';
import { canPlayerAct } from '../engine/auction';
import { drawPersonalOffers } from '../engine/clues';
import { HUMAN_ID, QUALITY_IDS } from '../engine/constants';
import type { ClueFact, VenueId } from '../engine/types';
import { AGENTS, normalizeAgentSkill, skillForMode } from '../engine/agents';
import { DEX_TOTAL, defaultDex, dexCount, dexHas, normalizeDex, recordDex } from '../engine/dex';
import { createRng } from '../engine/rng';
import { createSeason } from '../engine/season';
import {
  DAILY_TASK_DEFS,
  TASK_BY_ID,
  addTaskProgress,
  applyGameToTasks,
  claimTaskReward,
  claimableCount,
  defaultTasks,
  isTaskClaimed,
  isTaskDone,
  normalizeTaskState,
  rollTasks,
  taskProgressOf,
} from '../engine/tasks';
import { useGameStore } from '../store/gameStore';
import { createDefaultSave } from '../store/storage';
import type { SaveData } from '../store/types';

const use = useGameStore;

function freshSave(): SaveData {
  const save = createDefaultSave(Date.now());
  save.season = createSeason(1, 424242);
  return save;
}

function driveToFinalAuction(maxSteps = 80): void {
  for (let i = 0; i < maxSteps; i++) {
    const s = use.getState();
    if (s.phase === 'FINAL_AUCTION') return;
    if (s.phase === 'MATCH') s.startCluesFromMatch();
    else if (s.phase === 'CLUE_PERSONAL') s.skipPersonalClue();
    else if (s.phase === 'CLUE_SHARED') s.skipShared();
    else if (s.phase === 'EARLY_BID') s.ackEarlyBid();
    else if (s.phase === 'CLUE_AUCTION') s.endClueAuction();
    else break;
  }
  throw new Error(`未能进入最终拍卖：${use.getState().phase}`);
}

function driveFinalPass(maxSteps = 120): void {
  for (let i = 0; i < maxSteps; i++) {
    const s = use.getState();
    if (s.phase !== 'FINAL_AUCTION') return;
    const g = s.game!;
    const fa = g.finalAuction!;
    if (fa.finished) return;
    const human = g.players.find((p) => p.isHuman)!;
    const can = canPlayerAct(fa, HUMAN_ID, human.coins);
    if (can.can) s.humanFinalPass();
    else s.stepFinalAuction();
    if (i % 3 === 2) {
      const cur = use.getState();
      if (cur.phase === 'FINAL_AUCTION' && cur.game?.turnDeadline != null) cur.tickTimer(cur.game.turnDeadline + 1);
    }
  }
  const end = use.getState();
  if (end.phase === 'FINAL_AUCTION' && end.game?.turnDeadline != null) end.tickTimer(end.game.turnDeadline + 1);
}

function playGame(venue: VenueId = 'mass'): void {
  use.getState().selectVenue(venue);
  expect(use.getState().phase).toBe('MATCH');
  driveToFinalAuction();
  driveFinalPass();
  expect(use.getState().phase).toBe('REVEAL');
  use.getState().goSettlement();
  expect(use.getState().phase).toBe('SETTLEMENT');
}

function fakeFact(id: string, kind: ClueFact['kind'], stars: number): ClueFact {
  return { id, kind, grade: 'common', itemId: 1, stars, title: `${id}` };
}

describe('藏品图鉴（dex）', () => {
  it('首次揭晓计入新增、重复只累加次数，非法数据归一化为空', () => {
    const now = 1_700_000_000_000;
    const first = recordDex(defaultDex(), [{ catalogId: 4150001 }, { catalogId: 4150002 }, { catalogId: 4150001 }], now);
    expect(first.added).toBe(2);
    expect(dexCount(first.dex)).toBe(2);
    expect(dexHas(first.dex, 4150001)).toBe(true);
    expect(first.dex.seen['4150001']).toEqual({ firstAt: now, times: 2 });

    const again = recordDex(first.dex, [{ catalogId: 4150001 }, { catalogId: 4150003 }], now + 10);
    expect(again.added).toBe(1);
    expect(again.dex.seen['4150001']).toEqual({ firstAt: now, times: 3 });
    expect(again.dex.seen['4150003']).toEqual({ firstAt: now + 10, times: 1 });

    // 不存在的图鉴 ID 不收录
    const unknown = recordDex(defaultDex(), [{ catalogId: 999999999 }], now);
    expect(unknown.added).toBe(0);
    expect(dexCount(unknown.dex)).toBe(0);

    expect(normalizeDex(null).seen).toEqual({});
    const cleaned = normalizeDex({
      seen: { '4150001': { firstAt: 1, times: 2 }, bad: { firstAt: 1, times: 1 }, '4150002': 'oops' },
    });
    expect(Object.keys(cleaned.seen)).toEqual(['4150001']);
    expect(DEX_TOTAL).toBeGreaterThan(300);
  });
});

describe('每日拍卖任务（tasks）', () => {
  it('进度封顶、完成判定与单次领取', () => {
    const date = '2026-12-27';
    let st = defaultTasks(date);
    expect(claimableCount(st)).toBe(0);
    st = addTaskProgress(st, 'clue', 5);
    expect(taskProgressOf(st, 'clue')).toBe(TASK_BY_ID.clue.target);
    expect(isTaskDone(st, 'clue')).toBe(true);
    const first = claimTaskReward(st, 'clue');
    expect(first).not.toBeNull();
    expect(first?.def.reward).toBe(TASK_BY_ID.clue.reward);
    st = first!.state;
    expect(isTaskClaimed(st, 'clue')).toBe(true);
    expect(claimTaskReward(st, 'clue')).toBeNull();
    // 未完成的不能领
    expect(claimTaskReward(st, 'win')).toBeNull();
    expect(claimableCount(st)).toBe(0);
  });

  it('跨天自动重置、旧日期存档归一化保留原日期', () => {
    const day1 = '2026-12-27';
    const day2 = '2026-12-28';
    let st = addTaskProgress(defaultTasks(day1), 'play', 1);
    st = claimTaskReward(st, 'play')!.state;
    expect(rollTasks(st, day1)).toBe(st);
    const rolled = rollTasks(st, day2);
    expect(rolled.date).toBe(day2);
    expect(rolled.progress).toEqual({});
    expect(rolled.claimed).toEqual([]);

    const norm = normalizeTaskState({ date: day1, progress: { play: 1, unknown: 9 }, claimed: ['play', 'x'] }, day2);
    expect(norm.date).toBe(day1);
    expect(norm.progress).toEqual({ play: 1 });
    expect(norm.claimed).toEqual(['play']);
    expect(normalizeTaskState(null, day2)).toEqual(defaultTasks(day2));
  });

  it('一局结算统计映射到四类任务进度', () => {
    const today = '2026-12-27';
    let st = applyGameToTasks(defaultTasks(today), { today, cluesAcquired: 3, bidsUsed: 2, won: true });
    expect(st.progress).toEqual({ play: 1, clue: 2, bid: 2, win: 1 });
    expect(DAILY_TASK_DEFS.every((d) => isTaskDone(st, d.id))).toBe(true);
    expect(claimableCount(st)).toBe(4);
    // 再次累计不会超过目标
    st = applyGameToTasks(st, { today, cluesAcquired: 3, bidsUsed: 2, won: true });
    expect(st.progress).toEqual({ play: 1, clue: 2, bid: 2, win: 1 });
  });
});

describe('代理人授权（agents）', () => {
  it('技能定义与模式隔离', () => {
    expect(Object.keys(AGENTS)).toEqual(['none', 'wanzhou', 'kafka', 'pelois']);
    expect(normalizeAgentSkill('kafka')).toBe('kafka');
    expect(normalizeAgentSkill('nope')).toBe('none');
    expect(skillForMode('season', 'wanzhou')).toBe('wanzhou');
    expect(skillForMode('daily', 'wanzhou')).toBe('none');
    expect(skillForMode('online', 'pelois')).toBe('none');
  });

  it('挽昼·高阶线索：个人候选只保留 4★ 及以上，池内无高星时回退补齐', () => {
    const pool = [
      fakeFact('a:quality', 'quality', 3),
      fakeFact('b:quality', 'quality', 5),
      fakeFact('c:quality', 'quality', 4),
      fakeFact('d:quality', 'quality', 3),
    ];
    const rng = createRng(7);
    const high = drawPersonalOffers(pool, {}, 'mass', rng, 3, { minStars: 4 });
    expect(high.length).toBe(2);
    expect(high.every((o) => (o.stars ?? 0) >= 4)).toBe(true);

    const lowOnly = [fakeFact('x:quality', 'quality', 3), fakeFact('y:quality', 'quality', 2)];
    const fallback = drawPersonalOffers(lowOnly, {}, 'mass', rng, 3, { minStars: 4 });
    expect(fallback.length).toBe(2);
  });
});

describe('新功能接入对局状态机', () => {
  beforeEach(() => {
    use.getState().bootstrapFromSave(freshSave());
  });

  it('卡芙卡·Z级检测：开局写入 Z 级件数盒级知识（含 0 件）', () => {
    use.getState().setAgentSkill('kafka');
    use.getState().selectVenue('mass');
    const g = use.getState().game!;
    expect(g.agentSkill).toBe('kafka');
    const zCount = g.box.items.filter((it) => it.quality === 'Z').length;
    expect(g.boxKnowledge?.[HUMAN_ID]?.qualityStats?.Z?.count).toBe(zCount);
  });

  it('挽昼·高阶线索：个人候选均为 4★ 及以上', () => {
    use.getState().setAgentSkill('wanzhou');
    use.getState().selectVenue('mass');
    use.getState().startCluesFromMatch();
    const s = use.getState();
    expect(s.phase).toBe('CLUE_PERSONAL');
    const offers = s.game!.personal.offers;
    expect(offers.length).toBeGreaterThan(0);
    expect(offers.every((o) => (o.stars ?? 0) >= 4)).toBe(true);
  });

  it('佩洛伊斯·免费线索：前 3 次购买不扣硬币并扣减额度', () => {
    use.getState().setAgentSkill('pelois');
    use.getState().selectVenue('mass');
    use.getState().startCluesFromMatch();
    const before = use.getState().game!;
    const humanBefore = before.players.find((p) => p.isHuman)!;
    const offer = before.personal.offers[0]!;
    expect(humanBefore.freeClueCredits).toBe(3);
    use.getState().buyPersonalClue(offer.id);
    const after = use.getState().game!;
    const humanAfter = after.players.find((p) => p.isHuman)!;
    expect(after.personal.boughtOfferId).toBe(offer.id);
    expect(humanAfter.freeClueCredits).toBe(2);
    expect(humanAfter.coins).toBe(humanBefore.coins);
    expect(humanAfter.spend.personalClue).toBe(humanBefore.spend.personalClue);
  });

  it('每日挑战、联机模式不携带代理人技能', () => {
    use.getState().setAgentSkill('kafka');
    use.getState().startDaily();
    expect(use.getState().game?.agentSkill).toBe('none');
    expect(use.getState().game?.boxKnowledge?.[HUMAN_ID]?.qualityStats).toBeUndefined();
  });

  it('结算自动收录图鉴、写入每日任务并允许领取奖励（对局中禁止领取）', () => {
    playGame('mass');
    const s = use.getState();
    expect(s.phase).toBe('SETTLEMENT');
    expect(dexCount(s.dex)).toBeGreaterThan(0);
    expect(s.tasks.progress.play).toBe(1);
    // 对局中（模拟 MATCH）不可领奖
    const cumulativeBefore = s.season.players[HUMAN_ID]!.cumulative;
    use.setState({ phase: 'MATCH' });
    expect(use.getState().claimTask('play')).toBe(false);
    use.setState({ phase: 'SETTLEMENT' });
    const ok = use.getState().claimTask('play');
    expect(ok).toBe(true);
    expect(use.getState().season.players[HUMAN_ID]!.cumulative).toBe(cumulativeBefore + TASK_BY_ID.play.reward);
    expect(use.getState().tasks.claimed).toContain('play');
    // 重复领取无效
    expect(use.getState().claimTask('play')).toBe(false);
  });

  it('存档保留图鉴、任务与代理人设置；重置存档清空', () => {
    use.getState().setAgentSkill('wanzhou');
    playGame('mass');
    const st = use.getState();
    const save = { ...freshSave(), dex: st.dex, tasks: st.tasks, agentSkill: st.agentSkill };
    use.getState().bootstrapFromSave(JSON.parse(JSON.stringify(save)) as SaveData);
    expect(use.getState().agentSkill).toBe('wanzhou');
    expect(dexCount(use.getState().dex)).toBe(dexCount(st.dex));
    expect(use.getState().tasks.progress.play).toBe(1);
    use.getState().resetSave();
    expect(dexCount(use.getState().dex)).toBe(0);
    expect(use.getState().tasks.progress).toEqual({});
    expect(use.getState().agentSkill).toBe('none');
    expect(QUALITY_IDS.length).toBe(5);
  });
});
