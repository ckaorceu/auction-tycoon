import { ACHIEVEMENT_DEFS, ACHIEVEMENT_IDS } from './constants';
import type { GameMode, Money, PersonaId, PlayerId, VenueId } from './types';

export interface GameAchievementContext {
  mode: GameMode;
  venue: VenueId;
  humanId: PlayerId;
  winnerId: PlayerId | null;
  humanNet: Money;
  humanDividend: Money;
  /** 个人线索 + 珍贵线索花费（不含提前竞拍费） */
  humanClueSpend: Money;
  /** 本局通过购买 / 竞得获得的线索条数 */
  humanCluesAcquired: number;
  humanBidsUsed: number;
  humanEarlyBid: boolean;
  earlyBidderId: PlayerId | null;
  earlyBidderPersona: PersonaId | null;
  /** 本局是否流拍 */
  streamed: boolean;
}

/** 单局结算后判定的成就（返回所有满足条件的成就 ID，由调用方与已解锁集合求差） */
export function evaluateGameAchievements(ctx: GameAchievementContext): string[] {
  const ids: string[] = [];
  const humanWon = ctx.winnerId !== null && ctx.winnerId === ctx.humanId;

  if (ctx.humanNet > 0) ids.push('first_profit');
  if (ctx.humanNet > 1_000_000) ids.push('big_win');
  if (ctx.earlyBidderPersona === 'nangong' && ctx.humanNet > 0) ids.push('bluff_buster');
  if (humanWon && ctx.humanClueSpend === 0 && !ctx.humanEarlyBid) ids.push('zero_clue_win');
  if (ctx.humanDividend > 500_000) ids.push('dividend_master');
  if (humanWon && ctx.venue === 'tycoon') ids.push('tycoon_first_win');
  if (ctx.mode === 'daily') ids.push('daily_done');
  if (ctx.streamed) ids.push('stream_sniper');
  if (ctx.humanCluesAcquired >= 4) ids.push('clue_collector');
  if (humanWon && ctx.humanBidsUsed >= 5) ids.push('all_five_win');

  return ids;
}

export interface SeasonAchievementContext {
  humanId: PlayerId;
  finalRank: number;
  rankBeforeFinalGame: number | null;
  gamesPlayed: number;
}

/** 赛季结算后判定的成就 */
export function evaluateSeasonAchievements(ctx: SeasonAchievementContext): string[] {
  const ids: string[] = [];
  if (ctx.finalRank === 1) {
    ids.push('season_champion');
    if (ctx.rankBeforeFinalGame !== null && ctx.rankBeforeFinalGame > 1 && ctx.gamesPlayed >= 2) {
      ids.push('comeback_champion');
    }
  }
  return ids;
}

/** 合并新解锁成就：只接受已定义的成就 ID，已解锁的不会重复记录 */
export function mergeAchievements(
  existing: Record<string, number>,
  candidateIds: string[],
  now: number,
): { next: Record<string, number>; unlocked: string[] } {
  const next: Record<string, number> = { ...existing };
  const unlocked: string[] = [];
  for (const id of candidateIds) {
    if (!ACHIEVEMENT_IDS.includes(id)) continue;
    if (next[id] !== undefined) continue;
    next[id] = now;
    unlocked.push(id);
  }
  return { next, unlocked };
}

export function achievementDef(id: string): { id: string; name: string; desc: string; icon: string } | undefined {
  return ACHIEVEMENT_DEFS.find((a) => a.id === id);
}

export function sanitizeAchievements(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, ts] of Object.entries(raw as Record<string, unknown>)) {
    if (!ACHIEVEMENT_IDS.includes(id)) continue;
    out[id] = typeof ts === 'number' && Number.isFinite(ts) ? ts : 0;
  }
  return out;
}
