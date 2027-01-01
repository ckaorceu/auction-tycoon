import type { MpRepository } from './mpRepository';
import type { MpChallengeDoc, MpDoc, MpQueueEntry, MpScoreRow } from './mpTypes';
import { computeQueueClaim, keepBestScore, sortScoresDesc } from './mpMemOps';
import { withIndexedDbLeaseLock } from './crossTabLock';
import type { VenueId } from '../engine/types';

const LS_ROOMS_KEY = 'auction-mp-local-demo-rooms-v1';
const LS_QUEUE_KEY = 'auction-mp-local-demo-queue-v1';
const LS_CH_KEY = 'auction-mp-local-demo-challenges-v1';
const LS_SCORES_KEY = 'auction-mp-local-demo-scores-v1';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  localStorage.setItem(key, JSON.stringify(value));
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** 本地演示仓库：跨标签共享 localStorage，用 Web Locks 做跨标签原子 CAS。仅用于无密钥演示。 */
export class LocalStorageDemoRepo implements MpRepository {
  onCommitted: ((roomId: string, version: number) => void) | null = null;

  private async locked<T>(fn: () => T | Promise<T>): Promise<T> {
    const nav = typeof navigator === 'undefined'
      ? undefined
      : navigator as Navigator & { locks?: { request(name: string, cb: () => Promise<T>): Promise<T> } };
    if (nav?.locks) return nav.locks.request('auction-mp-demo-repo-lock', async () => await fn());
    return withIndexedDbLeaseLock(fn);
  }

  async create(doc: MpDoc): Promise<'ok' | 'code-taken'> {
    return this.locked(() => {
      const all = readJson<Record<string, MpDoc>>(LS_ROOMS_KEY, {});
      if (Object.values(all).some((r) => r.code === doc.code && r.status !== 'closed')) return 'code-taken';
      all[doc.roomId] = clone({ ...doc, version: 0 });
      writeJson(LS_ROOMS_KEY, all);
      return 'ok';
    });
  }

  async findByCode(code: string): Promise<MpDoc | null> {
    const upper = code.toUpperCase();
    const match = Object.values(readJson<Record<string, MpDoc>>(LS_ROOMS_KEY, {}))
      .filter((r) => r.code === upper && r.status !== 'closed')
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    return match ? clone(match) : null;
  }

  async get(roomId: string): Promise<MpDoc | null> {
    const d = readJson<Record<string, MpDoc>>(LS_ROOMS_KEY, {})[roomId];
    return d ? clone(d) : null;
  }

  async commit(roomId: string, expectedVersion: number, nextDoc: MpDoc): Promise<boolean> {
    const ok = await this.locked(() => {
      const all = readJson<Record<string, MpDoc>>(LS_ROOMS_KEY, {});
      const cur = all[roomId];
      if (!cur || cur.version !== expectedVersion) return false;
      all[roomId] = clone({ ...nextDoc, version: expectedVersion + 1 });
      writeJson(LS_ROOMS_KEY, all);
      return true;
    });
    if (ok) this.onCommitted?.(roomId, expectedVersion + 1);
    return ok;
  }

  async touchHeartbeat(roomId: string, seat: number, nowMs: number): Promise<void> {
    await this.locked(() => {
      const all = readJson<Record<string, MpDoc>>(LS_ROOMS_KEY, {});
      const cur = all[roomId];
      if (!cur) return;
      cur.seats = cur.seats.map((s) => (s.seat === seat ? { ...s, lastSeenAt: nowMs } : s));
      writeJson(LS_ROOMS_KEY, all);
    });
  }

  async queueUpsert(entry: MpQueueEntry): Promise<void> {
    await this.locked(() => {
      const all = readJson<Record<string, MpQueueEntry>>(LS_QUEUE_KEY, {});
      all[entry.uid] = clone(entry);
      writeJson(LS_QUEUE_KEY, all);
    });
  }

  async queueGet(uid: string): Promise<MpQueueEntry | null> {
    return this.locked(() => {
      const q = readJson<Record<string, MpQueueEntry>>(LS_QUEUE_KEY, {})[uid];
      return q ? clone(q) : null;
    });
  }

  async queueCancel(uid: string, includeMatched = false): Promise<void> {
    await this.locked(() => {
      const all = readJson<Record<string, MpQueueEntry>>(LS_QUEUE_KEY, {});
      if (all[uid] && (includeMatched || all[uid]!.status !== 'matched')) {
        delete all[uid];
        writeJson(LS_QUEUE_KEY, all);
      }
    });
  }

  async queueCount(venue: VenueId): Promise<number> {
    return this.locked(() => {
      const all = readJson<Record<string, MpQueueEntry>>(LS_QUEUE_KEY, {});
      return Object.values(all).filter((q) => q.venue === venue && q.status === 'queued').length;
    });
  }

  async queueClaimGroup(venue: VenueId, maxCount: number, now: number, maxWaitMs: number, groupMs: number, claimToken: string): Promise<MpQueueEntry[]> {
    return this.locked(() => {
      const allMap = readJson<Record<string, MpQueueEntry>>(LS_QUEUE_KEY, {});
      const { nextAll, claimed } = computeQueueClaim(Object.values(allMap), venue, maxCount, now, maxWaitMs, groupMs, claimToken);
      const nextMap: Record<string, MpQueueEntry> = {};
      for (const e of nextAll) nextMap[e.uid] = e;
      writeJson(LS_QUEUE_KEY, nextMap);
      return clone(claimed);
    });
  }

  async queueBindRoom(uids: string[], claimToken: string, roomId: string): Promise<void> {
    await this.locked(() => {
      const all = readJson<Record<string, MpQueueEntry>>(LS_QUEUE_KEY, {});
      for (const u of uids) {
        if (all[u]?.claimToken === claimToken) all[u] = { ...all[u]!, status: 'matched', roomId, claimToken: null };
      }
      writeJson(LS_QUEUE_KEY, all);
    });
  }

  async queueReleaseClaim(uids: string[], claimToken: string): Promise<void> {
    await this.locked(() => {
      const all = readJson<Record<string, MpQueueEntry>>(LS_QUEUE_KEY, {});
      for (const u of uids) {
        if (all[u]?.claimToken === claimToken) all[u] = { ...all[u]!, status: 'queued', claimToken: null };
      }
      writeJson(LS_QUEUE_KEY, all);
    });
  }

  async challengeCreate(doc: MpChallengeDoc): Promise<'ok' | 'code-taken'> {
    return this.locked(() => {
      const all = readJson<Record<string, MpChallengeDoc>>(LS_CH_KEY, {});
      if (Object.values(all).some((c) => c.code === doc.code)) return 'code-taken';
      all[doc.id] = clone(doc);
      writeJson(LS_CH_KEY, all);
      return 'ok';
    });
  }

  async challengeGetByCode(code: string): Promise<MpChallengeDoc | null> {
    return this.locked(() => {
      const all = readJson<Record<string, MpChallengeDoc>>(LS_CH_KEY, {});
      return clone(Object.values(all).find((c) => c.code === code.toUpperCase()) ?? null);
    });
  }

  async challengeRecordScore(row: MpScoreRow): Promise<{ bestNet: number; isNewBest: boolean }> {
    return this.locked(() => {
      const all = readJson<Record<string, MpScoreRow>>(LS_SCORES_KEY, {});
      const key = `${row.challengeId}:${row.uid}`;
      const r = keepBestScore(all[key], clone(row));
      all[key] = r.row;
      writeJson(LS_SCORES_KEY, all);
      return { bestNet: r.bestNet, isNewBest: r.isNewBest };
    });
  }

  async challengeTopScores(challengeId: string, limit: number): Promise<MpScoreRow[]> {
    return this.locked(() => {
      const all = readJson<Record<string, MpScoreRow>>(LS_SCORES_KEY, {});
      return clone(sortScoresDesc(Object.values(all).filter((r) => r.challengeId === challengeId)).slice(0, limit));
    });
  }

  async challengeLeaderboard(challengeId: string, uid: string) {
    return this.locked(() => {
      const all = readJson<Record<string, MpScoreRow>>(LS_SCORES_KEY, {});
      const sorted = sortScoresDesc(Object.values(all).filter((r) => r.challengeId === challengeId));
      const mineIndex = sorted.findIndex((row) => row.uid === uid);
      const mine = mineIndex >= 0 ? sorted[mineIndex]! : null;
      return {
        rows: clone(sorted.slice(0, 50)),
        totalCount: sorted.length,
        myBestNet: mine?.net ?? null,
        myRank: mine ? mineIndex + 1 : null,
      };
    });
  }
}
