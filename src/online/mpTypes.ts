import type { PersonaId, Phase, PlayerId, VenueId } from '../engine/types';
import type { ClueOffer } from '../engine/types';
import type { PersistedGame } from '../store/types';

export type MpRoomStatus = 'waiting' | 'playing' | 'settled' | 'closed';

export interface MpSeatDoc {
  seat: number; // 1..4
  playerId: PlayerId; // p1..p4
  uid: string | null; // Supabase auth user.id；AI 补位或空位为 null
  nickname: string;
  isHuman: boolean; // 真人座位 true；AI 补位 false
  persona: PersonaId | 'human';
  lastSeenAt: number; // 服务端最后心跳时间戳（毫秒）
}

export interface MpPersonalEntry {
  offers: ClueOffer[];
  boughtOfferId: string | null;
  /** 个人候选替换补抽用的递增序号，保证不透明报价单 ID 永不重复 */
  offerSeq?: number;
}

/** 服务端权威全量房间文档（仅存于 mp_room_secrets.doc，客户端永不直接读取） */
export interface MpDoc {
  roomId: string;
  code: string; // 6 位房间码
  venue: VenueId;
  status: MpRoomStatus;
  hostUid: string;
  hostPlayerId: PlayerId;
  roundIndex: number; // 同房第几局
  baseSeed: number;
  gameSeed: number; // 盲盒与 AI 随机流种子——绝对禁止下发客户端
  publicSeed: number; // 仅用于界面展示的无关展示种子
  version: number; // CAS 乐观锁版本号（与 mp_rooms.version 同步）
  phase: Phase;
  createdAt: number;
  updatedAt: number;
  /** 当前阶段超时自动推进截止时间戳（服务端时钟） */
  phaseDeadline: number | null;
  /** 下一次 AI 行动/节拍时间戳（服务端时钟） */
  nextActAt: number | null;
  /** 珍贵线索最近一次有人出价的时间戳（用于全场静默自动落槌） */
  clueLastBidAt: number | null;
  /** 当前阶段已点“就绪”的真人玩家 ID */
  phaseReady: PlayerId[];
  /** 各真人座位本回合个人线索候选（按座位隔离） */
  onlinePersonal: Record<PlayerId, MpPersonalEntry>;
  seats: MpSeatDoc[];
  game: PersistedGame | null;
}

/** mp_rooms 公开元数据（允许成员 Realtime 订阅，绝不含私货） */
export interface MpRoomRowMeta {
  id: string;
  code: string;
  venue: VenueId;
  status: MpRoomStatus;
  phase: string;
  host_uid: string;
  version: number;
  seats_public: MpSeatPublic[];
  updated_at?: string;
}

export interface MpSeatPublic {
  seat: number;
  playerId: PlayerId;
  nickname: string;
  isHuman: boolean;
  occupied: boolean; // 是否已有真人或 AI 入座（等待页空位为 false）
  online: boolean;
  isHost: boolean;
}

/** 下发给某个玩家的房间视图元数据（零秘密） */
export interface MpOnlineMeta {
  roomId: string;
  code: string;
  venue: VenueId;
  status: MpRoomStatus;
  phase: Phase;
  hostPlayerId: PlayerId;
  myPlayerId: PlayerId;
  mySeat: number;
  isHost: boolean;
  roundIndex: number;
  serverNow: number;
  deadline: number | null;
  seats: MpSeatPublic[];
  /** 当前阶段已就绪人数 / 真人总数 */
  readyCount: number;
  humanCount: number;
  iAmReady: boolean;
  clueIdleRemainingMs?: number | null;
}

export interface MpSnapshot {
  version: number;
  serverNow: number;
  phase: Phase;
  status: MpRoomStatus;
  meta: MpOnlineMeta;
  game: PersistedGame | null;
}

export type MpActionType =
  | 'startClues'
  | 'buyPersonal'
  | 'skipPersonal'
  | 'earlyBid'
  | 'continueShared'
  | 'ackEarly'
  | 'clueBid'
  | 'finalBid'
  | 'finalPass'
  | 'finalExit'
  | 'revealReady';

export interface MpApiRequest {
  op: 'create' | 'join' | 'start' | 'action' | 'tick' | 'state' | 'rematch' | 'leave'
    | 'matchStart' | 'matchPoll' | 'matchCancel'
    | 'challengeCreate' | 'challengeDaily' | 'challengeInfo' | 'challengeSubmit' | 'challengeBoard';
  roomId?: string;
  code?: string;
  venue?: VenueId;
  nickname?: string;
  type?: MpActionType;
  payload?: Record<string, unknown>;
  decisions?: unknown;
}

export interface MpApiResponse {
  ok: boolean;
  error?: string;
  roomId?: string;
  code?: string;
  snapshot?: MpSnapshot;
  /** tick 无变化时返回当前最新版本号，供客户端决定是否需要拉快照 */
  currentVersion?: number;
  changed?: boolean;
  matched?: boolean;
  inQueue?: boolean;
  waitedMs?: number;
  queueSize?: number;
  challenge?: MpChallengeDoc;
  board?: MpLeaderboardItem[];
  totalCount?: number;
  myBestNet?: number | null;
  net?: number;
  bestNet?: number;
  isNewBest?: boolean;
  rank?: number;
}

/* ---------------- 公共匹配队列与轻联机挑战类型 ---------------- */

export interface MpQueueEntry {
  uid: string;
  venue: VenueId;
  nickname: string;
  status: 'queued' | 'matching' | 'matched';
  roomId: string | null;
  claimToken: string | null;
  queuedAt: number;
}

export const MATCH_GROUP_MS = 3_000; // 队列满 2 人等满 3 秒成团
export const MATCH_MAX_WAIT_MS = 8_000; // 单人最长等 8 秒自动 AI 补位开团
export const MATCH_GROUP_SIZE = 4;

export type MatchPollResult = MpApiResponse & {
  matched?: boolean;
  waitedMs?: number;
  queueSize?: number;
  inQueue?: boolean;
};

export interface MpChallengeDoc {
  id: string;
  code: string;
  kind: 'custom' | 'daily';
  venue: VenueId;
  seed: number;
  createdBy: string;
  createdAt: number;
}

export interface MpScoreRow {
  challengeId: string;
  uid: string;
  nickname: string;
  net: number;
  pricePaid: number;
  boxValue: number;
  winner: boolean;
  decisionCount: number;
  updatedAt: number;
}

export interface MpLeaderboardSnapshot {
  /** 已按最终排序规则排列的前 50 条记录 */
  rows: MpScoreRow[];
  /** 全部成绩记录数，不受 UI 展示条数限制 */
  totalCount: number;
  myBestNet: number | null;
  myRank: number | null;
}

export interface MpLeaderboardItem {
  rank: number;
  nickname: string;
  net: number;
  pricePaid: number;
  boxValue: number;
  winner: boolean;
  isMe: boolean;
}
