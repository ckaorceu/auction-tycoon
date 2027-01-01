import { describe, expect, it } from 'vitest';
import { MemoryMpRepository } from './memoryRepo';
import { RoomService } from './roomService';
import { handleMpRequest } from './apiHandler';

describe('联机 API 场次白名单', () => {
  it('拒绝原型继承属性作为场次，避免创建不可用房间/匹配/挑战', async () => {
    for (const op of ['create', 'matchStart', 'challengeCreate'] as const) {
      const service = new RoomService(new MemoryMpRepository(), {
        now: () => 1_800_000_000_000,
        uuid: () => 'test-room-id',
        randomBytes: (length) => new Uint8Array(length).fill(1),
      });
      const result = await handleMpRequest(service, 'user-1', { op, venue: 'toString' });
      expect(result).toEqual({ ok: false, error: '场次不存在' });
    }
  });

  it('缺少场次时仍使用默认大众场', async () => {
    const service = new RoomService(new MemoryMpRepository(), {
      now: () => 1_800_000_000_000,
      uuid: () => 'test-room-id',
      randomBytes: (length) => new Uint8Array(length).fill(1),
    });
    const result = await handleMpRequest(service, 'user-1', { op: 'create' });
    expect(result.ok).toBe(true);
    expect(result.snapshot?.meta.venue).toBe('mass');
  });
});
