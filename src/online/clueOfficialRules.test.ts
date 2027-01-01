import { describe, expect, it } from 'vitest';
import { computeStartPrice } from '../engine/auction';
import { generateBlindBox } from '../engine/blindbox';
import {
  CLUE_GRADE_LABEL,
  CLUE_KIND_LABEL,
  CLUE_AUCTION_DURATION_MS,
  HUMAN_ID,
  PERSONAL_CLUE_DURATION_MS,
  VENUES,
} from '../engine/constants';
import { applyFactToKnowledge } from '../engine/clues';
import type { Knowledge } from '../engine/types';
import { estimateRange } from '../engine/valuation';
import { applyChallengeDecision, createChallengeSim, replayChallenge, type ChallengeDecision } from './challengeCore';
import {
  applyRoomAction,
  createRoomDoc,
  startRoomMatch,
  tickRoom,
} from './mpFlow';
import { projectGameForViewer } from './mpProjection';
import type { MpDoc } from './mpTypes';

function makeRoom(venue: 'mass' | 'nouveau' | 'tycoon' = 'mass') {
  const now = 1_800_000_000_000;
  let doc = createRoomDoc({ roomId: 'rule-room', code: 'RUL234', venue, hostUid: 'u1', hostNickname: '甲', seed: 424242, publicSeed: 999, now });
  for (let i = 0; i < 4; i++) {
    doc.seats[i]!.uid = `u${i + 1}`;
    doc.seats[i]!.isHuman = true;
    doc.seats[i]!.nickname = `玩家${i + 1}`;
    doc.seats[i]!.lastSeenAt = now;
  }
  const st = startRoomMatch(doc, 'u1', now);
  if (!st.ok) throw new Error(st.error);
  return { doc: st.doc, now };
}

function enterClueAuctionPhaseDoc(doc0: MpDoc, now0: number): { doc: MpDoc; now: number } {
  let doc = doc0;
  let now = now0;
  // 若处于 MATCH，循环第一步会幂等开局进个人线索
  for (let guard = 0; guard < 30 && doc.phase !== 'CLUE_AUCTION'; guard++) {
    if (doc.phase === 'MATCH') {
      const r = applyRoomAction(doc, 'p1', 'startClues', {}, now);
      if (!r.ok) throw new Error(r.error);
      doc = r.doc;
    } else if (doc.phase === 'CLUE_PERSONAL') {
      for (const pid of ['p1', 'p2', 'p3', 'p4']) {
        const r = applyRoomAction(doc, pid, 'skipPersonal', {}, now);
        if (r.ok) doc = r.doc;
      }
    } else if (doc.phase === 'CLUE_SHARED') {
      for (const pid of ['p1', 'p2', 'p3', 'p4']) {
        const r = applyRoomAction(doc, pid, 'continueShared', {}, now);
        if (r.ok) doc = r.doc;
      }
    }
    now += 1000;
  }
  if (doc.phase !== 'CLUE_AUCTION') throw new Error('未进入 CLUE_AUCTION，当前 ' + doc.phase);
  return { doc, now };
}

describe('官方线索规则严格对齐与线索 bug 回归（v1.4）', () => {
  it('真实摆位两两不重叠；未定位编号牌在箱下停靠展示，不在网格上泄露真实锚点', () => {
    for (const venue of ['mass', 'nouveau', 'tycoon'] as const) {
      for (let seed = 1; seed <= 30; seed++) {
        const box = generateBlindBox(venue, seed * 9973);
        const used = new Set<number>();
        for (const it of box.items) {
          for (const c of it.cells) {
            expect(used.has(c)).toBe(false);
            used.add(c);
          }
        }
      }
    }
  });

  it('联机未定位物品连 1 格锚点都不下发（cells 为空数组），w×h、图鉴 ID、真名与真值全部隐藏', () => {
    const { doc, now } = makeRoom();
    const st = applyRoomAction(doc, 'p1', 'startClues', {}, now);
    expect(st.ok).toBe(true);
    if (!st.ok) return;
    const fullDoc = st.doc;
    const proj = projectGameForViewer(fullDoc, 'p2')!;
    const realItems = fullDoc.game!.box.items;
    expect(proj.box.items.length).toBe(realItems.length);
    for (const it of proj.box.items) {
      expect(it.cells).toEqual([]);
      expect(it.w).toBe(0);
      expect(it.h).toBe(0);
      expect(it.value).toBe(0);
      expect(it.catalogId).toBe(0);
      expect(it.name).toBe('');
    }
  });

  it('官方规则：买下个人线索后不自动代点继续（留在本阶段显示正文），自己点「继续」才就绪', () => {
    const { doc, now } = makeRoom('nouveau');
    const s = applyRoomAction(doc, 'p1', 'startClues', {}, now);
    if (!s.ok) throw new Error(s.error);
    let cur = s.doc;

    const u1Offers = cur.onlinePersonal['p1']!.offers;
    const target = u1Offers[0]!;
    const b1 = applyRoomAction(cur, 'p1', 'buyPersonal', { offerId: target.id }, now + 100);
    expect(b1.ok).toBe(true);
    if (!b1.ok) return;
    cur = b1.doc;

    // 买下后仍在个人线索阶段，未被塞进 phaseReady
    expect(cur.phase).toBe('CLUE_PERSONAL');
    expect(cur.phaseReady).not.toContain('p1');
    const proj1 = projectGameForViewer(cur, 'p1')!;
    expect(proj1.onlineBoughtText && proj1.onlineBoughtText.length > 4).toBe(true);
    expect(proj1.personal.boughtOfferId).toBe(target.id);

    // u2 也买下 → 仍未跳走，直到两人各自点「继续」
    const u2Offer = cur.onlinePersonal['p2']!.offers[0]!;
    const b2 = applyRoomAction(cur, 'p2', 'buyPersonal', { offerId: u2Offer.id }, now + 200);
    if (!b2.ok) throw new Error(b2.error);
    cur = b2.doc;
    expect(cur.phase).toBe('CLUE_PERSONAL');

    cur = applyRoomAction(cur, 'p1', 'skipPersonal', {}, now + 300).doc;
    expect(cur.phase).toBe('CLUE_PERSONAL'); // 只 u1 继续，u2 还没继续 → 继续等
    cur = applyRoomAction(cur, 'p2', 'skipPersonal', {}, now + 400).doc;
    expect(cur.phase).toBe('CLUE_PERSONAL'); // p3、p4 真人席位还没继续
    for (const pid of ['p3', 'p4']) cur = applyRoomAction(cur, pid, 'skipPersonal', {}, now + 500).doc;
    expect(cur.phase).toBe('CLUE_SHARED');
  });

  it('官方可见性：个人线索公共日志只暴露品级，绝不暴露线索类型（kind）', () => {
    const { doc, now } = makeRoom();
    const s = applyRoomAction(doc, 'p1', 'startClues', {}, now);
    if (!s.ok) throw new Error(s.error);
    const cur = s.doc;
    // 挑一条非品质（品类/轮廓）候选以验证类型词不出现
    const offers = cur.onlinePersonal['p1']!.offers;
    const offer = offers.find((o) => o.kind === 'category') ?? offers[0]!;
    const b = applyRoomAction(cur, 'p1', 'buyPersonal', { offerId: offer.id }, now + 10);
    if (!b.ok) throw new Error(b.error);
    const logLine = b.doc.game!.log[b.doc.game!.log.length - 1]!.text;
    expect(logLine).toContain(CLUE_GRADE_LABEL[offer.grade]);
    expect(logLine).not.toContain('品类');
    expect(logLine).not.toContain('轮廓');
    expect(logLine).not.toContain(CLUE_KIND_LABEL[offer.kind].replace('线索', ''));

    // 另找一个 kind=footprint 或 identity 的情形直接核对所有 offer 日志均不含 kind 类型标签
    for (const o of offers) {
      const kindWord = o.kind === 'category' ? '品类' : o.kind === 'quality' ? '品质' : o.kind === 'footprint' ? '轮廓' : '完整';
      if (o.id !== offer.id) expect(logLine.includes(kindWord) && kindWord !== CLUE_GRADE_LABEL[offer.grade]).toBe(false);
    }
  });

  it('官方规则：他人买走的候选不留「被买走」灰卡，立即换一条未售候选补满', () => {
    const { doc, now } = makeRoom();
    const s = applyRoomAction(doc, 'p1', 'startClues', {}, now);
    if (!s.ok) throw new Error(s.error);
    let cur = s.doc;
    // 人为构造 p2 的首条候选与 p1 指向同一事实，测试被买走后的实时补抽
    const u1Offer = cur.onlinePersonal['p1']!.offers[0]!;
    const p2Entry = cur.onlinePersonal['p2']!;
    p2Entry.offers = [{ ...u1Offer, id: 'p2-dup-offer' }, ...p2Entry.offers.slice(1)];

    const b = applyRoomAction(cur, 'p1', 'buyPersonal', { offerId: u1Offer.id }, now + 50);
    if (!b.ok) throw new Error(b.error);
    cur = b.doc;

    const afterP2 = projectGameForViewer(cur, 'p2')!.personal.offers;
    expect(afterP2.every((o) => !o.soldOut)).toBe(true);
    // 已被买走的 factId 不再出现在 p2 候选里（投影 factId 虽脱敏，但服务端真实候选也不含该 fact）
    const serverFactIds = cur.onlinePersonal['p2']!.offers.map((o) => o.factId);
    expect(serverFactIds).not.toContain(u1Offer.factId);
    for (const fid of serverFactIds) expect(cur.game!.pool.some((f) => f.id === fid)).toBe(true);
    expect(afterP2.some((o) => o.id === 'p2-dup-offer')).toBe(false);
  });

  it('官方规则：珍贵线索在 5 秒静默后绝不自动收摊，出价不延长总倒计时，到点结算', () => {
    const { doc, now } = makeRoom('mass');
    const { doc: cur0, now: nowC } = enterClueAuctionPhaseDoc(doc, now);
    let cur = cur0;
    expect(cur.phase).toBe('CLUE_AUCTION');
    const dl = cur.phaseDeadline!;
    expect(dl - nowC).toBeLessThanOrEqual(CLUE_AUCTION_DURATION_MS + 1500);

    // 推进 8 秒（已远超旧 5 秒静默），期间确保仍有人可出价 → 绝不在此之前结束
    let t = nowC;
    for (let i = 0; i < 4; i++) {
      t += 2000;
      cur = tickRoom(cur, t).doc;
      if (cur.phase !== 'CLUE_AUCTION') {
        // 若提前结束，唯一允许的原因必须是全场已无任何可出价者
        throw new Error('珍贵线索在阶段倒计时前被静默/非锁定原因提前结束');
      }
    }

    // 真人出一口价 → phaseDeadline 保持不变（不顺延）
    const lot = cur.game!.clueAuction!.lots.find((l) => l.leaderId !== 'p1')!;
    const b = applyRoomAction(cur, 'p1', 'clueBid', { lotId: lot.id }, t + 100);
    if (b.ok) {
      cur = b.doc;
      expect(cur.phaseDeadline).toBe(dl);
    }

    // 时钟推到阶段倒计时结束 → 自动结算进入下一回合个人线索
    const tEnd = tickRoom(cur, dl + 50);
    expect(tEnd.changed).toBe(true);
    expect(tEnd.doc.phase).toBe('CLUE_PERSONAL');
    expect(tEnd.doc.game!.round).toBe(cur.game!.round + 1);
  });

  it('单机/轻联机一致：买后停留本阶段、phaseTimeout/finalTimeout 重放确定性计分', () => {
    const venue = 'nouveau';
    let sim = createChallengeSim(venue, 88991);
    const decisions: ChallengeDecision[] = [];
    let logicalNow = 1_700_000_000_000;
    const push = (d: ChallengeDecision) => {
      if (d.type === 'aiFinalStep') logicalNow += 900;
      const r = applyChallengeDecision(sim, d, logicalNow);
      if (!r.ok) throw new Error(`${d.type} 失败: ${r.error}`);
      sim = r.sim;
      decisions.push(d);
    };
    push({ type: 'startClues' });
    const offer = sim.game.personal.offers[0]!;
    push({ type: 'buyPersonal', offerId: offer.id });
    expect(sim.phase).toBe('CLUE_PERSONAL');
    expect(sim.game.personal.boughtOfferId).toBe(offer.id);
    expect(sim.game.phaseDeadline).toBeGreaterThan(1_700_000_000_000);
    push({ type: 'skipPersonal' });
    expect(sim.phase).toBe('CLUE_SHARED');

    let guard = 0;
    while (sim.phase !== 'SETTLEMENT' && guard++ < 200) {
      if (sim.phase === 'CLUE_PERSONAL') push({ type: 'phaseTimeout' });
      else if (sim.phase === 'CLUE_SHARED') push({ type: 'continueShared' });
      else if (sim.phase === 'EARLY_BID') push({ type: 'ackEarly' });
      else if (sim.phase === 'CLUE_AUCTION') push({ type: 'phaseTimeout' });
      else if (sim.phase === 'FINAL_AUCTION') {
        if (sim.game.turnDeadline !== null && logicalNow + 300 >= sim.game.turnDeadline) push({ type: 'finalTimeout' });
        else if (sim.game.finalAuction!.highBidderId === null) push({ type: 'finalBid', amount: computeStartPrice(sim.game.box.refRange) });
        else push({ type: 'aiFinalStep' });
      } else if (sim.phase === 'REVEAL') push({ type: 'goSettlement' });
    }
    expect(sim.phase).toBe('SETTLEMENT');
    const localNet = sim.game.settlement!.rows.find((r) => r.playerId === HUMAN_ID)!.net;
    const replay = replayChallenge(venue, 88991, decisions);
    expect(replay.ok).toBe(true);
    expect(replay.net).toBe(localNet);
    void PERSONAL_CLUE_DURATION_MS;
    void VENUES;
  });

  it('估值区间：截尾方差模型让单条品质线索即可灵敏收窄，且参考区间约束始终成立', () => {
    const box = generateBlindBox('nouveau', 998877);
    const ref = VENUES.nouveau.refRange;
    // 对前 4 件给出品质线索（模拟玩家首轮买多条品质线索后的反馈）
    let k: Knowledge = {};
    for (const it of box.items.slice(0, 4)) {
      const f = box.facts.find((x) => x.itemId === it.id && x.kind === 'quality')!;
      k = applyFactToKnowledge(box, k, f.id);
    }
    const empty = estimateRange('nouveau', box.items.length, {});
    const after = estimateRange('nouveau', box.items.length, k);
    expect(empty).toEqual(ref);
    expect(after.hi - after.lo).toBeLessThan(ref.hi - ref.lo);
  });
});
