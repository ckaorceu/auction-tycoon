import type { VenueId } from '../engine/types';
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
import type { MpActionType, MpDoc, MpSnapshot } from './mpTypes';

/** 存储层抽象：生产接 Supabase RPC 事务 CAS，测试/本地预览接内存 CAS */
export interface MpRepository {
  create(doc: MpDoc): Promise<'ok' | 'code-taken'>;
  findByCode(code: string): Promise<MpDoc | null>;
  get(roomId: string): Promise<MpDoc | null>;
  /** 原子 CAS：仅当当前版本等于 expectedVersion 时写入并把版本置为 expectedVersion + 1 */
  commit(roomId: string, expectedVersion: number, nextDoc: MpDoc): Promise<boolean>;
  /** 仅刷心跳，不推进版本号、不触发全房广播 */
  touchHeartbeat(roomId: string, seat: number, nowMs: number): Promise<void>;
}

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

  private uuid(): string {
    if (this.deps.uuid) return this.deps.uuid();
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return `room-${Math.random().toString(36).slice(2)}-${Date.now()}`;
  }

  private code(): string {
    if (this.deps.randomBytes) return roomCodeFromBytes(this.deps.randomBytes(6));
    const bytes = new Uint8Array(6);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (let i = 0; i < 6; i++) bytes[i] = Math.floor(Math.random() * 256);
    return roomCodeFromBytes(bytes);
  }

  private seed(): number {
    return Math.floor(Math.random() * 1_000_000_000) + 1;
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
}
