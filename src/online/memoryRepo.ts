import type { MpRepository } from './mpRepository';
import type { MpChallengeDoc, MpDoc, MpQueueEntry, MpScoreRow } from './mpTypes';
import { keepBestScore, sortScoresDesc } from './mpMemOps';
import { computeQueueClaim } from './mpMemOps';
import type { VenueId } from '../engine/types';

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** 纯内存 CAS 仓库（用于 Vitest 并发测试与本地无密钥演示） */
export class MemoryMpRepository implements MpRepository {
  private rooms = new Map<string, MpDoc>();
  private codes = new Map<string, string>();
  private queues = new Map<string, MpQueueEntry>();
  private challenges = new Map<string, MpChallengeDoc>();
  private scores = new Map<string, MpScoreRow>(); // key `${challengeId}:${uid}`
  onBeforeCommit: (() => Promise<void>) | null = null;

  async create(doc: MpDoc): Promise<'ok' | 'code-taken'> {
    if (this.codes.has(doc.code)) return 'code-taken';
    const stored = { ...clone(doc), version: 0 };
    this.rooms.set(doc.roomId, stored);
    this.codes.set(doc.code, doc.roomId);
    return 'ok';
  }

  async findByCode(code: string): Promise<MpDoc | null> {
    const id = this.codes.get(code);
    if (!id) return null;
    return this.get(id);
  }

  async get(roomId: string): Promise<MpDoc | null> {
    const d = this.rooms.get(roomId);
    return d ? clone(d) : null;
  }

  async commit(roomId: string, expectedVersion: number, nextDoc: MpDoc): Promise<boolean> {
    if (this.onBeforeCommit) await this.onBeforeCommit();
    const cur = this.rooms.get(roomId);
    if (!cur || cur.version !== expectedVersion) return false;
    const stored = clone(nextDoc);
    stored.version = expectedVersion + 1;
    this.rooms.set(roomId, stored);
    return true;
  }

  async touchHeartbeat(roomId: string, seat: number, nowMs: number): Promise<void> {
    const cur = this.rooms.get(roomId);
    if (!cur) return;
    cur.seats = cur.seats.map((s) => (s.seat === seat ? { ...s, lastSeenAt: nowMs } : s));
  }

  async queueUpsert(entry: MpQueueEntry): Promise<void> {
    this.queues.set(entry.uid, clone(entry));
  }

  async queueGet(uid: string): Promise<MpQueueEntry | null> {
    const q = this.queues.get(uid);
    return q ? clone(q) : null;
  }

  async queueCancel(uid: string, includeMatched = false): Promise<void> {
    const q = this.queues.get(uid);
    if (q && (includeMatched || q.status !== 'matched')) this.queues.delete(uid);
  }

  async queueCount(venue: VenueId): Promise<number> {
    return [...this.queues.values()].filter((q) => q.venue === venue && q.status === 'queued').length;
  }

  async queueClaimGroup(
    venue: VenueId,
    maxCount: number,
    now: number,
    maxWaitMs: number,
    groupMs: number,
    claimToken: string,
  ): Promise<MpQueueEntry[]> {
    const { nextAll, claimed } = computeQueueClaim([...this.queues.values()], venue, maxCount, now, maxWaitMs, groupMs, claimToken);
    for (const e of nextAll) this.queues.set(e.uid, clone(e));
    return clone(claimed);
  }

  async queueBindRoom(uids: string[], claimToken: string, roomId: string): Promise<void> {
    for (const u of uids) {
      const q = this.queues.get(u);
      if (q && q.claimToken === claimToken) {
        this.queues.set(u, { ...q, status: 'matched', roomId, claimToken: null });
      }
    }
  }

  async queueReleaseClaim(uids: string[], claimToken: string): Promise<void> {
    for (const u of uids) {
      const q = this.queues.get(u);
      if (q && q.claimToken === claimToken) {
        this.queues.set(u, { ...q, status: 'queued', claimToken: null });
      }
    }
  }

  async challengeCreate(doc: MpChallengeDoc): Promise<'ok' | 'code-taken'> {
    for (const c of this.challenges.values()) {
      if (c.code === doc.code) return 'code-taken';
    }
    this.challenges.set(doc.id, clone(doc));
    return 'ok';
  }

  async challengeGetByCode(code: string): Promise<MpChallengeDoc | null> {
    for (const c of this.challenges.values()) {
      if (c.code === code.toUpperCase()) return clone(c);
    }
    return null;
  }

  async challengeRecordScore(row: MpScoreRow): Promise<{ bestNet: number; isNewBest: boolean }> {
    const key = `${row.challengeId}:${row.uid}`;
    const r = keepBestScore(this.scores.get(key), clone(row));
    this.scores.set(key, clone(r.row));
    return { bestNet: r.bestNet, isNewBest: r.isNewBest };
  }

  async challengeTopScores(challengeId: string, limit: number): Promise<MpScoreRow[]> {
    const rows = [...this.scores.values()].filter((r) => r.challengeId === challengeId);
    return clone(sortScoresDesc(rows).slice(0, limit));
  }

  async challengeLeaderboard(challengeId: string, uid: string) {
    const sorted = sortScoresDesc([...this.scores.values()].filter((r) => r.challengeId === challengeId));
    const mineIndex = sorted.findIndex((row) => row.uid === uid);
    const mine = mineIndex >= 0 ? sorted[mineIndex]! : null;
    return {
      rows: clone(sorted.slice(0, 50)),
      totalCount: sorted.length,
      myBestNet: mine?.net ?? null,
      myRank: mine ? mineIndex + 1 : null,
    };
  }
}
