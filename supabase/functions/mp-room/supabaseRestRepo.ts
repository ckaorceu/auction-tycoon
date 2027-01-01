import type { MpRepository } from '../../../src/online/mpRepository';
import type { MpChallengeDoc, MpDoc, MpQueueEntry, MpScoreRow } from '../../../src/online/mpTypes';
import type { VenueId } from '../../../src/engine/types';
import { isOnlineSeat } from '../../../src/online/mpFlow';
import type { MpSeatPublic } from '../../../src/online/mpTypes';

/** Edge Function 内通过 PostgREST 与原子 RPC（service_role）访问数据库的仓库 */
export class SupabaseRestRepo implements MpRepository {
  constructor(
    private supabaseUrl: string,
    private serviceRoleKey: string,
  ) {}

  private headers(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = {
      apikey: this.serviceRoleKey,
      'Content-Type': 'application/json',
    };
    // 新版 sb_secret_ 不是 JWT，放 Authorization: Bearer 会被 PostgREST 当 JWT 解析而报 401；
    // 官方要求只放 apikey 请求头（旧版 service_role JWT 仍需同时放 Bearer）。
    if (!this.serviceRoleKey.startsWith('sb_')) {
      headers.Authorization = `Bearer ${this.serviceRoleKey}`;
    }
    return { ...headers, ...(extra ?? {}) };
  }

  private async rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const res = await fetch(`${this.supabaseUrl}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(args),
    });
    const text = await res.text();
    if (!res.ok) {
      let msg = text;
      try {
        const obj = JSON.parse(text) as { code?: string; message?: string };
        msg = `${obj.code ?? "ERR"}: ${obj.message || text}`;
      } catch {
        // plain text
      }
      throw new Error(`${fn}: ${msg}`);
    }
    return (text ? JSON.parse(text) : null) as T;
  }

  private async rest<T>(path: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', body?: unknown, prefer?: string): Promise<T> {
    const res = await fetch(`${this.supabaseUrl}/rest/v1/${path}`, {
      method,
      headers: this.headers(prefer ? { Prefer: prefer } : undefined),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`PostgREST ${method} ${path}: HTTP ${res.status} ${text.slice(0, 200)}`);
    return (text ? JSON.parse(text) : null) as T;
  }

  private async rows(path: string): Promise<Record<string, unknown>[]> {
    const data = await this.rest<unknown>(path, 'GET');
    if (!Array.isArray(data) || data.some((row) => !row || typeof row !== 'object' || Array.isArray(row))) {
      throw new Error(`PostgREST GET ${path}: 响应不是有效的数据行数组`);
    }
    return data as Record<string, unknown>[];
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
    return { id: doc.roomId, code: doc.code, venue: doc.venue, status: doc.status, phase: doc.phase, host_uid: doc.hostUid, seats_public: seatsPublic };
  }

  async create(doc: MpDoc): Promise<'ok' | 'code-taken'> {
    try {
      await this.rpc('mp_create_room_tx', { p_doc: { ...doc, version: 0 }, p_meta: this.metaOf(doc) });
      return 'ok';
    } catch (e) {
      if (e instanceof Error && e.message.includes('23505')) return 'code-taken';
      throw e;
    }
  }

  async findByCode(code: string): Promise<MpDoc | null> {
    return (await this.rpc<MpDoc | null>('mp_find_room_by_code', { p_code: code })) ?? null;
  }

  async get(roomId: string): Promise<MpDoc | null> {
    return (await this.rpc<MpDoc | null>('mp_read_room_doc', { p_room_id: roomId })) ?? null;
  }

  async commit(roomId: string, expectedVersion: number, nextDoc: MpDoc): Promise<boolean> {
    const data = await this.rpc<number>('mp_commit_room_state', {
      p_room_id: roomId,
      p_expected_version: expectedVersion,
      p_doc: nextDoc,
      p_meta: this.metaOf(nextDoc),
    });
    return data === expectedVersion + 1;
  }

  async touchHeartbeat(roomId: string, seat: number, nowMs: number): Promise<void> {
    await this.rpc('mp_touch_heartbeat', { p_room_id: roomId, p_seat: seat, p_now: nowMs });
  }

  /* ---------------- 匹配队列 ---------------- */

  private entryToRow(e: MpQueueEntry) {
    return {
      uid: e.uid,
      venue: e.venue,
      nickname: e.nickname,
      status: e.status,
      room_id: e.roomId,
      claim_token: e.claimToken,
      queued_at: e.queuedAt,
      updated_at: Date.now(),
    };
  }

  private rowToEntry(r: Record<string, unknown>): MpQueueEntry {
    return {
      uid: String(r.uid),
      venue: r.venue as VenueId,
      nickname: String(r.nickname),
      status: r.status as MpQueueEntry['status'],
      roomId: (r.room_id as string | null) ?? null,
      claimToken: (r.claim_token as string | null) ?? null,
      queuedAt: Number(r.queued_at),
    };
  }

  async queueUpsert(entry: MpQueueEntry): Promise<void> {
    await this.rest('mp_match_queue', 'POST', this.entryToRow(entry), 'resolution=merge-duplicates,return=minimal');
  }

  async queueGet(uid: string): Promise<MpQueueEntry | null> {
    const rows = await this.rows(`mp_match_queue?uid=eq.${encodeURIComponent(uid)}&limit=1`);
    return rows.length > 0 ? this.rowToEntry(rows[0]!) : null;
  }

  async queueCancel(uid: string, includeMatched = false): Promise<void> {
    const statusQuery = includeMatched ? '' : '&status=neq.matched';
    await this.rest<null>(`mp_match_queue?uid=eq.${encodeURIComponent(uid)}${statusQuery}`, 'DELETE');
  }

  async queueCount(venue: VenueId): Promise<number> {
    const rows = await this.rows(`mp_match_queue?venue=eq.${venue}&status=eq.queued&select=uid`);
    return rows.length;
  }

  async queueClaimGroup(venue: VenueId, maxCount: number, now: number, maxWaitMs: number, groupMs: number, claimToken: string): Promise<MpQueueEntry[]> {
    const rows = await this.rpc<Record<string, unknown>[]>('mp_queue_claim', {
      p_venue: venue,
      p_max_count: maxCount,
      p_now_ms: now,
      p_max_wait_ms: maxWaitMs,
      p_group_ms: groupMs,
      p_claim_token: claimToken,
    });
    return (rows ?? []).map((r) => this.rowToEntry(r));
  }

  async queueBindRoom(uids: string[], claimToken: string, roomId: string): Promise<void> {
    await this.rpc('mp_queue_bind_room', { p_uids: uids, p_claim_token: claimToken, p_room_id: roomId });
  }

  async queueReleaseClaim(uids: string[], claimToken: string): Promise<void> {
    await this.rpc('mp_queue_release_claim', { p_uids: uids, p_claim_token: claimToken });
  }

  /* ---------------- 轻联机挑战与排行榜 ---------------- */

  async challengeCreate(doc: MpChallengeDoc): Promise<'ok' | 'code-taken'> {
    const res = await fetch(`${this.supabaseUrl}/rest/v1/mp_challenges`, {
      method: 'POST',
      headers: this.headers({ Prefer: 'return=minimal' }),
      body: JSON.stringify({
        id: doc.id,
        code: doc.code,
        kind: doc.kind,
        venue: doc.venue,
        seed: doc.seed,
        created_by: doc.createdBy,
        created_at: doc.createdAt,
      }),
    });
    if (res.status === 409) return 'code-taken';
    if (!res.ok) throw new Error(`创建挑战失败 HTTP ${res.status}`);
    return 'ok';
  }

  async challengeGetByCode(code: string): Promise<MpChallengeDoc | null> {
    const rows = await this.rows(`mp_challenges?code=eq.${encodeURIComponent(code.toUpperCase())}&limit=1`);
    if (rows.length === 0) return null;
    const r = rows[0]!;
    return {
      id: String(r.id),
      code: String(r.code),
      kind: r.kind as MpChallengeDoc['kind'],
      venue: r.venue as VenueId,
      seed: Number(r.seed),
      createdBy: String(r.created_by),
      createdAt: Number(r.created_at),
    };
  }

  async challengeRecordScore(row: MpScoreRow): Promise<{ bestNet: number; isNewBest: boolean }> {
    return await this.rpc<{ bestNet: number; isNewBest: boolean }>('mp_record_challenge_score', {
      p_challenge_id: row.challengeId,
      p_uid: row.uid,
      p_nickname: row.nickname,
      p_net: row.net,
      p_price_paid: row.pricePaid,
      p_box_value: row.boxValue,
      p_winner: row.winner,
      p_decisions: row.decisionCount,
      p_now_ms: row.updatedAt,
    });
  }

  async challengeTopScores(challengeId: string, limit: number): Promise<MpScoreRow[]> {
    const rows = await this.rows(
      `mp_challenge_scores?challenge_id=eq.${encodeURIComponent(challengeId)}&order=net.desc,updated_at.asc,user_uid.asc&limit=${Math.max(1, Math.min(500, limit))}`,
    );
    return (rows ?? []).map((r) => ({
      challengeId: String(r.challenge_id),
      uid: String(r.user_uid),
      nickname: String(r.nickname),
      net: Number(r.net),
      pricePaid: Number(r.price_paid),
      boxValue: Number(r.box_value),
      winner: Boolean(r.winner),
      decisionCount: Number(r.decision_count),
      updatedAt: Number(r.updated_at),
    }));
  }

  async challengeLeaderboard(challengeId: string, uid: string) {
    return await this.rpc<import('../../../src/online/mpTypes').MpLeaderboardSnapshot>('mp_challenge_leaderboard', {
      p_challenge_id: challengeId,
      p_uid: uid,
    });
  }
}
