import { describe, expect, it } from 'vitest';
import { clueTextForFact } from '../engine/clues';
import { computeStartPrice, createFinalAuction, nextMinBid } from '../engine/auction';
import type { MpDoc } from './mpTypes';
import { CLUE_HARD_TIMEOUT_MS, ONLINE_BANKROLL, ONLINE_TTL_MS } from './mpFlow';
import { MemoryMpRepository } from './memoryRepo';
import { RoomService } from './roomService';

function setupService() {
  let clock = 1_800_000_000_000;
  const repo = new MemoryMpRepository();
  const svc = new RoomService(repo, { now: () => clock, uuid: () => `uuid-${Math.random().toString(36).slice(2, 10)}` });
  return {
    repo,
    svc,
    now: () => clock,
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

async function makeRoom(venue: 'mass' | 'nouveau' | 'tycoon' = 'mass', userCount = 4) {
  const env = setupService();
  const users = Array.from({ length: userCount }, (_, i) => `user-${i + 1}`);
  const created = await env.svc.createRoom(users[0]!, venue, '房主小明');
  expect(created.ok).toBe(true);
  const code = created.code!;
  const roomId = created.roomId!;
  for (let i = 1; i < userCount; i++) {
    const j = await env.svc.joinRoom(users[i]!, code, `玩家${i + 1}`);
    expect(j.ok).toBe(true);
  }
  return { ...env, users, code, roomId };
}

async function startAndEnterClues(env: Awaited<ReturnType<typeof makeRoom>>) {
  const s = await env.svc.startMatch(env.users[0]!, env.roomId);
  expect(s.ok).toBe(true);
  expect(s.snapshot!.phase).toBe('MATCH');
  // 直接推进开局个人线索
  const ticked = await env.svc.tick(env.users[0]!, env.roomId);
  void ticked;
  await env.repo.commit(env.roomId, (await env.repo.get(env.roomId))!.version, {
    ...(await env.repo.get(env.roomId))!,
    phaseDeadline: env.now() - 1,
  });
  await env.svc.tick(env.users[0]!, env.roomId);
  const st = await env.svc.fetchState(env.users[0]!, env.roomId);
  expect(st.snapshot!.phase).toBe('CLUE_PERSONAL');
  return st.snapshot!;
}

describe('联机服务端：防作弊白名单投影', () => {
  it('个人线索私买内容、factId 编号、种子、总价值、池子与私知识库绝不泄露给其他玩家', async () => {
    const env = await makeRoom('mass', 4);
    await startAndEnterClues(env);

    // A（p1）买第一条能买的，B（p2）不买
    const stA0 = await env.svc.fetchState(env.users[0]!, env.roomId);
    const offerA = stA0.snapshot!.game!.personal.offers[0]!;
    const buyA = await env.svc.performAction(env.users[0]!, env.roomId, 'buyPersonal', { offerId: offerA.id });
    expect(buyA.ok).toBe(true);

    const fullDoc = (await env.repo.get(env.roomId))!;
    const myFactA = fullDoc.game!.players.find((p) => p.id === 'p1')!;
    expect(myFactA.cluesAcquired).toBeGreaterThan(0);
    // 找出 A 学到的、B 原本不知道的那条线索正文
    const boughtFactId = fullDoc.onlinePersonal['p1']!.offers.find((o) => o.id === offerA.id)!.factId;
    const factA = fullDoc.game!.box.facts.find((f) => f.id === boughtFactId)!;
    const secretTextA = clueTextForFact(fullDoc.game!.box, factA);

    const stB = await env.svc.fetchState(env.users[1]!, env.roomId);
    const gB = stB.snapshot!.game!;
    expect(gB.box.totalValue).toBe(0);
    expect(gB.box.seed).toBe(0);
    expect(gB.seed).not.toBe(fullDoc.gameSeed);
    expect(gB.pool).toEqual([]);
    expect(Object.keys(gB.knowledge)).toEqual(['p2']);
    // factId 全部脱敏为占位，不能通过 factId 反推藏品编号
    for (const o of gB.personal.offers) expect(o.factId).toBe('redacted');
    // 未定位的藏品价值与位置全部归零/清空（编号牌在箱下停靠栏展示，不在网格泄露真实锚点）
    for (const it of gB.box.items) {
      const k = gB.knowledge['p2']?.[it.id];
      const located = Boolean(k?.cells && k.cells.length > 0);
      if (!located) {
        expect(it.value).toBe(0);
        expect(it.cells).toHaveLength(0);
        expect(it.w).toBe(0);
        expect(it.h).toBe(0);
        expect(it.catalogId).toBe(0);
      }
    }
    // 全量 JSON 字符串中找不到 A 私买的线索正文，也找不到未买候选的 factId
    const jsonB = JSON.stringify(stB.snapshot);
    expect(jsonB.includes(secretTextA)).toBe(false);
    expect(jsonB.includes(`"${boughtFactId}"`)).toBe(false);
    // 只有 A 自己的投影里能看到自己买的正文
    const stA1 = await env.svc.fetchState(env.users[0]!, env.roomId);
    expect(stA1.snapshot!.game!.onlineBoughtText).toBe(secretTextA);
    expect(JSON.stringify(stA1.snapshot!.game)).toContain(secretTextA);
    // 买完后 A 自动 ready，其余未 ready 的人仍留在个人线索阶段
    expect(stB.snapshot!.phase).toBe('CLUE_PERSONAL');
  });

  it('提前竞拍附赠私线索只下发给发起者本人，公共日志不含私线索正文', async () => {
    const env = await makeRoom('mass', 4);
    await startAndEnterClues(env);

    // 一路进入第 2 回合共享线索
    for (let r = 0; r < 10; r++) {
      const cur = await env.svc.fetchState(env.users[0]!, env.roomId);
      if (cur.snapshot!.phase !== 'CLUE_PERSONAL') break;
      await env.svc.performAction(env.users[0]!, env.roomId, 'skipPersonal', {});
      await env.svc.performAction(env.users[1]!, env.roomId, 'skipPersonal', {});
      await env.svc.performAction(env.users[2]!, env.roomId, 'skipPersonal', {});
      await env.svc.performAction(env.users[3]!, env.roomId, 'skipPersonal', {});
      const sh = await env.svc.fetchState(env.users[0]!, env.roomId);
      if (sh.snapshot!.phase === 'CLUE_SHARED') {
        // 如果是第 1 回合先共享推进到珍贵线索再快速过到第 2 回合
        if (sh.snapshot!.game!.round < 2) {
          for (const u of env.users) await env.svc.performAction(u, env.roomId, 'continueShared', {});
          // 珍贵线索按阶段倒计时结束：推进时钟超过固定阶段时限
          env.advance(CLUE_HARD_TIMEOUT_MS + 50);
          await env.svc.tick(env.users[0]!, env.roomId);
        } else {
          break;
        }
      }
    }
    const sh2 = await env.svc.fetchState(env.users[0]!, env.roomId);
    expect(sh2.snapshot!.phase).toBe('CLUE_SHARED');
    expect(sh2.snapshot!.game!.round).toBeGreaterThanOrEqual(2);

    const startP = computeStartPrice(sh2.snapshot!.game!.box.refRange);
    const actorIdx = env.users.findIndex(async () => true); // 选一个余额够的人
    void actorIdx;
    let usedUid = '';
    for (const u of env.users) {
      const r = await env.svc.performAction(u, env.roomId, 'earlyBid', {});
      if (r.ok) {
        usedUid = u;
        break;
      }
    }
    expect(usedUid).not.toBe('');
    expect(startP).toBeGreaterThan(0);

    const full = (await env.repo.get(env.roomId))!;
    const extraText = full.game!.earlyBid.extraClue!.text;
    for (const u of env.users) {
      const s = await env.svc.fetchState(u, env.roomId);
      const j = JSON.stringify(s.snapshot);
      if (u === usedUid) {
        expect(s.snapshot!.game!.earlyBid.extraClue?.text).toBe(extraText);
        expect(j.includes(extraText)).toBe(true);
      } else {
        expect(s.snapshot!.game!.earlyBid.extraClue).toBeNull();
        expect(j.includes(extraText)).toBe(false);
      }
    }
  });
});

describe('联机出价金额校验', () => {
  it('拒绝被四舍五入后才达到最低价的小数出价', async () => {
    const env = await makeRoom('mass', 2);
    await startAndEnterClues(env);
    const doc = (await env.repo.get(env.roomId))!;
    const game = doc.game!;
    const auction = createFinalAuction(game.players.map((player) => player.id), computeStartPrice(game.box.refRange), 5);
    const next = {
      ...doc,
      phase: 'FINAL_AUCTION' as const,
      game: { ...game, finalAuction: auction, turnDeadline: env.now() + 30_000 },
    };
    await env.repo.commit(env.roomId, doc.version, { ...next, version: doc.version + 1 });

    const belowMinimum = nextMinBid(auction) - 0.4;
    const result = await env.svc.performAction(env.users[0]!, env.roomId, 'finalBid', { amount: belowMinimum });
    expect(result.ok).toBe(false);

    const after = (await env.repo.get(env.roomId))!;
    expect(after.game!.finalAuction!.totalBids).toBe(0);
  });
});

describe('联机服务端：CAS 并发原子性与房间规则', () => {
  it('两人同时抢同一条候选：只有一人成功扣费，另一人收到被抢提示且分文不扣', async () => {
    const env = await makeRoom('mass', 2);
    await startAndEnterClues(env);

    // 人为构造两人候选池重叠的同一 fact（验证 CAS 原子扣费本身）
    const doc = (await env.repo.get(env.roomId))!;
    const sharedFactId = doc.game!.pool[0]!.id;
    const fakeOfferA = { id: 'pa-1', factId: sharedFactId, kind: doc.game!.pool[0]!.kind, grade: doc.game!.pool[0]!.grade, price: 30_000 };
    const fakeOfferB = { id: 'pb-1', factId: sharedFactId, kind: doc.game!.pool[0]!.kind, grade: doc.game!.pool[0]!.grade, price: 30_000 };
    doc.onlinePersonal['p1'] = { offers: [fakeOfferA], boughtOfferId: null };
    doc.onlinePersonal['p2'] = { offers: [fakeOfferB], boughtOfferId: null };
    await env.repo.commit(env.roomId, doc.version, { ...doc, version: doc.version + 1 });

    const before1 = (await env.repo.get(env.roomId))!.game!.players.find((p) => p.id === 'p1')!.coins;
    const before2 = (await env.repo.get(env.roomId))!.game!.players.find((p) => p.id === 'p2')!.coins;

    const [r1, r2] = await Promise.all([
      env.svc.performAction(env.users[0]!, env.roomId, 'buyPersonal', { offerId: 'pa-1' }),
      env.svc.performAction(env.users[1]!, env.roomId, 'buyPersonal', { offerId: 'pb-1' }),
    ]);
    expect([r1.ok, r2.ok].filter(Boolean).length).toBe(1);

    const after = (await env.repo.get(env.roomId))!;
    const p1 = after.game!.players.find((p) => p.id === 'p1')!;
    const p2 = after.game!.players.find((p) => p.id === 'p2')!;
    const winner = r1.ok ? p1 : p2;
    const loser = r1.ok ? p2 : p1;
    const loserBefore = r1.ok ? before2 : before1;
    expect(winner.spend.personalClue).toBe(30_000);
    expect(loser.spend.personalClue).toBe(0);
    expect(loser.coins).toBe(loserBefore); // 输家分文未扣
    expect(after.game!.pool.some((f) => f.id === sharedFactId)).toBe(false);
  });

  it('个人线索全员就绪才进入共享公示；有人挂机超时自动推进不卡房', async () => {
    const env = await makeRoom('mass', 3);
    await startAndEnterClues(env);

    await env.svc.performAction(env.users[0]!, env.roomId, 'skipPersonal', {});
    await env.svc.performAction(env.users[1]!, env.roomId, 'skipPersonal', {});
    let st = await env.svc.fetchState(env.users[0]!, env.roomId);
    expect(st.snapshot!.phase).toBe('CLUE_PERSONAL'); // 第 3 人未点，仍在个人线索
    expect(st.snapshot!.meta.readyCount).toBe(2);
    expect(st.snapshot!.meta.humanCount).toBe(3);

    // 第 3 人离线不动：拨过 45 秒超时点，tick 自动推进
    env.advance(46_000);
    const t = await env.svc.tick(env.users[0]!, env.roomId);
    expect(t.changed).toBe(true);
    st = await env.svc.fetchState(env.users[1]!, env.roomId);
    expect(st.snapshot!.phase).toBe('CLUE_SHARED');
  });

  it('掉线真人在最终拍卖只按超时被动跳过、绝不替他花钱出价；同账号重连找回座位', async () => {
    const env = await makeRoom('mass', 2);
    await startAndEnterClues(env);

    // 快进整局直到进入 FINAL_AUCTION（用系统时钟推进 + 自动跳过真人回合）
    for (let step = 0; step < 400; step++) {
      const st = await env.svc.fetchState(env.users[0]!, env.roomId);
      const phase = st.snapshot!.phase;
      if (phase === 'FINAL_AUCTION') break;
      if (phase === 'SETTLEMENT' || phase === 'REVEAL') throw new Error('意外提前结算：未到最终拍卖');
      for (const u of env.users) {
        if (phase === 'CLUE_PERSONAL') await env.svc.performAction(u, env.roomId, 'skipPersonal', {});
        else if (phase === 'CLUE_SHARED') await env.svc.performAction(u, env.roomId, 'continueShared', {});
        else if (phase === 'EARLY_BID') await env.svc.performAction(u, env.roomId, 'ackEarly', {});
        else if (phase === 'MATCH') await env.svc.performAction(u, env.roomId, 'startClues', {});
      }
      env.advance(2_000);
      await env.svc.tick(env.users[0]!, env.roomId);
      env.advance(4_000);
      await env.svc.tick(env.users[0]!, env.roomId);
    }
    const faSt = await env.svc.fetchState(env.users[0]!, env.roomId);
    expect(faSt.snapshot!.phase).toBe('FINAL_AUCTION');

    // 让 p2 直接处于掉线状态（自由竞价无轮流回合，验证全局过程中绝不替真人花钱）
    const offlineUid = env.users[1]!;
    const offlinePid = 'p2';
    const beforeOutDoc = (await env.repo.get(env.roomId))!;
    const p2Before = beforeOutDoc.game!.players.find((p) => p.id === offlinePid)!;
    const coinsBefore = p2Before.coins;
    const bidsBefore = beforeOutDoc.game!.finalAuction!.bidsUsed[offlinePid] ?? 0;
    await env.repo.commit(env.roomId, beforeOutDoc.version, {
      ...beforeOutDoc,
      version: beforeOutDoc.version + 1,
      seats: beforeOutDoc.seats.map((s) => (s.playerId === offlinePid ? { ...s, lastSeenAt: 0 } : s)),
    });

    // 推进多轮 AI 节拍 + 超过 30 秒全局倒计时，服务端自动 tick 落槌
    let afterOutDoc = (await env.repo.get(env.roomId))!;
    for (let step = 0; step < 20 && afterOutDoc.phase === 'FINAL_AUCTION'; step++) {
      await env.repo.touchHeartbeat(env.roomId, 1, env.now());
      env.advance(step < 3 ? 1_200 : ONLINE_TTL_MS);
      await env.svc.tick(env.users[0]!, env.roomId);
      afterOutDoc = (await env.repo.get(env.roomId))!;
    }
    expect(afterOutDoc.phase).not.toBe('FINAL_AUCTION');
    const p2After = afterOutDoc.game!.players.find((p) => p.id === offlinePid)!;
    expect(p2After.coins).toBe(coinsBefore); // 掉线者没有花一分钱
    expect(afterOutDoc.game!.finalAuction!.bidsUsed[offlinePid] ?? 0).toBe(bidsBefore); // 没有替他消耗出价次数

    // 用原账号重新加入（重连）→ 找回原座位 p2 且不报错
    const rejoin = await env.svc.joinRoom(offlineUid, env.code, '玩家2');
    expect(rejoin.ok).toBe(true);
    expect(rejoin.snapshot!.meta.myPlayerId).toBe('p2');
  });

  it('2 真人 + 2 AI 可完整打完 1 局结算、账目守恒且可重开第 2 局（不动单机赛季钱包）', async () => {
    const env = await makeRoom('mass', 2);
    const s0 = await env.svc.startMatch(env.users[0]!, env.roomId);
    expect(s0.ok).toBe(true);
    const stMatch = await env.svc.fetchState(env.users[0]!, env.roomId);
    const g0 = stMatch.snapshot!.game!;
    expect(g0.mode).toBe('online');
    // 大众场免费入场，独立起始本金 300 万保持不变
    expect(g0.players.find((p) => p.id === 'p1')!.coins).toBe(ONLINE_BANKROLL.mass);
    expect(g0.players.filter((p) => p.isHuman).length).toBe(2);
    expect(g0.players.filter((p) => !p.isHuman).length).toBe(2); // 2 个 AI 补位

    // 跑完一整局：所有真人被动超时，AI 自动行动
    let steps = 0;
    while (steps++ < 600) {
      const doc = (await env.repo.get(env.roomId))!;
      if (doc.phase === 'SETTLEMENT') break;
      env.advance(50_000); // 大步长推进所有超时与 AI 节拍
      await env.svc.tick(env.users[0]!, env.roomId);
      // CLUE_PERSONAL / SHARED / REVEAL 的超时推进会切换阶段，但新阶段 phaseDeadline 重置为 now+...，所以再推
    }
    const settledDoc = (await env.repo.get(env.roomId))!;
    expect(settledDoc.phase).toBe('SETTLEMENT');
    expect(settledDoc.status).toBe('settled');
    expect(settledDoc.game!.settlement).toBeTruthy();

    // 资金守恒：结算后 coins = 本局开始钱包 + row.net
    for (const row of settledDoc.game!.settlement!.rows) {
      const p = settledDoc.game!.players.find((x) => x.id === row.playerId)!;
      // 起始钱包 = 入场前 300 万；coins = 300万 + net（入场费在 net 中扣除）
      const baseWallet = ONLINE_BANKROLL.mass;
      expect(p.coins).toBe(Math.max(0, baseWallet + row.net));
      expect(p.coins).toBeGreaterThanOrEqual(0);
    }
    // 非房主不能发起 rematch，房主可以
    const badRematch = await env.svc.rematch(env.users[1]!, env.roomId);
    expect(badRematch.ok).toBe(false);
    const okRematch = await env.svc.rematch(env.users[0]!, env.roomId);
    expect(okRematch.ok).toBe(true);
    expect(okRematch.snapshot!.phase).toBe('MATCH');
    expect(okRematch.snapshot!.meta.roundIndex).toBe(2);
  });

  it('1 真人 + 3 AI 补位：真人全程挂机也能靠服务端超时自动打完整局不卡死', async () => {
    const env = await makeRoom('mass', 1);
    const s = await env.svc.startMatch(env.users[0]!, env.roomId);
    expect(s.ok).toBe(true);
    expect(s.snapshot!.game!.players.filter((p) => !p.isHuman).length).toBe(3);

    // 真人在开局后也立刻下线（所有心跳停发，只靠 mp-tick 的外部推进）
    for (let i = 0; i < 300; i++) {
      const doc = (await env.repo.get(env.roomId))!;
      if (doc.phase === 'SETTLEMENT') break;
      env.advance(50_000);
      await env.svc.tick(env.users[0]!, env.roomId);
    }
    const end = (await env.repo.get(env.roomId))!;
    expect(end.phase).toBe('SETTLEMENT');
    expect(end.game!.settlement!.rows.length).toBe(4);
  });

  it('非房主不能开局；等待页离开自动移交房主，空房关闭；邀请码不区分大小写', async () => {
    const env = await makeRoom('mass', 2);
    const badStart = await env.svc.startMatch(env.users[1]!, env.roomId);
    expect(badStart.ok).toBe(false);

    const j = await env.svc.joinRoom(env.users[1]!, env.code.toLowerCase(), '新昵称');
    expect(j.ok).toBe(true); // 幂等重连也支持小写房间码
    await env.svc.leaveRoom(env.users[0]!, env.roomId); // 房主离开
    let doc: MpDoc = (await env.repo.get(env.roomId))!;
    expect(doc.hostPlayerId).toBe('p2'); // 移交给剩下唯一真人

    await env.svc.leaveRoom(env.users[1]!, env.roomId); // 最后一人也走
    doc = (await env.repo.get(env.roomId))!;
    expect(doc.status).toBe('closed');
  });
});

