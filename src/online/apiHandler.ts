import { VENUE_IDS, VENUES } from '../engine/constants';
import type { VenueId } from '../engine/types';
import type { RoomService } from './roomService';
import type { MpActionType, MpApiRequest, MpApiResponse } from './mpTypes';

const VALID_ACTIONS = new Set<MpActionType>([
  'startClues',
  'buyPersonal',
  'skipPersonal',
  'earlyBid',
  'continueShared',
  'ackEarly',
  'clueBid',
  'finalBid',
  'finalPass',
  'finalExit',
  'revealReady',
]);

function isVenueId(value: unknown): value is VenueId {
  return typeof value === 'string' && (VENUE_IDS as readonly string[]).includes(value);
}

/** Edge Function 业务路由（纯函数式封装 RoomService，方便本地直接测） */
export async function handleMpRequest(service: RoomService, uid: string, raw: unknown): Promise<MpApiResponse> {
  if (!uid) return { ok: false, error: '未登录或登录已过期' };
  if (!raw || typeof raw !== 'object') return { ok: false, error: '请求格式错误' };
  const req = raw as Partial<MpApiRequest>;
  const op = req.op;

  try {
    switch (op) {
      case 'create': {
        const venueRaw: unknown = req.venue ?? 'mass';
        if (!isVenueId(venueRaw)) return { ok: false, error: '场次不存在' };
        const venue = venueRaw;
        const r = await service.createRoom(uid, venue, String(req.nickname ?? '').slice(0, 24));
        return toApi(r);
      }
      case 'join': {
        const code = String(req.code ?? '').slice(0, 12);
        const r = await service.joinRoom(uid, code, String(req.nickname ?? '').slice(0, 24));
        return toApi(r);
      }
      case 'start': {
        if (!req.roomId) return { ok: false, error: '缺少房间 ID' };
        return toApi(await service.startMatch(uid, String(req.roomId)));
      }
      case 'action': {
        if (!req.roomId) return { ok: false, error: '缺少房间 ID' };
        const type = req.type as MpActionType;
        if (!VALID_ACTIONS.has(type)) return { ok: false, error: '非法操作类型' };
        const payload = req.payload && typeof req.payload === 'object' ? (req.payload as Record<string, unknown>) : {};
        return toApi(await service.performAction(uid, String(req.roomId), type, payload));
      }
      case 'tick': {
        if (!req.roomId) return { ok: false, error: '缺少房间 ID' };
        const r = await service.tick(uid, String(req.roomId));
        return {
          ok: r.ok,
          error: r.error,
          roomId: r.roomId,
          code: r.code,
          changed: Boolean(r.changed),
          currentVersion: r.currentVersion,
          snapshot: r.changed ? r.snapshot : undefined,
        };
      }
      case 'state': {
        if (!req.roomId) return { ok: false, error: '缺少房间 ID' };
        return toApi(await service.fetchState(uid, String(req.roomId)));
      }
      case 'rematch': {
        if (!req.roomId) return { ok: false, error: '缺少房间 ID' };
        return toApi(await service.rematch(uid, String(req.roomId)));
      }
      case 'leave': {
        if (!req.roomId) return { ok: false, error: '缺少房间 ID' };
        return toApi(await service.leaveRoom(uid, String(req.roomId)));
      }
      case 'matchStart':
      case 'matchPoll': {
        const venueRaw: unknown = req.venue ?? 'mass';
        if (!isVenueId(venueRaw)) return { ok: false, error: '场次不存在' };
        const venue = venueRaw;
        const r = await service.matchPoll(uid, venue, String(req.nickname ?? '').slice(0, 24), { forceNew: op === 'matchStart' });
        return { ...r } as MpApiResponse;
      }
      case 'matchCancel': {
        return (await service.matchCancel(uid)) as MpApiResponse;
      }
      case 'challengeCreate': {
        const venueRaw: unknown = req.venue ?? 'mass';
        if (!isVenueId(venueRaw)) return { ok: false, error: '场次不存在' };
        const venue = venueRaw;
        return (await service.createChallenge(uid, venue)) as MpApiResponse;
      }
      case 'challengeDaily': {
        const ch = await service.getDailyChallenge();
        return { ok: true, challenge: ch };
      }
      case 'challengeInfo': {
        return (await service.getChallengeByInput(String(req.code ?? ''))) as MpApiResponse;
      }
      case 'challengeSubmit': {
        return (await service.submitChallenge(uid, String(req.code ?? ''), String(req.nickname ?? ''), req.decisions)) as MpApiResponse;
      }
      case 'challengeBoard': {
        return (await service.getChallengeBoard(uid, String(req.code ?? ''))) as MpApiResponse;
      }
      default:
        return { ok: false, error: '未知接口操作' };
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '服务器处理异常' };
  }
}

function toApi(r: { ok: boolean; error?: string; roomId?: string; code?: string; snapshot?: unknown; changed?: boolean }): MpApiResponse {
  return { ok: r.ok, error: r.error, roomId: r.roomId, code: r.code, snapshot: r.snapshot as MpApiResponse['snapshot'], changed: r.changed };
}
