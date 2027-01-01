import { beforeEach, describe, expect, it } from 'vitest';
import { canPlayerAct } from '../engine/auction';
import { drawPersonalOffers, knowsFact } from '../engine/clues';
import { CATEGORY_IDS, CATEGORY_NAME, HUMAN_ID, QUALITY_IDS } from '../engine/constants';
import type { ClueFact, Knowledge, VenueId } from '../engine/types';
import { generateBlindBox } from '../engine/blindbox';
import { applyAgentRoundStart } from '../engine/agentSkills';
import { AGENTS, AGENT_IDS, normalizeAgentSkill, personalClueLimit, skillForMode } from '../engine/agents';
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
    expect(Object.keys(AGENTS)).toEqual([
      'none', 'wanzhou', 'kafka', 'pelois', 'yeshunguang', 'ya', 'remiel',
      'nike', 'fione', 'severian', 'vivian', 'nangongyu', 'ellen',
    ]);
    expect(AGENT_IDS.filter((id) => id !== 'none')).toHaveLength(12);
    expect(personalClueLimit('fione', 1)).toBe(2);
    expect(personalClueLimit('fione', 2)).toBe(1);
    expect(personalClueLimit('none', 1)).toBe(1);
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


describe('官方 12 位代理人专属技能', () => {
  beforeEach(() => {
    use.getState().bootstrapFromSave(freshSave());
  });

  it('回合开始揭示引擎：雅 / 叶瞬光 / 蕾米埃尔 / 妮可 / 南宫羽 / 艾莲', () => {
    const box = generateBlindBox('mass', 123456);

    // 星见雅：1/2/3 回合依次 C/B/A 轮廓 + 品质
    let yaK: Knowledge = {};
    (['C', 'B', 'A'] as const).forEach((q, i) => {
      const res = applyAgentRoundStart('ya', i + 1, box, yaK, {}, 123456);
      const items = box.items.filter((it) => it.quality === q);
      expect(items.every((it) => res.knowledge[it.id]?.cells && res.knowledge[it.id]?.quality === q)).toBe(true);
      expect(res.notes[0]?.title).toContain('星见雅');
      yaK = res.knowledge;
    });
    expect(applyAgentRoundStart('ya', 4, box, yaK, {}, 123456).notes).toHaveLength(0);

    // 蕾米埃尔：仅第 4 回合全品质
    expect(applyAgentRoundStart('remiel', 3, box, {}, {}, 123456).notes).toHaveLength(0);
    const rem = applyAgentRoundStart('remiel', 4, box, {}, {}, 123456);
    expect(box.items.every((it) => rem.knowledge[it.id]?.quality === it.quality)).toBe(true);

    // 叶瞬光：1/2/3 回合随机品类不重复，整类轮廓 + 品质
    const cats = new Set<string>();
    let yeK: Knowledge = {};
    for (let r = 1; r <= 3; r++) {
      const res = applyAgentRoundStart('yeshunguang', r, box, yeK, {}, 123456);
      const title = res.notes[0]!.title;
      const cat = CATEGORY_IDS.find((c) => title.includes(CATEGORY_NAME[c]))!;
      cats.add(cat);
      const items = box.items.filter((it) => it.category === cat);
      expect(items.every((it) => res.knowledge[it.id]?.cells && res.knowledge[it.id]?.quality === it.quality)).toBe(true);
      yeK = res.knowledge;
    }
    expect(cats.size).toBe(3);

    // 南宫羽：第 1 回合珠宝 + 收藏纪念轮廓
    const ng = applyAgentRoundStart('nangongyu', 1, box, {}, {}, 123456);
    const precious = box.items.filter((it) => it.category === 'jewel' || it.category === 'collect');
    expect(precious.length).toBeGreaterThan(0);
    expect(precious.every((it) => ng.knowledge[it.id]?.cells)).toBe(true);

    // 艾莲：4 回合递进（数量 / 轮廓 / 品质品类 / 1/3 完整信息）
    const collect = box.items.filter((it) => it.category === 'collect');
    const e1 = applyAgentRoundStart('ellen', 1, box, {}, {}, 123456);
    expect(e1.boxKnowledge.categoryStats?.collect?.count).toBe(collect.length);
    const e2 = applyAgentRoundStart('ellen', 2, box, {}, {}, 123456);
    expect(collect.every((it) => e2.knowledge[it.id]?.cells)).toBe(true);
    const e3 = applyAgentRoundStart('ellen', 3, box, {}, {}, 123456);
    expect(collect.every((it) => e3.knowledge[it.id]?.quality === it.quality && e3.knowledge[it.id]?.category === 'collect')).toBe(true);
    const e4 = applyAgentRoundStart('ellen', 4, box, {}, {}, 123456);
    const fullIds = Object.entries(e4.knowledge)
      .filter(([, v]) => v.catalogId !== undefined)
      .map(([id]) => Number(id));
    expect(fullIds.length).toBe(Math.max(1, Math.ceil(collect.length / 3)));
    expect(fullIds.every((id) => box.items.find((it) => it.id === id)?.category === 'collect')).toBe(true);

    // 妮可：1/2 回合随机品类品质 + 品类；第 4 回合所有品质已知藏品轮廓
    const n1 = applyAgentRoundStart('nike', 1, box, {}, {}, 123456);
    const n2 = applyAgentRoundStart('nike', 2, box, {}, {}, 123456);
    const c1 = CATEGORY_IDS.find((c) => n1.notes[0]!.title.includes(CATEGORY_NAME[c]))!;
    const c2 = CATEGORY_IDS.find((c) => n2.notes[0]!.title.includes(CATEGORY_NAME[c]))!;
    expect(c1).not.toBe(c2);
    expect(box.items.filter((it) => it.category === c1).every((it) => n1.knowledge[it.id]?.quality === it.quality)).toBe(true);
    const first = box.items[0]!;
    const second = box.items[1]!;
    const preK: Knowledge = { [first.id]: { quality: first.quality } };
    const n4 = applyAgentRoundStart('nike', 4, box, preK, {}, 123456);
    expect(n4.knowledge[first.id]?.cells).toBeDefined();
    expect(n4.knowledge[second.id]?.cells).toBeUndefined();
  });

  it('星见雅：状态机在回合开始写入知识并记入线索原文', () => {
    use.getState().setAgentSkill('ya');
    use.getState().selectVenue('mass');
    use.getState().startCluesFromMatch();
    let g = use.getState().game!;
    expect(g.knowledge[HUMAN_ID]).toBeDefined();
    const cItems = g.box.items.filter((it) => it.quality === 'C');
    expect(cItems.every((it) => g.knowledge[HUMAN_ID]?.[it.id]?.cells && g.knowledge[HUMAN_ID]?.[it.id]?.quality === 'C')).toBe(true);
    expect(g.clueJournal?.[HUMAN_ID]?.some((e) => e.source === 'agent' && e.factId === 'agent:ya:r1')).toBe(true);
    use.getState().skipPersonalClue();
    use.getState().skipShared();
    use.getState().endClueAuction();
    g = use.getState().game!;
    expect(g.round).toBe(2);
    const bItems = g.box.items.filter((it) => it.quality === 'B');
    expect(bItems.every((it) => g.knowledge[HUMAN_ID]?.[it.id]?.cells && g.knowledge[HUMAN_ID]?.[it.id]?.quality === 'B')).toBe(true);
  });

  it('菲欧妮：第 1 回合可购 2 条线索，第 2–4 回合成功抢拍额外 +2 条线索', () => {
    use.getState().setAgentSkill('fione');
    use.getState().selectVenue('mass');
    use.getState().startCluesFromMatch();
    let st = use.getState();
    expect(st.phase).toBe('CLUE_PERSONAL');
    const offers = st.game!.personal.offers;
    expect(offers.length).toBeGreaterThanOrEqual(2);
    const humanBefore = st.game!.players.find((p) => p.isHuman)!;
    use.getState().buyPersonalClue(offers[0]!.id);
    use.getState().buyPersonalClue(offers[1]!.id);
    st = use.getState();
    expect(st.game!.personal.boughtOfferIds).toEqual([offers[0]!.id, offers[1]!.id]);
    const humanAfter = st.game!.players.find((p) => p.isHuman)!;
    expect(humanBefore.coins - humanAfter.coins).toBe(offers[0]!.price + offers[1]!.price);
    if (offers[2]) use.getState().buyPersonalClue(offers[2]!.id);
    expect(use.getState().game!.personal.boughtOfferIds).toHaveLength(2);

    use.getState().skipPersonalClue();
    use.getState().skipShared();
    use.getState().endClueAuction();
    st = use.getState();
    expect(st.phase).toBe('CLUE_PERSONAL');
    expect(st.game!.round).toBe(2);
    const round2Offer = st.game!.personal.offers[0]!;
    use.getState().buyPersonalClue(round2Offer.id);
    expect(use.getState().game!.personal.boughtOfferIds).toHaveLength(1);
    use.getState().skipPersonalClue();
    expect(use.getState().phase).toBe('CLUE_SHARED');
    const earlyBefore = use.getState().game!.clueJournal?.[HUMAN_ID]?.filter((e) => e.source === 'early').length ?? 0;
    use.getState().tryEarlyBidHuman();
    st = use.getState();
    expect(st.phase).toBe('EARLY_BID');
    const earlyAfter = st.game!.clueJournal?.[HUMAN_ID]?.filter((e) => e.source === 'early').length ?? 0;
    expect(earlyAfter - earlyBefore).toBe(3);
    expect(st.game!.earlyBid.extraClue?.text.split('；').length).toBe(3);
  });

  it('赛维里安：拍得珍贵线索后额外随机揭示 2 件藏品完整信息', () => {
    use.getState().setAgentSkill('severian');
    use.getState().selectVenue('mass');
    use.getState().startCluesFromMatch();
    use.getState().skipPersonalClue();
    use.getState().skipShared();
    let st = use.getState();
    expect(st.phase).toBe('CLUE_AUCTION');
    const lot = st.game!.clueAuction!.lots.find((l) => l.leaderId !== HUMAN_ID);
    expect(lot).toBeTruthy();
    use.getState().humanClueBid(lot!.id);
    if (use.getState().phase === 'CLUE_AUCTION') use.getState().endClueAuction();
    st = use.getState();
    const note = st.game!.clueJournal?.[HUMAN_ID]?.find((e) => e.title === '赛维里安 · 额外揭示');
    expect(note).toBeTruthy();
    const fullCount = Object.values(st.game!.knowledge[HUMAN_ID] ?? {}).filter((k) => k.catalogId !== undefined).length;
    expect(fullCount).toBeGreaterThanOrEqual(2);
  });

  it('薇薇安：第 2 回合个人选购结束后从对手处随机窃取 1 条非公共线索', () => {
    use.getState().setAgentSkill('vivian');
    use.getState().selectVenue('mass');
    use.getState().startCluesFromMatch();
    use.getState().skipPersonalClue();
    use.getState().skipShared();
    use.getState().endClueAuction();
    const g = use.getState().game!;
    expect(use.getState().phase).toBe('CLUE_PERSONAL');
    expect(g.round).toBe(2);
    const ai = g.players.find((p) => !p.isHuman)!;
    const known = g.knowledge[HUMAN_ID] ?? {};
    const fact = g.box.facts.find((f) => !knowsFact(known, f, g.boxKnowledge?.[HUMAN_ID]) && f.kind !== 'identity')!;
    expect(fact).toBeTruthy();
    use.setState({
      game: {
        ...g,
        clueJournal: {
          ...(g.clueJournal ?? {}),
          [ai.id]: [{ factId: fact.id, kind: fact.kind, text: '对手私人线索', source: 'personal', round: 1 }],
        },
      },
    });
    use.getState().skipPersonalClue();
    const after = use.getState();
    expect(after.phase).toBe('CLUE_SHARED');
    const stolen = after.game!.clueJournal?.[HUMAN_ID]?.filter((e) => e.source === 'steal') ?? [];
    expect(stolen).toHaveLength(1);
    expect(stolen[0]!.factId).toBe(fact.id);
  });
});
