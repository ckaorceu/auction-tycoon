import { describe, expect, it, vi } from 'vitest';
import { roomCodeFromBytes } from './mpFlow';
import { MemoryMpRepository } from './memoryRepo';
import { RoomService } from './roomService';

describe('多人模式安全随机数', () => {
  it('房间码、房间种子与挑战码均使用可注入的随机字节源', async () => {
    const repo = new MemoryMpRepository();
    const requests: number[] = [];
    let sequence = 0;
    const service = new RoomService(repo, {
      now: () => 1_800_000_000_000,
      uuid: () => 'test-uuid',
      randomBytes: (length) => {
        requests.push(length);
        sequence += 1;
        return new Uint8Array(length).fill(sequence);
      },
    });

    const created = await service.createRoom('owner', 'mass', '房主');
    expect(created.ok).toBe(true);
    expect(created.code).toHaveLength(6);
    const room = await repo.get(created.roomId!);
    expect(room?.gameSeed).toBe(0x02020202);
    expect(room?.publicSeed).toBe(0x03030303);

    const challenge = await service.createChallenge('owner', 'mass');
    expect(challenge.ok).toBe(true);
    expect(challenge.challenge?.code).toHaveLength(8);
    expect(challenge.challenge?.seed).toBe(0x05050505);
    expect(requests).toEqual([6, 4, 4, 8, 4]);
  });

  it('拒绝长度不足的随机数据，不能用默认字符静默补齐房间码', () => {
    expect(() => roomCodeFromBytes(new Uint8Array(5), 6)).toThrow(RangeError);
    expect(() => roomCodeFromBytes(new Uint8Array(6), 0)).toThrow(RangeError);
    expect(() => roomCodeFromBytes(new Uint8Array(6), 1.5)).toThrow(RangeError);
  });

  it('随机字节源返回错误长度时拒绝创建房间', async () => {
    const service = new RoomService(new MemoryMpRepository(), {
      uuid: () => 'test-uuid',
      randomBytes: (length) => new Uint8Array(Math.max(0, length - 1)),
    });

    await expect(service.createRoom('owner', 'mass', '房主')).rejects.toThrow('安全随机数源返回无效数据');
  });
  it('没有 Web Crypto 且未注入测试随机源时失败关闭，不回退到 Math.random', async () => {
    vi.stubGlobal('crypto', undefined as unknown as Crypto);
    try {
      const service = new RoomService(new MemoryMpRepository(), {
        uuid: () => 'test-uuid',
      });
      await expect(service.createRoom('owner', 'mass', '房主')).rejects.toThrow(
        '当前运行环境不支持安全随机数，无法创建联机标识',
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('没有 randomUUID 时用安全随机字节构造符合 UUID v4 格式的房间 ID', async () => {
    vi.stubGlobal('crypto', undefined as unknown as Crypto);
    try {
      const service = new RoomService(new MemoryMpRepository(), {
        now: () => 1_800_000_000_000,
        randomBytes: (length) => new Uint8Array(length).fill(0xab),
      });
      const created = await service.createRoom('owner', 'mass', '房主');
      expect(created.ok).toBe(true);
      expect(created.roomId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
