import type { MpRepository } from './roomService';
import type { MpDoc } from './mpTypes';

const LS_KEY = 'auction-mp-local-demo-rooms-v1';

function readAll(): Record<string, MpDoc> {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, MpDoc>) : {};
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, MpDoc>): void {
  localStorage.setItem(LS_KEY, JSON.stringify(all));
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/**
 * 本地演示仓库：跨标签共享 localStorage，用 Web Locks 做跨标签原子 CAS。
 * 只在「本地演示模式」（未配置 VITE_SUPABASE_* 时显式进入）使用，绝不用于正式联机。
 */
export class LocalStorageDemoRepo implements MpRepository {
  onCommitted: ((roomId: string, version: number) => void) | null = null;

  private async locked<T>(fn: () => T | Promise<T>): Promise<T> {
    const nav = navigator as Navigator & { locks?: { request(name: string, cb: () => Promise<T>): Promise<T> } };
    if (nav.locks) return nav.locks.request('auction-mp-demo-repo-lock', fn);
    return fn();
  }

  async create(doc: MpDoc): Promise<'ok' | 'code-taken'> {
    return this.locked(() => {
      const all = readAll();
      if (Object.values(all).some((r) => r.code === doc.code && r.status !== 'closed')) return 'code-taken';
      const stored = clone({ ...doc, version: 0 });
      all[doc.roomId] = stored;
      writeAll(all);
      return 'ok';
    });
  }

  async findByCode(code: string): Promise<MpDoc | null> {
    const upper = code.toUpperCase();
    const match = Object.values(readAll())
      .filter((r) => r.code === upper && r.status !== 'closed')
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    return match ? clone(match) : null;
  }

  async get(roomId: string): Promise<MpDoc | null> {
    const d = readAll()[roomId];
    return d ? clone(d) : null;
  }

  async commit(roomId: string, expectedVersion: number, nextDoc: MpDoc): Promise<boolean> {
    const ok = await this.locked(() => {
      const all = readAll();
      const cur = all[roomId];
      if (!cur || cur.version !== expectedVersion) return false;
      const stored = clone({ ...nextDoc, version: expectedVersion + 1 });
      all[roomId] = stored;
      writeAll(all);
      return true;
    });
    if (ok) this.onCommitted?.(roomId, expectedVersion + 1);
    return ok;
  }

  async touchHeartbeat(roomId: string, seat: number, nowMs: number): Promise<void> {
    await this.locked(() => {
      const all = readAll();
      const cur = all[roomId];
      if (!cur) return;
      cur.seats = cur.seats.map((s) => (s.seat === seat ? { ...s, lastSeenAt: nowMs } : s));
      writeAll(all);
    });
  }
}
