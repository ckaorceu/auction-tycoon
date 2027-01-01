import type { MpChallengeDoc, MpDoc, MpQueueEntry, MpScoreRow } from './mpTypes';

/** 完整存储层接口（房间 + 匹配队列 + 轻联机排行榜） */
export interface MpRepository {
  create(doc: MpDoc): Promise<'ok' | 'code-taken'>;
  findByCode(code: string): Promise<MpDoc | null>;
  get(roomId: string): Promise<MpDoc | null>;
  commit(roomId: string, expectedVersion: number, nextDoc: MpDoc): Promise<boolean>;
  touchHeartbeat(roomId: string, seat: number, nowMs: number): Promise<void>;

  /* 公共匹配队列（原子方法由底层锁/RPC 保证） */
  queueUpsert(entry: MpQueueEntry): Promise<void>;
  queueGet(uid: string): Promise<MpQueueEntry | null>;
  queueCancel(uid: string, includeMatched?: boolean): Promise<void>;
  queueCount(venue: MpQueueEntry['venue']): Promise<number>;
  queueClaimGroup(
    venue: MpQueueEntry['venue'],
    maxCount: number,
    now: number,
    maxWaitMs: number,
    groupMs: number,
    claimToken: string,
  ): Promise<MpQueueEntry[]>;
  queueBindRoom(uids: string[], claimToken: string, roomId: string): Promise<void>;
  queueReleaseClaim(uids: string[], claimToken: string): Promise<void>;

  /* 轻联机挑战与排行榜 */
  challengeCreate(doc: MpChallengeDoc): Promise<'ok' | 'code-taken'>;
  challengeGetByCode(code: string): Promise<MpChallengeDoc | null>;
  /** 原子写入成绩：同一用户同一挑战只保留净收益最高的一条 */
  challengeRecordScore(row: MpScoreRow): Promise<{ bestNet: number; isNewBest: boolean }>;
  challengeTopScores(challengeId: string, limit: number): Promise<MpScoreRow[]>;
  /** 数据库精确计算全量人数与本人排名，仅返回 UI 所需的前 50 条 */
  challengeLeaderboard(challengeId: string, uid: string): Promise<import('./mpTypes').MpLeaderboardSnapshot>;
}
