import {
  clamp01,
  decideClueMarketAction,
  decideEarlyBid,
  decideFinalBid,
  decidePersonalClue,
} from '../engine/ai';
import {
  alignAuctionTurn,
  applyFinalBid,
  applyFinalPass,
  canPlayerAct,
  computeStartPrice,
  createFinalAuction,
  forceFinish,
  hasPassedOut,
  nextMinBid,
  validateFinalBid,
} from '../engine/auction';
import { generateBlindBox } from '../engine/blindbox';
import {
  applyClueBid,
  applyFactForPlayer,
  appendClueJournal,
  canAnyoneBidOnClues,
  clueTextForFact,
  drawPersonalOffers,
  drawPreciousLots,
  drawSharedClue,
  finalizeClueAuction,
  knowsFact,
  lotMinBid,
  removeFactsFromPool,
  validateClueBid,
} from '../engine/clues';
import {
  AI_PARAMS,
  BID_CHANCES,
  CATEGORY_IDS,
  CLUE_AUCTION_DURATION_MS,
  CLUE_GRADE_LABEL,
  CLUE_KIND_LABEL,
  FINAL_AUCTION_DURATION_MS,
  HUMAN_ID,
  MAX_ROUNDS,
  PERSONAL_CLUE_DURATION_MS,
  PERSONAS,
  SHARED_CLUE_DURATION_MS,
  VENUES,
} from '../engine/constants';
import { deriveRng } from '../engine/rng';
import { pickAiLineup } from '../engine/season';
import { computeSettlement } from '../engine/settlement';
import type { BoxKnowledge, OwnedClueSource } from '../engine/types';
import type {
  BlindBox,
  ClueAuctionLot,
  ClueAuctionState,
  ClueFact,
  ClueOffer,
  EarlyBidState,
  FinalAuctionState,
  GamePlayer,
  Knowledge,
  LogKind,
  Money,
  PersonaId,
  Phase,
  PlayerId,
  SettlementResult,
  StandingBid,
  VenueId,
} from '../engine/types';
import type { PersistedGame } from '../store/types';
import { buildAiObservation } from '../store/observation';
import { ONLINE_BANKROLL } from './mpFlow';

/**
 * 轻联机挑战全部决策类型：
 * 客户端本地运行并把每一次决策（含定时器推进的 AI 节拍）按顺序记录为转录；
 * 服务端重放时用 AI 节拍重建最终拍卖的逻辑时钟，不信任客户端时间戳，结果可重复验证。
 */
export type ChallengeDecision =
  | { type: 'startClues' }
  | { type: 'buyPersonal'; offerId: string }
  | { type: 'skipPersonal' }
  | { type: 'earlyBid' }
  | { type: 'continueShared' }
  | { type: 'ackEarly' }
  | { type: 'clueBid'; lotId: string }
  | { type: 'clueTick' }
  | { type: 'settleClue' }
  | { type: 'finalBid'; amount: number }
  | { type: 'finalPass' }
  | { type: 'finalExit' }
  | { type: 'aiFinalStep' }
  | { type: 'phaseTimeout' }
  | { type: 'finalTimeout' }
  | { type: 'goSettlement' };

/** 挑战最终拍卖 AI 自动节拍：每一步代表 900ms 的逻辑时间。 */
const FINAL_AI_STEP_MS = 900;
/** 200ms 客户端轮询与 900ms AI 节拍之间的最大对齐误差。 */
const FINAL_TIMEOUT_TOLERANCE_MS = 300;

export const CHALLENGE_DECISION_TYPES = new Set<ChallengeDecision['type']>([
  'startClues',
  'buyPersonal',
  'skipPersonal',
  'earlyBid',
  'continueShared',
  'ackEarly',
  'clueBid',
  'clueTick',
  'settleClue',
  'finalBid',
  'finalPass',
  'finalExit',
  'aiFinalStep',
  'phaseTimeout',
  'finalTimeout',
  'goSettlement',
]);

export interface ChallengeSim {
  game: PersistedGame;
  phase: Phase;
  seq: number;
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function moneyText(n: number): string {
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(Math.round(n));
  if (abs >= 10_000 && abs % 10_000 === 0) return `${sign}¥${abs / 10_000}万`;
  return `${sign}¥${abs}`;
}

function pushLog(g: PersistedGame, kind: LogKind, text: string, round?: number): PersistedGame {
  const id = g.logSeq + 1;
  return { ...g, log: [...g.log, { id, kind, text, round: round ?? (g.round > 0 ? g.round : undefined) }], logSeq: id };
}

function applyLearning(g: PersistedGame, playerId: PlayerId, factId: string, source: OwnedClueSource = 'personal'): PersistedGame {
  const applied = applyFactForPlayer(g.box, g.knowledge[playerId] ?? {}, g.boxKnowledge?.[playerId], factId);
  return {
    ...g,
    knowledge: { ...g.knowledge, [playerId]: applied.knowledge },
    boxKnowledge: { ...(g.boxKnowledge ?? {}), [playerId]: applied.boxKnowledge },
    clueJournal: appendClueJournal(g.clueJournal, playerId, g.box, factId, source, g.round),
    pool: removeFactsFromPool(g.pool, [factId]),
  };
}

function personaLabel(p: GamePlayer): string {
  return p.isHuman ? '你' : `【${PERSONAS[p.persona as PersonaId].typeLabel}】${p.name}`;
}

function offerLine(o: Pick<ClueOffer, 'grade' | 'kind'>): string {
  return `【${CLUE_GRADE_LABEL[o.grade]}·${CLUE_KIND_LABEL[o.kind].replace('线索', '')}】`;
}

function orderOf(g: PersistedGame): PlayerId[] {
  return g.players.map((p) => p.id);
}

function coinsMapOf(g: PersistedGame): Record<PlayerId, Money> {
  return Object.fromEntries(g.players.map((p) => [p.id, p.coins]));
}

function findPlayer(g: PersistedGame, id: PlayerId): GamePlayer | undefined {
  return g.players.find((p) => p.id === id);
}

function withPlayers(g: PersistedGame, fn: (ps: GamePlayer[]) => GamePlayer[]): PersistedGame {
  return { ...g, players: fn(g.players) };
}

function findFact(g: PersistedGame, factId: string): ClueFact | undefined {
  return g.box.facts.find((f) => f.id === factId);
}

export function createChallengeSim(venue: VenueId, seed: number): ChallengeSim {
  const venueDef = VENUES[venue];
  const box: BlindBox = generateBlindBox(venue, seed);
  const lineup = pickAiLineup(seed);
  const wallet = ONLINE_BANKROLL[venue];
  const entryFee = venueDef.entryFee;

  const players: GamePlayer[] = [
    {
      id: HUMAN_ID,
      name: '你',
      persona: 'human',
      isHuman: true,
      coins: Math.max(0, wallet - entryFee),
      cumulativeBefore: 0,
      cumulative: 0,
      winsBefore: 0,
      spend: { entry: entryFee, personalClue: 0, preciousClue: 0, earlyBid: 0 },
      hostility: 0,
      cluesAcquired: 0,
    },
    ...lineup.map((pid): GamePlayer => {
      const gp: GamePlayer = {
        id: pid,
        name: PERSONAS[pid].name,
        persona: pid,
        isHuman: false,
        coins: Math.max(0, wallet - entryFee),
        cumulativeBefore: 0,
        cumulative: 0,
        winsBefore: 0,
        spend: { entry: entryFee, personalClue: 0, preciousClue: 0, earlyBid: 0 },
        hostility: AI_PARAMS[pid].startHostility,
        cluesAcquired: 0,
      };
      if (pid === 'collector') gp.favoriteCategory = deriveRng(seed, 'favorite', pid).pick(CATEGORY_IDS);
      return gp;
    }),
  ];

  const knowledge: Record<PlayerId, Knowledge> = {};
  const boxKnowledge: Record<PlayerId, BoxKnowledge> = {};
  for (const p of players) {
    knowledge[p.id] = {};
    boxKnowledge[p.id] = {};
  }

  let g: PersistedGame = {
    mode: 'daily',
    venue,
    seed,
    gameNumber: 1,
    totalGames: 1,
    lineup,
    box,
    pool: box.facts.slice(),
    round: 0,
    players,
    knowledge,
    boxKnowledge,
    earlyBid: { used: false, by: null, round: 0, fee: 0, extraClue: null },
    personal: { offers: [], boughtOfferId: null },
    shared: null,
    clueAuction: null,
    finalAuction: null,
    turnDeadline: null,
    stepCount: 0,
    log: [],
    logSeq: 0,
    settlement: null,
    startedAt: 0,
    recorded: true,
  };
  g = pushLog(g, 'system', `【轻联机挑战】${venueDef.name} · 盲盒参考区间 ${moneyText(box.refRange.lo)} – ${moneyText(box.refRange.hi)} · 相同挑战码全球同一盒子`);
  return { game: g, phase: 'MATCH', seq: 0 };
}

function aiObs(g: PersistedGame, aiId: PlayerId, extra?: { clueAuction?: ClueAuctionState | null; finalAuction?: FinalAuctionState | null; personalOffers?: ClueOffer[] }) {
  return buildAiObservation({
    aiId,
    venue: g.venue,
    round: g.round,
    itemCount: g.box.items.length,
    players: g.players,
    ownKnowledge: g.knowledge[aiId] ?? {},
    ownBoxKnowledge: g.boxKnowledge?.[aiId],
    earlyBid: g.earlyBid,
    clueAuction: extra?.clueAuction ?? null,
    finalAuction: extra?.finalAuction ?? null,
    personalOffers: extra?.personalOffers,
  });
}

function enterPersonalPhase(input: PersistedGame, round: number): { game: PersistedGame; phase: Phase } {
  let g = input;
  for (const p of g.players) {
    if (p.isHuman) continue;
    const candidates = drawPersonalOffers(g.pool, g.knowledge[p.id] ?? {}, g.venue, deriveRng(g.seed, 'ch-ai-offers', round, p.id), 3, { boxKnowledge: g.boxKnowledge?.[p.id] });
    if (candidates.length === 0) continue;
    const idx = decidePersonalClue(aiObs(g, p.id, { personalOffers: candidates }), deriveRng(g.seed, 'ch-ai-personal', round, p.id));
    if (idx === null || idx < 0 || idx >= candidates.length) continue;
    const offer = candidates[idx]!;
    const fact = findFact(g, offer.factId);
    if (!fact || p.coins < offer.price) continue;
    g = withPlayers(g, (ps) =>
      ps.map((x) =>
        x.id === p.id
          ? { ...x, coins: Math.max(0, x.coins - offer.price), spend: { ...x.spend, personalClue: x.spend.personalClue + offer.price }, cluesAcquired: x.cluesAcquired + 1 }
          : x,
      ),
    );
    g = applyLearning(g, p.id, fact.id);
    g = pushLog(g, 'clue', `${personaLabel(p)} 购入 1 条【${CLUE_GRADE_LABEL[offer.grade]}】线索（花费 ${moneyText(offer.price)}，内容保密）`, round);
  }
  const offers = drawPersonalOffers(g.pool, g.knowledge[HUMAN_ID] ?? {}, g.venue, deriveRng(g.seed, 'ch-human-offers', round), 3, { boxKnowledge: g.boxKnowledge?.[HUMAN_ID] });
  g = { ...g, round, personal: { offers, boughtOfferId: null }, shared: null, clueAuction: null };
  g = pushLog(g, 'system', `—— 第 ${round} 回合 · 个人线索选购 ——`, round);
  return { game: g, phase: 'CLUE_PERSONAL' };
}

function enterSharedPhase(input: PersistedGame): { game: PersistedGame; phase: Phase } {
  let g = input;
  const knowers = g.players.map((p) => g.knowledge[p.id] ?? {});
  const fact = drawSharedClue(g.pool, knowers, deriveRng(g.seed, 'ch-shared', g.round), g.players.map((p) => g.boxKnowledge?.[p.id]));
  g = pushLog(g, 'system', `—— 第 ${g.round} 回合 · 共享线索公示 ——`);
  if (fact) {
    const text = clueTextForFact(g.box, fact);
    for (const p of g.players) g = applyLearning(g, p.id, fact.id, 'shared');
    g = { ...g, shared: { factId: fact.id, kind: fact.kind, text, title: fact.title, preview: fact.preview, grade: fact.grade, stars: fact.stars } };
    g = pushLog(g, 'clue', `共享线索${offerLine({ grade: fact.grade, kind: fact.kind })}：${text}`);
  } else {
    g = { ...g, shared: null };
    g = pushLog(g, 'system', '线索池已空，本回合没有共享线索可公示');
  }
  return { game: g, phase: 'CLUE_SHARED' };
}

function executeEarly(input: PersistedGame, playerId: PlayerId): { game: PersistedGame; phase: Phase } {
  let g = input;
  const fee = VENUES[g.venue].earlyBidFees[g.round] ?? 0;
  g = withPlayers(g, (ps) =>
    ps.map((x) => (x.id === playerId ? { ...x, coins: Math.max(0, x.coins - fee), spend: { ...x.spend, earlyBid: x.spend.earlyBid + fee } } : x)),
  );
  const known = g.knowledge[playerId] ?? {};
  const unknown = g.pool.filter((f) => !knowsFact(known, f, g.boxKnowledge?.[playerId]));
  const poolForPick = unknown.length > 0 ? unknown : g.pool;
  let extraClue: EarlyBidState['extraClue'] = null;
  if (poolForPick.length > 0) {
    const fact = deriveRng(g.seed, 'ch-early-extra', g.round, playerId).pick(poolForPick);
    const text = clueTextForFact(g.box, fact);
    extraClue = { factId: fact.id, kind: fact.kind, text };
    g = applyLearning(g, playerId, fact.id, 'early');
  }
  g = { ...g, earlyBid: { used: true, by: playerId, round: g.round, fee, extraClue } };
  g = pushLog(g, 'early', `⚡ ${personaLabel(findPlayer(g, playerId)!)} 发起提前竞拍！支付 ${moneyText(fee)}，获得 1 条私人线索`);
  return { game: g, phase: 'EARLY_BID' };
}

function enterFinalAuction(input: PersistedGame, withEarly: boolean, now: number): { game: PersistedGame; phase: Phase } {
  let g = input;
  const startPrice = computeStartPrice(g.box.refRange);
  let fa: FinalAuctionState = createFinalAuction(orderOf(g), startPrice, BID_CHANCES);
  const coins = coinsMapOf(g);
  g = { ...g, clueAuction: null, shared: null, personal: { offers: [], boughtOfferId: null } };
  g = pushLog(g, 'system', `—— 最终拍卖开始！起拍价 ${moneyText(startPrice)}；自由出价，每人最多 ${BID_CHANCES} 次，最高有效报价者得标 ——`);
  if (withEarly && g.earlyBid.used && g.earlyBid.by) {
    if (canPlayerAct(fa, g.earlyBid.by, coins[g.earlyBid.by] ?? 0).can) {
      fa = applyFinalBid(fa, g.earlyBid.by, startPrice, coins);
      g = pushLog(g, 'early', `⚡ 提前竞拍者以起拍价 ${moneyText(startPrice)} 自动入场（消耗 1 次机会）`);
    }
  }
  fa = alignAuctionTurn(fa, coins);
  g = { ...g, finalAuction: fa, stepCount: g.stepCount + 1 };
  return afterFinal(g, now);
}

function afterFinal(g: PersistedGame, _now: number): { game: PersistedGame; phase: Phase } {
  const fa = g.finalAuction!;
  if (fa.finished) {
    const winner = fa.winnerId ? findPlayer(g, fa.winnerId) : undefined;
    g = winner
      ? pushLog(g, 'gavel', `🔨 落槌！${personaLabel(winner)} 以 ${moneyText(fa.pricePaid)} 拍得盲盒`)
      : pushLog(g, 'gavel', '🔨 落槌！无人应价，本场流拍');
    return { game: { ...g, turnDeadline: null }, phase: 'REVEAL' };
  }
  // 轻联机由确定性决策步推进（重放不依赖真实时钟）
  return { game: { ...g, turnDeadline: null }, phase: 'FINAL_AUCTION' };
}

function runOneMarketRound(g: PersistedGame): { game: PersistedGame; done: boolean } {
  let auction: ClueAuctionState = g.clueAuction!;
  if (auction.finished) return { game: g, done: true };
  const bidsBefore = auction.events;
  let step = g.stepCount;
  const aiOrder = deriveRng(g.seed, 'ch-clue-order', g.round, auction.ticks ?? 0).shuffle(g.players.filter((p) => !p.isHuman).map((p) => p.id));
  for (const aiId of aiOrder) {
    const p = findPlayer(g, aiId);
    if (!p) continue;
    step += 1;
    const obs = aiObs(g, aiId, { clueAuction: auction });
    if (!obs.clueMarket || obs.clueMarket.myLeadingLotId !== null) continue;
    const act = decideClueMarketAction(obs, deriveRng(g.seed, 'ch-clue-react', g.round, step, aiId));
    if (!act) continue;
    const chk = validateClueBid(auction, g.venue, aiId, act.lotId, act.amount, p.coins);
    if (!chk.ok) continue;
    const target = auction.lots.find((l) => l.id === act.lotId)!;
    auction = applyClueBid(auction, g.venue, aiId, act.lotId, act.amount);
    g = { ...g, clueAuction: auction };
    g = pushLog(g, 'clue', `${personaLabel(p)} 出价 ${moneyText(act.amount)} 竞拍${offerLine(target)}线索`);
  }
  const changed = auction.events !== bidsBefore;
  const ticks = (auction.ticks ?? 0) + 1;
  const quietRounds = changed ? 0 : (auction.quietRounds ?? 0) + 1;
  auction = { ...auction, quietRounds, ticks };
  g = { ...g, clueAuction: auction, stepCount: Math.max(g.stepCount + 1, step) };
  // 官方规则：不按 AI 静默轮数提前结束，只在全场标的锁定且无人可再出价时提前结算
  const done = !canAnyoneBidOnClues(auction, g.venue, g.players);
  return { game: g, done };
}

function finishClueAuction(g: PersistedGame): { game: PersistedGame; phase: Phase } {
  const auction = g.clueAuction!;
  if (auction.finished) return { game: g, phase: 'CLUE_AUCTION' };
  const wins = finalizeClueAuction(auction);
  const sold = new Set<string>();
  for (const win of wins) {
    const lot: ClueAuctionLot = win.lot;
    const winner = findPlayer(g, win.winnerId);
    const fact = findFact(g, lot.factId);
    if (!winner || !fact || winner.coins < win.amount) continue;
    g = withPlayers(g, (ps) =>
      ps.map((x) =>
        x.id === winner.id
          ? { ...x, coins: Math.max(0, x.coins - win.amount), spend: { ...x.spend, preciousClue: x.spend.preciousClue + win.amount }, cluesAcquired: x.cluesAcquired + 1 }
          : x,
      ),
    );
    g = applyLearning(g, winner.id, fact.id, 'precious');
    sold.add(fact.id);
    g = pushLog(g, 'clue', `${personaLabel(winner)} 以 ${moneyText(win.amount)} 竞得${offerLine(lot)}线索${winner.isHuman ? `：${clueTextForFact(g.box, fact)}` : '（内容保密）'}`);
  }
  for (const lot of auction.lots) {
    if (sold.has(lot.factId)) continue;
    const fact = findFact(g, lot.factId);
    if (fact && !g.pool.some((f) => f.id === fact.id)) g = { ...g, pool: [...g.pool, fact] };
  }
  g = {
    ...g,
    clueAuction: { ...auction, finished: true, standing: Object.fromEntries(orderOf(g).map((id) => [id, null])) as Record<PlayerId, StandingBid | null> },
    stepCount: g.stepCount + 1,
  };
  g = { ...g, clueAuction: null };
  if (g.round < MAX_ROUNDS) return enterPersonalPhase(g, g.round + 1);
  return enterFinalAuction(g, false, 0);
}

function enterClueAuctionPhase(input: PersistedGame): { game: PersistedGame; phase: Phase } {
  let g = input;
  const knowers = g.players.map((p) => g.knowledge[p.id] ?? {});
  const offers = drawPreciousLots(g.pool, knowers, g.venue, deriveRng(g.seed, 'ch-lots', g.round), 3, g.players.map((p) => g.boxKnowledge?.[p.id]));
  let auction: ClueAuctionState = {
    lots: offers.map((o) => ({ ...o, currentBid: 0, leaderId: null })),
    standing: Object.fromEntries(orderOf(g).map((id) => [id, null])) as Record<PlayerId, StandingBid | null>,
    events: 0,
    quietRounds: 0,
    ticks: 0,
    finished: false,
  };
  g = { ...g, clueAuction: auction };
  g = pushLog(g, 'system', `—— 第 ${g.round} 回合 · 珍贵线索拍卖 ——`);
  if (auction.lots.length === 0) {
    g = { ...g, clueAuction: null };
    if (g.round < MAX_ROUNDS) return enterPersonalPhase(g, g.round + 1);
    return enterFinalAuction(g, false, 0);
  }
  for (const p of g.players) {
    if (p.isHuman) continue;
    const obs = aiObs(g, p.id, { clueAuction: auction });
    const act = decideClueMarketAction(obs, deriveRng(g.seed, 'ch-ai-clue-open', g.round, p.id));
    if (!act) continue;
    const chk = validateClueBid(auction, g.venue, p.id, act.lotId, act.amount, p.coins);
    if (!chk.ok) continue;
    const lot = auction.lots.find((l) => l.id === act.lotId)!;
    auction = applyClueBid(auction, g.venue, p.id, act.lotId, act.amount);
    g = { ...g, clueAuction: auction };
    g = pushLog(g, 'clue', `${personaLabel(p)} 出价 ${moneyText(act.amount)} 竞拍${offerLine(lot)}线索`);
  }
  return { game: g, phase: 'CLUE_AUCTION' };
}

function stepFinalAi(g: PersistedGame, now: number): { game: PersistedGame; phase: Phase } {
  const fa = g.finalAuction!;
  const coins = coinsMapOf(g);
  const aiIds = g.players.filter((p) => !p.isHuman && canPlayerAct(fa, p.id, coins[p.id] ?? 0).can).map((p) => p.id);
  g = { ...g, stepCount: g.stepCount + 1 };
  if (aiIds.length === 0) {
    // AI 全部失去应价资格，不代表真人也失去资格；保留拍卖直到真人行动或全局倒计时结束。
    return afterFinal(g, now);
  }
  const actor = aiIds[(g.stepCount - 1) % aiIds.length]!;
  const p = findPlayer(g, actor)!;
  const decision = decideFinalBid(aiObs(g, actor, { finalAuction: fa }), deriveRng(g.seed, 'ch-final-step', g.stepCount, actor));
  if (decision.type === 'bid') {
    const nextFa = applyFinalBid(g.finalAuction!, actor, decision.amount, coins);
    if (nextFa !== g.finalAuction) {
      g = { ...g, finalAuction: nextFa };
      g = pushLog(g, decision.flavor === 'bluff' ? 'bluff' : 'bid', `${personaLabel(p)} 出价 ${moneyText(decision.amount)}`);
      return afterFinal(g, now);
    }
  }
  g = { ...g, finalAuction: applyFinalPass(g.finalAuction!, actor, coins) };
  g = pushLog(g, 'pass', `${personaLabel(p)} 本轮按兵不动`);
  return afterFinal(g, now);
}

function doSettlement(g: PersistedGame): { game: PersistedGame; phase: Phase } {
  if (g.settlement) return { game: g, phase: 'SETTLEMENT' };
  const fa = g.finalAuction;
  const winnerId = fa?.winnerId ?? null;
  const pricePaid = fa?.finished ? fa.pricePaid : 0;
  const boxValue = g.box.totalValue;
  const settlement: SettlementResult = computeSettlement({
    boxValue,
    pricePaid,
    winnerId,
    players: g.players.map((p) => ({ id: p.id, spend: p.spend, cumulativeBefore: p.cumulativeBefore, winsBefore: p.winsBefore })),
    order: orderOf(g),
  });
  g = withPlayers(g, (ps) =>
    ps.map((p) => {
      const row = settlement.rows.find((r) => r.playerId === p.id)!;
      const credit = winnerId === p.id ? boxValue - pricePaid : row.dividend;
      return { ...p, coins: Math.max(0, p.coins + credit), cumulative: p.cumulativeBefore + row.net };
    }),
  );
  g = { ...g, settlement };
  g = pushLog(g, 'settle', `【挑战结算】盲盒价值 ${moneyText(boxValue)}，成交价 ${moneyText(pricePaid)}`);
  return { game: g, phase: 'SETTLEMENT' };
}

export interface ChallengeApplyResult {
  ok: boolean;
  error?: string;
  sim: ChallengeSim;
}

function applyChallengeDecisionInner(prev: ChallengeSim, d: ChallengeDecision, now = 0): ChallengeApplyResult {
  const fail = (error: string): ChallengeApplyResult => ({ ok: false, error, sim: prev });
  if (!d || typeof d !== 'object' || !CHALLENGE_DECISION_TYPES.has(d.type)) return fail('非法决策类型');

  const sim: ChallengeSim = clone(prev);
  sim.seq += 1;
  let g = sim.game;
  const human = g.players.find((p) => p.isHuman)!;

  switch (d.type) {
    case 'startClues': {
      if (sim.phase !== 'MATCH') return fail('当前不在开局阶段');
      const r = enterPersonalPhase(g, 1);
      sim.game = r.game; sim.phase = r.phase;
      return { ok: true, sim };
    }
    case 'buyPersonal': {
      if (sim.phase !== 'CLUE_PERSONAL') return fail('当前不在个人线索阶段');
      if (g.personal.boughtOfferId) return fail('本回合已购买过线索');
      const offer = g.personal.offers.find((o) => o.id === String(d.offerId));
      if (!offer || human.coins < offer.price) return fail('候选不存在或余额不足');
      const fact = findFact(g, offer.factId);
      if (!fact) return fail('线索不存在');
      g = withPlayers(g, (ps) =>
        ps.map((x) =>
          x.id === HUMAN_ID
            ? { ...x, coins: Math.max(0, x.coins - offer.price), spend: { ...x.spend, personalClue: x.spend.personalClue + offer.price }, cluesAcquired: x.cluesAcquired + 1 }
            : x,
        ),
      );
      g = { ...applyLearning(g, HUMAN_ID, fact.id), personal: { ...g.personal, boughtOfferId: offer.id } };
      g = pushLog(g, 'clue', `你 购入${offerLine(offer)}线索（花费 ${moneyText(offer.price)}）：${clueTextForFact(g.box, fact)}`);
      // 官方规则：买下后留在当前阶段看清线索正文，不顺延阶段原截止时间
      sim.game = g;
      return { ok: true, sim };
    }
    case 'skipPersonal': {
      if (sim.phase !== 'CLUE_PERSONAL') return fail('当前不在个人线索阶段');
      const r = enterSharedPhase(g);
      sim.game = r.game; sim.phase = r.phase;
      return { ok: true, sim };
    }
    case 'earlyBid': {
      if (sim.phase !== 'CLUE_SHARED') return fail('当前不在共享线索阶段');
      if (g.earlyBid.used || g.round < 2) return fail('当前不可发起提前竞拍');
      const fee = VENUES[g.venue].earlyBidFees[g.round] ?? 0;
      const startP = computeStartPrice(g.box.refRange);
      if (human.coins < fee + startP) return fail('余额不足以发起提前竞拍');
      const r = executeEarly(g, HUMAN_ID);
      sim.game = r.game; sim.phase = r.phase;
      return { ok: true, sim };
    }
    case 'continueShared':
    case 'phaseTimeout': {
      if (d.type === 'phaseTimeout' && sim.phase === 'CLUE_PERSONAL') {
        const r = enterSharedPhase(g);
        sim.game = r.game; sim.phase = r.phase;
        return { ok: true, sim };
      }
      if (d.type === 'phaseTimeout' && sim.phase === 'CLUE_AUCTION') {
        const f = finishClueAuction(g);
        sim.game = f.game; sim.phase = f.phase;
        return { ok: true, sim };
      }
      if (sim.phase !== 'CLUE_SHARED') return fail('当前不在共享线索阶段');
      const cur = g;
      if (cur.round >= 2 && !cur.earlyBid.used) {
        for (const p of cur.players) {
          if (p.isHuman) continue;
          if (decideEarlyBid(aiObs(cur, p.id), deriveRng(cur.seed, 'ch-ai-early', cur.round, p.id))) {
            const r = executeEarly(cur, p.id);
            sim.game = r.game; sim.phase = r.phase;
            return { ok: true, sim };
          }
        }
      }
      const r = enterClueAuctionPhase(cur);
      sim.game = r.game; sim.phase = r.phase;
      return { ok: true, sim };
    }
    case 'ackEarly': {
      if (sim.phase !== 'EARLY_BID') return fail('当前不在提前竞拍锁定阶段');
      const r = enterFinalAuction(g, true, now);
      sim.game = r.game; sim.phase = r.phase;
      return { ok: true, sim };
    }
    case 'clueBid': {
      if (sim.phase !== 'CLUE_AUCTION' || !g.clueAuction) return fail('当前不在珍贵线索拍卖');
      const lotId = String(d.lotId);
      const lot = g.clueAuction.lots.find((l) => l.id === lotId);
      if (!lot) return fail('拍品不存在');
      const amount = lotMinBid(g.venue, lot);
      const chk = validateClueBid(g.clueAuction, g.venue, HUMAN_ID, lotId, amount, human.coins);
      if (!chk.ok) return fail(chk.reason);
      const prevLeader = lot.leaderId;
      const auction: ClueAuctionState = { ...applyClueBid(g.clueAuction, g.venue, HUMAN_ID, lotId, amount), quietRounds: 0 };
      g = { ...g, clueAuction: auction, stepCount: g.stepCount + 1 };
      g = pushLog(g, 'clue', `你 出价 ${moneyText(amount)} 竞拍${offerLine(lot)}线索`);
      if (prevLeader && prevLeader !== HUMAN_ID) {
        g = withPlayers(g, (ps) => ps.map((x) => (x.id === prevLeader ? { ...x, hostility: clamp01(x.hostility + 0.12) } : x)));
      }
      sim.game = g;
      return { ok: true, sim };
    }
    case 'clueTick': {
      if (sim.phase !== 'CLUE_AUCTION' || !g.clueAuction) return fail('当前不在珍贵线索拍卖');
      const r = runOneMarketRound(g);
      if (r.done) {
        const f = finishClueAuction(r.game);
        sim.game = f.game; sim.phase = f.phase;
      } else {
        sim.game = r.game;
      }
      return { ok: true, sim };
    }
    case 'settleClue': {
      if (sim.phase !== 'CLUE_AUCTION' || !g.clueAuction) return fail('当前不在珍贵线索拍卖');
      let cur = g;
      // 先跑最多一轮 AI 反应再结算（与「按当前报价结算」直观含义一致：立即收尾）
      const f = finishClueAuction(cur);
      sim.game = f.game; sim.phase = f.phase;
      return { ok: true, sim };
    }
    case 'finalBid': {
      if (sim.phase !== 'FINAL_AUCTION' || !g.finalAuction) return fail('当前不在最终拍卖');
      if (g.turnDeadline !== null && now >= g.turnDeadline) return fail('最终拍卖倒计时已结束');
      const amount = Number(d.amount);
      if (!Number.isFinite(amount)) return fail('金额非法');
      const chk = validateFinalBid(g.finalAuction, HUMAN_ID, amount, human.coins);
      if (!chk.ok) return fail(chk.reason);
      const prevLeader = g.finalAuction.highBidderId;
      const min = nextMinBid(g.finalAuction);
      g = { ...g, finalAuction: applyFinalBid(g.finalAuction, HUMAN_ID, amount, coinsMapOf(g)), stepCount: g.stepCount + 1 };
      g = pushLog(g, 'human', `你 出价 ${moneyText(amount)}${amount === min ? '（最低加价）' : ''}`);
      g = withPlayers(g, (ps) =>
        ps.map((x) => (x.isHuman ? x : x.id === prevLeader ? { ...x, hostility: clamp01(x.hostility + 0.15) } : { ...x, hostility: clamp01(x.hostility + 0.03) })),
      );
      const r = afterFinal(g, now);
      sim.game = r.game; sim.phase = r.phase;
      return { ok: true, sim };
    }
    case 'finalPass': {
      if (sim.phase !== 'FINAL_AUCTION' || !g.finalAuction) return fail('当前不在最终拍卖');
      if (g.turnDeadline !== null && now >= g.turnDeadline) return fail('最终拍卖倒计时已结束');
      if (g.finalAuction.finished || hasPassedOut(g.finalAuction, HUMAN_ID) || g.finalAuction.highBidderId === HUMAN_ID) {
        return fail('当前无需不跟价（领先时等待自动落槌）');
      }
      g = { ...g, finalAuction: applyFinalPass(g.finalAuction, HUMAN_ID, coinsMapOf(g)), stepCount: g.stepCount + 1 };
      g = pushLog(g, 'pass', '你 暂不跟价');
      const r = afterFinal(g, now);
      sim.game = r.game; sim.phase = r.phase;
      return { ok: true, sim };
    }
    case 'finalExit': {
      if (sim.phase !== 'FINAL_AUCTION' || !g.finalAuction) return fail('当前不在最终拍卖');
      if (g.turnDeadline !== null && now >= g.turnDeadline) return fail('最终拍卖倒计时已结束');
      if (g.finalAuction.finished || hasPassedOut(g.finalAuction, HUMAN_ID) || g.finalAuction.highBidderId === HUMAN_ID) return fail('当前不能退出');
      g = { ...g, finalAuction: applyFinalPass(g.finalAuction, HUMAN_ID, coinsMapOf(g), true), stepCount: g.stepCount + 1 };
      g = pushLog(g, 'pass', '你 退出本场最终竞价');
      const r = afterFinal(g, now);
      sim.game = r.game; sim.phase = r.phase;
      return { ok: true, sim };
    }
    case 'aiFinalStep': {
      if (sim.phase !== 'FINAL_AUCTION' || !g.finalAuction || g.finalAuction.finished) return fail('当前不在最终拍卖');
      if (g.turnDeadline !== null && now >= g.turnDeadline) return fail('最终拍卖倒计时已结束');
      const r = stepFinalAi(g, now);
      sim.game = r.game; sim.phase = r.phase;
      return { ok: true, sim };
    }
    case 'finalTimeout': {
      if (sim.phase !== 'FINAL_AUCTION' || !g.finalAuction || g.finalAuction.finished) return fail('当前不在最终拍卖');
      if (g.turnDeadline === null || now + FINAL_TIMEOUT_TOLERANCE_MS < g.turnDeadline) {
        return fail('最终拍卖倒计时尚未结束');
      }
      let fg: PersistedGame = { ...g, finalAuction: forceFinish(g.finalAuction), stepCount: g.stepCount + 1 };
      fg = pushLog(fg, 'system', '⏰ 最终拍卖倒计时结束，全场最高报价成交');
      const r = afterFinal(fg, now);
      sim.game = r.game; sim.phase = r.phase;
      return { ok: true, sim };
    }
    case 'goSettlement': {
      if (sim.phase !== 'REVEAL') return fail('当前不在揭晓阶段');
      const r = doSettlement(g);
      sim.game = r.game; sim.phase = r.phase;
      return { ok: true, sim };
    }
    default:
      return fail('未知决策');
  }
}

/** 纯函数推进一帧挑战状态（客户端与服务器重放共用同一入口；阶段时钟按 now 写入但从不参与重放判定，保证确定性） */
export function applyChallengeDecision(prev: ChallengeSim, d: ChallengeDecision, now = 0): ChallengeApplyResult {
  const r = applyChallengeDecisionInner(prev, d, now);
  if (!r.ok) return r;
  const outSim = r.sim;
  let game = outSim.game;
  const dur = outSim.phase === 'CLUE_PERSONAL'
    ? PERSONAL_CLUE_DURATION_MS
    : outSim.phase === 'CLUE_SHARED'
      ? SHARED_CLUE_DURATION_MS
      : outSim.phase === 'CLUE_AUCTION'
        ? CLUE_AUCTION_DURATION_MS
        : null;
  const phaseChanged = prev.phase !== outSim.phase || prev.game.round !== outSim.game.round;
  if (dur !== null) {
    game = { ...game, phaseDeadline: phaseChanged ? now + dur : (game.phaseDeadline ?? now + dur) };
  } else {
    game = { ...game, phaseDeadline: null };
  }
  if (outSim.phase === 'FINAL_AUCTION' && game.finalAuction && !game.finalAuction.finished) {
    // 从 prev 继承原截止时刻，避免每次 AI 步进把 30 秒倒计时重置续杯
    game = { ...game, turnDeadline: prev.phase === 'FINAL_AUCTION' ? (prev.game.turnDeadline ?? now + FINAL_AUCTION_DURATION_MS) : now + FINAL_AUCTION_DURATION_MS };
  }
  return { ok: true, sim: { ...outSim, game } };
}

export interface ReplayScoreResult {
  ok: boolean;
  error?: string;
  net?: number;
  winner?: boolean;
  boxValue?: number;
  pricePaid?: number;
  decisionCount?: number;
}

/** 服务端分数重放校验：必须由服务端传入数据库中存储的 venue 和 seed */
export function replayChallenge(venue: VenueId, seed: number, decisions: unknown): ReplayScoreResult {
  if (!Array.isArray(decisions) || decisions.length === 0 || decisions.length > 400) {
    return { ok: false, error: '操作记录长度非法' };
  }
  let sim = createChallengeSim(venue, seed);
  let logicalNow = 0;
  for (let i = 0; i < decisions.length; i++) {
    const raw = decisions[i] as { type?: unknown; amount?: unknown } | null;
    if (!raw || typeof raw !== 'object' || typeof raw.type !== 'string' || !CHALLENGE_DECISION_TYPES.has(raw.type as ChallengeDecision['type'])) {
      return { ok: false, error: `操作记录第 ${i + 1} 步格式非法` };
    }
    const d = raw as unknown as ChallengeDecision;
    if (d.type === 'finalBid' && (typeof d.amount !== 'number' || !Number.isFinite(d.amount))) {
      return { ok: false, error: `操作记录第 ${i + 1} 步出价金额非法` };
    }
    // 每条自动 AI 节拍都必须完整重放；最终拍卖的 AI 节拍同时推进逻辑时钟。
    if (d.type === 'aiFinalStep' && sim.phase === 'FINAL_AUCTION') logicalNow += FINAL_AI_STEP_MS;
    const r = applyChallengeDecision(sim, d, logicalNow);
    if (!r.ok) return { ok: false, error: '操作记录未能通过规则重放校验' };
    sim = r.sim;
  }
  if (sim.phase === 'REVEAL') {
    const f = applyChallengeDecision(sim, { type: 'goSettlement' }, 0);
    if (f.ok) sim = f.sim;
  }
  if (sim.phase !== 'SETTLEMENT' || !sim.game.settlement) {
    return { ok: false, error: '该操作记录未打完整局，不予计分' };
  }
  const humanRow = sim.game.settlement.rows.find((r) => r.playerId === HUMAN_ID)!;
  return {
    ok: true,
    net: humanRow.net,
    winner: sim.game.settlement.winnerId === HUMAN_ID,
    boxValue: sim.game.settlement.boxValue,
    pricePaid: sim.game.settlement.pricePaid,
    decisionCount: decisions.length,
  };
}
