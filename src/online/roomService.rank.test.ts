import { describe, expect, it } from 'vitest';
import { MemoryMpRepository } from './memoryRepo';
import { RoomService } from './roomService';

describe('轻联机排行榜个人名次', () => {
  it('显示前 50 名时仍能返回第 51 至 500 名玩家的真实名次', async () => {
    const repo = new MemoryMpRepository();
    const service = new RoomService(repo, {
      now: () => 1_800_000_000_000,
      uuid: () => 'rank-test-id',
      randomBytes: (length) => new Uint8Array(length).fill(7),
    });
    const created = await service.createChallenge('creator', 'mass');
    expect(created.ok).toBe(true);
    const challenge = created.challenge!;

    for (let i = 1; i <= 60; i++) {
      await repo.challengeRecordScore({
        challengeId: challenge.id,
        uid: `user-${i}`,
        nickname: `玩家${i}`,
        net: 100_000 - i,
        pricePaid: 0,
        boxValue: 0,
        winner: false,
        decisionCount: 0,
        updatedAt: i,
      });
    }

    const result = await service.getChallengeBoard('user-60', challenge.code);
    expect(result.board).toHaveLength(50);
    expect(result.board.some((row) => row.isMe)).toBe(false);
    expect(result.rank).toBe(60);
  });

  it('当前用户不在已加载的前 500 条记录时不伪造名次', async () => {
    const repo = new MemoryMpRepository();
    const service = new RoomService(repo, {
      now: () => 1_800_000_000_000,
      uuid: () => 'rank-test-id',
      randomBytes: (length) => new Uint8Array(length).fill(7),
    });
    const created = await service.createChallenge('creator', 'mass');
    const challenge = created.challenge!;

    for (let i = 1; i <= 501; i++) {
      await repo.challengeRecordScore({
        challengeId: challenge.id,
        uid: `user-${i}`,
        nickname: `玩家${i}`,
        net: 1_000_000 - i,
        pricePaid: 0,
        boxValue: 0,
        winner: false,
        decisionCount: 0,
        updatedAt: i,
      });
    }

    const result = await service.getChallengeBoard('not-ranked', challenge.code);
    expect(result.rank).toBeUndefined();
  });
});
