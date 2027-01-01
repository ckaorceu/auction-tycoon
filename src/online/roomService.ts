import type { VenueId } from '../engine/types';
import { dailySeed } from '../engine/rng';
import { replayChallenge } from './challengeCore';
import { normalizeNickname } from './mpFlow';
import { sortScoresDesc } from './mpMemOps';
import {
  applyRoomAction,
  createRoomDoc,
  joinRoomDoc,
  leaveRoomDoc,
  rematchRoomDoc,
  roomCodeFromBytes,
  startRoomMatch,
  tickRoom,
} from './mpFlow';
import { buildSnapshotForViewer } from './mpProjection';
import type { MpRepository } from './mpRepository';
import type { MpActionType, MpChallengeDoc, MpDoc, MpLeaderboardItem, MpScoreRow, MpSnapshot } from './mpTypes';
import { MATCH_GROUP_MS, MATCH_GROUP_SIZE, MATCH_MAX_WAIT_MS } from './mpTypes';

export type { MpRepository } from './mpRepository';
export interface MpServiceDeps {
  now?: () => number;
  uuid?: () => string;
  randomBytes?: (n: number) => Uint8Array;
}

export interface MpServiceResult {
  ok: boolean;
  error?: string;
  roomId?: string;
  code?: string;
  snapshot?: MpSnapshot;
  changed?: boolean;
  currentVersion?: number;
}

const CAS_RETRIES = 8;

export class RoomService {
  constructor(
    private repo: MpRepository,
    private deps: MpServiceDeps = {},
  ) {}

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  /**
   * 联机标识、挑战码和种子必须来自密码学安全随机源。
   * 测试可通过 deps.randomBytes 注入可复现数据；生产环境不回退到 Math.random。
   */
  private secureRandomBytes(length: number): Uint8Array {
    if (!Number.isInteger(length) || length <= 0) {
      throw new RangeError('安全随机字节长度必须是正整数');
    }

    let bytes: Uint8Array;
    if (this.deps.randomBytes) {
      bytes = this.deps.randomBytes(length);
    } else {
      const webCrypto = globalThis.crypto;
      if (!webCrypto || typeof webCrypto.getRandomValues !== 'function') {
        throw new Error('当前运行环境不支持安全随机数，无法创建联机标识');
      }
      bytes = webCrypto.getRandomValues(new Uint8Array(length));
    }

    if (!(bytes instanceof Uint8Array) || bytes.length !== length) {
      throw new Error('安全随机数源返回无效数据');
    }
    return bytes.slice();
  }

  private uuid(): string {
    if (this.deps.uuid) return this.deps.uuid();
    const webCrypto = globalThis.crypto;
    if (webCrypto && typeof webCrypto.randomUUID === 'function') return webCrypto.randomUUID();

    const bytes = this.secureRandomBytes(16);
    bytes[6] = (bytes[6]! & 0x0f) | 0x40;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  private code(): string {
    return roomCodeFromBytes(this.secureRandomBytes(6));
  }

  private seed(): number {
    const bytes = this.secureRandomBytes(4);
    const value = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, false);
    return value === 0 ? 1 : value;
  }

  private snapshotFor(doc: MpDoc, uid: string): MpSnapshot {
    const seat = doc.seats.find((s) => s.uid === uid);
    if (!seat) throw new Error('座位不存在');
    const full = { ...doc, version: doc.version };
    return buildSnapshotForViewer(full, seat.playerId, this.now());
  }

  async createRoom(uid: string, venue: VenueId, nickname: string): Promise<MpServiceResult> {
    const now = this.now();
    for (let attempt = 0; attempt < 10; attempt++) {
      const doc = createRoomDoc({
        roomId: this.uuid(),
        code: this.code(),
        venue,
        hostUid: uid,
        hostNickname: nickname,
        seed: this.seed(),
        publicSeed: this.seed(),
        now,
      });
      const res = await this.repo.create(doc);
      if (res === 'ok') {
        const saved = await this.repo.get(doc.roomId);
        const snap = saved ? this.snapshotFor(saved, uid) : null;
        return { ok: true, roomId: doc.roomId, code: doc.code, snapshot: snap ?? undefined };
      }
    }
    return { ok: false, error: '房间号生成冲突，请重试' };
  }

  async joinRoom(uid: string, codeRaw: string, nickname: string): Promise<MpServiceResult> {
    const code = (codeRaw || '').trim().toUpperCase();
    if (code.length !== 6) return { ok: false, error: '房间码为 6 位字符' };
    const found = await this.repo.findByCode(code);
    if (!found) return { ok: false, error: `房间 ${code} 不存在` };

    for (let attempt = 0; attempt < CAS_RETRIES; attempt++) {
      const fresh = await this.repo.get(found.roomId);
      if (!fresh) return { ok: false, error: '房间已解散' };
      const r = joinRoomDoc(fresh, uid, nickname, this.now());
      if (!r.ok) return { ok: false, error: r.error };
      const ok = await this.repo.commit(fresh.roomId, fresh.version, { ...r.doc, version: fresh.version + 1 });
      if (ok) {
        const committed = await this.repo.get(fresh.roomId);
        const snap = committed ? this.snapshotFor(committed, uid) : null;
        return { ok: true, roomId: fresh.roomId, code: fresh.code, snapshot: snap ?? undefined };
      }
    }
    return { ok: false, error: '加入房间时人多拥挤，请重试' };
  }

  private async mutateByUid(
    uid: string,
    roomId: string,
    fn: (doc: MpDoc, playerId: string) => { ok: boolean; error?: string; next: MpDoc; commit: boolean },
  ): Promise<MpServiceResult> {
    for (let attempt = 0; attempt < CAS_RETRIES; attempt++) {
      const doc = await this.repo.get(roomId);
      if (!doc) return { ok: false, error: '房间不存在' };
      const seat = doc.seats.find((s) => s.uid === uid);
      if (!seat) return { ok: false, error: '你不是该房间成员' };
      const r = fn(doc, seat.playerId);
      if (!r.ok || !r.commit) {
        await this.repo.touchHeartbeat(roomId, seat.seat, this.now());
        return { ok: r.ok, error: r.error, roomId: doc.roomId, code: doc.code };
      }
      const ok = await this.repo.commit(roomId, doc.version, r.next);
      if (ok) {
        const fresh = await this.repo.get(roomId);
        const snap = fresh && fresh.seats.some((s) => s.uid === uid) ? this.snapshotFor(fresh, uid) : undefined;
        return { ok: true, roomId: doc.roomId, code: doc.code, snapshot: snap ?? undefined, changed: true };
      }
    }
    return { ok: false, error: '操作太频繁或与他人同时竞价冲突，请再点一次' };
  }

  async startMatch(uid: string, roomId: string): Promise<MpServiceResult> {
    return this.mutateByUid(uid, roomId, (doc) => {
      const r = startRoomMatch(doc, uid, this.now());
      return { ok: r.ok, error: r.ok ? undefined : r.error, next: r.ok ? { ...r.doc, version: doc.version + 1 } : doc, commit: r.ok };
    });
  }

  async performAction(uid: string, roomId: string, type: MpActionType, payload: Record<string, unknown>): Promise<MpServiceResult> {
    return this.mutateByUid(uid, roomId, (doc, playerId) => {
      const r = applyRoomAction(doc, playerId, type, payload, this.now());
      return { ok: r.ok, error: r.error, next: { ...r.doc, version: doc.version + 1 }, commit: r.ok };
    });
  }

  async rematch(uid: string, roomId: string): Promise<MpServiceResult> {
    return this.mutateByUid(uid, roomId, (doc) => {
      const r = rematchRoomDoc(doc, uid, this.now());
      return { ok: r.ok, error: r.ok ? undefined : r.error, next: r.ok ? { ...r.doc, version: doc.version + 1 } : doc, commit: r.ok };
    });
  }

  async leaveRoom(uid: string, roomId: string): Promise<MpServiceResult> {
    await this.repo.queueCancel(uid, true).catch(() => undefined);
    return this.mutateByUid(uid, roomId, (doc) => {
      const next = leaveRoomDoc(doc, uid, this.now());
      return { ok: true, next: { ...next, version: doc.version + 1 }, commit: true };
    });
  }

  async fetchState(uid: string, roomId: string): Promise<MpServiceResult> {
    const doc = await this.repo.get(roomId);
    if (!doc) return { ok: false, error: '房间不存在' };
    const seat = doc.seats.find((s) => s.uid === uid);
    if (!seat) return { ok: false, error: '你不是该房间成员' };
    await this.repo.touchHeartbeat(roomId, seat.seat, this.now());
    const snap = this.snapshotFor({ ...doc, seats: doc.seats.map((s) => (s.seat === seat.seat ? { ...s, lastSeenAt: this.now() } : s)) }, uid);
    return { ok: true, roomId: doc.roomId, code: doc.code, snapshot: snap ?? undefined, currentVersion: doc.version };
  }

  async tick(uid: string, roomId: string): Promise<MpServiceResult> {
    const cur = await this.repo.get(roomId);
    if (!cur) return { ok: false, error: '房间不存在' };
    const seat = cur.seats.find((s) => s.uid === uid);
    if (!seat) return { ok: false, error: '你不是该房间成员' };

    // 心跳节流：距上次记录超过 5 秒才在写库时顺带更新
    const now = this.now();
    for (let attempt = 0; attempt < 4; attempt++) {
      const doc = attempt === 0 ? cur : await this.repo.get(roomId);
      if (!doc) return { ok: false, error: '房间不存在' };
      const me = doc.seats.find((s) => s.uid === uid);
      if (!me) return { ok: false, error: '你不是该房间成员' };
      const staleMs = now - me.lastSeenAt;
      const docForTick: MpDoc = staleMs > 5_000 ? { ...doc, seats: doc.seats.map((s) => (s.seat === me.seat ? { ...s, lastSeenAt: now } : s)) } : doc;
      const t = tickRoom(docForTick, now);
      if (!t.changed) {
        if (staleMs > 5_000) await this.repo.touchHeartbeat(roomId, me.seat, now);
        return { ok: true, changed: false, currentVersion: doc.version, code: doc.code, roomId: doc.roomId };
      }
      const nextDoc = { ...t.doc, version: doc.version + 1 };
      const ok = await this.repo.commit(roomId, doc.version, nextDoc);
      if (ok) {
        const fresh = await this.repo.get(roomId);
        return { ok: true, changed: true, currentVersion: nextDoc.version, snapshot: fresh ? this.snapshotFor(fresh, uid) : undefined };
      }
    }
    // 冲突时安全返回当前版本，让客户端决定拉取
    const latest = await this.repo.get(roomId);
    return { ok: true, changed: false, currentVersion: latest?.version ?? cur.version, code: cur.code, roomId: cur.roomId };
  }

  /* ==================== 公共匹配队列 ==================== */

  /** 点击“开始匹配”或排队中轮询：入队并尝试原子成团；成团后直接生成已开局房间 */
  async matchPoll(
    uid: string,
    venue: VenueId,
    nickname: string,
    opts?: { forceNew?: boolean },
  ): Promise<import('./mpTypes').MatchPollResult> {
    const now = this.now();
    let entry = await this.repo.queueGet(uid);
    if (entry && entry.status === 'matched' && entry.roomId && !opts?.forceNew) {
      const room = await this.repo.get(entry.roomId);
      // 只有刚成团不久的进行中/等待中房间才视为「本次匹配的幂等回包」；已结算/已解散或超时旧房绝不拉回
      const freshMatched = room && room.status !== 'closed' && room.status !== 'settled' && now - entry.queuedAt <= 120_000;
      if (room && freshMatched) {
        const snap = this.snapshotFor(room, uid);
        return { ok: true, matched: true, roomId: room.roomId, code: room.code, snapshot: snap };
      }
    }
    // forceNew（用户主动点「开始匹配」）或旧 matched 记录过期：清掉 matched/roomId 状态，重新作为 queued 入队
    if (entry && (entry.status === 'matched' || entry.status === 'matching') && (opts?.forceNew || entry.status === 'matched')) {
      entry = { uid, venue, nickname: normalizeNickname(nickname), status: 'queued', roomId: null, claimToken: null, queuedAt: now };
      await this.repo.queueUpsert(entry);
    }

    if (!entry || entry.status === 'queued') {
      const changedVenue = entry && entry.venue !== venue;
      const queuedAt = !entry || changedVenue ? now : entry.queuedAt;
      entry = { uid, venue, nickname: normalizeNickname(nickname), status: 'queued', roomId: null, claimToken: null, queuedAt };
      await this.repo.queueUpsert(entry);
    }

    const claimToken = this.uuid();
    const claimed = await this.repo.queueClaimGroup(venue, MATCH_GROUP_SIZE, now, MATCH_MAX_WAIT_MS, MATCH_GROUP_MS, claimToken);
    if (claimed.length === 0) {
      const fresh = await this.repo.queueGet(uid);
      const qSize = await this.repo.queueCount(venue);
      return {
        ok: true,
        matched: false,
        inQueue: fresh?.status === 'queued',
        queueSize: qSize,
        waitedMs: Math.max(0, now - (fresh?.queuedAt ?? entry.queuedAt)),
      };
    }

    // 用被认领的一组玩家一次性构建「已开局」的房间文档并插入
    for (let attempt = 0; attempt < 6; attempt++) {
      const first = claimed[0]!;
      let doc = createRoomDoc({
        roomId: this.uuid(),
        code: this.code(),
        venue,
        hostUid: first.uid,
        hostNickname: first.nickname,
        seed: this.seed(),
        publicSeed: this.seed(),
        now,
      });
      for (const other of claimed.slice(1)) {
        const j = joinRoomDoc(doc, other.uid, other.nickname, now);
        if (j.ok) doc = j.doc;
      }
      const started = startRoomMatch(doc, first.uid, now);
      if (!started.ok) {
        await this.repo.queueReleaseClaim(claimed.map((c) => c.uid), claimToken);
        return { ok: false, error: '开局失败，请重新匹配' };
      }
      const finalDoc: MpDoc = { ...started.doc, version: 0 };
      const created = await this.repo.create(finalDoc);
      if (created === 'ok') {
        await this.repo.queueBindRoom(claimed.map((c) => c.uid), claimToken, finalDoc.roomId);
        const saved = await this.repo.get(finalDoc.roomId);
        if (saved) {
          // 本次轮询可能只是触发了更早一批玩家成团；不要把别人的房间返回给触发者。
          if (saved.seats.some((seat) => seat.uid === uid)) {
            const mySnap = this.snapshotFor(saved, uid);
            return { ok: true, matched: true, roomId: saved.roomId, code: saved.code, snapshot: mySnap, queueSize: 0, waitedMs: 0 };
          }

          // 另一名并发轮询者也可能已将当前玩家分配到另一间房，优先确认其真实归属。
          const ownEntry = await this.repo.queueGet(uid);
          if (ownEntry?.status === 'matched' && ownEntry.roomId) {
            const ownRoom = await this.repo.get(ownEntry.roomId);
            if (ownRoom?.seats.some((seat) => seat.uid === uid)) {
              return {
                ok: true,
                matched: true,
                roomId: ownRoom.roomId,
                code: ownRoom.code,
                snapshot: this.snapshotFor(ownRoom, uid),
                queueSize: 0,
                waitedMs: 0,
              };
            }
          }

          const queueSize = await this.repo.queueCount(venue);
          return {
            ok: true,
            matched: false,
            inQueue: ownEntry?.status === 'queued' || ownEntry?.status === 'matching',
            queueSize,
            waitedMs: Math.max(0, now - (ownEntry?.queuedAt ?? entry.queuedAt)),
          };
        }
      }
    }
    await this.repo.queueReleaseClaim(claimed.map((c) => c.uid), claimToken);
    return { ok: false, error: '匹配房间创建繁忙，请稍候' };
  }

  async matchCancel(uid: string): Promise<{ ok: boolean; matched?: boolean; roomId?: string; snapshot?: MpSnapshot }> {
    await this.repo.queueCancel(uid);
    const q = await this.repo.queueGet(uid);
    if (q && q.status === 'matched' && q.roomId) {
      const room = await this.repo.get(q.roomId);
      if (room && room.seats.some((s) => s.uid === uid)) {
        return { ok: true, matched: true, roomId: room.roomId, snapshot: this.snapshotFor(room, uid) };
      }
    }
    return { ok: true, matched: false };
  }

  /* ==================== 轻联机挑战与排行榜 ==================== */

  async createChallenge(uid: string, venue: VenueId): Promise<{ ok: boolean; error?: string; challenge?: MpChallengeDoc }> {
    const now = this.now();
    for (let attempt = 0; attempt < 10; attempt++) {
      const code = roomCodeFromBytes(this.secureRandomBytes(8), 8);
      const doc: MpChallengeDoc = {
        id: this.uuid(),
        code,
        kind: 'custom',
        venue,
        seed: this.seed(),
        createdBy: uid,
        createdAt: now,
      };
      const r = await this.repo.challengeCreate(doc);
      if (r === 'ok') return { ok: true, challenge: doc };
    }
    return { ok: false, error: '挑战码生成冲突，请重试' };
  }

  /** 今日官方轻联机挑战（UTC+8 日期种子，全站同一盲盒） */
  async getDailyChallenge(nowMs?: number): Promise<MpChallengeDoc> {
    const now = nowMs ?? this.now();
    const utc8 = new Date(now + 8 * 3_600_000);
    const dayStr = utc8.toISOString().slice(0, 10).replace(/-/g, '');
    const code = `DAY${dayStr}`;
    const existing = await this.repo.challengeGetByCode(code);
    if (existing) return existing;
    const doc: MpChallengeDoc = {
      id: `daily-${dayStr}`,
      code,
      kind: 'daily',
      venue: 'mass',
      seed: dailySeed(`${dayStr.slice(0, 4)}-${dayStr.slice(4, 6)}-${dayStr.slice(6, 8)}`),
      createdBy: 'system',
      createdAt: now,
    };
    const r = await this.repo.challengeCreate(doc);
    if (r === 'ok') return doc;
    return (await this.repo.challengeGetByCode(code)) ?? doc;
  }

  private parseChallengeCode(raw: string): string {
    const s = (raw || '').trim();
    const m = s.match(/[?&]challenge=([A-Za-z0-9]+)/i);
    const code = (m ? m[1]! : s).toUpperCase();
    return code;
  }

  async getChallengeByInput(raw: string): Promise<{ ok: boolean; error?: string; challenge?: MpChallengeDoc }> {
    const code = this.parseChallengeCode(raw);
    if (!code) return { ok: false, error: '请输入挑战码或粘贴挑战链接' };
    const ch = await this.repo.challengeGetByCode(code);
    if (!ch) return { ok: false, error: `挑战 ${code} 不存在` };
    return { ok: true, challenge: ch };
  }

  async submitChallenge(
    uid: string,
    rawCode: string,
    nickname: string,
    decisions: unknown,
  ): Promise<{ ok: boolean; error?: string; net?: number; bestNet?: number; isNewBest?: boolean; rank?: number; board?: MpLeaderboardItem[]; challenge?: MpChallengeDoc }> {
    const found = await this.getChallengeByInput(rawCode);
    if (!found.ok || !found.challenge) return { ok: false, error: found.error ?? '挑战不存在' };
    const ch = found.challenge;
    const replay = replayChallenge(ch.venue, ch.seed, decisions);
    if (!replay.ok || replay.net === undefined) {
      // 失败时不返回任何真值/分数线索
      return { ok: false, error: replay.error ?? '成绩校验未通过' };
    }
    const row: MpScoreRow = {
      challengeId: ch.id,
      uid,
      nickname: normalizeNickname(nickname),
      net: replay.net,
      pricePaid: replay.pricePaid ?? 0,
      boxValue: replay.boxValue ?? 0,
      winner: Boolean(replay.winner),
      decisionCount: replay.decisionCount ?? 0,
      updatedAt: this.now(),
    };
    const rec = await this.repo.challengeRecordScore(row);
    const boardRes = await this.getChallengeBoard(uid, rawCode);
    const meInBoard = boardRes.board?.find((x) => x.isMe);
    return {
      ok: true,
      net: replay.net,
      bestNet: rec.bestNet,
      isNewBest: rec.isNewBest,
      rank: meInBoard?.rank ?? boardRes.rank ?? boardRes.totalCount ?? 1,
      board: boardRes.board ?? [],
      challenge: ch,
    };
  }

  async getChallengeBoard(
    uid: string,
    rawCode: string,
  ): Promise<{ ok: boolean; error?: string; challenge?: MpChallengeDoc; board: MpLeaderboardItem[]; totalCount?: number; myBestNet?: number | null; rank?: number }> {
    const found = await this.getChallengeByInput(rawCode);
    if (!found.ok || !found.challenge) return { ok: false, error: found.error ?? '挑战不存在', board: [] };
    const ch = found.challenge;
    // 拉取当前仓储支持的前 500 条：界面只展示前 50，但个人名次按完整已加载序列计算。
    const rows = sortScoresDesc(await this.repo.challengeTopScores(ch.id, 500));
    const myIndex = rows.findIndex((row) => row.uid === uid);
    const board: MpLeaderboardItem[] = rows.slice(0, 50).map((r, i) => ({
      rank: i + 1,
      nickname: r.nickname,
      net: r.net,
      pricePaid: r.pricePaid,
      boxValue: r.boxValue,
      winner: r.winner,
      isMe: r.uid === uid,
    }));
    const mine = rows.find((r) => r.uid === uid);
    return {
      ok: true,
      challenge: ch,
      board,
      totalCount: rows.length,
      myBestNet: mine ? mine.net : null,
      ...(myIndex >= 0 ? { rank: myIndex + 1 } : {}),
    };
  }
}
