import { describe, expect, it } from 'vitest';
import {
  evaluateGameAchievements,
  evaluateSeasonAchievements,
  mergeAchievements,
  sanitizeAchievements,
} from './achievements';
import { ACHIEVEMENT_DEFS, HUMAN_ID, MIN_COINS_FLOOR, START_COINS, VENUES } from './constants';
import {
  ALL_SEASON_IDS,
  aiFloorCoins,
  applySettlementToSeason,
  buildGamePlayers,
  clueBudgetOf,
  coinsForPlayer,
  createCareerStats,
  createHonors,
  createSeason,
  createSeasonForTime,
  createSeasonPlayers,
  isSeasonExpired,
  pickAiLineup,
  rankCareerPlayers,
  recordCareerSeason,
  recordSeasonHonor,
  rankOf,
  rankSeasonPlayers,
  SEASON_DURATION_DAYS,
  SEASON_DURATION_MS,
  seasonAiLineup,
  seasonRemainingMs,
  seasonRestOrder,
  seasonTitle,
  seasonWindow,
  venueUnlockStatus,
} from './season';
import { computeSettlement } from './settlement';
import type { GameAchievementContext as GameCtx } from './achievements';
import type { PersonaId, SpendBreakdown } from './types';

function ctx(over: Partial<GameCtx> = {}): GameCtx {
  return {
    mode: 'season',
    venue: 'nouveau',
    humanId: HUMAN_ID,
    winnerId: null,
    humanNet: -200_000,
    humanDividend: 0,
    humanClueSpend: 0,
    humanCluesAcquired: 0,
    humanBidsUsed: 0,
    humanEarlyBid: false,
    earlyBidderId: null,
    earlyBidderPersona: null,
    streamed: false,
    ...over,
  };
}

const emptySpend: SpendBreakdown = { entry: 200_000, personalClue: 0, preciousClue: 0, earlyBid: 0 };

describe('achievements 成就判定', () => {
  it('成就定义不少于 8 个且 ID 唯一', () => {
    expect(ACHIEVEMENT_DEFS.length).toBeGreaterThanOrEqual(8);
    expect(new Set(ACHIEVEMENT_DEFS.map((a) => a.id)).size).toBe(ACHIEVEMENT_DEFS.length);
    const required = [
      'first_profit',
      'big_win',
      'bluff_buster',
      'zero_clue_win',
      'dividend_master',
      'tycoon_first_win',
      'comeback_champion',
      'daily_done',
    ];
    for (const id of required) expect(ACHIEVEMENT_DEFS.some((a) => a.id === id)).toBe(true);
  });

  it('单局成就：获利、百万、识破诈唬、零线索获胜、分红大师等按条件触发', () => {
    expect(evaluateGameAchievements(ctx())).toEqual([]);
    expect(evaluateGameAchievements(ctx({ humanNet: 1 }))).toEqual(['first_profit']);
    expect(evaluateGameAchievements(ctx({ humanNet: 1_000_001 }))).toEqual(['first_profit', 'big_win']);
    expect(evaluateGameAchievements(ctx({ humanNet: 1_000_000 }))).toEqual(['first_profit']); // 需「超过」100 万

    // 识破诈唬：南宫型提前竞拍且玩家获利
    expect(
      evaluateGameAchievements(
        ctx({ earlyBidderId: 'nangong', earlyBidderPersona: 'nangong', humanNet: 100_000 }),
      ),
    ).toContain('bluff_buster');
    expect(
      evaluateGameAchievements(
        ctx({ earlyBidderId: 'nangong', earlyBidderPersona: 'nangong', humanNet: -1 }),
      ),
    ).not.toContain('bluff_buster');
    // 其他角色提前竞拍不算识破诈唬
    expect(
      evaluateGameAchievements(
        ctx({ earlyBidderId: 'kafka', earlyBidderPersona: 'kafka', humanNet: 100_000 }),
      ),
    ).not.toContain('bluff_buster');

    // 零线索获胜：拍得盲盒且线索花费为 0、未靠提前竞拍白拿线索
    expect(
      evaluateGameAchievements(ctx({ winnerId: HUMAN_ID, humanClueSpend: 0, humanNet: 50_000 })),
    ).toContain('zero_clue_win');
    expect(
      evaluateGameAchievements(ctx({ winnerId: HUMAN_ID, humanClueSpend: 100_000 })),
    ).not.toContain('zero_clue_win');
    expect(
      evaluateGameAchievements(
        ctx({ winnerId: HUMAN_ID, humanClueSpend: 0, humanEarlyBid: true, humanNet: 50_000 }),
      ),
    ).not.toContain('zero_clue_win');
    expect(evaluateGameAchievements(ctx({ winnerId: 'kafka' }))).not.toContain('zero_clue_win');

    // 分红大师：单局分红 > 50 万
    expect(evaluateGameAchievements(ctx({ humanDividend: 500_000 }))).not.toContain('dividend_master');
    expect(evaluateGameAchievements(ctx({ humanDividend: 500_001 }))).toContain('dividend_master');

    expect(evaluateGameAchievements(ctx({ venue: 'tycoon', winnerId: HUMAN_ID }))).toContain('tycoon_first_win');
    expect(evaluateGameAchievements(ctx({ venue: 'tycoon', winnerId: 'kafka' }))).not.toContain('tycoon_first_win');
    expect(evaluateGameAchievements(ctx({ mode: 'daily' }))).toContain('daily_done');
    expect(evaluateGameAchievements(ctx({ streamed: true }))).toContain('stream_sniper');
    expect(evaluateGameAchievements(ctx({ humanCluesAcquired: 3 }))).not.toContain('clue_collector');
    expect(evaluateGameAchievements(ctx({ humanCluesAcquired: 4 }))).toContain('clue_collector');
    expect(evaluateGameAchievements(ctx({ winnerId: HUMAN_ID, humanBidsUsed: 4 }))).not.toContain('all_five_win');
    expect(evaluateGameAchievements(ctx({ winnerId: HUMAN_ID, humanBidsUsed: 5 }))).toContain('all_five_win');
  });

  it('赛季成就：夺冠与逆转夺冠；mergeAchievements 去重且忽略未定义 ID', () => {
    expect(evaluateSeasonAchievements({ humanId: HUMAN_ID, finalRank: 1, rankBeforeFinalGame: 3, gamesPlayed: 8 })).toEqual([
      'season_champion',
      'comeback_champion',
    ]);
    expect(evaluateSeasonAchievements({ humanId: HUMAN_ID, finalRank: 1, rankBeforeFinalGame: 1, gamesPlayed: 8 })).toEqual([
      'season_champion',
    ]);
    expect(evaluateSeasonAchievements({ humanId: HUMAN_ID, finalRank: 2, rankBeforeFinalGame: 4, gamesPlayed: 8 })).toEqual([]);
    // 只有 1 局时不算逆转
    expect(evaluateSeasonAchievements({ humanId: HUMAN_ID, finalRank: 1, rankBeforeFinalGame: 2, gamesPlayed: 1 })).toEqual([
      'season_champion',
    ]);

    const first = mergeAchievements({}, ['big_win', 'not_exists', 'big_win', 'daily_done'], 1000);
    expect(first.unlocked).toEqual(['big_win', 'daily_done']);
    expect(first.next).toEqual({ big_win: 1000, daily_done: 1000 });
    const second = mergeAchievements(first.next, ['big_win', 'first_profit'], 2000);
    expect(second.unlocked).toEqual(['first_profit']);
    expect(second.next.big_win).toBe(1000);
    expect(second.next.first_profit).toBe(2000);
    expect(sanitizeAchievements({ big_win: 5, hack: 1, daily_done: 'x' })).toEqual({ big_win: 5, daily_done: 0 });
    expect(sanitizeAchievements(null)).toEqual({});
  });
});

describe('season 赛季、解锁与场次', () => {
  it('场次解锁：新贵场需累计硬币 ≥ 50 万；富豪场需累计 ≥ 150 万且完成 2 局新贵场', () => {
    const vg = { mass: 0, nouveau: 0, tycoon: 0 };
    expect(venueUnlockStatus('mass', 0, vg).unlocked).toBe(true);
    // 大众场没有累计门槛：即使累计为负（亏损）也必须保持开放
    expect(venueUnlockStatus('mass', -5_000_000, vg).unlocked).toBe(true);
    expect(venueUnlockStatus('nouveau', 0, vg).unlocked).toBe(false);
    expect(venueUnlockStatus('nouveau', 499_999, vg).unlocked).toBe(false);
    expect(venueUnlockStatus('nouveau', 500_000, vg).unlocked).toBe(true);

    expect(venueUnlockStatus('tycoon', 1_500_000, { mass: 5, nouveau: 1, tycoon: 0 }).unlocked).toBe(false);
    expect(venueUnlockStatus('tycoon', 1_499_999, { mass: 5, nouveau: 2, tycoon: 0 }).unlocked).toBe(false);
    expect(venueUnlockStatus('tycoon', 1_500_000, { mass: 5, nouveau: 2, tycoon: 0 }).unlocked).toBe(true);
    expect(venueUnlockStatus('tycoon', 100, { mass: 0, nouveau: 2, tycoon: 0 }).reason).toContain('累计硬币');
    expect(venueUnlockStatus('tycoon', 1_500_000, { mass: 5, nouveau: 1, tycoon: 0 }).reason).toContain('新贵场');
    expect(VENUES.nouveau.unlockCumulative).toBe(500_000);
    expect(VENUES.tycoon.unlockCumulative).toBe(1_500_000);
    expect(VENUES.tycoon.unlockNouveauGames).toBe(2);

    // 三档场次的经济参数符合设定
    expect(VENUES.mass.entryFee).toBe(0);
    expect(VENUES.nouveau.entryFee).toBe(200_000);
    expect(VENUES.tycoon.entryFee).toBe(500_000);
    expect(VENUES.nouveau.refRange).toEqual({ lo: 2_400_000, hi: 5_200_000 });
    expect(VENUES.nouveau.earlyBidFees[2]).toBe(300_000);
    expect(VENUES.nouveau.earlyBidFees[3]).toBe(200_000);
    expect(VENUES.nouveau.earlyBidFees[4]).toBe(100_000);
    expect(VENUES.mass.earlyBidFees[2]).toBe(150_000);
    expect(VENUES.tycoon.earlyBidFees[2]).toBe(600_000);
  });

  it('AI 阵容由种子确定性选出 3 位不同角色；收藏家心仪品类由种子决定', () => {
    const a = pickAiLineup(12345);
    const b = pickAiLineup(12345);
    expect(a).toEqual(b);
    expect(a.length).toBe(3);
    expect(new Set(a).size).toBe(3);
    const seen = new Set<PersonaId>();
    for (let seed = 1; seed <= 40; seed++) {
      for (const p of pickAiLineup(seed)) seen.add(p);
    }
    expect(seen.size).toBe(4);
    // 不同种子会产生不同的阵容顺序/组合
    const lineups = new Set(Array.from({ length: 40 }, (_, i) => pickAiLineup(i + 1).join(',')));
    expect(lineups.size).toBeGreaterThan(1);
  });

  it('可用余额：玩家 = max(300 万 + 累计, 150 万)；AI = max(300 万 + 累计, 场次保底资金)；保底与解锁门槛对齐', () => {
    expect(coinsForPlayer({ isHuman: true }, 0, 'mass')).toBe(START_COINS);
    expect(coinsForPlayer({ isHuman: true }, 500_000, 'mass')).toBe(START_COINS + 500_000);
    expect(coinsForPlayer({ isHuman: true }, -2_500_000, 'mass')).toBe(MIN_COINS_FLOOR);
    // AI 场次保底 = 300 万 + 该场次解锁所需累计（与刚解锁该场次的玩家完全持平）
    expect(aiFloorCoins('mass')).toBe(3_000_000);
    expect(aiFloorCoins('nouveau')).toBe(3_500_000);
    expect(aiFloorCoins('tycoon')).toBe(4_500_000);
    expect(coinsForPlayer({ isHuman: false }, 0, 'nouveau')).toBe(3_500_000);
    expect(coinsForPlayer({ isHuman: false }, 2_000_000, 'nouveau')).toBe(START_COINS + 2_000_000);
    expect(coinsForPlayer({ isHuman: false }, 0, 'tycoon')).toBe(4_500_000);
    // 玩家刚解锁新贵场 / 富豪场时，与 AI 保底处在同一起跑线
    expect(coinsForPlayer({ isHuman: true }, VENUES.nouveau.unlockCumulative, 'nouveau')).toBe(aiFloorCoins('nouveau'));
    expect(coinsForPlayer({ isHuman: true }, VENUES.tycoon.unlockCumulative, 'tycoon')).toBe(aiFloorCoins('tycoon'));
    // 线索预算为软预算（仅约束 AI 的线索开支），按场次与性格缩放
    expect(clueBudgetOf('nouveau', 'kafka')).toBeGreaterThan(clueBudgetOf('nouveau', 'conservative'));
    expect(clueBudgetOf('nouveau', 'human')).toBe(clueBudgetOf('nouveau', 'collector'));
  });

  it('跨赛季硬币累积总榜：赛季结算累加、同一赛季幂等、按总累计排序', () => {
    const empty = createCareerStats();
    expect(empty.lastSeasonId).toBe(0);
    for (const id of ALL_SEASON_IDS) {
      expect(empty.players[id]).toEqual({ cumulative: 0, seasons: 0, titles: 0, wins: 0, gamesPlayed: 0 });
    }

    const s1 = createSeason(1, 111);
    s1.players[HUMAN_ID]!.cumulative = 800_000;
    s1.players[HUMAN_ID]!.wins = 2;
    s1.players[HUMAN_ID]!.gamesPlayed = 3;
    s1.players.kafka!.cumulative = 1_200_000;
    s1.players.kafka!.wins = 1;
    s1.players.kafka!.gamesPlayed = 3;
    s1.players.nangong!.cumulative = -300_000;
    s1.players.nangong!.gamesPlayed = 3;
    const c1 = recordCareerSeason(empty, s1);
    expect(c1.lastSeasonId).toBe(1);
    expect(c1.players[HUMAN_ID]).toEqual({ cumulative: 800_000, seasons: 1, titles: 0, wins: 2, gamesPlayed: 3 });
    expect(c1.players.kafka!).toEqual({ cumulative: 1_200_000, seasons: 1, titles: 1, wins: 1, gamesPlayed: 3 });
    expect(c1.players.nangong!.cumulative).toBe(-300_000);
    // 排名：总累计降序
    expect(rankCareerPlayers(c1)[0]).toBe('kafka');
    expect(rankCareerPlayers(c1).indexOf(HUMAN_ID)).toBe(1);

    // 同一赛季重复结算不重复累加
    expect(recordCareerSeason(c1, s1)).toBe(c1);

    // 第二季累加：冠军次数与累计叠加
    const s2 = createSeason(2, 222);
    s2.players[HUMAN_ID]!.cumulative = 600_000;
    s2.players[HUMAN_ID]!.wins = 1;
    s2.players[HUMAN_ID]!.gamesPlayed = 2;
    s2.players.kafka!.cumulative = -700_000;
    s2.players.kafka!.gamesPlayed = 2;
    const c2 = recordCareerSeason(c1, s2);
    expect(c2.lastSeasonId).toBe(2);
    // 玩家：80 万 + 60 万 = 140 万登顶；卡芙卡：120 万 - 70 万 = 50 万
    expect(c2.players[HUMAN_ID]).toEqual({ cumulative: 1_400_000, seasons: 2, titles: 1, wins: 3, gamesPlayed: 5 });
    expect(c2.players.kafka!.cumulative).toBe(500_000);
    expect(c2.players.kafka!.titles).toBe(1);
    expect(rankCareerPlayers(c2)[0]).toBe(HUMAN_ID);
    // 原对象未被修改
    expect(c1.players[HUMAN_ID]!.cumulative).toBe(800_000);
  });

  it('结算写回赛季：累计硬币、胜场、场次统计与排名；排名并列按胜场再按席位', () => {
    let season = createSeason(1, 777);
    expect(season.gamesPlayed).toBe(0);
    expect(ALL_SEASON_IDS.length).toBe(5);

    const lineup = pickAiLineup(777);
    const players = buildGamePlayers(season.players, lineup, 777, 'mass');
    expect(players.length).toBe(4);
    expect(players[0]!.isHuman).toBe(true);
    expect(players[0]!.coins).toBe(START_COINS);
    const collector = players.find((p) => p.persona === 'collector');
    if (collector) expect(collector.favoriteCategory).toBeDefined();

    const settlement = computeSettlement({
      boxValue: 2_000_000,
      pricePaid: 1_500_000,
      winnerId: HUMAN_ID,
      order: players.map((p) => p.id),
      players: players.map((p) => ({ id: p.id, spend: { ...emptySpend, entry: VENUES.mass.entryFee }, cumulativeBefore: 0 })),
    });
    season = applySettlementToSeason(season, settlement, {
      mode: 'season',
      venue: 'mass',
      gameNumber: 1,
      earlyBidderId: null,
      earlyBidderPersona: null,
    });
    expect(season.gamesPlayed).toBe(1);
    expect(season.venueGames.mass).toBe(1);
    expect(season.venueGames.nouveau).toBe(0);
    expect(season.results.length).toBe(1);
    expect(season.results[0]!.humanNet).toBe(settlement.rows[0]!.net);
    expect(season.players[HUMAN_ID]!.wins).toBe(1);
    expect(season.players[HUMAN_ID]!.cumulative).toBe(settlement.rows[0]!.net);
    expect(rankOf(season, HUMAN_ID)).toBe(1);
    // 未上场的 AI 角色数据保持不变
    const absent = (['nangong', 'kafka', 'conservative', 'collector'] as PersonaId[]).filter((id) => !lineup.includes(id));
    for (const id of absent) {
      expect(season.players[id]!.gamesPlayed).toBe(0);
      expect(season.players[id]!.cumulative).toBe(0);
    }

    // 并列排名：累计相同 → 胜场多者靠前 → 席位顺序
    const tied = createSeasonPlayers();
    tied[HUMAN_ID]!.cumulative = 100;
    tied.kafka!.cumulative = 100;
    tied.nangong!.cumulative = 100;
    tied.kafka!.wins = 2;
    tied.collector!.cumulative = 900;
    expect(rankSeasonPlayers(tied)).toEqual(['collector', 'kafka', HUMAN_ID, 'nangong', 'conservative']);
  });

  it('赛季 AI 均衡轮换：8 局中 4 位 AI 各出勤 6 局、各轮休 2 局，且由赛季种子确定性决定', () => {
    const rest = seasonRestOrder(20270102, 8);
    expect(rest.length).toBe(8);
    expect(rest).toEqual(seasonRestOrder(20270102, 8));
    for (const id of ['nangong', 'kafka', 'conservative', 'collector'] as PersonaId[]) {
      expect(rest.filter((x) => x === id).length).toBe(2);
    }
    const played: Record<string, number> = {};
    for (let g = 1; g <= 8; g++) {
      const lineup = seasonAiLineup(20270102, g, 8);
      expect(lineup.length).toBe(3);
      expect(new Set(lineup).size).toBe(3);
      expect(lineup).not.toContain(rest[g - 1]!);
      for (const id of lineup) played[id] = (played[id] ?? 0) + 1;
    }
    for (const id of ['nangong', 'kafka', 'conservative', 'collector']) expect(played[id]).toBe(6);
    // 不同赛季种子产生不同轮休安排
    expect(seasonRestOrder(111, 8)).not.toEqual(seasonRestOrder(999, 8));
  });

  it('时间制周赛季：本地时间周一 00:00 分界，同一周种子一致、跨周切换并生成新种子', () => {
    expect(SEASON_DURATION_DAYS).toBe(7);
    expect(SEASON_DURATION_MS).toBe(7 * 24 * 60 * 60 * 1000);
    const prevMon = new Date(2026, 11, 28, 0, 0, 0, 0).getTime();
    const nextMon = new Date(2027, 0, 4, 0, 0, 0, 0).getTime();
    const sat = seasonWindow(new Date(2027, 0, 2, 15, 30).getTime());
    expect(sat.startsAt).toBe(prevMon);
    expect(sat.endsAt).toBe(nextMon);
    expect(Math.round((sat.endsAt - sat.startsAt) / 86400000)).toBe(7);
    // 周日 23:59:59.999 仍属本周；周一 00:00:00.000 进入下一周
    expect(seasonWindow(nextMon - 1).seasonId).toBe(sat.seasonId);
    expect(seasonWindow(prevMon).seasonId).toBe(sat.seasonId);
    const next = seasonWindow(nextMon);
    expect(next.seasonId).toBe(sat.seasonId + 1);
    expect(next.startsAt).toBe(nextMon);
    // 同一周任意时刻种子一致，跨周不同
    expect(seasonWindow(new Date(2027, 0, 3, 23, 59).getTime()).seasonSeed).toBe(sat.seasonSeed);
    expect(next.seasonSeed).not.toBe(sat.seasonSeed);
    // 到期判定与剩余时间
    expect(isSeasonExpired(sat, nextMon - 1)).toBe(false);
    expect(isSeasonExpired(sat, nextMon)).toBe(true);
    expect(seasonRemainingMs(sat, nextMon - 60000)).toBe(60000);
    // createSeasonForTime 的编号/种子/起止时间与时间窗口一致且全部清零
    const season = createSeasonForTime(new Date(2027, 0, 2, 10, 0).getTime());
    expect(season.seasonId).toBe(sat.seasonId);
    expect(season.seasonSeed).toBe(sat.seasonSeed);
    expect(season.startsAt).toBe(sat.startsAt);
    expect(season.endsAt).toBe(sat.endsAt);
    expect(season.gamesPlayed).toBe(0);
    expect(Object.values(season.players).every((p) => p.cumulative === 0 && p.gamesPlayed === 0)).toBe(true);
    // 不传时间窗口时默认落在当前自然周
    expect(createSeason(1, 777).endsAt).toBe(seasonWindow(Date.now()).endsAt);
  });

  it('时间制默认 AI 轮换周期为 4 局：每位 AI 每 4 局各轮休 1 次并循环', () => {
    const rest = seasonRestOrder(20270102);
    expect(rest.length).toBe(4);
    expect(new Set(rest).size).toBe(4);
    for (let g = 1; g <= 4; g++) {
      const lineup = seasonAiLineup(20270102, g);
      expect(lineup.length).toBe(3);
      expect(lineup).not.toContain(rest[g - 1]!);
    }
    expect(seasonAiLineup(20270102, 5)).toEqual(seasonAiLineup(20270102, 1));
    expect(seasonAiLineup(20270102, 6)).toEqual(seasonAiLineup(20270102, 2));
  });

  it('赛季称号按名次与累计盈亏给出反馈', () => {
    expect(seasonTitle(1, 500_000).grade).toBe('S');
    expect(seasonTitle(2, 100_000).grade).toBe('A');
    expect(seasonTitle(3, -100_000).grade).toBe('A');
    expect(seasonTitle(4, 100_000).grade).toBe('B');
    expect(seasonTitle(5, -1_000_000).grade).toBe('C');
  });

  it('跨赛季荣誉：记录完赛场次与夺冠赛季，同一赛季不重复计冠军', () => {
    let honors = createHonors();
    expect(honors).toEqual({ seasonsPlayed: 0, championships: 0, championSeasons: [] });
    honors = recordSeasonHonor(honors, 1, 1);
    honors = recordSeasonHonor(honors, 2, 3);
    honors = recordSeasonHonor(honors, 3, 1);
    expect(honors).toEqual({ seasonsPlayed: 3, championships: 2, championSeasons: [1, 3] });
    honors = recordSeasonHonor(honors, 3, 1);
    expect(honors.championships).toBe(2);
    expect(createSeason(1, 777).subsidy).toBe(0);
  });
});
