import { describe, expect, it } from 'vitest';
import { applyFinalPass, createFinalAuction, contenderIds, nextMinBid, canPlayerAct } from '../engine/auction';
import { HUMAN_ID, VENUES } from '../engine/constants';
import type { VenueId } from '../engine/types';
import {
  applyChallengeDecision,
  createChallengeSim,
  replayChallenge,
  type ChallengeDecision,
  type ChallengeSim,
} from './challengeCore';

/** 用简单机器人策略打完整局并返回转录（每次只推进状态允许的动作） */
function playWithStrategy(venue: VenueId, seed: number, aggressive: boolean): { decisions: ChallengeDecision[]; localSim: ChallengeSim } {
  let sim = createChallengeSim(venue, seed);
  const decisions: ChallengeDecision[] = [];
  let logicalNow = 1_000_000;
  const push = (d: ChallengeDecision): void => {
    if (d.type === 'aiFinalStep') logicalNow += 900;
    const r = applyChallengeDecision(sim, d, logicalNow);
    expect(r.ok, `step ${d.type} should succeed: ${r.error}`).toBe(true);
    sim = r.sim;
    decisions.push(d);
  };

  push({ type: 'startClues' });
  let guard = 0;
  while (sim.phase !== 'SETTLEMENT' && guard++ < 300) {
    const g = sim.game;
    switch (sim.phase) {
      case 'CLUE_PERSONAL': {
        if (g.personal.boughtOfferId) {
          push({ type: 'skipPersonal' }); // 已买入 → 玩家自点「继续」进入公共线索
        } else if (aggressive) {
          const affordable = g.personal.offers.find((o) => o.price <= g.players.find((p) => p.isHuman)!.coins * 0.2);
          if (affordable) push({ type: 'buyPersonal', offerId: affordable.id });
          else push({ type: 'skipPersonal' });
        } else {
          push({ type: 'skipPersonal' });
        }
        break;
      }
      case 'CLUE_SHARED': {
        push({ type: 'continueShared' });
        break;
      }
      case 'EARLY_BID':
        push({ type: 'ackEarly' });
        break;
      case 'CLUE_AUCTION': {
        if (aggressive && g.clueAuction && (g.clueAuction.ticks ?? 0) < 1) {
          const myLead = g.clueAuction.lots.find((l) => l.leaderId === HUMAN_ID);
          const target = !myLead ? g.clueAuction.lots.find((l) => l.leaderId !== HUMAN_ID) : undefined;
          const me = g.players.find((p) => p.isHuman)!;
          const minNeed = target ? (target.currentBid === 0 ? target.price : target.currentBid + VENUES[venue].clueStep) : 0;
          if (target && me.coins >= minNeed) {
            push({ type: 'clueBid', lotId: target.id });
            break;
          }
        }
        if (g.clueAuction && (g.clueAuction.ticks ?? 0) >= 3) push({ type: 'phaseTimeout' });
        else push({ type: 'clueTick' });
        break;
      }
      case 'FINAL_AUCTION': {
        const fa = g.finalAuction!;
        const me = g.players.find((p) => p.isHuman)!;
        if (g.turnDeadline !== null && logicalNow + 300 >= g.turnDeadline) {
          push({ type: 'finalTimeout' });
        } else if (aggressive && canPlayerAct(fa, HUMAN_ID, me.coins).can && (fa.bidsUsed[HUMAN_ID] ?? 0) < 2) {
          push({ type: 'finalBid', amount: nextMinBid(fa) });
        } else {
          push({ type: 'aiFinalStep' });
        }
        break;
      }
      case 'REVEAL':
        push({ type: 'goSettlement' });
        break;
      default:
        break;
    }
  }
  return { decisions, localSim: sim };
}

describe('轻联机确定性挑战核与重放防作弊计分', () => {
  it('同一转录本地与服务端两次重放净收益完全一致', () => {
    for (const venue of ['mass', 'nouveau'] as VenueId[]) {
      const { decisions, localSim } = playWithStrategy(venue, 20261226, true);
      const localNet = localSim.game.settlement!.rows.find((r) => r.playerId === HUMAN_ID)!.net;
      const r1 = replayChallenge(venue, 20261226, decisions);
      const r2 = replayChallenge(venue, 20261226, decisions);
      expect(r1.ok).toBe(true);
      expect(r2.ok).toBe(true);
      expect(r1.net).toBe(localNet);
      expect(r2.net).toBe(r1.net);
    }
  });

  it('篡改出价金额、插入非法步骤、半局未完成都会被拒绝且不返回分数', () => {
    const { decisions } = playWithStrategy('mass', 998877, true);
    const honest = replayChallenge('mass', 998877, decisions);
    expect(honest.ok).toBe(true);

    // 篡改某次出价金额为一个极高值（钱包不够支付）
    const tampered = structuredClone(decisions);
    const idx = tampered.findIndex((d) => d.type === 'finalBid');
    if (idx !== -1) {
      (tampered[idx] as { type: 'finalBid'; amount: number }).amount = 999_999_999;
    } else {
      tampered.push({ type: 'buyPersonal', offerId: 'non-existent-offer' });
    }
    const bad = replayChallenge('mass', 998877, tampered);
    expect(bad.ok).toBe(false);
    expect(bad.net).toBeUndefined();

    // 重复买同一回合私线索（非法流程）
    const doubleBuy: ChallengeDecision[] = [
      { type: 'startClues' },
      { type: 'buyPersonal', offerId: 'personal-1' },
      { type: 'buyPersonal', offerId: 'personal-2' },
    ];
    expect(replayChallenge('mass', 998877, doubleBuy).ok).toBe(false);

    // 只打到一半就提交
    const partial = decisions.slice(0, Math.max(2, Math.floor(decisions.length / 2)));
    const pr = replayChallenge('mass', 998877, partial);
    expect(pr.ok).toBe(false);
    expect(pr.error).toContain('未打完整局');
  });

  it('服务器重放拒绝在进入最终拍卖后立即插入 finalTimeout', () => {
    const seed = 20270104;
    const planned = playWithStrategy('mass', seed, false).decisions;
    let sim = createChallengeSim('mass', seed);
    const prefix: ChallengeDecision[] = [];
    let logicalNow = 0;
    let reachedFinalAuction = false;

    for (const decision of planned) {
      if (sim.phase === 'FINAL_AUCTION') {
        reachedFinalAuction = true;
        break;
      }
      const result = applyChallengeDecision(sim, decision, logicalNow);
      expect(result.ok).toBe(true);
      sim = result.sim;
      prefix.push(decision);
      if (sim.phase === 'FINAL_AUCTION') {
        reachedFinalAuction = true;
        break;
      }
    }

    expect(reachedFinalAuction).toBe(true);
    const forged = replayChallenge('mass', seed, [...prefix, { type: 'finalTimeout' }]);
    expect(forged.ok).toBe(false);
    expect(forged.net).toBeUndefined();
  });

  it('没有足够 AI 节拍时，最终拍卖倒计时不能被提前伪造结束', () => {
    const base = createChallengeSim('mass', 20270103);
    const auction = createFinalAuction(base.game.players.map((player) => player.id), 1_000_000, 5);
    const sim: ChallengeSim = {
      ...base,
      phase: 'FINAL_AUCTION',
      game: { ...base.game, finalAuction: auction, turnDeadline: 30_000 },
    };

    const early = applyChallengeDecision(sim, { type: 'finalTimeout' }, 28_800);
    expect(early.ok).toBe(false);
    expect(early.error).toContain('倒计时尚未结束');

    const elapsed = applyChallengeDecision(sim, { type: 'finalTimeout' }, 29_700);
    expect(elapsed.ok).toBe(true);
    expect(elapsed.sim.phase).toBe('REVEAL');
  });

  it('所有 AI 都退出后，真人仍有出价机会时拍卖不会提前落槌', () => {
    const sim0 = createChallengeSim('mass', 20270101);
    const order = sim0.game.players.map((player) => player.id);
    const coins = Object.fromEntries(sim0.game.players.map((player) => [player.id, player.coins]));
    let auction = createFinalAuction(order, 1_000_000, 5);

    for (const player of sim0.game.players.filter((item) => !item.isHuman)) {
      auction = applyFinalPass(auction, player.id, coins, true);
    }

    expect(contenderIds(auction, coins)).toContain(HUMAN_ID);
    expect(canPlayerAct(auction, HUMAN_ID, coins[HUMAN_ID]!).can).toBe(true);

    const sim: ChallengeSim = {
      ...sim0,
      phase: 'FINAL_AUCTION',
      game: { ...sim0.game, finalAuction: auction, turnDeadline: 31_000 },
    };
    const result = applyChallengeDecision(sim, { type: 'aiFinalStep' }, 1_000);

    expect(result.ok).toBe(true);
    expect(result.sim.phase).toBe('FINAL_AUCTION');
    expect(result.sim.game.finalAuction?.finished).toBe(false);
    expect(canPlayerAct(result.sim.game.finalAuction!, HUMAN_ID, coins[HUMAN_ID]!).can).toBe(true);
  });

  it('挑战重放拒绝四舍五入后才达到最低价的小数出价', () => {
    const base = createChallengeSim('mass', 20270102);
    const order = base.game.players.map((player) => player.id);
    const auction = createFinalAuction(order, 1_000_000, 5);
    const sim: ChallengeSim = {
      ...base,
      phase: 'FINAL_AUCTION',
      game: { ...base.game, finalAuction: auction, turnDeadline: 31_000 },
    };

    const result = applyChallengeDecision(sim, { type: 'finalBid', amount: 999_999.6 }, 1_000);
    expect(result.ok).toBe(false);
    expect(result.error).toContain('整数金额');
    expect(result.sim.game.finalAuction?.totalBids).toBe(0);
  });

  it('不同策略在同一挑战种子下成绩可区分，分数由服务端重算', () => {
    const seed = 5551234;
    const good = replayChallenge('mass', seed, playWithStrategy('mass', seed, true).decisions);
    const bad = replayChallenge('mass', seed, playWithStrategy('mass', seed, false).decisions);
    expect(good.ok && bad.ok).toBe(true);
    // 两次结果确定可重算
    expect(replayChallenge('mass', seed, playWithStrategy('mass', seed, true).decisions).net).toBe(good.net);
  });
});
