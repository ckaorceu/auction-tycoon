import type { MpRepository } from './roomService';
import type { MpDoc } from './mpTypes';

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** 纯内存 CAS 仓库（用于 Vitest 并发测试与本地无密钥演示） */
export class MemoryMpRepository implements MpRepository {
  private rooms = new Map<string, MpDoc>();
  private codes = new Map<string, string>();
  /** 测试可注入的并发冲突钩子（模拟两个请求同时写同一版本） */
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
}
