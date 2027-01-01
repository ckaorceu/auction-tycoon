import { describe, expect, it } from 'vitest';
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
});
