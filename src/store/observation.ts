import { computeStartPrice, nextMinBid as nextMinBidOf } from '../engine/auction';
import { lotMinBid } from '../engine/clues';
import { HUMAN_ID, VENUES } from '../engine/constants';
import { clueBudgetOf } from '../engine/season';
import type {
  AiObservation,
  BoxKnowledge,
  ClueAuctionState,
  ClueMarketLotView,
  ClueMarketView,
  ClueOffer,
  EarlyBidState,
  FinalAuctionState,
  FinalAuctionView,
  GamePlayer,
  Knowledge,
  MoneyRange,
  PersonaId,
  PlayerId,
  VenueId,
} from '../engine/types';

export interface ObservationParams {
  aiId: PlayerId;
  venue: VenueId;
  round: number;
  itemCount: number;
  players: Pick<
    GamePlayer,
    'id' | 'persona' | 'isHuman' | 'coins' | 'cumulative' | 'hostility' | 'favoriteCategory' | 'cluesAcquired' | 'spend'
  >[];
  ownKnowledge: Knowledge;
  ownBoxKnowledge?: BoxKnowledge;
  earlyBid: Pick<EarlyBidState, 'used'>;
  clueAuction: ClueAuctionState | null;
  finalAuction: FinalAuctionState | null;
  personalOffers?: ClueOffer[];
}

/** 按当前累计硬币的名次（并列取同名次：1 + 严格高于自己的人数） */
export function cumulativeRankOf(players: Pick<GamePlayer, 'id' | 'cumulative'>[], playerId: PlayerId): number {
  const self = players.find((p) => p.id === playerId);
  if (!self) return players.length;
  return 1 + players.filter((p) => p.cumulative > self.cumulative).length;
}

/** 线索拍卖公开视图：只暴露品级 / 类型 / 报价，绝不包含线索对应的具体藏品编号 */
export function buildClueMarketView(auction: ClueAuctionState, venue: VenueId, viewerId: PlayerId, players?: Pick<GamePlayer, 'id' | 'isHuman'>[]): ClueMarketView {
  const lots: ClueMarketLotView[] = auction.lots.map((l) => ({
    id: l.id,
    kind: l.kind,
    grade: l.grade,
    leaderIsHuman: l.leaderId ? (players ? Boolean(players.find((p) => p.id === l.leaderId)?.isHuman) : l.leaderId === HUMAN_ID) : false,
    currentBid: l.currentBid,
    minBid: lotMinBid(venue, l),
    leaderId: l.leaderId,
    price: l.price,
  }));
  const mine = auction.lots.find((l) => l.leaderId === viewerId) ?? null;
  return {
    lots,
    myLeadingLotId: mine ? mine.id : null,
    myLeadingAmount: mine ? mine.currentBid : 0,
  };
}

export function buildFinalAuctionView(
  fa: FinalAuctionState,
  players: Pick<GamePlayer, 'id' | 'coins' | 'cumulative' | 'isHuman'>[],
): FinalAuctionView {
  const playerCoins: Record<PlayerId, number> = {};
  const playerCumulative: Record<PlayerId, number> = {};
  for (const p of players) {
    playerCoins[p.id] = p.coins;
    playerCumulative[p.id] = p.cumulative;
  }
  return {
    startPrice: fa.startPrice,
    currentPrice: fa.currentPrice,
    highBidderId: fa.highBidderId,
    nextMinBid: nextMinBidOf(fa),
    totalBids: fa.totalBids,
    consecutivePasses: fa.consecutivePasses,
    totalPassesAllowed: fa.order.length,
    bidsUsed: { ...fa.bidsUsed },
    bidChances: fa.bidChances,
    playerCoins,
    playerCumulative,
    highBidderIsHuman: fa.highBidderId !== null && Boolean(players.find((p) => p.id === fa.highBidderId)?.isHuman),
  };
}

/**
 * 构建 AI 观察。严格遵守「AI 不作弊」：
 * - 只传入该 AI 自己的 knowledge（ownKnowledge）；
 * - 盲盒真值、藏品属性、他人私有线索、线索对应的藏品编号都不会进入返回值。
 */
export function buildAiObservation(params: ObservationParams): AiObservation {
  const { aiId, venue, round, itemCount, players, ownKnowledge, ownBoxKnowledge, earlyBid, clueAuction, finalAuction, personalOffers } = params;
  const venueDef = VENUES[venue];
  const self = players.find((p) => p.id === aiId);
  if (!self) throw new Error(`观察构建失败：玩家 ${aiId} 不存在`);
  if (self.isHuman) throw new Error('AI 观察不能用于真人玩家');

  const startPrice = computeStartPrice(venueDef.refRange);
  const feeForRound = !earlyBid.used && round >= 2 && round <= 4 ? (venueDef.earlyBidFees[round] ?? null) : null;
  const persona = self.persona as PersonaId;
  // 线索预算：场次参考区间下限的 9% × 性格系数（与 season.clueBudgetOf 保持同一口径）
  const clueBudget = clueBudgetOf(venue, persona);
  const clueSpend = self.spend.personalClue + self.spend.preciousClue;

  const obs: AiObservation = {
    selfId: aiId,
    persona,
    venue,
    round,
    itemCount,
    refRange: { ...venueDef.refRange } as MoneyRange,
    knowledge: ownKnowledge,
    coins: self.coins,
    cumulative: self.cumulative,
    cumulativeRank: cumulativeRankOf(players, aiId),
    playerCount: players.length,
    aiSkill: venueDef.aiSkill,
    startPrice,
    clueStep: venueDef.clueStep,
    earlyBidUsed: earlyBid.used,
    earlyBidFee: feeForRound,
    earlyBidAffordable: feeForRound !== null && self.coins >= feeForRound + startPrice,
    favoriteCategory: self.favoriteCategory,
    hostility: self.hostility,
    ownCluesAcquired: self.cluesAcquired,
    clueSpend,
    clueBudget,
    ownBoxKnowledge,
    humanId: HUMAN_ID,
  };
  if (personalOffers) {
    obs.personalOffers = personalOffers.map((o) => ({ id: o.id, kind: o.kind, grade: o.grade, price: o.price }));
  }
  if (clueAuction) obs.clueMarket = buildClueMarketView(clueAuction, venue, aiId, players);
  if (finalAuction) obs.finalAuction = buildFinalAuctionView(finalAuction, players);
  return obs;
}
