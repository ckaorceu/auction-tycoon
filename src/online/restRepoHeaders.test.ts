import { afterEach, describe, expect, it, vi } from 'vitest';
import { SupabaseRestRepo } from '../../supabase/functions/mp-room/supabaseRestRepo';
import type { MpDoc } from './mpTypes';

const doc = {
  roomId: 'r1',
  code: 'ABCDEFGH',
  venue: 'mass',
  status: 'waiting',
  phase: 'lobby',
  hostUid: 'u1',
  hostPlayerId: 'p1',
  seats: [{ seat: 1, uid: 'u1', playerId: 'p1', nickname: '甲', isHuman: true, lastSeenAt: Date.now() }],
  version: 0,
} as unknown as MpDoc;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SupabaseRestRepo 新版密钥请求头兼容', () => {
  it('sb_secret_ 密钥只放 apikey，不放 Authorization Bearer', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(null), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const repo = new SupabaseRestRepo('https://example.supabase.co', 'sb_secret_test_key_123');
    await repo.create(doc);

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const h = init.headers as Record<string, string>;
    expect(h.apikey).toBe('sb_secret_test_key_123');
    expect(h.Authorization).toBeUndefined();
  });

  it('旧版 service_role JWT 同时放 apikey 与 Authorization Bearer', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(null), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const repo = new SupabaseRestRepo('https://example.supabase.co', 'eyJhbGciOiJIUzI1NiJ9.fake.sig');
    await repo.create(doc);

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const h = init.headers as Record<string, string>;
    expect(h.apikey).toBe('eyJhbGciOiJIUzI1NiJ9.fake.sig');
    expect(h.Authorization).toBe('Bearer eyJhbGciOiJIUzI1NiJ9.fake.sig');
  });
});


describe('SupabaseRestRepo HTTP 错误处理', () => {
  it('队列、挑战和排行榜读取遇到非 2xx 响应时明确失败', async () => {
    const fetchMock = vi.fn(async () => new Response('database unavailable', { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);
    const repo = new SupabaseRestRepo('https://example.supabase.co', 'sb_secret_test_key_123');

    await expect(repo.queueGet('u1')).rejects.toThrow('HTTP 503');
    await expect(repo.queueCount('mass')).rejects.toThrow('HTTP 503');
    await expect(repo.challengeGetByCode('DAY20270101')).rejects.toThrow('HTTP 503');
    await expect(repo.challengeTopScores('challenge-1', 50)).rejects.toThrow('HTTP 503');
    await expect(repo.challengeLeaderboard('challenge-1', 'u1')).rejects.toThrow('mp_challenge_leaderboard');
    await expect(repo.queueCancel('u1')).rejects.toThrow('HTTP 503');
  });

  it('全量排行榜摘要通过受限 RPC 返回前 50、总数和真实名次', async () => {
    const payload = {
      rows: [{
        challengeId: 'challenge-1',
        uid: 'u1',
        nickname: '测试者',
        net: 12345,
        pricePaid: 500,
        boxValue: 1000,
        winner: true,
        decisionCount: 42,
        updatedAt: 1_800_000_000_000,
      }],
      totalCount: 801,
      myBestNet: 12345,
      myRank: 501,
    };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const repo = new SupabaseRestRepo('https://example.supabase.co', 'sb_secret_test_key_123');
    const result = await repo.challengeLeaderboard('challenge-1', 'u1');

    expect(result).toEqual(payload);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://example.supabase.co/rest/v1/rpc/mp_challenge_leaderboard');
    expect(JSON.parse(String(init.body))).toEqual({ p_challenge_id: 'challenge-1', p_uid: 'u1' });
  });

  it('队列读取拒绝非数组响应，避免把异常 JSON 当作正常空队列', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: 'not a row list' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const repo = new SupabaseRestRepo('https://example.supabase.co', 'sb_secret_test_key_123');

    await expect(repo.queueGet('u1')).rejects.toThrow('响应不是有效的数据行数组');
  });
});
