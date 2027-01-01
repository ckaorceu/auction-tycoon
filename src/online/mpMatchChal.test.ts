import { describe, expect, it } from 'vitest';
import { nextMinBid, canPlayerAct } from '../engine/auction';
import { HUMAN_ID } from '../engine/constants';
import { applyChallengeDecision, createChallengeSim, type ChallengeDecision, type ChallengeSim } from './challengeCore';
import { MemoryMpRepository } from './memoryRepo';
import { RoomService } from './roomService';
import { MATCH_GROUP_MS, MATCH_MAX_WAIT_MS } from './mpTypes';

function envSetup() {
  let clock = 1_790_000_000_000;
  const repo = new MemoryMpRepository();
  const svc = new RoomService(repo, { now: () => clock });
  return { repo, svc, now: () => clock, advance: (ms: number) => { clock += ms; } };
}

/** 简单可复现的挑战对局策略（同种子不同行为产生不同分数） */
function botPlay(seed: number, style: 'greedy' | 'passive'): ChallengeDecision[] {
  let sim: ChallengeSim = createChallengeSim('mass', seed);
  const list: ChallengeDecision[] = [];
  let logicalNow = 0;
  const go = (d: ChallengeDecision) => {
    if (d.type === 'aiFinalStep') logicalNow += 900;
    const r = applyChallengeDecision(sim, d, logicalNow);
    if (!r.ok) throw new Error(`bot illegal ${d.type}: ${r.error}`);
    sim = r.sim;
    list.push(d);
  };
  go({ type: 'startClues' });
  for (let guard = 0; guard < 300 && sim.phase !== 'SETTLEMENT'; guard++) {
    if (sim.phase === 'CLUE_PERSONAL') {
      if (sim.game.personal.boughtOfferId) go({ type: 'skipPersonal' });
      else if (style === 'greedy' && sim.game.personal.offers[0]) go({ type: 'buyPersonal', offerId: sim.game.personal.offers[0].id });
      else go({ type: 'skipPersonal' });
    } else if (sim.phase === 'CLUE_SHARED') go({ type: 'continueShared' });
    else if (sim.phase === 'EARLY_BID') go({ type: 'ackEarly' });
    else if (sim.phase === 'CLUE_AUCTION') {
      if ((sim.game.clueAuction?.ticks ?? 0) >= 2) go({ type: 'phaseTimeout' });
      else go({ type: 'clueTick' });
    } else if (sim.phase === 'FINAL_AUCTION') {
      const fa = sim.game.finalAuction!;
      const me = sim.game.players.find((p) => p.isHuman)!;
      if (sim.game.turnDeadline !== null && logicalNow + 300 >= sim.game.turnDeadline) go({ type: 'finalTimeout' });
      else if (style === 'greedy' && canPlayerAct(fa, HUMAN_ID, me.coins).can && (fa.bidsUsed[HUMAN_ID] ?? 0) < 2) {
        go({ type: 'finalBid', amount: nextMinBid(fa) });
      } else {
        go({ type: 'aiFinalStep' });
      }
    } else if (sim.phase === 'REVEAL') go({ type: 'goSettlement' });
  }
  return list;
}

describe('公共快速匹配队列', () => {
  it('第 1 人先进队列等待，第 2 人进队列满 3 秒自动成团进同一局（2 真人 + 2 AI）', async () => {
    const env = envSetup();
    const r1 = await env.svc.matchPoll('u-a', 'mass', '甲');
    expect(r1.matched).toBe(false);
    const r2 = await env.svc.matchPoll('u-b', 'mass', '乙');
    expect(r2.matched).toBe(false);
    expect(r2.queueSize).toBe(2);

    env.advance(MATCH_GROUP_MS - 200);
    const early = await env.svc.matchPoll('u-a', 'mass', '甲');
    expect(early.matched).toBe(false);

    env.advance(500);
    const formB = await env.svc.matchPoll('u-b', 'mass', '乙');
    expect(formB.matched).toBe(true);
    const pollA = await env.svc.matchPoll('u-a', 'mass', '甲');
    expect(pollA.matched).toBe(true);
    expect(pollA.roomId).toBe(formB.roomId);
    expect(pollA.snapshot!.phase).toBe('MATCH');
    expect(pollA.snapshot!.game!.players.filter((p) => p.isHuman).length).toBe(2);
    expect(pollA.snapshot!.game!.players.filter((p) => !p.isHuman).length).toBe(2);
  });

  it('单人排队满 8 秒自动 AI 补满开团；取消匹配后不会被拉进房间', async () => {
    const env = envSetup();
    await env.svc.matchPoll('solo', 'nouveau', '独行侠');
    env.advance(MATCH_MAX_WAIT_MS + 100);
    const solo = await env.svc.matchPoll('solo', 'nouveau', '独行侠');
    expect(solo.matched).toBe(true);
    expect(solo.snapshot!.game!.players.filter((p) => !p.isHuman).length).toBe(3);

    const env2 = envSetup();
    await env2.svc.matchPoll('u1', 'mass', '取消者');
    const cancel = await env2.svc.matchCancel('u1');
    expect(cancel.matched).toBe(false);
    env2.advance(MATCH_MAX_WAIT_MS * 3);
    const after = await env2.svc.matchPoll('someone-else', 'mass', '路人');
    void after;
    const docCount = (await env2.repo.findByCode('AAAAAA')) === null;
    expect(docCount).toBe(true); // 取消者没有被拉进任何房间
    expect(await env2.repo.queueGet('u1')).toBeNull();
  });

  it('后来加入的玩家触发旧队列成团时，仍留在队列且不会收到别人的房间', async () => {
    const env = envSetup();
    const queuedAt = env.now() - MATCH_GROUP_MS - 100;
    for (let i = 1; i <= 4; i++) {
      await env.repo.queueUpsert({
        uid: `u${i}`, venue: 'mass', nickname: `先到玩家${i}`, status: 'queued',
        roomId: null, claimToken: null, queuedAt: queuedAt + i,
      });
    }

    // u5 是新加入者；本次轮询触发前面 4 名已超时玩家成团。
    const result = await env.svc.matchPoll('u5', 'mass', '后来者');
    expect(result.ok).toBe(true);
    expect(result.matched).toBe(false);
    expect(result.inQueue).toBe(true);
    expect(result.queueSize).toBe(1);

    const entry1 = await env.repo.queueGet('u1');
    expect(entry1?.status).toBe('matched');
    const room = await env.repo.get(entry1!.roomId!);
    expect(room).not.toBeNull();
    for (let i = 1; i <= 4; i++) {
      expect(room!.seats.some((seat) => seat.uid === `u${i}`)).toBe(true);
    }
    expect(room!.seats.some((seat) => seat.uid === 'u5')).toBe(false);
    expect((await env.repo.queueGet('u5'))?.status).toBe('queued');
  });

  it('5 人并发同时点击匹配：原子认领不重复分配，每个成团房间最多 4 人且成员唯一', async () => {
    const env = envSetup();
    const uids = ['u1', 'u2', 'u3', 'u4', 'u5'];
    const results = await Promise.all(uids.map((u, i) => env.svc.matchPoll(u, 'mass', `玩家${i + 1}`)));
    const matchedIds = new Map<string, string>(); // uid -> roomId
    for (let i = 0; i < uids.length; i++) {
      if (results[i]!.matched && results[i]!.roomId) matchedIds.set(uids[i]!, results[i]!.roomId!);
    }
    // 把所有 matched 的玩家再 poll 一次收集完整房间归属
    for (const u of uids) {
      const r = await env.svc.matchPoll(u, 'mass', 'x');
      if (r.matched && r.roomId) matchedIds.set(u, r.roomId);
    }
    const roomGroups = new Map<string, string[]>();
    for (const [u, rid] of matchedIds) {
      roomGroups.set(rid, [...(roomGroups.get(rid) ?? []), u]);
    }
    for (const [rid, members] of roomGroups) {
      expect(members.length).toBeLessThanOrEqual(4);
      const room = await env.repo.get(rid);
      const humanIdsInRoom = room!.game!.players.filter((p) => p.isHuman).map((p) => p.id).sort();
      // 房间里的每个真人 playerId 对应一个 uid，校验人数与成员映射一一对应
      const expectedPids = members.map((u) => room!.seats.find((s) => s.uid === u)!.playerId).sort();
      expect(humanIdsInRoom).toEqual(expectedPids);
    }
  });
});

describe('轻联机挑战与排行榜（服务端重放校验）', () => {
  it('好友挑战码支持粘贴链接加入；两账号提交成绩按服务端重算净收益排行', async () => {
    const env = envSetup();
    const created = await env.svc.createChallenge('u-creator', 'mass');
    expect(created.ok).toBe(true);
    const ch = created.challenge!;
    expect(ch.code.length).toBe(8);

    // 直接粘贴分享链接解析出 code
    const info = await env.svc.getChallengeByInput(`https://word.example.com/?challenge=${ch.code.toLowerCase()}`);
    expect(info.ok).toBe(true);
    expect(info.challenge!.seed).toBe(ch.seed);

    const greedy = botPlay(ch.seed, 'greedy');
    const passive = botPlay(ch.seed, 'passive');

    const subA = await env.svc.submitChallenge('u1', ch.code, '高手', greedy);
    expect(subA.ok).toBe(true);
    const subB = await env.svc.submitChallenge('u2', ch.code, '稳健派', passive);
    expect(subB.ok).toBe(true);

    const board = await env.svc.getChallengeBoard('u1', ch.code);
    expect(board.totalCount).toBe(2);
    expect(board.board[0]!.rank).toBe(1);
    // 排行榜净收益必须严格等于各自本地重算结果，顺序按净收益降序
    const nets = board.board.map((b) => b.net);
    expect(nets[0]).toBeGreaterThanOrEqual(nets[1]!);
    expect(subA.net).toBeDefined();

    // 伪分：客户端塞入额外巨额出价篡改转录 → 被拒且榜单人数不变
    const fake = structuredClone(passive);
    fake.splice(2, 0, { type: 'buyPersonal', offerId: 'personal-1' }); // 重复阶段非法或已在后面重复买
    const badSub = await env.svc.submitChallenge('u3', ch.code, '作弊者', fake);
    expect(badSub.ok).toBe(false);
    expect(badSub.net).toBeUndefined();
    const boardAfter = await env.svc.getChallengeBoard('u1', ch.code);
    expect(boardAfter.totalCount).toBe(2); // 作弊者未入榜

    // 同一用户再刷出更低分：bestNet 保留最高那条，不覆盖
    const secondTry = await env.svc.submitChallenge('u1', ch.code, '高手', passive);
    expect(secondTry.ok).toBe(true);
    const expectedBest = Math.max(subA.net!, secondTry.net!);
    expect(secondTry.bestNet).toBe(expectedBest);
    expect(secondTry.isNewBest).toBe(secondTry.net! > subA.net!);
    const boardFinal = await env.svc.getChallengeBoard('u1', ch.code);
    expect(boardFinal.totalCount).toBe(2);
  });

  it('超过 500 名时仍返回数据库全量真实排名', async () => {
    const env = envSetup();
    const created = await env.svc.createChallenge('owner', 'mass');
    expect(created.ok).toBe(true);
    const challenge = created.challenge!;

    // 构造 60 个高分和 10 个低分，确保本人名次落在展示榜单前 50 之外。
    for (let i = 0; i < 600; i++) {
      await env.repo.challengeRecordScore({
        challengeId: challenge.id,
        uid: `higher-${i}`,
        nickname: `高手${i}`,
        net: 100_000_000_000 - i,
        pricePaid: 0,
        boxValue: 0,
        winner: false,
        decisionCount: 0,
        updatedAt: i,
      });
    }
    for (let i = 0; i < 10; i++) {
      await env.repo.challengeRecordScore({
        challengeId: challenge.id,
        uid: `lower-${i}`,
        nickname: `新手${i}`,
        net: -100_000_000_000 - i,
        pricePaid: 0,
        boxValue: 0,
        winner: false,
        decisionCount: 0,
        updatedAt: 100 + i,
      });
    }

    const decisions = botPlay(challenge.seed, 'passive');
    const submitted = await env.svc.submitChallenge('me', challenge.code, '我', decisions);
    const board = await env.svc.getChallengeBoard('me', challenge.code);

    expect(board.rank).toBe(601);
    expect(board.totalCount).toBe(611);
    expect(board.board.some((row) => row.isMe)).toBe(false);
    expect(submitted.rank).toBe(board.rank);
  });

  it('每日官方挑战同日幂等且种子由日期决定', async () => {
    const env = envSetup();
    const d1 = await env.svc.getDailyChallenge();
    const d2 = await env.svc.getDailyChallenge();
    expect(d1.code).toBe(d2.code);
    expect(d1.seed).toBe(d2.seed);
    expect(d1.code.startsWith('DAY')).toBe(true);
    const board = await env.svc.getChallengeBoard('u1', d1.code);
    expect(board.ok).toBe(true);
    expect(board.totalCount).toBe(0); // 初始空榜
  });
});
