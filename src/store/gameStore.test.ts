import { beforeEach, describe, expect, it } from 'vitest';
import { canPlayerAct, computeStartPrice, nextMinBid } from '../engine/auction';
import { knowsFact, lotMinBid, validateClueBid } from '../engine/clues';
import { HUMAN_ID, VENUES } from '../engine/constants';
import { createCareerStats, createSeason, rankSeasonPlayers, seasonWindow } from '../engine/season';
import type { FinalAuctionState, Money, VenueId } from '../engine/types';
import { buildSave, GOD_COINS, useGameStore } from './gameStore';
import { buildAiObservation } from './observation';
import { createDefaultSave, parseSaveString } from './storage';
import type { SaveData } from './types';

const use = useGameStore;

function freshSave(seasonSeed = 424242, humanCumulative = 0): SaveData {
  const save = createDefaultSave(1_700_000_000_000);
  save.season = createSeason(1, seasonSeed);
  save.season.players[HUMAN_ID]!.cumulative = humanCumulative;
  return save;
}

function startFresh(venue: VenueId = 'mass', seasonSeed = 424242, humanCumulative = 0): void {
  use.getState().bootstrapFromSave(freshSave(seasonSeed, humanCumulative));
  use.getState().selectVenue(venue);
}

type HumanPolicy = (ctx: { min: Money; fa: FinalAuctionState; humanCoins: Money; humanBidsUsed: number }) => 'bid' | 'pass';

/** 自动跳过线索阶段直到进入最终拍卖（遇到提前竞拍则确认并进入） */
function driveToFinalAuction(maxSteps = 80): void {
  for (let i = 0; i < maxSteps; i++) {
    const s = use.getState();
    if (s.phase === 'FINAL_AUCTION') return;
    if (s.phase === 'MATCH') s.startCluesFromMatch();
    else if (s.phase === 'CLUE_PERSONAL') s.skipPersonalClue();
    else if (s.phase === 'CLUE_SHARED') s.skipShared();
    else if (s.phase === 'EARLY_BID') s.ackEarlyBid();
    else if (s.phase === 'CLUE_AUCTION') s.endClueAuction();
    else break;
  }
  throw new Error(`未能进入最终拍卖，当前阶段：${use.getState().phase}`);
}

function driveFinal(policy: HumanPolicy, maxSteps = 80): void {
  for (let i = 0; i < maxSteps; i++) {
    const s = use.getState();
    if (s.phase !== 'FINAL_AUCTION') return;
    const g = s.game!;
    const fa = g.finalAuction!;
    if (fa.finished) return;
    const human = g.players.find((p) => p.isHuman)!;
    const can = canPlayerAct(fa, HUMAN_ID, human.coins);
    if (can.can && policy({ min: nextMinBid(fa), fa, humanCoins: human.coins, humanBidsUsed: fa.bidsUsed[HUMAN_ID] ?? 0 }) === 'bid') {
      s.humanFinalBid(nextMinBid(fa));
      continue;
    }
    s.stepFinalAuction();
    if (i % 3 === 2) {
      const cur = use.getState();
      if (cur.phase === 'FINAL_AUCTION' && cur.game?.turnDeadline != null) cur.tickTimer(cur.game.turnDeadline + 1);
    }
  }
  const end = use.getState();
  if (end.phase === 'FINAL_AUCTION' && end.game?.turnDeadline != null) end.tickTimer(end.game.turnDeadline + 1);
  if (use.getState().phase === 'FINAL_AUCTION') throw new Error('最终拍卖未在安全步数内结束');
}

const alwaysBid: HumanPolicy = ({ min, humanCoins, humanBidsUsed }) =>
  humanBidsUsed < 5 && min <= humanCoins ? 'bid' : 'pass';
const alwaysPass: HumanPolicy = () => 'pass';

function playAutoGame(venue: VenueId, policy: HumanPolicy): void {
  use.getState().selectVenue(venue);
  expect(use.getState().phase).toBe('MATCH');
  driveToFinalAuction();
  driveFinal(policy);
  expect(use.getState().phase).toBe('REVEAL');
  use.getState().goSettlement();
  expect(use.getState().phase).toBe('SETTLEMENT');
  use.getState().proceedFromSettlement();
}

describe('gameStore 状态机：入场与线索回合', () => {
  beforeEach(() => {
    use.getState().bootstrapFromSave(null);
  });

  it('未解锁的新贵场 / 富豪场不能进入；大众场免费入场且不扣除四人硬币', () => {
    use.getState().selectVenue('nouveau');
    expect(use.getState().phase).toBe('MENU');
    expect(use.getState().game).toBeNull();
    use.getState().selectVenue('tycoon');
    expect(use.getState().phase).toBe('MENU');
    expect(use.getState().game).toBeNull();

    use.getState().selectVenue('mass');
    const s = use.getState();
    expect(s.phase).toBe('MATCH');
    const g = s.game!;
    expect(VENUES.mass.entryFee).toBe(0);
    expect(g.players.length).toBe(4);
    expect(g.players[0]!.isHuman).toBe(true);
    expect(new Set(g.players.map((p) => p.id)).size).toBe(4);
    expect(g.lineup.length).toBe(3);
    for (const p of g.players) {
      expect(p.spend.entry).toBe(VENUES.mass.entryFee);
      // 大众场免费入场，不扣除任何硬币
      expect(p.coins).toBe(3_000_000);
    }
    expect(g.box.items.length).toBeGreaterThanOrEqual(VENUES.mass.itemCountRange[0]);
    expect(g.box.items.length).toBeLessThanOrEqual(VENUES.mass.itemCountRange[1]);
    expect(g.log.length).toBeGreaterThanOrEqual(3);
    // 对局种子可复现
    expect(g.seed).toBeGreaterThan(0);
  });

  it('新贵场 / 富豪场解锁后可进入并扣入场费；新赛季重置后重新锁定', () => {
    // 达标存档：赛季累计 150 万 + 完成 2 局新贵场
    const save = freshSave(424242, 1_500_000);
    save.season.venueGames = { mass: 3, nouveau: 2, tycoon: 0 };
    use.getState().bootstrapFromSave(save);

    use.getState().selectVenue('nouveau');
    expect(use.getState().phase).toBe('MATCH');
    expect(use.getState().game!.venue).toBe('nouveau');
    // 累计 150 万 + 初始 300 万 = 450 万，扣 20 万入场费后 430 万
    expect(use.getState().game!.players.find((p) => p.isHuman)!.coins).toBe(4_300_000);

    use.getState().bootstrapFromSave(save);
    use.getState().selectVenue('tycoon');
    expect(use.getState().phase).toBe('MATCH');
    expect(use.getState().game!.venue).toBe('tycoon');
    // 累计 150 万 + 初始 300 万 = 450 万，扣 50 万入场费后 400 万
    expect(use.getState().game!.players.find((p) => p.isHuman)!.coins).toBe(4_000_000);

    // 新赛季累计硬币与场次进度清零：重新锁定新贵场与富豪场
    use.getState().startNewSeason();
    expect(use.getState().season.players[HUMAN_ID]!.cumulative).toBe(0);
    use.getState().selectVenue('nouveau');
    expect(use.getState().phase).toBe('MENU');
    expect(use.getState().game).toBeNull();
    use.getState().selectVenue('tycoon');
    expect(use.getState().phase).toBe('MENU');
    expect(use.getState().game).toBeNull();
  });

  it('个人线索：3 条候选，限购 1 条，购买后写入知识并从线索池移除，候选不会包含已掌握事实', () => {
    startFresh('mass');
    use.getState().startCluesFromMatch();
    let s = use.getState();
    expect(s.phase).toBe('CLUE_PERSONAL');
    expect(s.game!.round).toBe(1);
    expect(s.game!.personal.offers.length).toBe(3);

    const g0 = s.game!;
    for (const o of g0.personal.offers) {
      expect(o.price).toBe(VENUES.mass.cluePrices[o.grade]);
      expect(knowsFact(g0.knowledge[HUMAN_ID] ?? {}, { itemId: Number(o.factId.split(':')[0]), kind: o.kind })).toBe(false);
    }

    const offer = g0.personal.offers[0]!;
    const humanBefore = g0.players.find((p) => p.isHuman)!;
    const poolBefore = g0.pool.length;
    s.buyPersonalClue(offer.id);
    s = use.getState();
    const g1 = s.game!;
    const humanAfter = g1.players.find((p) => p.isHuman)!;
    expect(humanAfter.coins).toBe(humanBefore.coins - offer.price); // 个人线索费实时从余额扣除
    expect(humanAfter.spend.personalClue).toBe(offer.price);
    expect(humanAfter.cluesAcquired).toBe(1);
    expect(g1.personal.boughtOfferId).toBe(offer.id);
    expect(g1.pool.length).toBe(poolBefore - 1);
    expect(g1.pool.some((f) => f.id === offer.factId)).toBe(false);
    const learned = g1.knowledge[HUMAN_ID]![Number(offer.factId.split(':')[0])];
    const fact = g1.box.facts.find((f) => f.id === offer.factId)!;
    expect(knowsFact(g1.knowledge[HUMAN_ID]!, fact, g1.boxKnowledge?.[HUMAN_ID])).toBe(true);
    expect(learned).toBeDefined();
    if (!fact.targetIds || fact.targetIds.length <= 1) {
      expect(knowsFact(g1.knowledge[HUMAN_ID]!, { itemId: fact.itemId, kind: offer.kind, paramQuality: fact.paramQuality, paramCategory: fact.paramCategory, paramSize: fact.paramSize }, g1.boxKnowledge?.[HUMAN_ID])).toBe(true);
    }

    // 本回合再次购买会被拒绝（状态不变）
    s.buyPersonalClue(g0.personal.offers[1]!.id);
    expect(use.getState().game).toBe(g1);
  });

  it('共享线索：全场四人都学到同一条且从池中移除；回合 1 无提前竞拍，直接进入珍贵线索拍卖', () => {
    startFresh('mass');
    use.getState().startCluesFromMatch();
    use.getState().skipPersonalClue();
    let s = use.getState();
    expect(s.phase).toBe('CLUE_SHARED');
    const g = s.game!;
    expect(g.shared).not.toBeNull();
    const shared = g.shared!;
    const fact = g.box.facts.find((f) => f.id === shared.factId)!;
    for (const p of g.players) expect(knowsFact(g.knowledge[p.id]!, fact, g.boxKnowledge?.[p.id])).toBe(true);
    expect(g.pool.some((f) => f.id === shared.factId)).toBe(false);
    expect(shared.text.length).toBeGreaterThan(4);
    // 第 1 回合不能提前竞拍
    s.tryEarlyBidHuman();
    expect(use.getState().phase).toBe('CLUE_SHARED');
    expect(use.getState().game!.earlyBid.used).toBe(false);
    s.skipShared();
    expect(use.getState().phase).toBe('CLUE_AUCTION');
    expect(use.getState().game!.clueAuction!.lots.length).toBe(3);
  });

  it('珍贵线索：领先时不能切换；被顶掉后可重新选择；结束竞价后最多拍得 1 条并扣费', () => {
    startFresh('mass');
    use.getState().startCluesFromMatch();
    use.getState().skipPersonalClue();
    use.getState().skipShared();
    expect(use.getState().phase).toBe('CLUE_AUCTION');

    let led = false;
    for (let attempt = 0; attempt < 8 && !led; attempt++) {
      const s = use.getState();
      const g = s.game!;
      const auction = g.clueAuction!;
      const human = g.players.find((p) => p.isHuman)!;
      const target = auction.lots.find(
        (l) =>
          validateClueBid(auction, g.venue, HUMAN_ID, l.id, lotMinBid(g.venue, l), human.coins).ok,
      );
      if (!target) break;
      const expected = lotMinBid(g.venue, target);
      s.humanClueBid(target.id);
      const after = use.getState().game!.clueAuction!;
      const lotAfter = after.lots.find((l) => l.id === target.id)!;
      expect(lotAfter.currentBid).toBeGreaterThanOrEqual(expected);
      led = after.lots.some((l) => l.leaderId === HUMAN_ID);
      if (!led) expect(after.standing[HUMAN_ID]).toBeNull(); // 被顶掉：报价失效，可重新选择
    }
    expect(led).toBe(true);
    const s1 = use.getState();
    const auction1 = s1.game!.clueAuction!;
    const mine = auction1.lots.find((l) => l.leaderId === HUMAN_ID)!;
    const other = auction1.lots.find((l) => l.id !== mine.id)!;
    const snapshot = JSON.stringify(auction1);
    s1.humanClueBid(other.id); // 领先期间切换应被拒绝
    expect(JSON.stringify(use.getState().game!.clueAuction)).toBe(snapshot);

    const humanBefore = use.getState().game!.players.find((p) => p.isHuman)!;
    const knowledgeBefore = JSON.stringify(use.getState().game!.knowledge[HUMAN_ID]) + JSON.stringify(use.getState().game!.boxKnowledge?.[HUMAN_ID]);
    const roundBefore = use.getState().game!.round;
    use.getState().endClueAuction();
    const s2 = use.getState();
    expect(s2.phase).toBe('CLUE_PERSONAL');
    expect(s2.game!.round).toBe(roundBefore + 1);
    const humanAfter = s2.game!.players.find((p) => p.isHuman)!;
    expect(humanAfter.coins).toBe(humanBefore.coins - mine.currentBid); // 珍贵线索成交费实时扣除
    expect(humanAfter.spend.preciousClue).toBe(mine.currentBid);
    expect(humanAfter.cluesAcquired).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(s2.game!.knowledge[HUMAN_ID]) + JSON.stringify(s2.game!.boxKnowledge?.[HUMAN_ID])).not.toBe(knowledgeBefore);
    expect(s2.game!.clueAuction).toBeNull();

    // 新回合的个人候选不会包含玩家已掌握的事实（线索去重）
    const offers = s2.game!.personal.offers;
    for (const o of offers) {
      const kind = o.factId.split(':')[1] as 'category' | 'quality' | 'footprint';
      expect(knowsFact(s2.game!.knowledge[HUMAN_ID]!, { itemId: Number(o.factId.split(':')[0]), kind })).toBe(false);
    }
    expect(new Set(offers.map((o) => o.factId)).size).toBe(offers.length);
  });
});

describe('gameStore 状态机：提前竞拍、最终拍卖与结算', () => {
  it('第 2 回合提前竞拍：扣费、锁定功能、附赠私人线索、自动按起拍价出价并进入最终拍卖', () => {
    startFresh('mass');
    use.getState().startCluesFromMatch();
    use.getState().skipPersonalClue();
    use.getState().skipShared();
    use.getState().endClueAuction();
    expect(use.getState().phase).toBe('CLUE_PERSONAL');
    expect(use.getState().game!.round).toBe(2);
    use.getState().skipPersonalClue();
    expect(use.getState().phase).toBe('CLUE_SHARED');

    const s0 = use.getState();
    const g0 = s0.game!;
    const human0 = g0.players.find((p) => p.isHuman)!;
    const fee = VENUES.mass.earlyBidFees[2]!;
    expect(fee).toBe(150_000);
    const startPrice = computeStartPrice(VENUES.mass.refRange);

    s0.tryEarlyBidHuman();
    let s = use.getState();
    expect(s.phase).toBe('EARLY_BID');
    let g = s.game!;
    let human = g.players.find((p) => p.isHuman)!;
    expect(g.earlyBid.used).toBe(true);
    expect(g.earlyBid.by).toBe(HUMAN_ID);
    expect(g.earlyBid.fee).toBe(fee);
    expect(g.earlyBid.round).toBe(2);
    expect(g.earlyBid.extraClue).not.toBeNull();
    expect(human.coins).toBe(human0.coins - fee); // 提前竞拍费发起时实时扣除
    expect(human.spend.earlyBid).toBe(fee);
    // 只有发起者一人付了提前竞拍费
    for (const p of g.players) {
      if (!p.isHuman) expect(p.spend.earlyBid).toBe(0);
    }
    // 附赠线索已写入玩家知识
    const extraFact = g.box.facts.find((f) => f.id === g.earlyBid.extraClue!.factId)!;
    expect(knowsFact(g.knowledge[HUMAN_ID]!, extraFact)).toBe(true);

    // 再次发起无效（功能已锁定）
    s.tryEarlyBidHuman();
    expect(use.getState().game!.earlyBid.by).toBe(HUMAN_ID);

    s.ackEarlyBid();
    s = use.getState();
    expect(s.phase).toBe('FINAL_AUCTION');
    g = s.game!;
    const fa = g.finalAuction!;
    expect(fa.startPrice).toBe(startPrice);
    expect(fa.highBidderId).toBe(HUMAN_ID);
    expect(fa.currentPrice).toBe(startPrice);
    expect(fa.pricePaid).toBe(0);
    expect(fa.bidsUsed[HUMAN_ID]).toBe(1); // 自动出价消耗 1 次机会
    expect(fa.finished).toBe(false);
    expect(canPlayerAct(fa, HUMAN_ID, human.coins)).toEqual({ can: false, reason: 'is-leader' }); // 领先者不能自加价
    expect(canPlayerAct(fa, g.players.find((p) => !p.isHuman)!.id, 3_000_000).can).toBe(true); // 非领先 AI 无需等回合即可出价
    expect(typeof g.turnDeadline).toBe('number'); // 30 秒全局倒计时已开启
  });

  it('未提前竞拍时：自由竞价开局无领先者，30 秒全局倒计时落槌；出价校验（最低加价 / 余额 / 次数）生效', () => {
    let seeded = false;
    for (let seed = 1; seed <= 80 && !seeded; seed++) {
      startFresh('mass', seed);
      driveToFinalAuction();
      const g = use.getState().game!;
      seeded = g.earlyBid.used === false && g.finalAuction !== null && g.finalAuction.highBidderId === null;
    }
    expect(seeded).toBe(true);
    let s = use.getState();
    let g = s.game!;
    let fa = g.finalAuction!;
    const start = computeStartPrice(VENUES.mass.refRange);
    expect(fa.startPrice).toBe(start);
    expect(fa.highBidderId).toBeNull();
    expect(typeof g.turnDeadline).toBe('number');
    const globalDeadline = g.turnDeadline!;

    s.humanFinalBid(start - 10_000);
    expect(use.getState().game!.finalAuction!.totalBids).toBe(0);
    s.humanFinalBid(start);
    s = use.getState();
    g = s.game!;
    fa = g.finalAuction!;
    expect(fa.highBidderId).toBe(HUMAN_ID);
    expect(fa.bidsUsed[HUMAN_ID]).toBe(1);
    expect(s.phase).toBe('FINAL_AUCTION');
    expect(g.turnDeadline).toBe(globalDeadline); // 出价不重置全局倒计时
    s.humanFinalBid(start + 100_000);
    expect(use.getState().game!.finalAuction!.totalBids).toBe(1); // 自加价被拒

    driveFinal(alwaysBid);
    s = use.getState();
    g = s.game!;
    fa = g.finalAuction!;
    expect(fa.finished).toBe(true);
    expect(fa.bidsUsed[HUMAN_ID]).toBeLessThanOrEqual(5);
    for (const p of g.players) expect(fa.bidsUsed[p.id] ?? 0).toBeLessThanOrEqual(5);
    expect(fa.totalBids).toBe(Object.values(fa.bidsUsed).reduce((a, b) => a + b, 0));
    expect(s.phase).toBe('REVEAL');
    if (fa.winnerId) {
      expect(fa.pricePaid).toBe(fa.currentPrice);
      expect(fa.highBidderId).toBe(fa.winnerId);
      expect(fa.pricePaid).toBeLessThanOrEqual(use.getState().game!.players.find((p) => p.id === fa.winnerId)!.coins + fa.pricePaid);
    } else {
      expect(fa.pricePaid).toBe(0);
    }
  });

  it('结算：净收益公式与硬币 / 累计硬币一致，赛季统计写回；下一局回到大厅', () => {
    startFresh('mass');
    driveToFinalAuction();
    driveFinal(alwaysBid);
    const sReveal = use.getState();
    expect(sReveal.phase).toBe('REVEAL');
    const g0 = sReveal.game!;
    const fa = g0.finalAuction!;
    sReveal.goSettlement();
    const s = use.getState();
    expect(s.phase).toBe('SETTLEMENT');
    const g = s.game!;
    const res = g.settlement!;
    expect(res).not.toBeNull();
    expect(res.boxValue).toBe(g.box.totalValue);
    expect(res.winnerId).toBe(fa.winnerId);
    expect(res.pricePaid).toBe(fa.pricePaid);
    const human = g.players.find((p) => p.isHuman)!;
    const row = res.rows.find((r) => r.playerId === HUMAN_ID)!;
    const expectedNet =
      fa.winnerId === HUMAN_ID
        ? g0.box.totalValue - fa.pricePaid - human.spend.entry - human.spend.personalClue - human.spend.preciousClue - human.spend.earlyBid
        : row.dividend - human.spend.entry - human.spend.personalClue - human.spend.preciousClue - human.spend.earlyBid;
    expect(row.net).toBe(expectedNet);
    expect(human.cumulative).toBe(row.net); // 赛前累计为 0
    expect(human.coins).toBe(3_000_000 + row.net); // 入场费与线索费已在过程中扣除，结算后余额回到 初始 + 净收益
    // 三人分红之和 = 超额部分
    const divSum = res.rows.reduce((t, r) => t + r.dividend, 0);
    expect(divSum).toBe(res.excess);
    // 赛季写回
    expect(s.season.gamesPlayed).toBe(1);
    expect(s.season.venueGames.mass).toBe(1);
    expect(s.season.results.length).toBe(1);
    expect(s.season.results[0]!.humanNet).toBe(row.net);
    expect(s.season.players[HUMAN_ID]!.cumulative).toBe(row.net);
    expect(s.season.players[HUMAN_ID]!.gamesPlayed).toBe(1);
    // 幂等：重复调用 goSettlement 不会重复结算
    const cumBefore = s.season.players[HUMAN_ID]!.cumulative;
    s.goSettlement();
    expect(use.getState().season.players[HUMAN_ID]!.cumulative).toBe(cumBefore);

    s.proceedFromSettlement();
    expect(use.getState().phase).toBe('MENU');
    expect(use.getState().game).toBeNull();
    expect(use.getState().season.gamesPlayed).toBe(1);
  });

  it('AI 提前竞拍：在玩家跳过时按性格触发，且每局最多一人成功发起（可复现）', () => {
    let foundSeed: number | null = null;
    let foundBy: string | null = null;
    for (let seed = 1; seed <= 40 && foundSeed === null; seed++) {
      startFresh('mass', seed);
      use.getState().startCluesFromMatch();
      use.getState().skipPersonalClue();
      use.getState().skipShared(); // 第 1 回合 → 线索拍卖
      use.getState().endClueAuction(); // → 第 2 回合个人线索
      use.getState().skipPersonalClue(); // → 第 2 回合共享线索
      use.getState().skipShared(); // 玩家跳过 → AI 抢先判定
      const s = use.getState();
      const g = s.game!;
      if (s.phase === 'EARLY_BID') {
        expect(g.earlyBid.used).toBe(true);
        expect(g.earlyBid.by).not.toBe(HUMAN_ID);
        expect(g.earlyBid.by).not.toBeNull();
        expect(g.earlyBid.fee).toBe(VENUES.mass.earlyBidFees[2]);
        // 只有发起者支付了提前竞拍费
        const payers = g.players.filter((p) => p.spend.earlyBid > 0);
        expect(payers.length).toBe(1);
        expect(payers[0]!.id).toBe(g.earlyBid.by);
        expect(payers[0]!.spend.earlyBid).toBe(g.earlyBid.fee);
        // 发起者已获得额外的私人线索
        const extra = g.earlyBid.extraClue;
        expect(extra).not.toBeNull();
        expect(knowsFact(g.knowledge[g.earlyBid.by!]!, g.box.facts.find((f) => f.id === extra!.factId)!)).toBe(true);
        // 其他人不知道这条私人线索（除非自己本来就掌握）
        foundSeed = seed;
        foundBy = g.earlyBid.by;
      } else {
        expect(s.phase).toBe('CLUE_AUCTION');
        expect(g.earlyBid.used).toBe(false);
      }
    }
    expect(foundSeed).not.toBeNull();
    expect(foundBy).not.toBe(HUMAN_ID);

    // 同一颗种子重放 → 同一位 AI 发起提前竞拍（确定性）
    startFresh('mass', foundSeed!);
    use.getState().startCluesFromMatch();
    use.getState().skipPersonalClue();
    use.getState().skipShared();
    use.getState().endClueAuction();
    use.getState().skipPersonalClue();
    use.getState().skipShared();
    expect(use.getState().phase).toBe('EARLY_BID');
    expect(use.getState().game!.earlyBid.by).toBe(foundBy);

    // 确认后自动以起拍价参与最终拍卖
    use.getState().ackEarlyBid();
    const fa = use.getState().game!.finalAuction!;
    expect(fa.highBidderId).toBe(foundBy);
    expect(fa.currentPrice).toBe(fa.startPrice);
    expect(fa.bidsUsed[foundBy!]).toBe(1);
    expect(use.getState().phase).toBe('FINAL_AUCTION');
  });

  it('AI 观察不含玩家私有线索与盲盒真值（结构化防作弊）', () => {
    startFresh('mass');
    use.getState().startCluesFromMatch();
    const g0 = use.getState().game!;
    const offer = g0.personal.offers[0]!;
    use.getState().buyPersonalClue(offer.id);
    use.getState().skipPersonalClue();
    const g = use.getState().game!;
    const aiPlayer = g.players.find((p) => !p.isHuman)!;
    const obs = buildAiObservation({
      aiId: aiPlayer.id,
      venue: g.venue,
      round: g.round,
      itemCount: g.box.items.length,
      players: g.players,
      ownKnowledge: g.knowledge[aiPlayer.id]!,
      earlyBid: g.earlyBid,
      clueAuction: null,
      finalAuction: null,
    });
    const json = JSON.stringify(obs);
    // 玩家刚买的私有线索事实 ID 不应出现在 AI 的观察里
    expect(json).not.toContain(offer.factId);
    // 不含盲盒真值与藏品列表
    expect(json).not.toContain('totalValue');
    expect(json).not.toContain('facts');
    expect(Object.keys(obs)).not.toContain('box');
    expect(obs.knowledge).toBe(g.knowledge[aiPlayer.id]);
    expect(obs.knowledge).not.toBe(g.knowledge[HUMAN_ID]);

    // 线索拍卖阶段：公开视图不暴露线索指向的具体藏品（无 factId）
    use.getState().skipShared();
    const g2 = use.getState().game!;
    const auction = g2.clueAuction!;
    const obs2 = buildAiObservation({
      aiId: aiPlayer.id,
      venue: g2.venue,
      round: g2.round,
      itemCount: g2.box.items.length,
      players: g2.players,
      ownKnowledge: g2.knowledge[aiPlayer.id]!,
      earlyBid: g2.earlyBid,
      clueAuction: auction,
      finalAuction: null,
    });
    const marketJson = JSON.stringify(obs2.clueMarket);
    expect(marketJson).not.toContain('factId');
    for (const lot of auction.lots) expect(marketJson).not.toContain(lot.factId);
  });

  it('刷新恢复：对局中途存档 → 解析 → 还原后可继续推进，状态一致', () => {
    startFresh('mass', 777);
    use.getState().startCluesFromMatch();
    use.getState().buyPersonalClue(use.getState().game!.personal.offers[0]!.id);
    use.getState().skipPersonalClue();
    expect(use.getState().phase).toBe('CLUE_SHARED');

    const now = Date.now();
    const save = buildSave(use.getState(), now);
    const parsed = parseSaveString(JSON.stringify(save), now);
    expect(parsed.status).toBe('ok');
    const loaded = parsed.save!;
    expect(loaded.phase).toBe('CLUE_SHARED');
    expect({ ...loaded.game!, phaseDeadline: null }).toEqual({ ...save.game!, phaseDeadline: null });

    use.getState().bootstrapFromSave(loaded);
    const s = use.getState();
    expect(s.phase).toBe('CLUE_SHARED');
    expect(s.game!.seed).toBe(save.game!.seed);
    expect(s.game!.log.length).toBe(save.game!.log.length);
    expect(s.game!.knowledge[HUMAN_ID]).toEqual(save.game!.knowledge[HUMAN_ID]);
    expect(s.game!.pool.length).toBe(save.game!.pool.length);
    expect(s.season.seasonSeed).toBe(777);

    // 继续推进不报错
    use.getState().skipShared();
    expect(['CLUE_AUCTION', 'EARLY_BID', 'FINAL_AUCTION']).toContain(use.getState().phase);
    driveToFinalAuction();
    driveFinal(alwaysPass);
    use.getState().goSettlement();
    expect(use.getState().phase).toBe('SETTLEMENT');
  });
});

describe('gameStore 赛季与每日挑战', () => {
  it('时间制周赛季：未到结束时间可一直对局；到期后按累计硬币结算进 SEASON_END，开启新赛季重置（保留成就与荣誉）', () => {
    use.getState().bootstrapFromSave(freshSave(2026));
    for (let i = 0; i < 3; i++) {
      playAutoGame('mass', i % 2 === 0 ? alwaysBid : alwaysPass);
      const s = use.getState();
      expect(s.phase).toBe('MENU');
      expect(s.season.gamesPlayed).toBe(i + 1);
      expect(s.season.results.length).toBe(i + 1);
      // 每局开局前刷新名次（赛季结束时保留的即最后一局开始前）
      expect(s.season.rankBeforeFinalGame).not.toBeNull();
    }
    const before = use.getState();
    const sum = before.season.results.reduce((t, r) => t + r.humanNet, 0);
    expect(before.season.players[HUMAN_ID]!.cumulative).toBe(sum);
    expect(before.season.venueGames.mass).toBe(3);
    expect(Object.values(before.season.players).reduce((t, p) => t + p.gamesPlayed, 0)).toBe(3 * 4);

    // 模拟赛季到点：把结束时间调到过去并触发到点检查
    useGameStore.setState((st) => ({ season: { ...st.season, endsAt: Date.now() - 1 } }));
    use.getState().checkSeasonRollover();
    const ended = use.getState();
    expect(ended.phase).toBe('SEASON_END');
    expect(ended.game).toBeNull();
    expect(ended.season.gamesPlayed).toBe(3);
    expect(ended.season.results.length).toBe(3);
    expect(ended.honors.seasonsPlayed).toBe(1);
    expect(ended.honors.championships).toBe(ended.honors.championSeasons.length);

    // 赛季结算后选择场次无效
    use.getState().selectVenue('mass');
    expect(use.getState().phase).toBe('SEASON_END');
    expect(use.getState().game).toBeNull();

    // 开启新赛季：按当前时间进入对应周赛季并重置进度
    const oldSeasonId = use.getState().season.seasonId;
    const keptAchievements = use.getState().achievements;
    const keptHonors = use.getState().honors;
    use.getState().startNewSeason();
    const ns = use.getState();
    expect(ns.phase).toBe('MENU');
    expect(ns.season.seasonId).toBe(seasonWindow(Date.now()).seasonId);
    expect(ns.season.gamesPlayed).toBe(0);
    expect(ns.season.results).toEqual([]);
    expect(ns.season.venueGames).toEqual({ mass: 0, nouveau: 0, tycoon: 0 });
    expect(ns.season.players[HUMAN_ID]!.cumulative).toBe(0);
    expect(ns.season.endsAt).toBeGreaterThan(Date.now());
    expect(ns.achievements).toEqual(keptAchievements);
    expect(ns.honors).toEqual(keptHonors);
    void oldSeasonId;
  });

  it('赛季结算计入硬币累积历史总榜：开新赛季保留、重置存档清空', () => {
    use.getState().bootstrapFromSave(freshSave(424242, 0));
    playAutoGame('mass', alwaysPass);
    const before = use.getState();
    expect(before.phase).toBe('MENU');
    const beforeHumanCum = before.season.players[HUMAN_ID]!.cumulative;
    const championId = rankSeasonPlayers(before.season.players)[0]!;

    // 到点触发赛季结算：整季累计硬币计入历史总榜
    useGameStore.setState((st) => ({ season: { ...st.season, endsAt: Date.now() - 1 } }));
    use.getState().checkSeasonRollover();
    const ended = use.getState();
    expect(ended.phase).toBe('SEASON_END');
    expect(ended.career.lastSeasonId).toBe(before.season.seasonId);
    expect(ended.career.players[HUMAN_ID]).toEqual({
      cumulative: beforeHumanCum,
      seasons: 1,
      titles: championId === HUMAN_ID ? 1 : 0,
      wins: before.season.players[HUMAN_ID]!.wins,
      gamesPlayed: 1,
    });
    expect(ended.career.players[championId]!.titles).toBe(1);

    // 开启新赛季：历史总榜保留
    use.getState().startNewSeason();
    expect(use.getState().career).toEqual(ended.career);

    // 重置存档：历史总榜清空
    use.getState().resetSave();
    expect(use.getState().career).toEqual(createCareerStats());
  });

  it('到期处理：空赛季直接切换当前周赛季；过期但有进度时点入场先结算；结算阶段跨周后点继续进入赛季结算', () => {
    // 空赛季（无对局无补贴）到期：静默切换当前周赛季，不展示空结算也不计荣誉
    use.getState().bootstrapFromSave(freshSave(111));
    useGameStore.setState((st) => ({
      season: { ...st.season, startsAt: Date.now() - 8 * 86400000, endsAt: Date.now() - 1 },
    }));
    use.getState().checkSeasonRollover();
    let s = use.getState();
    expect(s.phase).toBe('MENU');
    expect(s.season.seasonId).toBe(seasonWindow(Date.now()).seasonId);
    expect(s.season.endsAt).toBeGreaterThan(Date.now());
    expect(s.season.gamesPlayed).toBe(0);
    expect(s.honors.seasonsPlayed).toBe(0);

    // 有过期进度时点入场：不进入对局，先按上一季数据结算
    use.getState().bootstrapFromSave(freshSave(222));
    playAutoGame('mass', alwaysPass);
    useGameStore.setState((st) => ({ season: { ...st.season, endsAt: Date.now() - 1 } }));
    use.getState().selectVenue('mass');
    s = use.getState();
    expect(s.phase).toBe('SEASON_END');
    expect(s.game).toBeNull();
    expect(s.season.gamesPlayed).toBe(1);
    expect(s.honors.seasonsPlayed).toBe(1);

    // 本局结算后跨周：点继续直接进入赛季结算（本局仍计入旧赛季）
    use.getState().bootstrapFromSave(freshSave(333));
    use.getState().selectVenue('mass');
    driveToFinalAuction();
    driveFinal(alwaysPass);
    use.getState().goSettlement();
    expect(use.getState().phase).toBe('SETTLEMENT');
    useGameStore.setState((st) => ({ season: { ...st.season, endsAt: Date.now() - 1 } }));
    use.getState().proceedFromSettlement();
    s = use.getState();
    expect(s.phase).toBe('SEASON_END');
    expect(s.season.gamesPlayed).toBe(1);
    expect(s.season.results.length).toBe(1);
    expect(s.season.rankBeforeFinalGame).not.toBeNull();
    expect(s.honors.seasonsPlayed).toBe(1);
  });

  it('每日挑战：同一日期同一种子，使用新贵场单局，不改动赛季数据，完成即解锁「每日挑战」', () => {
    use.getState().bootstrapFromSave(freshSave(111));
    use.getState().startDaily();
    let s = use.getState();
    expect(s.phase).toBe('MATCH');
    const g = s.game!;
    expect(g.mode).toBe('daily');
    expect(g.venue).toBe('nouveau');
    expect(g.totalGames).toBe(1);
    expect(g.gameNumber).toBe(1);
    expect(g.players[0]!.coins).toBe(3_000_000 - VENUES.nouveau.entryFee);
    expect(g.players[0]!.spend.entry).toBe(VENUES.nouveau.entryFee);
    const seasonBefore = JSON.stringify(s.season);
    const seed1 = g.seed;

    driveToFinalAuction();
    driveFinal(alwaysBid);
    use.getState().goSettlement();
    s = use.getState();
    expect(s.phase).toBe('SETTLEMENT');
    expect(s.achievements['daily_done']).toBeDefined();
    expect(s.pendingUnlocks).toContain('daily_done');
    expect(s.daily.plays).toBe(1);
    expect(s.daily.lastDate).toBe(s.today);
    expect(s.daily.bestNet).toBe(s.game!.settlement!.rows.find((r) => r.playerId === HUMAN_ID)!.net);
    expect(JSON.stringify(s.season)).toBe(seasonBefore); // 赛季数据未被改动
    use.getState().proceedFromSettlement();
    expect(use.getState().phase).toBe('SEASON_END');

    // 重新开始每日挑战仍得到同一颗种子
    use.getState().startNewSeason();
    use.getState().startDaily();
    expect(use.getState().game!.seed).toBe(seed1);
  });
});

describe('自检修复回归：实时扣费守恒、退出本场与自动线索竞价', () => {
  it('全玩家钱包守恒：实时扣费 + 结算补差后，每个人的 coins 都精确等于 初始可用余额 + row.net', () => {
    startFresh('mass');
    use.getState().startCluesFromMatch();
    // 玩家购买一条线索（若买得起），验证钱包即时减少
    const g0 = use.getState().game!;
    const h0 = g0.players.find((p) => p.isHuman)!;
    const offer = g0.personal.offers[0]!;
    use.getState().buyPersonalClue(offer.id);
    const h1 = use.getState().game!.players.find((p) => p.isHuman)!;
    expect(h1.coins).toBe(h0.coins - offer.price);

    driveToFinalAuction();
    driveFinal(alwaysBid);
    const walletBeforeSettle = use.getState().game!.players.map((p) => ({ id: p.id, coins: p.coins }));
    use.getState().goSettlement();
    const gEnd = use.getState().game!;
    expect(gEnd.settlement).not.toBeNull();
    for (const p of gEnd.players) {
      const row = gEnd.settlement!.rows.find((r) => r.playerId === p.id)!;
      // 若获拍，结算入账 V - P；未获拍入账分红 → 与行净收益恒等（因费用已扣）
      const entryInitial = walletBeforeSettle.find((w) => w.id === p.id)!.coins + row.entryFee + row.clueSpend + row.earlyBidFee;
      expect(p.coins).toBe(entryInitial + row.net);
      expect(p.cumulative).toBe(p.cumulativeBefore + row.net);
    }
  });

  it('玩家「退出本场竞价」：永久退出后不再轮到玩家，AI 继续竞价直至自然落槌，玩家仍参与分红结算', () => {
    let seeded = false;
    for (let seed = 1; seed <= 120 && !seeded; seed++) {
      startFresh('mass', seed);
      driveToFinalAuction();
      const g = use.getState().game!;
      seeded = g.earlyBid.used === false && g.finalAuction !== null;
    }
    expect(seeded).toBe(true);
    const bidsBefore = use.getState().game!.finalAuction!.bidsUsed[HUMAN_ID] ?? 0;
    use.getState().humanExitAuction();
    const sExit = use.getState();
    if (sExit.phase === 'FINAL_AUCTION') {
      expect(sExit.game!.finalAuction!.passedOut).toContain(HUMAN_ID);
      sExit.humanFinalBid(nextMinBid(sExit.game!.finalAuction!)); // 退出后出价被拒
      expect(use.getState().game!.finalAuction!.bidsUsed[HUMAN_ID]).toBe(bidsBefore);
    }
    driveFinal(alwaysPass);
    expect(use.getState().phase).toBe('REVEAL');
    use.getState().goSettlement();
    expect(use.getState().phase).toBe('SETTLEMENT');
  });

  it('珍贵线索自动竞价：不点任何按钮，仅推进自动节拍也能自动收尾并进入下一回合，永不卡死', () => {
    for (const mode of ['passive', 'bid-once'] as const) {
      startFresh('mass', mode === 'passive' ? 11 : 29);
      use.getState().startCluesFromMatch();
      use.getState().skipPersonalClue();
      use.getState().skipShared();
      expect(use.getState().phase).toBe('CLUE_AUCTION');
      if (mode === 'bid-once') {
        const ca = use.getState().game!.clueAuction!;
        const human = use.getState().game!.players.find((p) => p.isHuman)!;
        const lot = ca.lots.find((l) => lotMinBid('mass', l) <= human.coins);
        if (lot) use.getState().humanClueBid(lot.id);
        expect(use.getState().game!.clueAuction!.quietRounds).toBe(0);
      }
      const beforeRound = use.getState().game!.round;
      // 前两轮 AI 静默也不得提前秒关（除非开场即已全部锁定且无人可出价）
      use.getState().stepClueAuctionMarket();
      if (use.getState().phase === 'CLUE_AUCTION') {
        use.getState().stepClueAuctionMarket();
        expect(use.getState().phase).toBe('CLUE_AUCTION');
        // 阶段倒计时到点后无需手动点按钮即自动收尾
        const dl = use.getState().game!.phaseDeadline!;
        expect(typeof dl).toBe('number');
        use.getState().tickCluePhase(dl + 5);
      }
      expect(use.getState().phase).not.toBe('CLUE_AUCTION');
      // 进入下一回合或提前竞拍锁定 / 最终拍卖
      expect(['CLUE_PERSONAL', 'FINAL_AUCTION', 'EARLY_BID']).toContain(use.getState().phase);
      if (use.getState().phase === 'CLUE_PERSONAL') {
        expect(use.getState().game!.round).toBe(beforeRound + 1);
      }
    }
  });
});

describe('上帝模式：单机全知与充足硬币', () => {
  it('开启后单机对局全知全部藏品并拥有充足硬币，关闭后新局恢复标准规则', () => {
    startFresh('mass', 424242);
    use.getState().setGodMode(true);
    expect(use.getState().settings.godMode).toBe(true);
    use.getState().startCluesFromMatch();
    const g = use.getState().game!;
    const human = g.players.find((p) => p.isHuman)!;
    expect(human.coins).toBe(GOD_COINS);
    for (const it of g.box.items) {
      const k = g.knowledge[human.id]![it.id];
      expect(k?.catalogId).toBe(it.catalogId);
      expect(k?.exactPrice).toBe(it.value);
      expect(k?.cells).toEqual(it.cells);
    }
    // 上帝模式：参考估值直接锁定为准确真值（区间宽度 0）
    expect(g.godMode).toBe(true);
    expect(g.estRange).toEqual({ lo: g.box.totalValue, hi: g.box.totalValue });

    // 关闭上帝模式后重新开局：不再全知，硬币恢复正常
    startFresh('mass', 424242);
    expect(use.getState().settings.godMode).toBe(false);
    use.getState().startCluesFromMatch();
    const g2 = use.getState().game!;
    const h2 = g2.players.find((p) => p.isHuman)!;
    expect(h2.coins).toBeLessThan(GOD_COINS);
    expect(Object.values(g2.knowledge[h2.id] ?? {}).some((k) => k.catalogId !== undefined)).toBe(false);
  });

  it('对局中途开启立即生效，购买线索不会耗尽硬币', () => {
    startFresh('mass', 424242);
    use.getState().startCluesFromMatch();
    const before = use.getState().game!.players.find((p) => p.isHuman)!;
    expect(before.coins).toBeLessThan(GOD_COINS);
    use.getState().setGodMode(true);
    const g = use.getState().game!;
    const human = g.players.find((p) => p.isHuman)!;
    expect(human.coins).toBe(GOD_COINS);
    for (const it of g.box.items) {
      expect(g.knowledge[human.id]![it.id]?.catalogId).toBe(it.catalogId);
    }
    expect(g.estRange).toEqual({ lo: g.box.totalValue, hi: g.box.totalValue });
    const offer = g.personal.offers[0]!;
    use.getState().buyPersonalClue(offer.id);
    const afterGame = use.getState().game!;
    const after = afterGame.players.find((p) => p.isHuman)!;
    expect(after.coins).toBe(GOD_COINS - offer.price);
    expect(after.coins).toBeGreaterThan(offer.price);
    // 购买线索后估值仍保持准确真值
    expect(afterGame.estRange).toEqual({ lo: g.box.totalValue, hi: g.box.totalValue });
  });

  it('每日挑战同样生效，轻联机/联机状态不应用', () => {
    use.getState().bootstrapFromSave(freshSave(424242));
    use.getState().setGodMode(true);
    use.getState().startDaily();
    use.getState().startCluesFromMatch();
    const dg = use.getState().game!;
    expect(dg.mode).toBe('daily');
    const dh = dg.players.find((p) => p.isHuman)!;
    expect(dh.coins).toBe(GOD_COINS);
    expect(dg.knowledge[dh.id]![dg.box.items[0]!.id]?.catalogId).toBe(dg.box.items[0]!.catalogId);

    // 模拟轻联机状态：开启上帝模式不会改动当前对局
    use.getState().setGodMode(false);
    startFresh('mass', 424242);
    use.getState().startCluesFromMatch();
    use.setState({ challengeActive: true });
    const cmpH = use.getState().game!.players.find((p) => p.isHuman)!;
    use.getState().setGodMode(true);
    expect(use.getState().game!.players.find((p) => p.isHuman)!.coins).toBe(cmpH.coins);
    use.setState({ challengeActive: false });
  });
});
