import { sanitizeAchievements } from '../engine/achievements';
import { defaultCheckin, normalizeCheckin } from '../engine/checkin';
import { buildFacts } from '../engine/blindbox';
import { normalizeAgentSkill } from '../engine/agents';
import { defaultDex, normalizeDex } from '../engine/dex';
import { defaultTasks, normalizeTaskState } from '../engine/tasks';
import { CATEGORY_IDS, HUMAN_ID, PERSONA_IDS, QUALITY_IDS, VENUE_IDS } from '../engine/constants';
import { dateKey } from '../engine/rng';
import {
  ALL_SEASON_IDS,
  SEASON_DURATION_MS,
  createCareerStats,
  createHonors,
  createSeason,
  createSeasonForTime,
  seasonWindow,
} from '../engine/season';
import type {
  BestRecord,
  CareerStats,
  ClueKind,
  DailyState,
  GameResultSummary,
  BoxKnowledge,
  GroupStatKnowledge,
  OwnedClueEntry,
  OwnedClueSource,
  Knowledge,
  LogEntry,
  Phase,
  SeasonHonors,
  SeasonPlayer,
  SeasonState,
  Settings,
  VenueId,
} from '../engine/types';
import { DEFAULT_SETTINGS, type PersistedGame, type SaveData } from './types';

export const SAVE_KEY = 'auction-tycoon-save-v1';
export const SAVE_VERSION = 3;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type LoadStatus = 'ok' | 'recovered' | 'empty' | 'corrupt';

const VALID_PHASES: Phase[] = [
  'MENU',
  'MATCH',
  'CLUE_PERSONAL',
  'CLUE_SHARED',
  'CLUE_AUCTION',
  'EARLY_BID',
  'FINAL_AUCTION',
  'REVEAL',
  'SETTLEMENT',
  'SEASON_END',
];

/* ------------------------------ 基础校验工具 ------------------------------ */

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function numOr(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}
function intOr(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : fallback;
}
function boolOr(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}
function strOr(v: unknown, fallback: string): string {
  return typeof v === 'string' ? v : fallback;
}
function clampInt(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

export function defaultDaily(): DailyState {
  return { lastDate: null, lastNet: null, bestNet: null, plays: 0 };
}

export function createDefaultSave(now: number): SaveData {
  return {
    version: SAVE_VERSION,
    savedAt: now,
    phase: 'MENU',
    season: createSeasonForTime(now),
    game: null,
    daily: defaultDaily(),
    achievements: {},
    best: null,
    settings: { ...DEFAULT_SETTINGS },
    checkin: defaultCheckin(),
    dex: defaultDex(),
    tasks: defaultTasks(dateKey(new Date(now))),
    agentSkill: 'none',
    honors: createHonors(),
    career: createCareerStats(),
  };
}

/* ------------------------------ 字段归一化 ------------------------------ */

function normalizeSettings(raw: unknown): Settings {
  if (!isObj(raw)) return { ...DEFAULT_SETTINGS };
  return { muted: boolOr(raw.muted, false), reduceMotion: boolOr(raw.reduceMotion, false), godMode: boolOr(raw.godMode, false) };
}

function normalizeHonors(raw: unknown): SeasonHonors {
  if (!isObj(raw)) return createHonors();
  const championSeasons = Array.isArray(raw.championSeasons)
    ? Array.from(new Set(raw.championSeasons.filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 1).map(Math.floor))).sort(
        (a, b) => a - b,
      )
    : [];
  return {
    seasonsPlayed: Math.max(0, intOr(raw.seasonsPlayed, championSeasons.length)),
    championships: Math.max(championSeasons.length, intOr(raw.championships, 0)),
    championSeasons,
  };
}

function normalizeCareer(raw: unknown): CareerStats {
  const out = createCareerStats();
  if (!isObj(raw)) return out;
  const playersRaw = isObj(raw.players) ? raw.players : {};
  for (const id of ALL_SEASON_IDS) {
    const entry = playersRaw[id];
    if (!isObj(entry)) continue;
    out.players[id] = {
      cumulative: numOr(entry.cumulative, 0),
      seasons: Math.max(0, intOr(entry.seasons, 0)),
      titles: Math.max(0, intOr(entry.titles, 0)),
      wins: Math.max(0, intOr(entry.wins, 0)),
      gamesPlayed: Math.max(0, intOr(entry.gamesPlayed, 0)),
    };
  }
  out.lastSeasonId = Math.max(0, intOr(raw.lastSeasonId, 0));
  return out;
}

function normalizeBest(raw: unknown): BestRecord | null {
  if (!isObj(raw)) return null;
  const cumulative = raw.cumulative;
  if (typeof cumulative !== 'number' || !Number.isFinite(cumulative)) return null;
  return {
    cumulative,
    seasonId: Math.max(1, intOr(raw.seasonId, 1)),
    achievedAt: numOr(raw.achievedAt, 0),
  };
}

function normalizeDaily(raw: unknown): DailyState {
  if (!isObj(raw)) return defaultDaily();
  return {
    lastDate: typeof raw.lastDate === 'string' ? raw.lastDate : null,
    lastNet: typeof raw.lastNet === 'number' && Number.isFinite(raw.lastNet) ? raw.lastNet : null,
    bestNet: typeof raw.bestNet === 'number' && Number.isFinite(raw.bestNet) ? raw.bestNet : null,
    plays: Math.max(0, intOr(raw.plays, 0)),
  };
}

function normalizeResult(raw: unknown): GameResultSummary | null {
  if (!isObj(raw)) return null;
  const venue = raw.venue;
  if (typeof venue !== 'string' || !VENUE_IDS.includes(venue as VenueId)) return null;
  const mode = raw.mode === 'daily' ? 'daily' : 'season';
  const nets: Record<string, number> = {};
  if (isObj(raw.nets)) {
    for (const [k, v] of Object.entries(raw.nets)) {
      if (typeof v === 'number' && Number.isFinite(v)) nets[k] = v;
    }
  }
  let earlyBidderPersona: GameResultSummary['earlyBidderPersona'] = null;
  if (typeof raw.earlyBidderPersona === 'string' && (PERSONA_IDS as string[]).includes(raw.earlyBidderPersona)) {
    earlyBidderPersona = raw.earlyBidderPersona as GameResultSummary['earlyBidderPersona'];
  }
  const rankAfter = Array.isArray(raw.rankAfter) ? raw.rankAfter.filter((x): x is string => typeof x === 'string') : [];
  return {
    gameNumber: Math.max(1, intOr(raw.gameNumber, 1)),
    venue: venue as VenueId,
    mode,
    winnerId: typeof raw.winnerId === 'string' ? raw.winnerId : null,
    boxValue: numOr(raw.boxValue, 0),
    pricePaid: numOr(raw.pricePaid, 0),
    humanNet: numOr(raw.humanNet, 0),
    earlyBidderId: typeof raw.earlyBidderId === 'string' ? raw.earlyBidderId : null,
    earlyBidderPersona,
    nets,
    rankAfter,
  };
}

/**
 * 赛季存档归一化：
 * - 新格式（含 startsAt / endsAt 时间窗口）：原样保留窗口与进度（局数不再有上限）；
 * - 旧版 8 局制（无时间窗口）：保留已有对局进度，迁移到当前自然周赛季（窗口按当前时间对齐、沿用旧赛季种子）。
 * legacy=true 表示来自旧版 8 局制存档，调用方可据此做阶段兼容。
 */
function normalizeSeason(raw: unknown, now: number): { season: SeasonState; ok: boolean; legacy: boolean } {
  const win = seasonWindow(now);
  if (!isObj(raw)) return { season: createSeasonForTime(now), ok: false, legacy: false };
  const hasWindow =
    typeof raw.startsAt === 'number' &&
    Number.isFinite(raw.startsAt) &&
    typeof raw.endsAt === 'number' &&
    Number.isFinite(raw.endsAt) &&
    raw.endsAt > raw.startsAt;
  const legacy = !hasWindow;
  const base = hasWindow
    ? createSeason(Math.max(1, intOr(raw.seasonId, win.seasonId)), numOr(raw.seasonSeed, win.seasonSeed), {
        startsAt: raw.startsAt as number,
        endsAt: raw.endsAt as number,
      })
    : createSeason(win.seasonId, numOr(raw.seasonSeed, win.seasonSeed), win);
  const players: Record<string, SeasonPlayer> = { ...base.players };
  let ok = true;
  const rawPlayers = isObj(raw.players) ? raw.players : null;
  if (!rawPlayers) ok = false;
  for (const id of [HUMAN_ID, ...PERSONA_IDS]) {
    const rp = rawPlayers ? rawPlayers[id] : undefined;
    const fallback = base.players[id]!;
    if (isObj(rp)) {
      players[id] = {
        ...fallback,
        cumulative: numOr(rp.cumulative, 0),
        wins: Math.max(0, intOr(rp.wins, 0)),
        gamesPlayed: Math.max(0, intOr(rp.gamesPlayed, 0)),
      };
    } else {
      ok = false;
      players[id] = fallback;
    }
  }
  const venueGames: Record<VenueId, number> = { mass: 0, nouveau: 0, tycoon: 0 };
  if (isObj(raw.venueGames)) {
    for (const v of VENUE_IDS) venueGames[v] = Math.max(0, intOr(raw.venueGames[v], 0));
  }
  const results: GameResultSummary[] = [];
  if (Array.isArray(raw.results)) {
    for (const r of raw.results) {
      const nr = normalizeResult(r);
      if (nr) results.push(nr);
    }
  }
  const gamesPlayed = Math.max(0, intOr(raw.gamesPlayed, results.length));
  let cumulativeBeforeFinalGame: Record<string, number> | null = null;
  if (isObj(raw.cumulativeBeforeFinalGame)) {
    cumulativeBeforeFinalGame = {};
    for (const [k, v] of Object.entries(raw.cumulativeBeforeFinalGame)) {
      if (typeof v === 'number' && Number.isFinite(v)) cumulativeBeforeFinalGame[k] = v;
    }
  }
  const rankBeforeFinalGame =
    typeof raw.rankBeforeFinalGame === 'number' && raw.rankBeforeFinalGame >= 1
      ? Math.floor(raw.rankBeforeFinalGame)
      : null;

  return {
    season: {
      seasonId: base.seasonId,
      seasonSeed: base.seasonSeed,
      gamesPlayed,
      startsAt: base.startsAt,
      endsAt: base.endsAt,
      venueGames,
      players: players as SeasonState['players'],
      results,
      subsidy: Math.max(0, numOr(raw.subsidy, 0)),
      rankBeforeFinalGame,
      cumulativeBeforeFinalGame,
    },
    ok,
    legacy,
  };
}

/* ------------------------------ 对局归一化 ------------------------------ */

function isBoxLike(raw: unknown): raw is Record<string, unknown> {
  if (!isObj(raw)) return false;
  if (!Array.isArray(raw.items) || raw.items.length === 0) return false;
  if (typeof raw.totalValue !== 'number' || !Number.isFinite(raw.totalValue)) return false;
  if (!isObj(raw.refRange) || typeof raw.refRange.lo !== 'number' || typeof raw.refRange.hi !== 'number') return false;
  for (const it of raw.items) {
    if (!isObj(it)) return false;
    if (typeof it.id !== 'number' || typeof it.value !== 'number') return false;
    if (typeof it.category !== 'string' || !CATEGORY_IDS.includes(it.category as never)) return false;
    if (typeof it.quality !== 'string' || !QUALITY_IDS.includes(it.quality as never)) return false;
    if (typeof it.catalogId !== 'number' || typeof it.name !== 'string') return false;
    if (!Array.isArray(it.cells) || it.cells.length === 0) return false;
    if (typeof it.size !== 'number' || !Number.isInteger(it.size) || it.size < 1) return false;
  }
  return true;
}

function normalizeGame(raw: unknown, venueFromSeason: VenueId | null, now = Date.now(), savedAt = now): PersistedGame | null {
  if (!isObj(raw)) return null;
  const venue = raw.venue;
  if (typeof venue !== 'string' || !VENUE_IDS.includes(venue as VenueId)) return null;
  if (!isBoxLike(raw.box)) return null;
  if (!Array.isArray(raw.players) || raw.players.length !== 4) return null;
  for (const p of raw.players) {
    if (!isObj(p) || typeof p.id !== 'string' || typeof p.coins !== 'number' || !isObj(p.spend)) return null;
  }
  if (!isObj(raw.knowledge)) return null;
  if (!isObj(raw.earlyBid)) return null;
  if (!isObj(raw.personal) || !Array.isArray(raw.personal.offers)) return null;

  const boxRaw = raw.box as Record<string, unknown>;
  const items = (boxRaw.items as Record<string, unknown>[]).map((it) => ({
    id: it.id as number,
    catalogId: it.catalogId as number,
    name: it.name as string,
    category: it.category as PersistedGame['box']['items'][number]['category'],
    quality: it.quality as PersistedGame['box']['items'][number]['quality'],
    cells: (it.cells as number[]).filter((c) => typeof c === 'number'),
    w: intOr(it.w, 1),
    h: intOr(it.h, 1),
    size: it.size as number,
    value: it.value as number,
  }));
  const factsRaw = Array.isArray(boxRaw.facts) ? boxRaw.facts : null;
  const facts = factsRaw && factsRaw.length > 0 ? (factsRaw as PersistedGame['box']['facts']) : buildFacts(items);
  const refRaw = boxRaw.refRange as Record<string, unknown>;
  const box: PersistedGame['box'] = {
    venue: venue as VenueId,
    seed: numOr(boxRaw.seed, 0),
    items,
    totalValue: boxRaw.totalValue as number,
    refRange: { lo: refRaw.lo as number, hi: refRaw.hi as number },
    facts,
  };

  const players = (raw.players as Record<string, unknown>[]).map((p) => {
    const spendRaw = p.spend as Record<string, unknown>;
    const spend = {
      entry: numOr(spendRaw.entry, 0),
      personalClue: numOr(spendRaw.personalClue, 0),
      preciousClue: numOr(spendRaw.preciousClue, 0),
      earlyBid: numOr(spendRaw.earlyBid, 0),
    };
    const rawCredits = p.freeClueCredits;
    const freeClueCredits =
      typeof rawCredits === 'number' && Number.isFinite(rawCredits)
        ? Math.max(0, Math.min(3, Math.floor(rawCredits)))
        : undefined;
    return {
      ...(p as unknown as PersistedGame['players'][number]),
      coins: p.coins as number,
      spend,
      hostility: numOr(p.hostility, 0),
      cluesAcquired: intOr(p.cluesAcquired, 0),
      ...(freeClueCredits !== undefined ? { freeClueCredits } : {}),
    };
  });

  const eb = raw.earlyBid as Record<string, unknown>;
  const earlyBid: PersistedGame['earlyBid'] = {
    used: boolOr(eb.used, false),
    by: typeof eb.by === 'string' ? eb.by : null,
    round: intOr(eb.round, 0),
    fee: numOr(eb.fee, 0),
    extraClue: isObj(eb.extraClue)
      ? {
          factId: strOr(eb.extraClue.factId, ''),
          kind: (typeof eb.extraClue.kind === 'string' ? eb.extraClue.kind : 'category') as ClueKind,
          text: strOr(eb.extraClue.text, ''),
        }
      : null,
  };

  const personalRaw = raw.personal as Record<string, unknown>;
  const rawBoughtIds = Array.isArray(personalRaw.boughtOfferIds)
    ? (personalRaw.boughtOfferIds as unknown[]).filter((x): x is string => typeof x === 'string')
    : [];
  const legacyBoughtId = typeof personalRaw.boughtOfferId === 'string' ? personalRaw.boughtOfferId : null;
  const boughtOfferIds = rawBoughtIds.length > 0 ? rawBoughtIds : legacyBoughtId ? [legacyBoughtId] : [];
  const personal = {
    offers: personalRaw.offers as PersistedGame['personal']['offers'],
    boughtOfferId: legacyBoughtId ?? boughtOfferIds[boughtOfferIds.length - 1] ?? null,
    ...(boughtOfferIds.length > 0 ? { boughtOfferIds } : {}),
  };

  const sharedRaw = raw.shared;
  const shared =
    isObj(sharedRaw) && typeof sharedRaw.factId === 'string'
      ? {
          factId: sharedRaw.factId,
          kind: sharedRaw.kind as NonNullable<PersistedGame['shared']>['kind'],
          text: strOr(sharedRaw.text, ''),
          ...(typeof sharedRaw.title === 'string' ? { title: sharedRaw.title } : {}),
          ...(typeof sharedRaw.preview === 'string' ? { preview: sharedRaw.preview } : {}),
          ...(sharedRaw.grade === 'common' || sharedRaw.grade === 'rare' || sharedRaw.grade === 'epic'
            ? { grade: sharedRaw.grade as NonNullable<PersistedGame['shared']>['grade'] }
            : {}),
          ...(typeof sharedRaw.stars === 'number' && Number.isFinite(sharedRaw.stars) ? { stars: sharedRaw.stars } : {}),
        }
      : null;

  const clueAuction = isObj(raw.clueAuction) && Array.isArray((raw.clueAuction as Record<string, unknown>).lots)
    ? ({
        ...(raw.clueAuction as unknown as NonNullable<PersistedGame['clueAuction']>),
        standing: isObj((raw.clueAuction as Record<string, unknown>).standing)
          ? ((raw.clueAuction as Record<string, unknown>).standing as NonNullable<PersistedGame['clueAuction']>['standing'])
          : {},
        events: intOr((raw.clueAuction as Record<string, unknown>).events, 0),
        quietRounds: intOr((raw.clueAuction as Record<string, unknown>).quietRounds, 0),
        ticks: intOr((raw.clueAuction as Record<string, unknown>).ticks, 0),
      } as NonNullable<PersistedGame['clueAuction']>)
    : null;
  const finalAuction = isObj(raw.finalAuction) && Array.isArray((raw.finalAuction as Record<string, unknown>).order)
    ? (() => {
        const rawFa = raw.finalAuction as unknown as NonNullable<PersistedGame['finalAuction']>;
        const faOrder = Array.isArray(rawFa.order) ? rawFa.order.filter((id): id is string => typeof id === 'string') : [];
        const bidsUsed: Record<string, number> = {};
        for (const id of faOrder) {
          bidsUsed[id] = isObj(rawFa.bidsUsed) ? intOr(rawFa.bidsUsed[id], 0) : 0;
        }
        const passedOut = Array.isArray(rawFa.passedOut)
          ? rawFa.passedOut.filter((id): id is string => typeof id === 'string' && faOrder.includes(id))
          : [];
        return {
          ...rawFa,
          order: faOrder,
          turnIndex: intOr(rawFa.turnIndex, 0),
          bidsUsed,
          bestBids: isObj(rawFa.bestBids)
            ? Object.fromEntries(faOrder.map((id) => [id, numOr(rawFa.bestBids?.[id], 0)]))
            : Object.fromEntries(faOrder.map((id) => [id, id === rawFa.highBidderId ? numOr(rawFa.currentPrice, 0) : 0])),
          passedOut,
          bidChances: intOr(rawFa.bidChances, 5),
          consecutivePasses: intOr(rawFa.consecutivePasses, 0),
          totalBids: intOr(rawFa.totalBids, 0),
        };
      })()
    : null;
  const boxKnowledgeRaw: Record<string, BoxKnowledge> = {};
  if (isObj(raw.boxKnowledge)) {
    for (const [pid, bk] of Object.entries(raw.boxKnowledge)) {
      if (!isObj(bk)) continue;
      const entry: BoxKnowledge = {};
      if (typeof bk.totalCells === 'number' && Number.isFinite(bk.totalCells)) entry.totalCells = bk.totalCells;
      if (typeof bk.avgCellPrice === 'number' && Number.isFinite(bk.avgCellPrice)) entry.avgCellPrice = bk.avgCellPrice;
      if (typeof bk.avgItemPrice === 'number' && Number.isFinite(bk.avgItemPrice)) entry.avgItemPrice = bk.avgItemPrice;
      if (typeof bk.maxQuality === 'string' && QUALITY_IDS.includes(bk.maxQuality as never)) entry.maxQuality = bk.maxQuality as BoxKnowledge['maxQuality'];
      const cleanGroupStats = (rawStats: unknown): Record<string, GroupStatKnowledge> | undefined => {
        if (!isObj(rawStats)) return undefined;
        const out: Record<string, GroupStatKnowledge> = {};
        for (const [k, v] of Object.entries(rawStats)) {
          if (!isObj(v)) continue;
          const g: GroupStatKnowledge = {};
          for (const f of ['count', 'totalCells', 'totalValue', 'avgPrice'] as const) {
            const val = v[f];
            if (typeof val === 'number' && Number.isFinite(val)) g[f] = val;
          }
          if (Object.keys(g).length > 0) out[k] = g;
        }
        return Object.keys(out).length > 0 ? out : undefined;
      };
      const qs = cleanGroupStats(bk.qualityStats);
      if (qs) entry.qualityStats = qs as BoxKnowledge['qualityStats'];
      const cs = cleanGroupStats(bk.categoryStats);
      if (cs) entry.categoryStats = cs as BoxKnowledge['categoryStats'];
      if (isObj(bk.sizeAvgPrice)) {
        const sa: Record<number, number> = {};
        for (const [k, v] of Object.entries(bk.sizeAvgPrice)) {
          const sz = Number(k);
          if (Number.isInteger(sz) && sz > 0 && typeof v === 'number' && Number.isFinite(v)) sa[sz] = v;
        }
        if (Object.keys(sa).length > 0) entry.sizeAvgPrice = sa;
      }
      boxKnowledgeRaw[pid] = entry;
    }
  }

  const clueJournalRaw: Record<string, OwnedClueEntry[]> = {};
  if (isObj(raw.clueJournal)) {
    const validSources: OwnedClueSource[] = ['personal', 'shared', 'precious', 'early', 'agent', 'steal'];
    for (const [pid, arr] of Object.entries(raw.clueJournal)) {
      if (!Array.isArray(arr)) continue;
      const list: OwnedClueEntry[] = [];
      for (const item of arr) {
        if (!isObj(item) || typeof item.factId !== 'string' || typeof item.kind !== 'string' || typeof item.text !== 'string') continue;
        list.push({
          factId: item.factId,
          kind: item.kind as ClueKind,
          ...(typeof item.title === 'string' ? { title: item.title } : {}),
          ...(typeof item.stars === 'number' ? { stars: item.stars } : {}),
          text: item.text,
          source: validSources.includes(item.source as OwnedClueSource) ? (item.source as OwnedClueSource) : 'personal',
          round: intOr(item.round, 1),
        });
      }
      if (list.length > 0) clueJournalRaw[pid] = list.slice(-80);
    }
  }

  const settlement = isObj(raw.settlement) && Array.isArray((raw.settlement as Record<string, unknown>).rows)
    ? (raw.settlement as unknown as PersistedGame['settlement'])
    : null;

  const log: LogEntry[] = Array.isArray(raw.log)
    ? (raw.log as unknown[]).filter(isObj).map((l, i) => ({
        id: intOr(l.id, i + 1),
        kind: (typeof l.kind === 'string' ? l.kind : 'system') as LogEntry['kind'],
        text: strOr(l.text, ''),
        round: typeof l.round === 'number' ? l.round : undefined,
      }))
    : [];

  const pool = Array.isArray(raw.pool) ? (raw.pool as PersistedGame['pool']) : facts.slice();
  const totalGamesRaw = intOr(raw.totalGames, 1);
  const mode: PersistedGame['mode'] = raw.mode === 'daily' ? 'daily' : 'season';

  void venueFromSeason;

  return {
    mode,
    venue: venue as VenueId,
    seed: numOr(raw.seed, 0),
    gameNumber: Math.max(1, intOr(raw.gameNumber, 1)),
    // 时间制赛季不限制局数（0 表示不限）；每日挑战 / 旧版联机保留原值
    totalGames: mode === 'season' ? 0 : Math.max(0, totalGamesRaw),
    lineup: Array.isArray(raw.lineup) ? (raw.lineup as PersistedGame['lineup']) : [],
    box,
    pool,
    round: clampInt(numOr(raw.round, 0), 0, 4),
    players,
    knowledge: raw.knowledge as Record<PersistedGame['players'][number]['id'], Knowledge>,
    boxKnowledge: boxKnowledgeRaw,
    clueJournal: clueJournalRaw,
    estRange: isObj(raw.estRange) && typeof raw.estRange.lo === 'number' && typeof raw.estRange.hi === 'number'
      ? { lo: raw.estRange.lo, hi: raw.estRange.hi }
      : undefined,
    earlyBid,
    personal,
    shared,
    clueAuction,
    finalAuction,
    turnDeadline: typeof raw.turnDeadline === 'number' ? now + Math.max(0, raw.turnDeadline - savedAt) : null,
    phaseDeadline: typeof raw.phaseDeadline === 'number' ? now + Math.max(0, raw.phaseDeadline - savedAt) : null,
    stepCount: Math.max(0, intOr(raw.stepCount, 0)),
    log,
    logSeq: Math.max(0, intOr(raw.logSeq, log.length)),
    settlement,
    startedAt: numOr(raw.startedAt, 0),
    recorded: boolOr(raw.recorded, false),
    agentSkill: normalizeAgentSkill(raw.agentSkill),
    godMode: raw.godMode === true ? true : undefined,
  };
}

/* ------------------------------ 对外接口 ------------------------------ */

export function normalizeSave(raw: unknown, now: number): { save: SaveData; recovered: boolean } | null {
  if (!isObj(raw)) return null;

  // 版本不匹配：保留可安全迁移的成就 / 纪录 / 设置 / 每日记录，赛季从大厅重新开始
  if (raw.version !== SAVE_VERSION) {
    const base = createDefaultSave(now);
    base.achievements = sanitizeAchievements(raw.achievements);
    base.best = normalizeBest(raw.best);
    base.settings = normalizeSettings(raw.settings);
    base.daily = normalizeDaily(raw.daily);
    base.checkin = normalizeCheckin(raw.checkin);
    base.dex = normalizeDex(raw.dex);
    base.tasks = normalizeTaskState(raw.tasks, dateKey(new Date(now)));
    base.agentSkill = normalizeAgentSkill(raw.agentSkill);
    base.honors = normalizeHonors(raw.honors);
    base.career = normalizeCareer(raw.career);
    return { save: base, recovered: true };
  }

  let recovered = false;

  const seasonNorm = normalizeSeason(raw.season, now);
  if (!seasonNorm.ok) recovered = true;
  let season = seasonNorm.season;

  let phase: Phase = VALID_PHASES.includes(raw.phase as Phase) ? (raw.phase as Phase) : 'MENU';
  if (!VALID_PHASES.includes(raw.phase as Phase)) recovered = true;

  const savedAtForTimer = typeof raw.savedAt === 'number' ? raw.savedAt : now;
  const game = normalizeGame(raw.game, null, now, savedAtForTimer);
  if (raw.game !== null && raw.game !== undefined && game === null) recovered = true;

  // 阶段与对局状态一致性校验
  const gamePhases: Phase[] = [
    'MATCH',
    'CLUE_PERSONAL',
    'CLUE_SHARED',
    'CLUE_AUCTION',
    'EARLY_BID',
    'FINAL_AUCTION',
    'REVEAL',
    'SETTLEMENT',
  ];
  if (gamePhases.includes(phase) && !game) {
    phase = 'MENU';
    recovered = true;
  }
  if (game) {
    if (phase === 'CLUE_AUCTION' && !game.clueAuction) {
      phase = 'MENU';
      recovered = true;
    }
    if ((phase === 'FINAL_AUCTION' || phase === 'REVEAL') && !game.finalAuction) {
      phase = 'MENU';
      recovered = true;
    }
    if (phase === 'REVEAL' && game.finalAuction && !game.finalAuction.finished) {
      phase = 'SETTLEMENT';
      recovered = true;
    }
    if (phase === 'SETTLEMENT' && !game.settlement) {
      phase = 'REVEAL';
      recovered = true;
    }
  }
  if (phase === 'SEASON_END' && !(game && game.mode === 'daily')) {
    if (seasonNorm.legacy && season.gamesPlayed > 0) {
      // 旧版 8 局制已结算存档：保留原赛季编号与数据作为已结束赛季展示，点「开启新赛季」后进入当前周赛季
      const legacyId = isObj(raw.season) ? intOr(raw.season.seasonId, season.seasonId) : season.seasonId;
      season = {
        ...season,
        seasonId: Math.max(1, legacyId),
        startsAt: now - SEASON_DURATION_MS,
        endsAt: now - 1,
      };
    } else if (season.gamesPlayed <= 0) {
      phase = 'MENU';
      recovered = true;
    }
  }

  const save: SaveData = {
    version: SAVE_VERSION,
    savedAt: numOr(raw.savedAt, now),
    phase,
    season,
    game: phase === 'MENU' ? null : game,
    daily: normalizeDaily(raw.daily),
    achievements: sanitizeAchievements(raw.achievements),
    best: normalizeBest(raw.best),
    settings: normalizeSettings(raw.settings),
    checkin: normalizeCheckin(raw.checkin),
    dex: normalizeDex(raw.dex),
    tasks: normalizeTaskState(raw.tasks, dateKey(new Date(now))),
    agentSkill: normalizeAgentSkill(raw.agentSkill),
    honors: normalizeHonors(raw.honors),
    career: normalizeCareer(raw.career),
  };
  return { save, recovered };
}

export function parseSaveString(raw: string | null, now: number): { save: SaveData | null; status: LoadStatus } {
  if (raw === null || raw === '') return { save: null, status: 'empty' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { save: null, status: 'corrupt' };
  }
  const norm = normalizeSave(parsed, now);
  if (!norm) return { save: null, status: 'corrupt' };
  return { save: norm.save, status: norm.recovered ? 'recovered' : 'ok' };
}

export function getBrowserStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadSave(storage: StorageLike | null, now: number): { save: SaveData | null; status: LoadStatus } {
  if (!storage) return { save: null, status: 'empty' };
  let raw: string | null = null;
  try {
    raw = storage.getItem(SAVE_KEY);
  } catch {
    return { save: null, status: 'corrupt' };
  }
  return parseSaveString(raw, now);
}

export function writeSave(storage: StorageLike | null, save: SaveData): boolean {
  if (!storage) return false;
  try {
    storage.setItem(SAVE_KEY, JSON.stringify(save));
    return true;
  } catch {
    return false;
  }
}

export function clearSave(storage: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.removeItem(SAVE_KEY);
  } catch {
    /* 忽略：清理失败不影响内存中的重置 */
  }
}

export { HUMAN_ID };
