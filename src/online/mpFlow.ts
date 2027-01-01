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
  MAX_ROUNDS,
  PERSONAL_CLUE_DURATION_MS,
  PERSONAS,
  SHARED_CLUE_DURATION_MS,
  VENUES,
} from '../engine/constants';
import { deriveRng } from '../engine/rng';
import { computeSettlement } from '../engine/settlement';
import { pickAiLineup } from '../engine/season';
import type {
  BlindBox,
  BoxKnowledge,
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
  StandingBid,
  VenueId, OwnedClueSource } from '../engine/types';
import type { PersistedGame } from '../store/types';
import { buildAiObservation } from '../store/observation';
import type { MpActionType, MpDoc, MpSeatDoc } from './mpTypes';

/* ------------------------------ 常量参数 ------------------------------ */

export const ONLINE_BANKROLL: Record<VenueId, Money> = {
  mass: 3_000_000,
  nouveau: 5_000_000,
  tycoon: 10_000_000,
};

export const ONLINE_TTL_MS = 15_000; // 超过 15 秒无心跳视为离线
export const MATCH_TIMEOUT_MS = 12_000; // MATCH 界面最多停留 12 秒自动开始线索
export const PERSONAL_TIMEOUT_MS = PERSONAL_CLUE_DURATION_MS; // 个人线索最长选购 45 秒
export const SHARED_OPEN_MS = SHARED_CLUE_DURATION_MS; // 共享公示 25 秒（含抢拍窗口）
export const SHARED_TIMEOUT_MS = SHARED_CLUE_DURATION_MS; // R2~R4 共享公示 25 秒
export const EARLY_TIMEOUT_MS = 9_000; // 提前竞拍结果展示 9 秒后自动进入最终拍卖
/** 珍贵线索固定阶段倒计时（40 秒），出价不顺延总截止时间；倒计时结束或全场锁定无法再出价时结算 */
export const CLUE_HARD_TIMEOUT_MS = CLUE_AUCTION_DURATION_MS;
export const CLUE_TICK_MS = 1_150; // AI 线索竞拍节拍
export const AI_ACT_DELAY_MS = 850; // 最终拍卖 AI 行动节拍（与单机一致）
export const OFFLINE_PASS_GRACE_MS = 3_000; // 离线真人在最终拍卖 3 秒被动跳过
export const REVEAL_TIMEOUT_MS = 16_000; // 揭晓 16 秒自动结算

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 去掉 0/O/1/I

export function roomCodeFromBytes(bytes: Uint8Array, len = 6): string {
  if (!(bytes instanceof Uint8Array)) {
    throw new TypeError('房间码随机数据必须是 Uint8Array');
  }
  if (!Number.isInteger(len) || len <= 0 || len > bytes.length) {
    throw new RangeError('房间码长度必须是随机字节数范围内的正整数');
  }

  let out = '';
  for (let i = 0; i < len; i++) {
    out += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  }
  return out;
}

export function normalizeNickname(raw: unknown, fallbackSeat = 1): string {
  const s = typeof raw === 'string' ? raw.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12) : '';
  return s || `牌手${fallbackSeat}`;
}

export function isOnlineSeat(seat: MpSeatDoc | undefined, now: number): boolean {
  return Boolean(seat && seat.isHuman && now - seat.lastSeenAt <= ONLINE_TTL_MS);
}

function moneyText(n: number): string {
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(Math.round(n));
  if (abs >= 10_000 && abs % 10_000 === 0) return `${sign}¥${abs / 10_000}万`;
  return `${sign}¥${abs}`;
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function orderOf(g: PersistedGame): PlayerId[] {
  return g.players.map((p) => p.id);
}

function coinsMapOf(g: PersistedGame): Record<PlayerId, Money> {
  return Object.fromEntries(g.players.map((p) => [p.id, p.coins]));
}

function pushLog(g: PersistedGame, kind: LogKind, text: string, round?: number): PersistedGame {
  const id = g.logSeq + 1;
  return {
    ...g,
    log: [...g.log, { id, kind, text, round: round ?? (g.round > 0 ? g.round : undefined) }],
    logSeq: id,
  };
}

function offerLogLine(offer: Pick<ClueOffer, 'grade' | 'kind'>): string {
  return `【${CLUE_GRADE_LABEL[offer.grade]}·${CLUE_KIND_LABEL[offer.kind].replace('线索', '')}】`;
}

function labelOf(g: PersistedGame, playerId: PlayerId): string {
  const p = g.players.find((x) => x.id === playerId);
  if (!p) return '玩家';
  if (p.isHuman) return p.name;
  const persona = PERSONAS[p.persona as PersonaId];
  return `【${persona.typeLabel}】${p.name}`;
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

function findFact(g: PersistedGame, factId: string): ClueFact | undefined {
  return g.box.facts.find((f) => f.id === factId);
}

function withPlayers(g: PersistedGame, fn: (players: GamePlayer[]) => GamePlayer[]): PersistedGame {
  return { ...g, players: fn(g.players) };
}

/** 服务端计算 AI 观察（强制 self 走 AI 观察通道，绝不抛错；且不改变真人钱包逻辑） */
function aiObs(
  g: PersistedGame,
  aiId: PlayerId,
  extra?: { clueAuction?: ClueAuctionState | null; finalAuction?: FinalAuctionState | null; personalOffers?: ClueOffer[] },
) {
  const safePlayers = g.players.map((p) => (p.id === aiId ? { ...p, isHuman: false } : p));
  const obs = buildAiObservation({
    aiId,
    venue: g.venue,
    round: g.round,
    itemCount: g.box.items.length,
    players: safePlayers,
    ownKnowledge: g.knowledge[aiId] ?? {},
    ownBoxKnowledge: g.boxKnowledge?.[aiId],
    earlyBid: g.earlyBid,
    clueAuction: extra?.clueAuction ?? null,
    finalAuction: extra?.finalAuction ?? null,
    personalOffers: extra?.personalOffers,
  });
  if (obs.finalAuction) {
    obs.finalAuction.highBidderIsHuman = faHighIsHuman(g, obs.finalAuction.highBidderId);
  }
  return obs;
}

function faHighIsHuman(g: PersistedGame, highId: PlayerId | null): boolean {
  if (!highId) return false;
  return Boolean(g.players.find((p) => p.id === highId)?.isHuman);
}

/* ------------------------------ 房间与开局 ------------------------------ */

export function createRoomDoc(params: {
  roomId: string;
  code: string;
  venue: VenueId;
  hostUid: string;
  hostNickname: string;
  seed: number;
  publicSeed: number;
  now: number;
}): MpDoc {
  const seats: MpSeatDoc[] = [
    { seat: 1, playerId: 'p1', uid: params.hostUid, nickname: normalizeNickname(params.hostNickname, 1), isHuman: true, persona: 'human', lastSeenAt: params.now },
  ];
  const fallbackPersonas: PersonaId[] = ['nangong', 'kafka', 'conservative', 'collector'];
  for (let s = 2; s <= 4; s++) {
    seats.push({ seat: s, playerId: `p${s}`, uid: null, nickname: '', isHuman: false, persona: fallbackPersonas[(s - 2) % 4]!, lastSeenAt: 0 });
  }
  return {
    roomId: params.roomId,
    code: params.code,
    venue: params.venue,
    status: 'waiting',
    hostUid: params.hostUid,
    hostPlayerId: 'p1',
    roundIndex: 0,
    baseSeed: params.seed,
    gameSeed: params.seed,
    publicSeed: params.publicSeed >>> 0,
    version: 0,
    phase: 'MATCH',
    createdAt: params.now,
    updatedAt: params.now,
    phaseDeadline: null,
    nextActAt: null,
    clueLastBidAt: null,
    phaseReady: [],
    onlinePersonal: {},
    seats,
    game: null,
  };
}

/** 加入或重连回房（纯函数；是否允许加入由调用前校验或本函数返回 ok/error） */
export function joinRoomDoc(doc: MpDoc, uid: string, rawNickname: string | undefined, now: number): { ok: true; doc: MpDoc } | { ok: false; error: string } {
  const next = clone(doc);
  const existing = next.seats.find((s) => s.uid === uid);
  if (existing) {
    existing.lastSeenAt = now;
    if (next.status === 'waiting' && rawNickname !== undefined) existing.nickname = normalizeNickname(rawNickname, existing.seat);
    return { ok: true, doc: next };
  }
  if (next.status === 'closed') return { ok: false, error: '该房间已解散' };
  if (next.status !== 'waiting') return { ok: false, error: '本局已开局，无法中途加入（若是原房间成员请用原账号重连）' };
  const empty = next.seats.find((s) => s.uid === null);
  if (!empty) return { ok: false, error: '房间已满 4 人' };
  empty.uid = uid;
  empty.isHuman = true;
  empty.persona = 'human';
  empty.nickname = normalizeNickname(rawNickname, empty.seat);
  empty.lastSeenAt = now;
  return { ok: true, doc: next };
}

export function leaveRoomDoc(doc: MpDoc, uid: string, now: number): MpDoc {
  const next = clone(doc);
  const idx = next.seats.findIndex((s) => s.uid === uid);
  if (idx === -1) return next;
  if (next.status === 'waiting') {
    next.seats[idx] = { ...next.seats[idx]!, uid: null, isHuman: false, nickname: '', lastSeenAt: 0 };
    // 房主离开则移交给下一个真人座位
    if (next.hostUid === uid) {
      const nextHuman = next.seats.find((s) => s.uid !== null && s.isHuman);
      if (nextHuman) {
        next.hostUid = nextHuman.uid!;
        next.hostPlayerId = nextHuman.playerId;
      } else {
        next.status = 'closed';
      }
    }
    void now;
  } else {
    // 对局中离开：保留座位与 uid 供重连，标记为很久未心跳 → 走离线被动超时
    next.seats[idx]!.lastSeenAt = 0;
  }
  return next;
}

function buildPlayersForRound(
  seats: MpSeatDoc[],
  venue: VenueId,
  gameSeed: number,
  cumBeforeMap: Record<PlayerId, number>,
  prevCoinsMap: Record<PlayerId, number> | null,
): { players: GamePlayer[]; lineup: PersonaId[] } {
  const entryFee = VENUES[venue].entryFee;
  const aiPersonas = pickAiLineup(gameSeed); // 3 个互不相同的 AI 性格
  const lineup: PersonaId[] = [];
  let aiIdx = 0;
  const players: GamePlayer[] = seats.map((seat) => {
    const pid = seat.playerId;
    const isHuman = seat.isHuman && seat.uid !== null;
    const wallet = prevCoinsMap ? Math.max(ONLINE_BANKROLL[venue], prevCoinsMap[pid] ?? 0) : ONLINE_BANKROLL[venue];
    const persona: PersonaId | 'human' = isHuman ? 'human' : (aiPersonas[aiIdx++ % aiPersonas.length] ?? 'conservative');
    if (!isHuman) lineup.push(persona as PersonaId);
    const gp: GamePlayer = {
      id: pid,
      name: isHuman ? normalizeNickname(seat.nickname, seat.seat) : PERSONAS[persona as PersonaId].name,
      persona,
      isHuman,
      coins: Math.max(0, wallet - entryFee),
      cumulativeBefore: cumBeforeMap[pid] ?? 0,
      cumulative: cumBeforeMap[pid] ?? 0,
      winsBefore: 0,
      spend: { entry: entryFee, personalClue: 0, preciousClue: 0, earlyBid: 0 },
      hostility: isHuman ? 0 : AI_PARAMS[persona as PersonaId].startHostility,
      cluesAcquired: 0,
    };
    if (persona === 'collector') gp.favoriteCategory = deriveRng(gameSeed, 'favorite', pid).pick(CATEGORY_IDS);
    return gp;
  });
  return { players, lineup };
}

function buildMatchGame(doc: MpDoc, now: number): { game: PersistedGame; phase: Phase } {
  const venue = doc.venue;
  const gameSeed = deriveRng(doc.baseSeed, 'match-seed', doc.roundIndex).int(1, 2_000_000_000);
  const prevPlayers = doc.game?.players ?? null;
  const cumBeforeMap: Record<PlayerId, number> = {};
  const prevCoinsMap: Record<PlayerId, number> | null = prevPlayers ? {} : null;
  for (const seat of doc.seats) {
    cumBeforeMap[seat.playerId] = prevPlayers?.find((p) => p.id === seat.playerId)?.cumulative ?? 0;
    if (prevCoinsMap) prevCoinsMap[seat.playerId] = prevPlayers?.find((p) => p.id === seat.playerId)?.coins ?? 0;
  }
  const { players, lineup } = buildPlayersForRound(doc.seats, venue, gameSeed, cumBeforeMap, prevCoinsMap);
  const box: BlindBox = generateBlindBox(venue, gameSeed);
  const knowledge: Record<PlayerId, Knowledge> = {};
  const boxKnowledge: Record<PlayerId, BoxKnowledge> = {};
  for (const p of players) {
    knowledge[p.id] = {};
    boxKnowledge[p.id] = {};
  }

  let g: PersistedGame = {
    mode: 'online',
    venue,
    seed: gameSeed,
    gameNumber: doc.roundIndex,
    totalGames: doc.roundIndex,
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
    startedAt: now,
    recorded: true,
  };
  const names = players.map((p) => (p.isHuman ? p.name : `${PERSONAS[p.persona as PersonaId].typeLabel}·${p.name}`)).join('、');
  g = pushLog(g, 'system', `【联机开局】${VENUES[venue].name} · 第 ${doc.roundIndex} 局 · 入场费 ${moneyText(VENUES[venue].entryFee)}（已从独立联机钱包扣除）`);
  g = pushLog(g, 'system', `阵容：${names}；盲盒参考区间 ${moneyText(box.refRange.lo)} – ${moneyText(box.refRange.hi)}`);
  g = pushLog(g, 'system', `本局联机钱包独立结算，不影响你的单机赛季累计与签到奖励。`);
  doc.gameSeed = gameSeed;
  return { game: g, phase: 'MATCH' };
}

export function startRoomMatch(doc: MpDoc, byUid: string, now: number): { ok: true; doc: MpDoc } | { ok: false; error: string } {
  if (doc.hostUid !== byUid) return { ok: false, error: '只有房主可以开始匹配' };
  if (doc.status !== 'waiting') return { ok: false, error: '房间已在游戏中' };
  const next = clone(doc);
  // 把空位转成 AI 补位席位
  for (const s of next.seats) {
    if (s.uid === null) {
      s.isHuman = false;
      s.lastSeenAt = now;
    }
  }
  next.roundIndex = 1;
  next.status = 'playing';
  const built = buildMatchGame(next, now);
  next.game = built.game;
  next.phase = built.phase;
  next.phaseDeadline = now + MATCH_TIMEOUT_MS;
  next.nextActAt = null;
  next.phaseReady = [];
  return { ok: true, doc: next };
}

export function rematchRoomDoc(doc: MpDoc, byUid: string, now: number): { ok: true; doc: MpDoc } | { ok: false; error: string } {
  if (doc.hostUid !== byUid) return { ok: false, error: '只有房主可以发起再来一局' };
  if (doc.phase !== 'SETTLEMENT') return { ok: false, error: '本局结算完成后才能再来一局' };
  const next = clone(doc);
  next.roundIndex += 1;
  next.status = 'playing';
  next.onlinePersonal = {};
  const built = buildMatchGame(next, now);
  next.game = built.game;
  next.phase = built.phase;
  next.phaseDeadline = now + MATCH_TIMEOUT_MS;
  next.nextActAt = null;
  next.phaseReady = [];
  next.clueLastBidAt = null;
  return { ok: true, doc: next };
}

/* ------------------------------ 线索流程 ------------------------------ */

function setPhase(doc: MpDoc, phase: Phase, deadline: number | null): void {
  doc.phase = phase;
  doc.phaseDeadline = deadline;
  doc.phaseReady = [];
}

function startPersonalPhase(doc: MpDoc, round: number, now: number): void {
  let g = doc.game!;
  doc.onlinePersonal = {};

  // 1) AI 补位席位各自独立决定并购买（绝不消耗真人席位钱包）
  for (const seat of doc.seats) {
    if (seat.isHuman) continue;
    const candidates = drawPersonalOffers(g.pool, g.knowledge[seat.playerId] ?? {}, g.venue, deriveRng(g.seed, 'mp-ai-offers', round, seat.playerId), 3, { boxKnowledge: g.boxKnowledge?.[seat.playerId] });
    if (candidates.length === 0) continue;
    const idx = decidePersonalClue(aiObs(g, seat.playerId, { personalOffers: candidates }), deriveRng(g.seed, 'mp-ai-personal', round, seat.playerId));
    if (idx === null || idx < 0 || idx >= candidates.length) continue;
    const offer = candidates[idx]!;
    const fact = findFact(g, offer.factId);
    const p = g.players.find((x) => x.id === seat.playerId)!;
    if (!fact || p.coins < offer.price || !g.pool.some((f) => f.id === fact.id)) continue;
    g = withPlayers(g, (ps) =>
      ps.map((x) =>
        x.id === p.id
          ? { ...x, coins: Math.max(0, x.coins - offer.price), spend: { ...x.spend, personalClue: x.spend.personalClue + offer.price }, cluesAcquired: x.cluesAcquired + 1 }
          : x,
      ),
    );
    g = applyLearning(g, p.id, fact.id);
    // 官方规则：其他竞拍者只能看到个人线索的品级（绝不写线索类型 kind）
    g = pushLog(g, 'clue', `${labelOf(g, p.id)} 购入 1 条【${CLUE_GRADE_LABEL[offer.grade]}】线索（花费 ${moneyText(offer.price)}，内容仅本人可见）`, round);
  }

  // 2) 真人席位各自抽取独立候选（存服务端 onlinePersonal，投影时只发本人那份）
  for (const seat of doc.seats) {
    if (!seat.isHuman) continue;
    let seq = 0;
    const offers = drawPersonalOffers(
      g.pool,
      g.knowledge[seat.playerId] ?? {},
      g.venue,
      deriveRng(g.seed, 'mp-human-offers', round, seat.playerId),
      3,
      { makeId: () => `personal-${++seq}`, boxKnowledge: g.boxKnowledge?.[seat.playerId] },
    );
    doc.onlinePersonal[seat.playerId] = { offers, boughtOfferId: null, offerSeq: seq };
  }

  g = { ...g, round, personal: { offers: [], boughtOfferId: null }, shared: null, clueAuction: null };
  g = pushLog(g, 'system', `—— 第 ${round} 回合 · 个人线索选购（每人限购 1 条，内容仅本人可见）——`, round);
  doc.game = g;
  setPhase(doc, 'CLUE_PERSONAL', now + PERSONAL_TIMEOUT_MS);
}

function humansAllReady(doc: MpDoc): boolean {
  const humans = doc.seats.filter((s) => s.isHuman);
  return humans.length > 0 && humans.every((s) => doc.phaseReady.includes(s.playerId));
}

function enterSharedPhase(doc: MpDoc, now: number): void {
  let g = doc.game!;
  doc.onlinePersonal = {};
  const knowers = g.players.map((p) => g.knowledge[p.id] ?? {});
  const fact = drawSharedClue(g.pool, knowers, deriveRng(g.seed, 'mp-shared', g.round), g.players.map((p) => g.boxKnowledge?.[p.id]));
  g = pushLog(g, 'system', `—— 第 ${g.round} 回合 · 共享线索公示（全场可见，免费）——`);
  if (fact) {
    const text = clueTextForFact(g.box, fact);
    for (const p of g.players) g = applyLearning(g, p.id, fact.id, 'shared');
    g = { ...g, knowledge: g.knowledge, shared: { factId: fact.id, kind: fact.kind, text, title: fact.title, preview: fact.preview, grade: fact.grade, stars: fact.stars } };
    g = pushLog(g, 'clue', `共享线索${offerLogLine({ grade: fact.grade, kind: fact.kind })}：${text}（全场可见）`);
  } else {
    g = { ...g, shared: null };
    g = pushLog(g, 'system', '线索池已空，本回合没有共享线索可公示');
  }
  doc.game = g;
  setPhase(doc, 'CLUE_SHARED', now + (g.round < 2 ? SHARED_OPEN_MS : SHARED_TIMEOUT_MS));
}

function tryAdvancePersonal(doc: MpDoc, now: number, force: boolean): void {
  if (humansAllReady(doc) || force || (doc.phaseDeadline !== null && now >= doc.phaseDeadline)) {
    enterSharedPhase(doc, now);
  }
}

/**
 * 候选补抽刷新：已被他人买走或已公示（不在 pool 中）的候选绝不作为灰卡留在列表里，
 * 而是立即从剩余线索池换一条「该玩家尚未掌握」的新事实补满，维持最多 3 条可买候选。
 */
function refillOnlinePersonalOffers(doc: MpDoc): void {
  const g = doc.game;
  if (!g) return;
  const poolSet = new Set(g.pool.map((f) => f.id));
  const factMap = new Map(g.box.facts.map((f) => [f.id, f]));
  for (const seat of doc.seats) {
    if (!seat.isHuman) continue;
    const entry = doc.onlinePersonal[seat.playerId];
    if (!entry || entry.boughtOfferId) continue;
    const known = g.knowledge[seat.playerId] ?? {};
    const kept = entry.offers.filter((o) => {
      if (!poolSet.has(o.factId)) return false;
      const f = factMap.get(o.factId);
      return f ? !knowsFact(known, f, g.boxKnowledge?.[seat.playerId]) : false;
    });
    let seq = entry.offerSeq ?? kept.length;
    const missing = 3 - kept.length;
    if (missing > 0) {
      const excludeIds = new Set(kept.map((o) => o.factId));
      const knownBk = g.boxKnowledge?.[seat.playerId];
      const fresh = drawPersonalOffers(
        g.pool,
        known,
        g.venue,
        deriveRng(g.seed, 'mp-offer-refill', g.round, seat.playerId, seq, g.stepCount),
        missing,
        { excludeIds, makeId: () => `personal-${++seq}`, boxKnowledge: knownBk },
      );
      entry.offers = [...kept, ...fresh];
    } else {
      entry.offers = kept;
    }
    entry.offerSeq = seq;
  }
}

function doEarlyBid(doc: MpDoc, playerId: PlayerId, now: number): void {
  let g = doc.game!;
  const fee = VENUES[g.venue].earlyBidFees[g.round] ?? 0;
  g = withPlayers(g, (ps) =>
    ps.map((x) => (x.id === playerId ? { ...x, coins: Math.max(0, x.coins - fee), spend: { ...x.spend, earlyBid: x.spend.earlyBid + fee } } : x)),
  );
  const known = g.knowledge[playerId] ?? {};
  const unknown = g.pool.filter((f) => !knowsFact(known, f, g.boxKnowledge?.[playerId]));
  const poolForPick = unknown.length > 0 ? unknown : g.pool;
  let extraClue: EarlyBidState['extraClue'] = null;
  if (poolForPick.length > 0) {
    const fact = deriveRng(g.seed, 'mp-early-extra', g.round, playerId).pick(poolForPick);
    const text = clueTextForFact(g.box, fact);
    extraClue = { factId: fact.id, kind: fact.kind, text };
    g = applyLearning(g, playerId, fact.id, 'early');
  }
  g = { ...g, earlyBid: { used: true, by: playerId, round: g.round, fee, extraClue } };
  g = pushLog(g, 'early', `⚡ ${labelOf(g, playerId)} 发起提前竞拍！支付 ${moneyText(fee)}，获得 1 条私人线索（内容仅本人可见）；本局提前竞拍已锁定`);
  doc.game = g;
  setPhase(doc, 'EARLY_BID', now + EARLY_TIMEOUT_MS);
  doc.nextActAt = null;
}

function advanceSharedPhase(doc: MpDoc, now: number): void {
  const g = doc.game!;
  if (g.round >= 2 && !g.earlyBid.used) {
    for (const seat of doc.seats) {
      if (seat.isHuman) continue; // 真人发起只能本人主动点击，掉线绝不替他发起抢拍
      const will = decideEarlyBid(aiObs(g, seat.playerId), deriveRng(g.seed, 'mp-ai-early', g.round, seat.playerId));
      if (will) {
        doEarlyBid(doc, seat.playerId, now);
        return;
      }
    }
  }
  enterClueAuctionPhase(doc, now);
}

function enterClueAuctionPhase(doc: MpDoc, now: number): void {
  let g = doc.game!;
  const knowers = g.players.map((p) => g.knowledge[p.id] ?? {});
  const offers = drawPreciousLots(g.pool, knowers, g.venue, deriveRng(g.seed, 'mp-lots', g.round), 3, g.players.map((p) => g.boxKnowledge?.[p.id]));
  let auction: ClueAuctionState = {
    lots: offers.map((o) => ({ ...o, currentBid: 0, leaderId: null })),
    standing: Object.fromEntries(orderOf(g).map((id) => [id, null])) as Record<PlayerId, StandingBid | null>,
    events: 0,
    quietRounds: 0,
    ticks: 0,
    finished: false,
  };
  g = { ...g, clueAuction: auction };
  g = pushLog(g, 'system', `—— 第 ${g.round} 回合 · 珍贵线索拍卖（阶段倒计时 ${Math.round(CLUE_HARD_TIMEOUT_MS / 1000)} 秒；倒计时结束或全部锁定无法再出价时结算）——`);
  if (auction.lots.length === 0) {
    g = pushLog(g, 'system', '线索池已见底，本回合没有珍贵线索可供竞拍');
    doc.game = g;
    advanceAfterClueAuction(doc, now);
    return;
  }

  for (const seat of doc.seats) {
    if (seat.isHuman) continue;
    const p = g.players.find((x) => x.id === seat.playerId)!;
    const obs = aiObs(g, p.id, { clueAuction: auction });
    const act = decideClueMarketAction(obs, deriveRng(g.seed, 'mp-ai-clue-open', g.round, p.id));
    if (!act) continue;
    const chk = validateClueBid(auction, g.venue, p.id, act.lotId, act.amount, p.coins);
    if (!chk.ok) continue;
    const lot = auction.lots.find((l) => l.id === act.lotId)!;
    auction = applyClueBid(auction, g.venue, p.id, act.lotId, act.amount);
    g = { ...g, clueAuction: auction };
    g = pushLog(g, 'clue', `${labelOf(g, p.id)} 出价 ${moneyText(act.amount)} 竞拍${offerLogLine(lot)}线索`);
  }

  doc.game = g;
  setPhase(doc, 'CLUE_AUCTION', now + CLUE_HARD_TIMEOUT_MS);
  doc.clueLastBidAt = now;
  doc.nextActAt = now + CLUE_TICK_MS;
  // 若开场后所有标的都已被锁定且没有任何人能再提出有效加价，直接按「全部成交」提前结束
  if (!canAnyoneBidOnClues(g.clueAuction ?? auction, g.venue, g.players)) {
    finishClueAuction(doc, now);
  }
}

function finishClueAuction(doc: MpDoc, now: number): void {
  let g = doc.game!;
  const auction = g.clueAuction;
  if (!auction || auction.finished) return;
  const wins = finalizeClueAuction(auction);
  const sold = new Set<string>();

  for (const win of wins) {
    const lot = win.lot;
    const winner = g.players.find((p) => p.id === win.winnerId);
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
    // 注意：绝不把线索正文写进公共日志！
    g = pushLog(g, 'clue', `${labelOf(g, winner.id)} 以 ${moneyText(win.amount)} 竞得${offerLogLine(lot)}线索（内容仅拍得者可见）`);
  }

  for (const lot of auction.lots) {
    if (sold.has(lot.factId)) continue;
    const fact = findFact(g, lot.factId);
    if (fact && !g.pool.some((f) => f.id === fact.id)) g = { ...g, pool: [...g.pool, fact] };
  }
  if (auction.lots.length > wins.length) {
    g = pushLog(g, 'system', `有 ${auction.lots.length - wins.length} 条珍贵线索无人出价，已返还线索池`);
  }
  g = {
    ...g,
    clueAuction: { ...auction, finished: true, standing: Object.fromEntries(orderOf(g).map((id) => [id, null])) as Record<PlayerId, StandingBid | null> },
    stepCount: g.stepCount + 1,
  };
  doc.game = g;
  advanceAfterClueAuction(doc, now);
}

function advanceAfterClueAuction(doc: MpDoc, now: number): void {
  const g: PersistedGame = { ...doc.game!, clueAuction: null };
  doc.game = g;
  doc.clueLastBidAt = null;
  doc.nextActAt = null;
  if (g.round < MAX_ROUNDS) startPersonalPhase(doc, g.round + 1, now);
  else enterFinalAuction(doc, false, now);
}

/* ------------------------------ 最终拍卖与结算 ------------------------------ */

function enterFinalAuction(doc: MpDoc, withEarlyBidder: boolean, now: number): void {
  let g = doc.game!;
  const startPrice = computeStartPrice(g.box.refRange);
  let fa: FinalAuctionState = createFinalAuction(orderOf(g), startPrice, BID_CHANCES);
  const coins = coinsMapOf(g);
  g = { ...g, clueAuction: null, shared: null, personal: { offers: [], boughtOfferId: null } };
  g = pushLog(g, 'system', `—— 最终拍卖开始！起拍价 ${moneyText(startPrice)}；30 秒自由出价，每人最多 ${BID_CHANCES} 次，倒计时结束最高有效报价者得标 ——`);

  if (withEarlyBidder && g.earlyBid.used && g.earlyBid.by) {
    const byId = g.earlyBid.by;
    if (canPlayerAct(fa, byId, coins[byId] ?? 0).can) {
      fa = applyFinalBid(fa, byId, startPrice, coins);
      g = pushLog(g, 'early', `⚡ 提前竞拍生效：${labelOf(g, byId)} 以起拍价 ${moneyText(startPrice)} 自动参与最终竞拍（消耗 1 次机会）`);
    }
  }
  fa = alignAuctionTurn(fa, coins);
  const deadline = now + FINAL_AUCTION_DURATION_MS;
  doc.game = { ...g, finalAuction: fa, turnDeadline: fa.finished ? null : deadline, stepCount: g.stepCount + 1 };
  setPhase(doc, 'FINAL_AUCTION', deadline);
  doc.nextActAt = fa.finished ? null : now + AI_ACT_DELAY_MS;
  afterFinalTurn(doc, now);
}

function afterFinalTurn(doc: MpDoc, now: number): void {
  const g = doc.game!;
  const fa = g.finalAuction!;
  if (fa.finished) {
    const winner = fa.winnerId ? g.players.find((p) => p.id === fa.winnerId) : undefined;
    const nextG = winner
      ? pushLog(g, 'gavel', `🔨 落槌！${labelOf(g, winner.id)} 以 ${moneyText(fa.pricePaid)} 拍得盲盒（全场共 ${fa.totalBids} 次有效出价）`)
      : pushLog(g, 'gavel', '🔨 落槌！无人应价，本场流拍');
    doc.game = { ...nextG, turnDeadline: null };
    doc.nextActAt = null;
    setPhase(doc, 'REVEAL', now + REVEAL_TIMEOUT_MS);
    return;
  }
  // 自由竞价：保持 30 秒全局倒计时不变，AI 按节拍行动
  doc.nextActAt = now + AI_ACT_DELAY_MS;
}

function stepFinalAiOnce(doc: MpDoc, now: number): void {
  let g = doc.game!;
  const fa = g.finalAuction!;
  const coins = coinsMapOf(g);
  const aiIds = g.players.filter((p) => !p.isHuman && canPlayerAct(fa, p.id, coins[p.id] ?? 0).can).map((p) => p.id);
  g = { ...g, stepCount: g.stepCount + 1 };
  if (aiIds.length === 0) {
    doc.game = g;
    afterFinalTurn(doc, now);
    return;
  }
  const actor = aiIds[(g.stepCount - 1) % aiIds.length]!;

  const decision = decideFinalBid(aiObs(g, actor, { finalAuction: fa }), deriveRng(g.seed, 'mp-final-step', g.stepCount, actor));
  if (decision.type === 'bid') {
    const nextFa = applyFinalBid(fa, actor, decision.amount, coins);
    if (nextFa !== fa) {
      g = { ...g, finalAuction: nextFa };
      g = pushLog(g, decision.flavor === 'bluff' ? 'bluff' : 'bid', `${labelOf(g, actor)} 出价 ${moneyText(decision.amount)}${decision.flavor === 'bluff' ? '（大额加价）' : ''}`);
    }
  }
  doc.game = g;
  afterFinalTurn(doc, now);
}

function settleOnline(doc: MpDoc, now: number): void {
  let g = doc.game!;
  if (g.settlement) {
    doc.phase = 'SETTLEMENT';
    doc.status = 'settled';
    return;
  }
  const fa = g.finalAuction;
  const winnerId = fa?.winnerId ?? null;
  const pricePaid = fa?.finished ? fa.pricePaid : 0;
  const boxValue = g.box.totalValue;
  const settlement = computeSettlement({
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
      return { ...p, coins: Math.max(0, p.coins + credit), cumulative: p.cumulativeBefore + row.net, winsBefore: p.winsBefore + (winnerId === p.id ? 1 : 0) };
    }),
  );
  g = { ...g, settlement };
  g = pushLog(g, 'settle', `【结算】盲盒真实价值 ${moneyText(boxValue)}；成交价 ${moneyText(pricePaid)}；结果已计入联机独立钱包`);
  doc.game = g;
  doc.phase = 'SETTLEMENT';
  doc.status = 'settled';
  doc.phaseDeadline = null;
  doc.nextActAt = null;
  doc.phaseReady = [];
  void now;
}

/* ------------------------------ 玩家动作入口 ------------------------------ */

export interface MpActionResult {
  ok: boolean;
  error?: string;
  doc: MpDoc;
}

export function applyRoomAction(doc: MpDoc, playerId: PlayerId, type: MpActionType, payload: Record<string, unknown>, now: number): MpActionResult {
  const next = clone(doc);
  const seat = next.seats.find((s) => s.playerId === playerId && s.isHuman);
  if (!seat) return { ok: false, error: '你不是本房间的真人席位', doc: next };
  seat.lastSeenAt = now;
  next.updatedAt = now;
  next.phaseReady = next.phaseReady.filter((id) => next.seats.some((s) => s.playerId === id && s.isHuman));

  const fail = (error: string): MpActionResult => ({ ok: false, error, doc: next });
  let g = next.game;

  switch (type) {
    case 'startClues': {
      if (next.phase === 'CLUE_PERSONAL') return { ok: true, doc: next }; // 联机多人同时点击幂等成功
      if (next.phase !== 'MATCH') return fail('当前不在匹配确认阶段');
      startPersonalPhase(next, 1, now);
      return { ok: true, doc: next };
    }
    case 'buyPersonal': {
      if (next.phase !== 'CLUE_PERSONAL' || !g) return fail('当前不是个人线索选购阶段');
      const entry = next.onlinePersonal[playerId];
      if (!entry) return fail('未找到你的个人线索候选');
      if (entry.boughtOfferId) return fail('本回合已购买过线索，每人限购 1 条');
      const offerId = String(payload.offerId ?? '');
      const offer = entry.offers.find((o) => o.id === offerId);
      if (!offer) return fail('候选不存在');
      const me = g.players.find((p) => p.id === playerId)!;
      if (me.coins < offer.price) return fail('余额不足，无法购买该线索');
      if (!g.pool.some((f) => f.id === offer.factId)) return fail('手慢了，这条线索刚被其他玩家买下，可选剩下的候选');
      const fact = findFact(g, offer.factId);
      if (!fact) return fail('线索事实不存在');
      g = withPlayers(g, (ps) =>
        ps.map((x) =>
          x.id === playerId
            ? { ...x, coins: Math.max(0, x.coins - offer.price), spend: { ...x.spend, personalClue: x.spend.personalClue + offer.price }, cluesAcquired: x.cluesAcquired + 1 }
            : x,
        ),
      );
      g = applyLearning(g, playerId, fact.id);
      entry.boughtOfferId = offer.id;
      // 官方规则：公共日志只暴露个人线索品级，不暴露类型与正文
      g = pushLog(g, 'clue', `${me.name} 购入 1 条【${CLUE_GRADE_LABEL[offer.grade]}】线索（花费 ${moneyText(offer.price)}，内容仅本人可见）`);
      next.game = g;
      // 官方规则：买线索与点「继续」是两步——买下后留在本阶段展示正文，由玩家自点继续或倒计时结束推进
      refillOnlinePersonalOffers(next);
      return { ok: true, doc: next };
    }
    case 'skipPersonal': {
      if (next.phase !== 'CLUE_PERSONAL' || !g) return fail('当前不是个人线索选购阶段');
      if (!next.phaseReady.includes(playerId)) {
        next.phaseReady.push(playerId);
        g = pushLog(g, 'system', `${seat.nickname} 本轮个人线索选购已就绪`);
        next.game = g;
      }
      tryAdvancePersonal(next, now, false);
      return { ok: true, doc: next };
    }
    case 'earlyBid': {
      if (next.phase !== 'CLUE_SHARED' || !g) return fail('当前不是共享线索公示阶段');
      if (g.earlyBid.used) return fail('本局提前竞拍已被发起');
      if (g.round < 2) return fail('第 1 回合尚不能发起提前竞拍');
      const fee = VENUES[g.venue].earlyBidFees[g.round];
      const startPrice = computeStartPrice(g.box.refRange);
      const me = g.players.find((p) => p.id === playerId)!;
      if (fee === undefined || me.coins < fee + startPrice) return fail(`余额不足：至少需 ${moneyText((fee ?? 0) + startPrice)}（费用 + 起拍价）`);
      doEarlyBid(next, playerId, now);
      return { ok: true, doc: next };
    }
    case 'continueShared': {
      if (next.phase !== 'CLUE_SHARED') return fail('当前不是共享公示阶段');
      if (!next.phaseReady.includes(playerId)) next.phaseReady.push(playerId);
      if (humansAllReady(next)) advanceSharedPhase(next, now);
      return { ok: true, doc: next };
    }
    case 'ackEarly': {
      if (next.phase !== 'EARLY_BID') return fail('当前不在提前竞拍锁定阶段');
      if (!next.phaseReady.includes(playerId)) next.phaseReady.push(playerId);
      if (humansAllReady(next)) enterFinalAuction(next, true, now);
      return { ok: true, doc: next };
    }
    case 'clueBid': {
      if (next.phase !== 'CLUE_AUCTION' || !g || !g.clueAuction) return fail('当前不在珍贵线索拍卖阶段');
      const lotId = String(payload.lotId ?? '');
      const lot = g.clueAuction.lots.find((l) => l.id === lotId);
      if (!lot) return fail('拍品不存在');
      const me = g.players.find((p) => p.id === playerId)!;
      const amount = lotMinBid(g.venue, lot);
      const chk = validateClueBid(g.clueAuction, g.venue, playerId, lotId, amount, me.coins);
      if (!chk.ok) return fail(chk.reason);
      const prevLeader = lot.leaderId;
      const auction: ClueAuctionState = { ...applyClueBid(g.clueAuction, g.venue, playerId, lotId, amount), quietRounds: 0 };
      g = { ...g, clueAuction: auction, stepCount: g.stepCount + 1 };
      g = pushLog(g, 'clue', `${me.name} 出价 ${moneyText(amount)} 竞拍${offerLogLine(lot)}线索`);
      if (prevLeader && prevLeader !== playerId) {
        g = withPlayers(g, (ps) => ps.map((x) => (x.id === prevLeader && !x.isHuman ? { ...x, hostility: clamp01(x.hostility + 0.12) } : x)));
      }
      next.game = g;
      next.clueLastBidAt = now;
      // 官方规则：出价不延长阶段总倒计时；若此价后所有标的全部锁定且无人可再出价则立即结算
      if (!canAnyoneBidOnClues(g.clueAuction!, g.venue, g.players)) {
        finishClueAuction(next, now);
      }
      return { ok: true, doc: next };
    }
    case 'finalBid': {
      if (next.phase !== 'FINAL_AUCTION' || !g || !g.finalAuction) return fail('当前不在最终拍卖阶段');
      const fa = g.finalAuction;
      if (fa.finished) return fail('拍卖已结束');
      const amount = Math.round(Number(payload.amount));
      const me = g.players.find((p) => p.id === playerId)!;
      if (!Number.isFinite(amount)) return fail('金额格式不正确');
      const check = validateFinalBid(fa, playerId, amount, me.coins);
      if (!check.ok) return fail(check.reason);
      const prevLeader = fa.highBidderId;
      g = { ...g, finalAuction: applyFinalBid(fa, playerId, amount, coinsMapOf(g)), stepCount: g.stepCount + 1 };
      g = pushLog(g, 'human', `${me.name} 出价 ${moneyText(amount)}`);
      g = withPlayers(g, (ps) =>
        ps.map((x) => {
          if (x.isHuman) return x;
          if (x.id === prevLeader) return { ...x, hostility: clamp01(x.hostility + 0.15) };
          return { ...x, hostility: clamp01(x.hostility + 0.03) };
        }),
      );
      next.game = g;
      afterFinalTurn(next, now);
      return { ok: true, doc: next };
    }
    case 'finalPass': {
      if (next.phase !== 'FINAL_AUCTION' || !g || !g.finalAuction) return fail('当前不在最终拍卖阶段');
      if (g.finalAuction.finished || hasPassedOut(g.finalAuction, playerId) || g.finalAuction.highBidderId === playerId) {
        return fail('当前状态无需跳过（领先时请等待倒计时结束落槌）');
      }
      g = { ...g, finalAuction: applyFinalPass(g.finalAuction, playerId, coinsMapOf(g)), stepCount: g.stepCount + 1 };
      g = pushLog(g, 'pass', `${seat.nickname} 暂不跟价`);
      next.game = g;
      afterFinalTurn(next, now);
      return { ok: true, doc: next };
    }
    case 'finalExit': {
      if (next.phase !== 'FINAL_AUCTION' || !g || !g.finalAuction) return fail('当前不在最终拍卖阶段');
      const fa = g.finalAuction;
      if (fa.finished || hasPassedOut(fa, playerId) || fa.highBidderId === playerId) return fail('当前状态不能退出（领先者请保持领先等待落槌）');
      g = { ...g, finalAuction: applyFinalPass(fa, playerId, coinsMapOf(g), true), stepCount: g.stepCount + 1 };
      g = pushLog(g, 'pass', `${seat.nickname} 退出本场最终竞价（仍可参与超出身价分红）`);
      next.game = g;
      afterFinalTurn(next, now);
      return { ok: true, doc: next };
    }
    case 'revealReady': {
      if (next.phase !== 'REVEAL') return fail('当前不在揭晓阶段');
      if (!next.phaseReady.includes(playerId)) next.phaseReady.push(playerId);
      if (humansAllReady(next)) settleOnline(next, now);
      return { ok: true, doc: next };
    }
    default:
      return fail('未知操作');
  }
}

/* ------------------------------ 服务端时钟推进（幂等、无变化不改状态） ------------------------------ */

export function tickRoom(doc: MpDoc, now: number): { doc: MpDoc; changed: boolean } {
  // 先只读判断是否需要推进，避免无变化 tick 产生深拷贝
  const need = shouldTickMutate(doc, now);
  if (!need) return { doc, changed: false };
  const next = clone(doc);
  next.updatedAt = now;

  switch (next.phase) {
    case 'MATCH':
      if (next.phaseDeadline !== null && now >= next.phaseDeadline && next.game) {
        startPersonalPhase(next, 1, now);
      }
      break;
    case 'CLUE_PERSONAL':
      tryAdvancePersonal(next, now, false);
      break;
    case 'CLUE_SHARED':
      if (next.phaseDeadline !== null && now >= next.phaseDeadline) advanceSharedPhase(next, now);
      break;
    case 'EARLY_BID':
      if (next.phaseDeadline !== null && now >= next.phaseDeadline) enterFinalAuction(next, true, now);
      break;
    case 'CLUE_AUCTION': {
      const hardDone = next.phaseDeadline !== null && now >= next.phaseDeadline;
      if (hardDone || (next.game && !canAnyoneBidOnClues(next.game.clueAuction!, next.game.venue, next.game.players))) {
        finishClueAuction(next, now);
        break;
      }
      if (next.nextActAt !== null && now >= next.nextActAt) {
        stepClueMarketAiOnce(next, now);
        if (next.phase === 'CLUE_AUCTION' && next.game?.clueAuction && !canAnyoneBidOnClues(next.game.clueAuction, next.game.venue, next.game.players)) {
          finishClueAuction(next, now);
        }
      }
      break;
    }
    case 'FINAL_AUCTION': {
      const fa = next.game?.finalAuction;
      if (fa && !fa.finished) {
        if (next.game!.turnDeadline !== null && now >= next.game!.turnDeadline) {
          next.game = { ...next.game!, finalAuction: forceFinish(fa), stepCount: next.game!.stepCount + 1 };
          next.game = pushLog(next.game, 'system', '⏰ 最终拍卖倒计时结束，全场最高报价成交');
          afterFinalTurn(next, now);
        } else if (next.nextActAt !== null && now >= next.nextActAt) {
          stepFinalAiOnce(next, now);
        }
      }
      break;
    }
    case 'REVEAL':
      if (next.phaseDeadline !== null && now >= next.phaseDeadline) settleOnline(next, now);
      break;
    default:
      break;
  }
  return { doc: next, changed: true };
}

function shouldTickMutate(doc: MpDoc, now: number): boolean {
  switch (doc.phase) {
    case 'MATCH':
    case 'CLUE_PERSONAL':
    case 'CLUE_SHARED':
    case 'EARLY_BID':
    case 'REVEAL':
      return doc.phaseDeadline !== null && now >= doc.phaseDeadline;
    case 'CLUE_AUCTION': {
      const hardDone = doc.phaseDeadline !== null && now >= doc.phaseDeadline;
      const aiDue = doc.nextActAt !== null && now >= doc.nextActAt;
      const locked = Boolean(doc.game?.clueAuction && !canAnyoneBidOnClues(doc.game.clueAuction!, doc.game.venue, doc.game.players));
      return hardDone || aiDue || locked;
    }
    case 'FINAL_AUCTION': {
      const fa = doc.game?.finalAuction;
      if (!fa || fa.finished) return false;
      const timeUp = doc.game?.turnDeadline !== null && doc.game?.turnDeadline !== undefined && now >= doc.game.turnDeadline;
      const aiDue = doc.nextActAt !== null && now >= doc.nextActAt;
      return timeUp || aiDue;
    }
    default:
      return false;
  }
}

function stepClueMarketAiOnce(doc: MpDoc, now: number): void {
  let g = doc.game!;
  const auction = g.clueAuction;
  if (!auction || auction.finished) return;
  let step = g.stepCount;
  const bidsBefore = auction.events;
  const aiIds = doc.seats.filter((s) => !s.isHuman).map((s) => s.playerId);
  const aiOrder = deriveRng(g.seed, 'mp-clue-order', g.round, auction.ticks ?? 0).shuffle(aiIds);
  let cur: ClueAuctionState = auction;

  for (const aiId of aiOrder) {
    const p = g.players.find((x) => x.id === aiId);
    if (!p) continue;
    step += 1;
    const obs = aiObs(g, aiId, { clueAuction: cur });
    if (!obs.clueMarket || obs.clueMarket.myLeadingLotId !== null) continue;
    const act = decideClueMarketAction(obs, deriveRng(g.seed, 'mp-clue-react', g.round, step, aiId));
    if (!act) continue;
    const chk = validateClueBid(cur, g.venue, aiId, act.lotId, act.amount, p.coins);
    if (!chk.ok) continue;
    const target = cur.lots.find((l) => l.id === act.lotId)!;
    cur = applyClueBid(cur, g.venue, aiId, act.lotId, act.amount);
    g = { ...g, clueAuction: cur };
    g = pushLog(g, 'clue', `${labelOf(g, aiId)} 出价 ${moneyText(act.amount)} 竞拍${offerLogLine(target)}线索`);
  }

  const changed = cur.events !== bidsBefore;
  const ticks = (cur.ticks ?? 0) + 1;
  cur = { ...cur, ticks, quietRounds: changed ? 0 : (cur.quietRounds ?? 0) + 1 };
  doc.game = { ...g, clueAuction: cur, stepCount: Math.max(g.stepCount + 1, step) };
  if (changed) doc.clueLastBidAt = now;
  doc.nextActAt = now + CLUE_TICK_MS;
}
