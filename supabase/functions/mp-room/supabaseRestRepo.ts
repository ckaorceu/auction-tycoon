import type { MpRepository } from '../../../src/online/roomService';
import type { MpDoc, MpSeatPublic } from '../../../src/online/mpTypes';
import { isOnlineSeat } from '../../../src/online/mpFlow';

/** Edge Function 内通过 PostgREST RPC（service_role）访问数据库的原子仓库 */
export class SupabaseRestRepo implements MpRepository {
  constructor(
    private supabaseUrl: string,
    private serviceRoleKey: string,
  ) {}

  private async rpc<T>(fn: string, args: Record<string, unknown>): Promise<{ data: T | null; error: { code?: string; message?: string } | null }> {
    const res = await fetch(`${this.supabaseUrl}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: {
        apikey: this.serviceRoleKey,
        Authorization: `Bearer ${this.serviceRoleKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
    });
    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    if (!res.ok) {
      const errObj = (body && typeof body === 'object' ? body : {}) as { code?: string; message?: string };
      return { data: null, error: { code: errObj.code, message: errObj.message ?? text } };
    }
    return { data: body as T, error: null };
  }

  private metaOf(doc: MpDoc) {
    const now = Date.now();
    const seatsPublic: MpSeatPublic[] = doc.seats.map((s) => ({
      seat: s.seat,
      playerId: s.playerId,
      nickname: s.nickname || (s.isHuman ? `玩家${s.seat}` : `AI 席位 ${s.seat}`),
      isHuman: s.isHuman,
      occupied: doc.status === 'waiting' ? s.uid !== null : Boolean(doc.game?.players.some((p) => p.id === s.playerId)),
      online: !s.isHuman ? true : isOnlineSeat(s, now),
      isHost: s.playerId === doc.hostPlayerId,
    }));
    return {
      id: doc.roomId,
      code: doc.code,
      venue: doc.venue,
      status: doc.status,
      phase: doc.phase,
      host_uid: doc.hostUid,
      seats_public: seatsPublic,
    };
  }

  async create(doc: MpDoc): Promise<'ok' | 'code-taken'> {
    const { error } = await this.rpc('mp_create_room_tx', { p_doc: { ...doc, version: 0 }, p_meta: this.metaOf(doc) });
    if (!error) return 'ok';
    if (error.code === '23505') return 'code-taken';
    throw new Error(error.message || '创建房间失败');
  }

  async findByCode(code: string): Promise<MpDoc | null> {
    const { data, error } = await this.rpc<MpDoc | null>('mp_find_room_by_code', { p_code: code });
    if (error) throw new Error(error.message || '查询房间失败');
    return data ?? null;
  }

  async get(roomId: string): Promise<MpDoc | null> {
    const { data, error } = await this.rpc<MpDoc | null>('mp_read_room_doc', { p_room_id: roomId });
    if (error) throw new Error(error.message || '读取房间失败');
    return data ?? null;
  }

  async commit(roomId: string, expectedVersion: number, nextDoc: MpDoc): Promise<boolean> {
    const { data, error } = await this.rpc<number>('mp_commit_room_state', {
      p_room_id: roomId,
      p_expected_version: expectedVersion,
      p_doc: nextDoc,
      p_meta: this.metaOf(nextDoc),
    });
    if (error) throw new Error(error.message || '提交房间状态失败');
    return typeof data === 'number' && data === expectedVersion + 1;
  }

  async touchHeartbeat(roomId: string, seat: number, nowMs: number): Promise<void> {
    await this.rpc('mp_touch_heartbeat', { p_room_id: roomId, p_seat: seat, p_now: nowMs });
  }
}
