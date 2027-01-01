import type { MpQueueEntry, MpScoreRow } from './mpTypes';
import type { VenueId } from '../engine/types';

/** 队列原子认领纯规则：满 4 人立即成团 / ≥2 人等满 groupMs / 最早者等满 maxWaitMs 兜底开团 */
export function computeQueueClaim(
  all: MpQueueEntry[],
  venue: VenueId,
  maxCount: number,
  now: number,
  maxWaitMs: number,
  groupMs: number,
  claimToken: string,
): { nextAll: MpQueueEntry[]; claimed: MpQueueEntry[] } {
  const queued = all
    .filter((e) => e.venue === venue && e.status === 'queued')
    .sort((a, b) => a.queuedAt - b.queuedAt);
  if (queued.length === 0) return { nextAll: all, claimed: [] };

  const group = queued.slice(0, maxCount);
  const oldestWait = now - group[0]!.queuedAt;
  const shouldForm = group.length >= maxCount || (group.length >= 2 && oldestWait >= groupMs) || oldestWait >= maxWaitMs;
  if (!shouldForm) return { nextAll: all, claimed: [] };

  const claimedIds = new Set(group.map((g) => g.uid));
  const nextAll = all.map((e) => (claimedIds.has(e.uid) ? { ...e, status: 'matching' as const, claimToken } : e));
  const claimed = nextAll.filter((e) => claimedIds.has(e.uid));
  return { nextAll, claimed };
}

export function keepBestScore(existing: MpScoreRow | undefined, row: MpScoreRow): { row: MpScoreRow; bestNet: number; isNewBest: boolean } {
  if (existing && existing.net >= row.net) {
    return { row: existing, bestNet: existing.net, isNewBest: false };
  }
  return { row, bestNet: row.net, isNewBest: true };
}

export function sortScoresDesc(rows: MpScoreRow[]): MpScoreRow[] {
  return [...rows].sort((a, b) => {
    if (b.net !== a.net) return b.net - a.net;
    if (a.updatedAt !== b.updatedAt) return a.updatedAt - b.updatedAt;
    return a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0;
  });
}
