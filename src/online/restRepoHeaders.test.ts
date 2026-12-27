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
