import {
  AI_PARAMS,
  CATEGORY_IDS,
  HUMAN_ID,
  MIN_COINS_FLOOR,
  PERSONA_IDS,
  PERSON_NAME_BY_ID,
  START_COINS,
  VENUES,
  WAN,
} from './constants';
import { deriveRng, deriveSeed } from './rng';
import type {
  CareerPlayerStats,
  CareerStats,
  GameMode,
  GamePlayer,
  GameResultSummary,
  Money,
  PersonaId,
  PlayerId,
  SeasonHonors,
  SeasonPlayer,
  SeasonState,
  SettlementResult,
  VenueId,
} from './types';

/** 赛季中的全部玩家（玩家 + 四位 AI 候选人） */
export const ALL_SEASON_IDS: PlayerId[] = [HUMAN_ID, ...PERSONA_IDS];

export function createSeasonPlayers(): Record<PlayerId, SeasonPlayer> {
  const out: Record<PlayerId, SeasonPlayer> = {};
  for (const id of ALL_SEASON_IDS) {
    out[id] = {
      id,
      persona: id === HUMAN_ID ? 'human' : (id as PersonaId),
      isHuman: id === HUMAN_ID,
      cumulative: 0,
      wins: 0,
      gamesPlayed: 0,
    };
  }
  return out;
}

/* ------------------------------ 时间制周赛季 ------------------------------ */

/** 赛季时长：7 天（每周一 00:00 本地时间开启新赛季） */
export const SEASON_DURATION_DAYS = 7;
export const SEASON_DURATION_MS = SEASON_DURATION_DAYS * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** 赛季编号基准：2026-01-05（周一）为第 1 赛季 */
const SEASON_EPOCH_UTC_DAY = Math.floor(Date.UTC(2026, 0, 5) / DAY_MS);
/** 赛季种子根：赛季种子完全由赛季编号派生，同一周所有玩家一致 */
const SEASON_SEED_ROOT = 0x5ea50a;

function localDayNumber(now: number): number {
  const d = new Date(now);
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
}

function localMidnightOfDay(dayNumber: number): number {
  const utc = new Date(dayNumber * DAY_MS);
  return new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate(), 0, 0, 0, 0).getTime();
}

export interface SeasonWindow {
  seasonId: number;
  seasonSeed: number;
  startsAt: number;
  endsAt: number;
}

/** 给定时间点所属的周赛季（本地时间周一 00:00 ~ 下周一 00:00；由日期差计算，避免夏令时误差） */
export function seasonWindow(now: number): SeasonWindow {
  const day = localDayNumber(now);
  const weekIndex = Math.floor((day - SEASON_EPOCH_UTC_DAY) / 7);
  const mondayDay = SEASON_EPOCH_UTC_DAY + weekIndex * 7;
  const seasonId = Math.max(1, weekIndex + 1);
  return {
    seasonId,
    seasonSeed: deriveSeed(SEASON_SEED_ROOT, 'season', seasonId),
    startsAt: localMidnightOfDay(mondayDay),
    endsAt: localMidnightOfDay(mondayDay + 7),
  };
}

/** 按时间点创建当前周赛季（种子、编号与起止时间均由时间窗口决定） */
export function createSeasonForTime(now: number): SeasonState {
  const win = seasonWindow(now);
  return createSeason(win.seasonId, win.seasonSeed, win);
}

/** 赛季是否已到结束时间（时间制下赛季按到期结束，与对局数无关） */
export function isSeasonExpired(season: Pick<SeasonState, 'endsAt'>, now: number): boolean {
  return now >= season.endsAt;
}

/** 赛季剩余毫秒（已结束则为负数） */
export function seasonRemainingMs(season: Pick<SeasonState, 'endsAt'>, now: number): number {
  return season.endsAt - now;
}

export function createSeason(
  seasonId: number,
  seasonSeed: number,
  window?: Pick<SeasonWindow, 'startsAt' | 'endsAt'>,
): SeasonState {
  const win = window ?? seasonWindow(Date.now());
  return {
    seasonId,
    seasonSeed,
    gamesPlayed: 0,
    startsAt: win.startsAt,
    endsAt: win.endsAt,
    venueGames: { mass: 0, nouveau: 0, tycoon: 0 },
    players: createSeasonPlayers(),
    results: [],
    subsidy: 0,
    rankBeforeFinalGame: null,
    cumulativeBeforeFinalGame: null,
  };
}

export function createHonors(): SeasonHonors {
  return { seasonsPlayed: 0, championships: 0, championSeasons: [] };
}

/** 赛季结束后记录跨赛季荣誉（同一赛季的夺冠记录去重） */
export function recordSeasonHonor(honors: SeasonHonors, seasonId: number, finalRank: number): SeasonHonors {
  const championSeasons =
    finalRank === 1 && !honors.championSeasons.includes(seasonId)
      ? [...honors.championSeasons, seasonId].sort((a, b) => a - b)
      : honors.championSeasons;
  return {
    seasonsPlayed: honors.seasonsPlayed + 1,
    championships: championSeasons.length,
    championSeasons,
  };
}

export interface UnlockStatus {
  unlocked: boolean;
  missingCumulative: Money;
  missingNouveauGames: number;
  reason: string;
}

/** 场次解锁：大众场默认；新贵场需累计硬币 ≥ 50 万；富豪场需累计硬币 ≥ 150 万且完成 2 局新贵场（累计与局数按当前赛季统计） */
export function venueUnlockStatus(
  venueId: VenueId,
  cumulative: Money,
  venueGames: Record<VenueId, number>,
): UnlockStatus {
  const v = VENUES[venueId];
  // unlockCumulative === 0 表示该场次没有累计硬币门槛（而不是「累计必须 ≥ 0」，否则亏损时会误锁大众场）
  const missingCumulative = v.unlockCumulative > 0 ? Math.max(0, v.unlockCumulative - cumulative) : 0;
  const missingNouveauGames = v.unlockNouveauGames > 0 ? Math.max(0, v.unlockNouveauGames - (venueGames.nouveau ?? 0)) : 0;
  if (missingCumulative === 0 && missingNouveauGames === 0) {
    return { unlocked: true, missingCumulative: 0, missingNouveauGames: 0, reason: '' };
  }
  const parts: string[] = [];
  if (missingCumulative > 0) {
    parts.push(
      `累计硬币达到 ¥${Math.round(v.unlockCumulative / WAN)} 万（还差 ¥${Math.round(missingCumulative / WAN)} 万）`,
    );
  }
  if (missingNouveauGames > 0) {
    parts.push(`完成 ${v.unlockNouveauGames} 局新贵场（当前 ${venueGames.nouveau ?? 0} 局）`);
  }
  return { unlocked: false, missingCumulative, missingNouveauGames, reason: `解锁条件：${parts.join('，且 ')}` };
}

/** 本局三名 AI 对手：由对局种子从 4 位角色中确定性地选 3 位（与真值、玩家行为无关；联机与单局挑战使用） */
export function pickAiLineup(seed: number): PersonaId[] {
  return deriveRng(seed, 'lineup').shuffle(PERSONA_IDS).slice(0, 3);
}

/**
 * 赛季 AI 轮休序列：每局轮休 1 位，一个周期（默认 4 局）内 4 位 AI 各恰好轮休 1 局。
 * 由 seasonSeed 确定性生成并打散顺序，时间制赛季按周期循环，避免某位 AI 长期缺席、累计排名失真。
 */
export function seasonRestOrder(seasonSeed: number, totalGames: number = PERSONA_IDS.length): PersonaId[] {
  const count = Math.max(1, Math.floor(totalGames));
  const base = Math.floor(count / PERSONA_IDS.length);
  const extra = count % PERSONA_IDS.length;
  const order = deriveRng(seasonSeed, 'season-rest').shuffle(PERSONA_IDS);
  const rest: PersonaId[] = [];
  for (let i = 0; i < order.length; i++) {
    const times = base + (i < extra ? 1 : 0);
    for (let j = 0; j < times; j++) rest.push(order[i]!);
  }
  return deriveRng(seasonSeed, 'season-rest-order').shuffle(rest);
}

/** 赛季第 gameNumber 局的三名 AI 对手（4 位 AI 均衡轮换，按周期循环） */
export function seasonAiLineup(seasonSeed: number, gameNumber: number, totalGames: number = PERSONA_IDS.length): PersonaId[] {
  const order = seasonRestOrder(seasonSeed, totalGames);
  const rest = order[(Math.max(1, Math.floor(gameNumber)) - 1) % order.length]!;
  return PERSONA_IDS.filter((id) => id !== rest);
}

export interface SeasonTitle {
  grade: 'S' | 'A' | 'B' | 'C';
  name: string;
  subtitle: string;
}

/** 赛季称号：按最终名次与累计盈亏给出阶段反馈（gamesPlayed 为可选的本季对局数，仅用于文案） */
export function seasonTitle(rank: number, cumulative: Money, gamesPlayed = 0): SeasonTitle {
  if (rank === 1) {
    return {
      grade: 'S',
      name: '赛季冠军',
      subtitle: gamesPlayed > 0 ? `${gamesPlayed} 局登顶，全场累计最高` : '本季登顶，全场累计最高',
    };
  }
  if (rank === 2) return { grade: 'A', name: '亚军 · 精准猎手', subtitle: '紧咬榜首，只差一步封王' };
  if (rank === 3) return { grade: 'A', name: '季军 · 眼力见长', subtitle: '信息判断与出价纪律均已成型' };
  if (cumulative > 0) return { grade: 'B', name: '鉴宝行家', subtitle: '赛季实现正收益，下季继续冲榜' };
  return { grade: 'C', name: '蓄势待发', subtitle: '复盘线索与出价节奏，下季再战' };
}

/**
 * 某 AI 在场次中的线索预算（软预算，不影响竞价余额）：场次参考区间下限的 4.5% × 性格系数。
 * 预算较克制：保证卡芙卡等角色会买信息，但不会把所有资金压在线索上。
 */
export function clueBudgetOf(venueId: VenueId, persona: PersonaId | 'human'): Money {
  const mult: Record<PersonaId | 'human', number> = { human: 1.0, nangong: 1.25, kafka: 1.6, conservative: 0.7, collector: 1.0 };
  return Math.round((VENUES[venueId].refRange.lo * 0.045 * mult[persona]) / WAN) * WAN;
}

/**
 * AI 在场次中的保底资金 = 初始 300 万 + 该场次解锁所需的累计硬币。
 * 恰好等于「刚达到解锁门槛的玩家」入场时的可用余额，保证各场次在同一起跑线上按估值与心理博弈定价；
 * 该保底只在 AI 自身硬币低于保底时生效，不影响其累计硬币结算。
 */
export function aiFloorCoins(venueId: VenueId): Money {
  const v = VENUES[venueId];
  return START_COINS + v.unlockCumulative;
}

/**
 * 本局开始时的可用余额（竞价预算）：
 * 玩家 = max(初始 300 万 + 累计硬币, 150 万破产保护下限)
 * AI   = max(初始 300 万 + 累计硬币, 场次保底资金)
 * 入场费在入场时从余额扣除，线索费与提前竞拍费在发生/成交时扣除，成交价在获拍后支付；
 * 结算时入账盲盒价值与成交价差额或分红，净收益公式与钱包余额严格守恒。
 */
export function coinsForPlayer(player: Pick<SeasonPlayer, 'isHuman'>, cumulative: Money, venueId: VenueId, persona?: PersonaId): Money {
  const base = START_COINS + cumulative;
  const floor = player.isHuman ? MIN_COINS_FLOOR : aiFloorCoins(venueId);
  void persona;
  return Math.max(floor, base);
}

/** 构建一局对局的 4 名玩家运行时（座位顺序：玩家 + 3 名 AI） */
export function buildGamePlayers(
  seasonPlayers: Record<PlayerId, SeasonPlayer>,
  lineup: PersonaId[],
  seed: number,
  venueId: VenueId,
): GamePlayer[] {
  const ids: PlayerId[] = [HUMAN_ID, ...lineup];
  return ids.map((id) => {
    const sp = seasonPlayers[id];
    if (!sp) throw new Error(`未知玩家：${id}`);
    const isHuman = id === HUMAN_ID;
    const persona: GamePlayer['persona'] = isHuman ? 'human' : (id as PersonaId);
    const gp: GamePlayer = {
      id,
      name: PERSON_NAME_BY_ID[id] ?? id,
      persona,
      isHuman,
      coins: coinsForPlayer(sp, sp.cumulative, venueId, isHuman ? undefined : (persona as PersonaId)),
      cumulativeBefore: sp.cumulative,
      cumulative: sp.cumulative,
      winsBefore: sp.wins,
      spend: { entry: 0, personalClue: 0, preciousClue: 0, earlyBid: 0 },
      hostility: isHuman ? 0 : AI_PARAMS[persona as PersonaId].startHostility,
      cluesAcquired: 0,
    };
    if (persona === 'collector') {
      gp.favoriteCategory = deriveRng(seed, 'favorite', id).pick(CATEGORY_IDS);
    }
    return gp;
  });
}

/** 赛季累计排名：累计硬币降序 → 胜场降序 → 固定席位顺序 */
export function rankSeasonPlayers(players: Record<PlayerId, SeasonPlayer>): PlayerId[] {
  return ALL_SEASON_IDS.filter((id) => players[id] !== undefined).sort((a, b) => {
    const pa = players[a]!;
    const pb = players[b]!;
    if (pb.cumulative !== pa.cumulative) return pb.cumulative - pa.cumulative;
    if (pb.wins !== pa.wins) return pb.wins - pa.wins;
    return ALL_SEASON_IDS.indexOf(a) - ALL_SEASON_IDS.indexOf(b);
  });
}

export function rankOf(season: SeasonState, playerId: PlayerId): number {
  return rankSeasonPlayers(season.players).indexOf(playerId) + 1;
}

/* ------------------------------ 跨赛季硬币累积总榜 ------------------------------ */

function emptyCareerPlayer(): CareerPlayerStats {
  return { cumulative: 0, seasons: 0, titles: 0, wins: 0, gamesPlayed: 0 };
}

/** 空的历史累计总榜（5 位玩家均为 0，尚未记录任何赛季） */
export function createCareerStats(): CareerStats {
  const players: Record<PlayerId, CareerPlayerStats> = {};
  for (const id of ALL_SEASON_IDS) players[id] = emptyCareerPlayer();
  return { players, lastSeasonId: 0 };
}

/**
 * 把一届已结算赛季的最终成绩累加进历史累计总榜：
 * 每个人的本赛季累计硬币、胜场、参赛局数累加，赛季累计第一记一次冠军。
 * 同一赛季重复调用幂等（以 lastSeasonId 判定，而不是大小比较，兼容旧版赛季编号高于当前周编号的存档）。
 */
export function recordCareerSeason(career: CareerStats, season: SeasonState): CareerStats {
  if (career.lastSeasonId === season.seasonId) return career;
  const championId = rankSeasonPlayers(season.players)[0];
  const players: Record<PlayerId, CareerPlayerStats> = { ...career.players };
  for (const id of ALL_SEASON_IDS) {
    const sp = season.players[id];
    const prev = career.players[id] ?? emptyCareerPlayer();
    if (!sp) {
      players[id] = prev;
      continue;
    }
    players[id] = {
      cumulative: prev.cumulative + sp.cumulative,
      seasons: prev.seasons + 1,
      titles: prev.titles + (id === championId ? 1 : 0),
      wins: prev.wins + sp.wins,
      gamesPlayed: prev.gamesPlayed + sp.gamesPlayed,
    };
  }
  return { players, lastSeasonId: season.seasonId };
}

/** 历史累计总榜排序：累计硬币降序 → 冠军次数 → 胜场 → 固定席位顺序 */
export function rankCareerPlayers(career: CareerStats): PlayerId[] {
  return ALL_SEASON_IDS.filter((id) => career.players[id] !== undefined).sort((a, b) => {
    const pa = career.players[a]!;
    const pb = career.players[b]!;
    if (pb.cumulative !== pa.cumulative) return pb.cumulative - pa.cumulative;
    if (pb.titles !== pa.titles) return pb.titles - pa.titles;
    if (pb.wins !== pa.wins) return pb.wins - pa.wins;
    return ALL_SEASON_IDS.indexOf(a) - ALL_SEASON_IDS.indexOf(b);
  });
}

export interface GameSummaryMeta {
  mode: GameMode;
  venue: VenueId;
  gameNumber: number;
  earlyBidderId: PlayerId | null;
  earlyBidderPersona: PersonaId | null;
}

/** 把一局结算写回赛季（累计硬币、胜场、场次统计、结果摘要） */
export function applySettlementToSeason(
  season: SeasonState,
  settlement: SettlementResult,
  meta: GameSummaryMeta,
): SeasonState {
  const players: Record<PlayerId, SeasonPlayer> = { ...season.players };
  const nets: Record<PlayerId, Money> = {};
  for (const row of settlement.rows) {
    const prev = players[row.playerId];
    if (!prev) continue;
    players[row.playerId] = {
      ...prev,
      cumulative: prev.cumulative + row.net,
      wins: prev.wins + (settlement.winnerId === row.playerId ? 1 : 0),
      gamesPlayed: prev.gamesPlayed + 1,
    };
    nets[row.playerId] = row.net;
  }
  const venueGames: Record<VenueId, number> = {
    ...season.venueGames,
    [meta.venue]: (season.venueGames[meta.venue] ?? 0) + 1,
  };
  const humanRow = settlement.rows.find((r) => r.playerId === HUMAN_ID);
  const summary: GameResultSummary = {
    gameNumber: meta.gameNumber,
    venue: meta.venue,
    mode: meta.mode,
    winnerId: settlement.winnerId,
    boxValue: settlement.boxValue,
    pricePaid: settlement.pricePaid,
    humanNet: humanRow?.net ?? 0,
    earlyBidderId: meta.earlyBidderId,
    earlyBidderPersona: meta.earlyBidderPersona,
    nets,
    rankAfter: settlement.rankAfter,
  };
  return {
    ...season,
    players,
    venueGames,
    gamesPlayed: season.gamesPlayed + 1,
    results: [...season.results, summary],
  };
}
