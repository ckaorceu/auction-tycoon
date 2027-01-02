import { create } from 'zustand';
import {
  evaluateGameAchievements,
  evaluateSeasonAchievements,
  mergeAchievements,
} from '../engine/achievements';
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
  BID_CHANCES,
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
import { performCheckin } from '../engine/checkin';
import { AGENTS, normalizeAgentSkill, personalClueLimit, skillForMode, type AgentSkillId } from '../engine/agents';
import { applyAgentRoundStart, applySeverianReveal, learnAttrs, type AgentNote } from '../engine/agentSkills';
import { dexCount, normalizeDex, recordDex, type DexState } from '../engine/dex';
import {
  applyGameToTasks,
  claimTaskReward,
  claimableCount,
  normalizeTaskState,
  rollTasks,
  type TaskId,
  type TaskState,
} from '../engine/tasks';
import type { CheckinState } from '../engine/checkin';
import { dailySeed, dateKey, deriveRng, deriveSeed } from '../engine/rng';
import {
  ALL_SEASON_IDS,
  applySettlementToSeason,
  buildGamePlayers,
  createHonors,
  createSeasonForTime,
  createSeasonPlayers,
  isSeasonExpired,
  pickAiLineup,
  rankOf,
  recordCareerSeason,
  recordSeasonHonor,
  seasonAiLineup,
  venueUnlockStatus,
} from '../engine/season';
import { computeSettlement } from '../engine/settlement';
import { estimateRange } from '../engine/valuation';
import type {
  BlindBox,
  BoxKnowledge,
  CategoryId,
  QualityId,
  ClueAuctionLot,
  ClueAuctionState,
  ClueFact,
  ClueOffer,
  EarlyBidState,
  FinalAuctionState,
  GameMode,
  GamePlayer,
  Knowledge,
  LogEntry,
  LogKind,
  Money,
  PersonaId,
  Phase,
  PlayerId,
  SeasonPlayer,
  SeasonState,
  SettlementResult,
  StandingBid,
  VenueId, OwnedClueSource, OwnedClueEntry, ClueKind } from '../engine/types';
import { playSound, setSoundMuted } from '../audio/sound';
import { fmtMoney, fmtSeed } from '../utils/format';
import { catalogById } from '../data/catalogItems';
import { footprintRangeLabel } from '../engine/clues';
import { CATEGORY_NAME, QUALITY_NAME } from '../engine/constants';
import { buildAiObservation } from './observation';
import {
  SAVE_VERSION,
  clearSave,
  createDefaultSave,
  getBrowserStorage,
  loadSave,
  writeSave,
  type LoadStatus,
  type StorageLike,
} from './storage';
import {
  exportFileName,
  isManualSlot,
  parseImportedSave,
  readSlotSave,
  removeSlotSave,
  serializeSaveJson,
  writeSlotSave,
  type ManualSlot,
} from './saveSlots';
import type { ModalKind, PersistedGame, SaveData, Toast, ToastTone } from './types';
import type { MpOnlineMeta } from '../online/mpTypes';

/** 联机桥接：当 onlineActive=true 时，对局操作全部转发到联机传输层，本地不跑规则也不落盘 */
export interface OnlineGameBridge {
  dispatch(action: string, payload?: Record<string, unknown>): void;
  leaveRoom(): void;
  requestRematch(): void;
}

export interface ChallengeResultInfo {
  status: 'submitting' | 'ok' | 'error';
  net?: number;
  bestNet?: number;
  isNewBest?: boolean;
  rank?: number;
  error?: string;
  code?: string;
}

let onlineBridge: OnlineGameBridge | null = null;
export function setOnlineBridge(b: OnlineGameBridge | null): void {
  onlineBridge = b;
}

export { exportFileName };

/* ============================================================
 *  状态与接口
 * ============================================================ */

/** 对局内快捷表情气泡（仅本地 UI 展示，不写入存档、不联机广播） */
export interface ActiveEmote {
  seq: number;
  playerId: PlayerId;
  name: string;
  text: string;
  isHuman: boolean;
}

export interface GameStoreState {
  hydrated: boolean;
  phase: Phase;
  season: SeasonState;
  game: PersistedGame | null;
  daily: SaveData['daily'];
  achievements: Record<string, number>;
  best: SaveData['best'];
  settings: SaveData['settings'];
  /** 每日签到状态 */
  checkin: CheckinState;
  /** 手动槽位外部存储修订号：用于通知存档弹窗重新读取槽位摘要 */
  slotRevision: number;
  /** 藏品图鉴收录（跨赛季保留） */
  dex: DexState;
  /** 每日拍卖任务进度与领取状态 */
  tasks: TaskState;
  /** 常驻代理人授权（仅下局单机赛季生效） */
  agentSkill: AgentSkillId;
  /** 跨赛季荣誉（开新赛季保留） */
  honors: SaveData['honors'];
  /** 跨赛季硬币累积总榜（每季结算累加，开新赛季保留） */
  career: SaveData['career'];
  /** 最近一条对局表情气泡（本地展示） */
  emote: ActiveEmote | null;
  emoteSeq: number;
  /** 最近结算 / 赛季结算新解锁、尚未展示给玩家的成就 */
  pendingUnlocks: string[];
  modal: ModalKind;
  /** 单机线索阶段倒计时在弹窗暂停时保存的剩余毫秒数 */
  clueTimerPausedLeft: number | null;
  /** 单机最终拍卖倒计时在弹窗暂停时保存的剩余毫秒数 */
  turnTimerPausedLeft: number | null;
  onlineActive: boolean;
  onlineMeta: MpOnlineMeta | null;
  onlineClockOffset: number;
  challengeActive: boolean;
  challengeResult: ChallengeResultInfo | null;
  toasts: Toast[];
  toastSeq: number;
  lastLoadStatus: LoadStatus;
  /** 当天日期键（每日挑战） */
  today: string;
}

export interface GameStoreActions {
  bootstrap(): void;
  bootstrapFromSave(save: SaveData | null): void;
  openModal(kind: Exclude<ModalKind, null>): void;
  closeModal(): void;
  applyOnlineSnapshot(input: { game: PersistedGame | null; phase: Phase; meta: MpOnlineMeta }): void;
  toast(text: string, tone?: ToastTone): void;
  dismissToast(id: number): void;
  setMuted(muted: boolean): void;
  setReduceMotion(reduce: boolean): void;
  setGodMode(enabled: boolean): void;
  resetSave(): void;
  startDaily(): void;
  selectVenue(venue: VenueId): void;
  startCluesFromMatch(): void;
  buyPersonalClue(offerId: string): void;
  skipPersonalClue(): void;
  tryEarlyBidHuman(): void;
  skipShared(): void;
  ackEarlyBid(): void;
  humanClueBid(lotId: string): void;
  endClueAuction(): void;
  humanFinalBid(amount: number): void;
  humanFinalPass(): void;
  /** 退出本场最终竞价（不再参与本件盲盒出价，分红规则不受影响） */
  humanExitAuction(): void;
  /** 推进一轮珍贵线索自动竞价（AI 按节拍出价；仅在倒计时结束或全场锁定无法再出价时收尾） */
  stepClueAuctionMarket(): void;
  /** 单机线索三阶段倒计时到点检查 */
  tickCluePhase(now: number): void;
  ensureHumanTimer(now: number): void;
  clearHumanTimer(): void;
  tickTimer(now: number): void;
  stepFinalAuction(): void;
  goSettlement(): void;
  proceedFromSettlement(): void;
  startNewSeason(): void;
  /**
   * 时间制赛季到点检查：仅在 MENU 阶段调用（对局与结算中不打断）。
   * 已过期且有进度 → 结算并进入 SEASON_END；空赛季 → 直接进入当前时间对应的新赛季。
   */
  checkSeasonRollover(now?: number): void;
  backToMenu(): void;
  /** 每日签到：仅在 MENU 阶段发放奖励到赛季累计，todayStr 可注入用于测试 */
  checkInNow(todayStr?: string): boolean;
  /** 领取已完成每日任务奖励（计入赛季累计硬币） */
  claimTask(id: TaskId): boolean;
  /** 切换常驻代理人授权（仅下局单机赛季生效） */
  setAgentSkill(id: AgentSkillId): void;
  /** 发送对局快捷表情气泡（本地展示） */
  sendEmote(text: string): void;
  /** 把当前进度写入指定手动存档位 */
  saveToSlot(slot: ManualSlot, storage?: StorageLike | null): boolean;
  /** 读取指定手动存档位并完整恢复（关闭弹窗并立即写入自动存档） */
  loadFromSlot(slot: ManualSlot, storage?: StorageLike | null): boolean;
  deleteSaveSlot(slot: ManualSlot, storage?: StorageLike | null): boolean;
  exportSaveJsonString(now?: number): string;
  importSaveFromText(text: string): { ok: boolean; message: string };
}

export type GameStore = GameStoreState & GameStoreActions;

/* ============================================================
 *  纯工具（仅在本模块内部使用）
 * ============================================================ */

function orderOf(game: PersistedGame): PlayerId[] {
  return game.players.map((p) => p.id);
}

function coinsMapOf(game: PersistedGame): Record<PlayerId, Money> {
  const map: Record<PlayerId, Money> = {};
  for (const p of game.players) map[p.id] = p.coins;
  return map;
}

function findPlayer(game: PersistedGame, id: PlayerId): GamePlayer | undefined {
  return game.players.find((p) => p.id === id);
}

function withPlayers(game: PersistedGame, fn: (players: GamePlayer[]) => GamePlayer[]): PersistedGame {
  return { ...game, players: fn(game.players) };
}

/** 把事实写入某玩家的单品+盒级知识并从线索池移除，同时刷新展示者的单调估值区间 */
function applyLearning(g: PersistedGame, playerId: PlayerId, factId: string, source: OwnedClueSource = 'personal'): PersistedGame {
  const applied = applyFactForPlayer(g.box, g.knowledge[playerId] ?? {}, g.boxKnowledge?.[playerId], factId);
  const knowledge = { ...g.knowledge, [playerId]: applied.knowledge };
  const boxKnowledge = { ...(g.boxKnowledge ?? {}), [playerId]: applied.boxKnowledge };
  const next: PersistedGame = {
    ...g,
    knowledge,
    boxKnowledge,
    clueJournal: appendClueJournal(g.clueJournal, playerId, g.box, factId, source, g.round),
    pool: removeFactsFromPool(g.pool, [factId]),
  };
  return next;
}

/** 追加一条代理人技能产生的原文记录（合成 factId，不写入线索池） */
function appendAgentNote(g: PersistedGame, playerId: PlayerId, note: AgentNote): PersistedGame {
  const prev = g.clueJournal ?? {};
  const list = prev[playerId] ?? [];
  if (list.some((e) => e.factId === note.id)) return g;
  const entry: OwnedClueEntry = {
    factId: note.id,
    kind: note.kind,
    title: note.title,
    text: note.text,
    source: 'agent',
    round: note.round,
  };
  return { ...g, clueJournal: { ...prev, [playerId]: [...list, entry].slice(-80) } };
}

/** 当前回合玩家已购买的个人线索 ID 列表（兼容旧存档仅存 boughtOfferId） */
function boughtOfferIdsOf(personal: PersistedGame['personal']): string[] {
  if (personal.boughtOfferIds && personal.boughtOfferIds.length > 0) return personal.boughtOfferIds;
  return personal.boughtOfferId ? [personal.boughtOfferId] : [];
}

/**
 * 薇薇安 · 线索窃取：第 2、3 回合个人选购结束后，随机获得一位其他玩家的一条线索结果
 * （排除公共线索；只从对手私人获得/竞得/抢拍附赠的线索中抽取，且不重复本人已完全掌握的信息）。
 */
function applyVivianSteal(input: PersistedGame): PersistedGame {
  let g = input;
  const human = g.players.find((p) => p.isHuman);
  if (!human) return g;
  const rng = deriveRng(g.seed, 'agent-vivian', g.round);
  const humanK = g.knowledge[human.id] ?? {};
  const humanBK = g.boxKnowledge?.[human.id];
  const pools = g.players
    .filter((p) => !p.isHuman)
    .map((p) => {
      const entries = g.clueJournal?.[p.id] ?? [];
      const seen = new Set<string>();
      const facts: ClueFact[] = [];
      for (const e of entries) {
        if (e.source === 'shared' || e.source === 'steal' || e.source === 'agent') continue;
        if (seen.has(e.factId)) continue;
        const f = findFact(g, e.factId);
        if (!f) continue;
        if (knowsFact(humanK, f, humanBK)) continue;
        seen.add(e.factId);
        facts.push(f);
      }
      return { player: p, facts };
    })
    .filter((x) => x.facts.length > 0);
  if (pools.length === 0) {
    return pushLog(g, 'system', '【薇薇安 · 线索窃取】其他玩家暂无可窃取的新线索，本次未获得线索');
  }
  const target = rng.pick(pools);
  const fact = rng.pick(target.facts);
  g = applyLearning(g, human.id, fact.id, 'steal');
  g = pushLog(
    g,
    'clue',
    `【薇薇安 · 线索窃取】从${personaLabel(target.player)}处随机取得 1 条线索：${clueTextForFact(g.box, fact)}`,
  );
  return g;
}

/** 对比前后两份私有知识，生成新增线索的简短可读摘要（联机竞得珍贵线索后立即告知玩家结果） */
function summarizeKnowledgeGain(
  prevK: Knowledge,
  prevBK: BoxKnowledge,
  nextK: Knowledge,
  nextBK: BoxKnowledge,
): string[] {
  const parts: string[] = [];
  if (prevBK.totalCells === undefined && nextBK.totalCells !== undefined) parts.push(`全盒总占格 ${nextBK.totalCells} 格`);
  if (prevBK.avgCellPrice === undefined && nextBK.avgCellPrice !== undefined) {
    parts.push(`单格均价 ¥${nextBK.avgCellPrice.toLocaleString('zh-CN')}`);
  }
  if (prevBK.avgItemPrice === undefined && nextBK.avgItemPrice !== undefined) {
    parts.push(`全仓平均单价 ¥${nextBK.avgItemPrice.toLocaleString('zh-CN')}`);
  }
  if (prevBK.maxQuality === undefined && nextBK.maxQuality !== undefined) parts.push(`最高品质 ${nextBK.maxQuality} 级`);
  if (nextBK.qualityStats) {
    for (const [rawQ, st] of Object.entries(nextBK.qualityStats)) {
      const q = rawQ as QualityId;
      const ps = prevBK.qualityStats?.[q];
      const newly: string[] = [];
      if (ps?.count === undefined && st?.count !== undefined) newly.push(`${st.count}件`);
      if (ps?.totalCells === undefined && st?.totalCells !== undefined) newly.push(`${st.totalCells}格`);
      if (ps?.totalValue === undefined && st?.totalValue !== undefined) newly.push(`总账¥${st.totalValue.toLocaleString('zh-CN')}`);
      if (ps?.avgPrice === undefined && st?.avgPrice !== undefined) newly.push(`均价¥${st.avgPrice.toLocaleString('zh-CN')}`);
      if (newly.length > 0) parts.push(`${q}级${newly.join('/')}`);
    }
  }
  if (nextBK.categoryStats) {
    for (const [rawCat, st] of Object.entries(nextBK.categoryStats)) {
      const cat = rawCat as CategoryId;
      const ps = prevBK.categoryStats?.[cat];
      const newly: string[] = [];
      if (ps?.count === undefined && st?.count !== undefined) newly.push(`${st.count}件`);
      if (ps?.totalValue === undefined && st?.totalValue !== undefined) newly.push(`总账¥${st.totalValue.toLocaleString('zh-CN')}`);
      if (ps?.avgPrice === undefined && st?.avgPrice !== undefined) newly.push(`均价¥${st.avgPrice.toLocaleString('zh-CN')}`);
      if (newly.length > 0) {
        const name = CATEGORY_NAME[cat as keyof typeof CATEGORY_NAME] ?? cat;
        parts.push(`${name}${newly.join('/')}`);
      }
    }
  }
  if (nextBK.sizeAvgPrice) {
    for (const [sz, price] of Object.entries(nextBK.sizeAvgPrice)) {
      if (prevBK.sizeAvgPrice?.[Number(sz)] === undefined && price !== undefined) parts.push(`${sz}格均价¥${price.toLocaleString('zh-CN')}`);
    }
  }
  for (const [rawId, nk] of Object.entries(nextK)) {
    const id = Number(rawId);
    const pk = prevK[id] ?? {};
    const diff: string[] = [];
    const identityNew = pk.catalogId === undefined && nk.catalogId !== undefined;
    if (identityNew) {
      const cat = catalogById(nk.catalogId!);
      diff.push(`是「${cat?.name ?? '已识别物资'}」`);
    }
    if (!identityNew && pk.quality === undefined && nk.quality !== undefined) diff.push(`品质 ${QUALITY_NAME[nk.quality]}`);
    if (!identityNew && pk.category === undefined && nk.category !== undefined) diff.push(`品类「${CATEGORY_NAME[nk.category]}」`);
    if (!pk.cells && nk.cells && nk.cells.length > 0) diff.push(`位于${footprintRangeLabel(nk.cells)}`);
    else if (pk.size === undefined && nk.size !== undefined) diff.push(`占格${nk.size}格`);
    if (pk.exactPrice === undefined && nk.exactPrice !== undefined) diff.push(`价值 ¥${nk.exactPrice.toLocaleString('zh-CN')}`);
    if (diff.length > 0) parts.push(`${id}号${diff.join('·')}`);
  }
  return parts;
}

/** 刷新指定观看者的估值区间（沿用上一次的区间做只缩不扩包络） */
function refreshEstRange(g: PersistedGame, viewerId: PlayerId, resetEnvelope = false): PersistedGame {
  if (g.godMode) {
    // 上帝模式：全知盒内全部藏品，参考估值直接锁定为真实总价值
    return { ...g, estRange: { lo: g.box.totalValue, hi: g.box.totalValue } };
  }
  const myK = g.knowledge[viewerId] ?? {};
  const myBK = g.boxKnowledge?.[viewerId];
  const estRange = estimateRange(g.venue, g.box.items.length, myK, myBK, resetEnvelope ? undefined : g.estRange);
  return { ...g, estRange };
}

/** 上帝模式：单机对局中给真人玩家全知盲盒 + 充足硬币（联机与轻联机挑战不适用） */
export const GOD_COINS = 100_000_000;

function applyGodMode(g: PersistedGame): PersistedGame {
  if (g.mode !== 'season' && g.mode !== 'daily') return g;
  const human = g.players.find((p) => p.isHuman);
  if (!human) return g;
  let k = g.knowledge[human.id] ?? {};
  let changed = false;
  for (const it of g.box.items) {
    const known = k[it.id];
    if (known?.catalogId === it.catalogId && known?.exactPrice === it.value) continue;
    k = learnAttrs(k, it, ['identity']);
    changed = true;
  }
  const needCoins = human.coins < GOD_COINS;
  if (!changed && !needCoins) return refreshEstRange(g, human.id);
  const players = needCoins ? g.players.map((p) => (p.id === human.id ? { ...p, coins: GOD_COINS } : p)) : g.players;
  return refreshEstRange(
    { ...g, godMode: true, players, knowledge: { ...g.knowledge, [human.id]: k } },
    human.id,
  );
}

function pushLog(game: PersistedGame, kind: LogKind, text: string, round?: number): PersistedGame {
  const id = game.logSeq + 1;
  const entry: LogEntry = { id, kind, text, round: round ?? (game.round > 0 ? game.round : undefined) };
  return { ...game, log: [...game.log, entry], logSeq: id };
}

function personaLabel(p: GamePlayer): string {
  if (p.isHuman) return '你';
  return `【${PERSONAS[p.persona as PersonaId].typeLabel}】${p.name}`;
}

function findFact(game: PersistedGame, factId: string): ClueFact | undefined {
  return game.box.facts.find((f) => f.id === factId);
}

function logClueOfferLine(offer: Pick<ClueOffer, 'grade' | 'kind'>): string {
  // 只输出「品级·类型」（不含「线索」二字），由调用方拼接成「【珍稀·品质】线索」等完整表述
  return `【${CLUE_GRADE_LABEL[offer.grade]}·${CLUE_KIND_LABEL[offer.kind].replace('线索', '')}】`;
}

/* ============================================================
 *  对局构建 / 阶段推进（纯函数式的内部步骤，返回新的 game 与 phase）
 * ============================================================ */

interface BuiltGame {
  game: PersistedGame;
  phase: Phase;
}

function cluePhaseDurationMs(phase: Phase): number | null {
  if (phase === 'CLUE_PERSONAL') return PERSONAL_CLUE_DURATION_MS;
  if (phase === 'CLUE_SHARED') return SHARED_CLUE_DURATION_MS;
  if (phase === 'CLUE_AUCTION') return CLUE_AUCTION_DURATION_MS;
  return null;
}

/** 阶段切换后统一写入对应线索阶段截止时间（非线索阶段清空） */
function builtPhaseState(res: BuiltGame): { game: PersistedGame; phase: Phase; clueTimerPausedLeft: null } {
  const ms = cluePhaseDurationMs(res.phase);
  return {
    game: { ...res.game, phaseDeadline: ms !== null ? Date.now() + ms : null },
    phase: res.phase,
    clueTimerPausedLeft: null,
  };
}

function createGameState(params: {
  mode: GameMode;
  venue: VenueId;
  seed: number;
  gameNumber: number;
  totalGames: number;
  seasonPlayers: Record<PlayerId, SeasonPlayer>;
  agentSkill?: AgentSkillId;
  /** 赛季均衡轮换阵容；不传则按单局种子抽签（每日挑战 / 联机） */
  lineup?: PersonaId[];
}): BuiltGame {
  const { mode, venue, seed, gameNumber, totalGames, seasonPlayers } = params;
  const resolvedSkill = skillForMode(mode, params.agentSkill ?? 'none');
  const venueDef = VENUES[venue];
  const box: BlindBox = generateBlindBox(venue, seed);
  const lineup: PersonaId[] = params.lineup ?? pickAiLineup(seed);
  const players = buildGamePlayers(seasonPlayers, lineup, seed, venue);
  // 入场费实时从钱包扣除；所有费用记入 spend 供结算公式核算，结算时入账藏品差价或分红
  for (const p of players) {
    p.spend = { ...p.spend, entry: venueDef.entryFee };
    p.coins = Math.max(0, p.coins - venueDef.entryFee);
    if (p.isHuman && resolvedSkill === 'pelois') p.freeClueCredits = 3;
  }
  const knowledge: Record<PlayerId, Knowledge> = {};
  const boxKnowledge: Record<PlayerId, BoxKnowledge> = {};
  for (const p of players) {
    knowledge[p.id] = {};
    boxKnowledge[p.id] = {};
  }
  let kafkaZCount: number | null = null;
  if (resolvedSkill === 'kafka') {
    kafkaZCount = box.items.filter((it) => it.quality === 'Z').length;
    const me = players.find((p) => p.isHuman);
    if (me) boxKnowledge[me.id] = { qualityStats: { Z: { count: kafkaZCount } } };
  }

  let game: PersistedGame = {
    mode,
    venue,
    seed,
    gameNumber,
    totalGames,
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
    startedAt: Date.now(),
    recorded: false,
    agentSkill: resolvedSkill,
  };

  const title = mode === 'daily' ? '每日挑战' : totalGames > 0 ? `第 ${gameNumber}/${totalGames} 局` : `第 ${gameNumber} 局`;
  game = pushLog(
    game,
    'system',
    `【入场】${venueDef.name} · ${title} · ${venueDef.entryFee === 0 ? '免费入场' : `入场费 ${fmtMoney(venueDef.entryFee)}（四位玩家已缴）`}`,
  );
  game = pushLog(
    game,
    'system',
    `盲盒参考估值区间 ${fmtMoney(box.refRange.lo)} – ${fmtMoney(box.refRange.hi)}，起拍价 ${fmtMoney(computeStartPrice(box.refRange))}；盒内共 ${box.items.length} 件藏品`,
  );
  game = pushLog(
    game,
    'system',
    `本局对手：${lineup.map((id) => `${PERSONAS[id].typeLabel}·${PERSONAS[id].name}`).join('、')}；对局种子 #${fmtSeed(seed)}`,
  );
  if (resolvedSkill === 'wanzhou') {
    game = pushLog(game, 'system', '【挽昼 · 高阶线索】个人线索选购只会刷新 4★ 及以上线索');
  } else if (resolvedSkill === 'kafka') {
    game = pushLog(game, 'system', `【卡芙卡 · Z级检测】本局 Z 级藏品共 ${kafkaZCount ?? 0} 件，已写入全仓账簿`);
  } else if (resolvedSkill === 'pelois') {
    game = pushLog(game, 'system', '【佩洛伊斯 · 免费线索】本局前 3 次个人线索购买不扣硬币');
  }
  return { game: refreshEstRange(game, players.find((p) => p.isHuman)?.id ?? HUMAN_ID, true), phase: 'MATCH' };
}

/** 进入某回合的「个人线索选购」：AI 先买，再为玩家抽取 3 条候选 */
function enterPersonalPhase(input: PersistedGame, round: number): BuiltGame {
  let g = input;

  // 0) 代理人回合开始免费揭示（仅单机赛季；雅 / 叶瞬光 / 蕾米埃尔 / 妮可 / 南宫羽 / 艾莲）
  if (g.agentSkill && g.agentSkill !== 'none') {
    const reveal = applyAgentRoundStart(
      g.agentSkill,
      round,
      g.box,
      g.knowledge[HUMAN_ID] ?? {},
      g.boxKnowledge?.[HUMAN_ID] ?? {},
      g.seed,
    );
    if (reveal.notes.length > 0) {
      g = {
        ...g,
        knowledge: { ...g.knowledge, [HUMAN_ID]: reveal.knowledge },
        boxKnowledge: { ...(g.boxKnowledge ?? {}), [HUMAN_ID]: reveal.boxKnowledge },
      };
      for (const note of reveal.notes) {
        g = appendAgentNote(g, HUMAN_ID, note);
        g = pushLog(g, 'clue', `【${note.title}】${note.text}`, round);
      }
    }
  }

  // 1) 三名 AI 依次决定是否购买个人线索
  for (const p of g.players) {
    if (p.isHuman) continue;
    const candidates = drawPersonalOffers(
      g.pool,
      g.knowledge[p.id] ?? {},
      g.venue,
      deriveRng(g.seed, 'ai-offers', round, p.id),
      3,
      { boxKnowledge: g.boxKnowledge?.[p.id] },
    );
    if (candidates.length === 0) continue;
    const obs = buildAiObservation({
      aiId: p.id,
      venue: g.venue,
      round,
      itemCount: g.box.items.length,
      players: g.players,
      ownKnowledge: g.knowledge[p.id] ?? {},
      ownBoxKnowledge: g.boxKnowledge?.[p.id],
      earlyBid: g.earlyBid,
      clueAuction: null,
      finalAuction: null,
      personalOffers: candidates,
    });
    const idx = decidePersonalClue(obs, deriveRng(g.seed, 'ai-personal', round, p.id));
    if (idx === null || idx < 0 || idx >= candidates.length) continue;
    const offer = candidates[idx]!;
    const fact = findFact(g, offer.factId);
    if (!fact || p.coins < offer.price) continue;

    g = withPlayers(g, (ps) =>
      ps.map((x) =>
        x.id === p.id
          ? {
              ...x,
              coins: Math.max(0, x.coins - offer.price),
              spend: { ...x.spend, personalClue: x.spend.personalClue + offer.price },
              cluesAcquired: x.cluesAcquired + 1,
            }
          : x,
      ),
    );
    g = applyLearning(g, p.id, fact.id);
    g = pushLog(
      g,
      'clue',
      `${personaLabel(p)} 购入 1 条【${CLUE_GRADE_LABEL[offer.grade]}】线索（花费 ${fmtMoney(offer.price)}，内容仅本人可见）`,
      round,
    );
  }

  // 2) 为玩家抽取个人线索候选
  const human = g.players.find((p) => p.isHuman);
  const offers: ClueOffer[] = human
    ? drawPersonalOffers(g.pool, g.knowledge[human.id] ?? {}, g.venue, deriveRng(g.seed, 'human-offers', round), 3, {
        boxKnowledge: g.boxKnowledge?.[human.id],
        minStars: g.agentSkill === 'wanzhou' ? 4 : 0,
      })
    : [];
  g = { ...g, round, personal: { offers, boughtOfferId: null, boughtOfferIds: [] }, shared: null, clueAuction: null };
  g = pushLog(g, 'system', `—— 第 ${round} 回合 · 个人线索选购（每人限购 1 条，内容仅购买者可见）——`, round);
  return { game: refreshEstRange(g, HUMAN_ID), phase: 'CLUE_PERSONAL' };
}

/** 进入「共享线索公示」：抽 1 条线索免费公示给全场 */
function enterSharedPhase(input: PersistedGame): BuiltGame {
  let g = input;
  // 薇薇安 · 线索窃取：第 2、3 回合个人选购结束后、公共线索公示前触发
  if (g.agentSkill === 'vivian' && (g.round === 2 || g.round === 3)) {
    g = applyVivianSteal(g);
  }
  const knowers = g.players.map((p) => g.knowledge[p.id] ?? {});
  const fact = drawSharedClue(g.pool, knowers, deriveRng(g.seed, 'shared', g.round), g.players.map((p) => g.boxKnowledge?.[p.id]));
  g = pushLog(g, 'system', `—— 第 ${g.round} 回合 · 共享线索公示（全场可见，免费）——`);
  if (fact) {
    const text = clueTextForFact(g.box, fact);
    for (const p of g.players) {
      g = applyLearning(g, p.id, fact.id, 'shared');
    }
    g = {
      ...g,
      shared: { factId: fact.id, kind: fact.kind, text, title: fact.title, preview: fact.preview, grade: fact.grade, stars: fact.stars },
    };
    g = pushLog(
      g,
      'clue',
      `共享线索${logClueOfferLine(fact)}：${text}（全场可见）`,
    );
  } else {
    g = { ...g, shared: null };
    g = pushLog(g, 'system', '线索池已空，本回合没有共享线索可公示');
  }
  return { game: refreshEstRange(g, HUMAN_ID), phase: 'CLUE_SHARED' };
}

/** 执行一次提前竞拍（发起者已通过校验）：扣费、锁定、发 1 条私人线索 */
function executeEarlyBid(input: PersistedGame, playerId: PlayerId): BuiltGame {
  let g = input;
  const fee = VENUES[g.venue].earlyBidFees[g.round] ?? 0;
  const actor = findPlayer(g, playerId);
  if (!actor) return { game: g, phase: 'CLUE_SHARED' };

  g = withPlayers(g, (ps) =>
    ps.map((x) =>
      x.id === playerId
        ? { ...x, coins: Math.max(0, x.coins - fee), spend: { ...x.spend, earlyBid: x.spend.earlyBid + fee } }
        : x,
    ),
  );

  // 附赠 1 条私人线索：优先给发起者尚未掌握的事实；
  // 菲欧妮 · 额外线索：成功发起提前竞拍时额外再获得 2 条随机线索（共 3 条）
  const fioneBonus = actor.isHuman && g.agentSkill === 'fione' && g.round >= 2 ? 2 : 0;
  const wantClues = 1 + fioneBonus;
  const pickedClues: { factId: string; kind: ClueKind; text: string }[] = [];
  for (let i = 0; i < wantClues; i++) {
    const known = g.knowledge[playerId] ?? {};
    const unknown = g.pool.filter((f) => !knowsFact(known, f, g.boxKnowledge?.[playerId]));
    const poolForPick = unknown.length > 0 ? unknown : g.pool;
    if (poolForPick.length === 0) break;
    const rng = i === 0
      ? deriveRng(g.seed, 'early-extra', g.round, playerId)
      : deriveRng(g.seed, 'agent-fione-extra', g.round, playerId, i);
    const fact = rng.pick(poolForPick);
    const text = clueTextForFact(g.box, fact);
    pickedClues.push({ factId: fact.id, kind: fact.kind, text });
    g = applyLearning(g, playerId, fact.id, 'early');
  }
  const extraClue: EarlyBidState['extraClue'] = pickedClues.length > 0
    ? {
        factId: pickedClues[0]!.factId,
        kind: pickedClues[0]!.kind,
        text: pickedClues.map((c) => c.text).join('；'),
      }
    : null;

  g = { ...g, earlyBid: { used: true, by: playerId, round: g.round, fee, extraClue } };
  const label = personaLabel(actor);
  const extraText = actor.isHuman
    ? pickedClues.length > 0
      ? `获得私人线索${fioneBonus > 0 ? ` ${pickedClues.length} 条（菲欧妮额外 +${fioneBonus}）` : ''}：${pickedClues.map((c) => c.text).join('；')}`
      : '获得私人线索：（线索池已空）'
    : '获得 1 条私人线索（内容保密）';
  g = pushLog(
    g,
    'early',
    `⚡ ${label} 发起提前竞拍！支付 ${fmtMoney(fee)}，${extraText}；本局提前竞拍已锁定，其他人无法再发起`,
  );
  g = pushLog(g, 'system', '提前竞拍生效：当前共享线索阶段收尾后，全场立即进入最终拍卖，不再进行后续线索回合与珍贵线索拍卖');
  return { game: refreshEstRange(g, HUMAN_ID), phase: 'EARLY_BID' };
}

/** 进入某回合的「珍贵线索拍卖」：抽 3 条线索，AI 依次开场出价，随后等待玩家操作 */
function enterClueAuctionPhase(input: PersistedGame): BuiltGame {
  let g = input;
  const knowers = g.players.map((p) => g.knowledge[p.id] ?? {});
  const offers = drawPreciousLots(g.pool, knowers, g.venue, deriveRng(g.seed, 'lots', g.round), 3, g.players.map((p) => g.boxKnowledge?.[p.id]));
  let auction: ClueAuctionState = {
    lots: offers.map((o) => ({ ...o, currentBid: 0, leaderId: null })),
    standing: Object.fromEntries(orderOf(g).map((id) => [id, null])) as Record<PlayerId, StandingBid | null>,
    events: 0,
    quietRounds: 0,
    ticks: 0,
    finished: false,
  };
  g = { ...g, clueAuction: auction, round: g.round };
  g = pushLog(
    g,
    'system',
    `—— 第 ${g.round} 回合 · 珍贵线索拍卖（${auction.lots.length} 条，所有人可见品级与类型，具体内容仅拍得者可见）——`,
  );
  if (auction.lots.length === 0) {
    g = pushLog(g, 'system', '线索池已见底，本回合没有珍贵线索可供竞拍');
    return advanceAfterClueAuction(g);
  }

  // AI 开场出价：按座位顺序，每人至多行动一次
  for (const p of g.players) {
    if (p.isHuman) continue;
    const obs = buildAiObservation({
      aiId: p.id,
      venue: g.venue,
      round: g.round,
      itemCount: g.box.items.length,
      players: g.players,
      ownKnowledge: g.knowledge[p.id] ?? {},
      ownBoxKnowledge: g.boxKnowledge?.[p.id],
      earlyBid: g.earlyBid,
      clueAuction: auction,
      finalAuction: null,
    });
    const act = decideClueMarketAction(obs, deriveRng(g.seed, 'ai-clue-open', g.round, p.id));
    if (!act) continue;
    const chk = validateClueBid(auction, g.venue, p.id, act.lotId, act.amount, p.coins);
    if (!chk.ok) continue;
    const lot = auction.lots.find((l) => l.id === act.lotId)!;
    auction = applyClueBid(auction, g.venue, p.id, act.lotId, act.amount);
    g = { ...g, clueAuction: auction };
    g = pushLog(
      g,
      'clue',
      `${personaLabel(p)} 出价 ${fmtMoney(act.amount)} 竞拍${logClueOfferLine(lot)}线索`,
    );
  }
  return { game: g, phase: 'CLUE_AUCTION' };
}

/** 线索拍卖收尾后：未到 4 回合则进入下一回合个人选购，否则进入最终拍卖 */
function advanceAfterClueAuction(input: PersistedGame): BuiltGame {
  const g: PersistedGame = refreshEstRange({ ...input, clueAuction: null }, HUMAN_ID);
  if (g.round < MAX_ROUNDS) return enterPersonalPhase(g, g.round + 1);
  return startFinalAuctionPhase(g, false);
}

/** 进入最终拍卖。withEarlyBidder=true 时，提前竞拍者自动以起拍价出价（消耗 1 次机会） */
function startFinalAuctionPhase(input: PersistedGame, withEarlyBidder: boolean): BuiltGame {
  let g = input;
  const startPrice = computeStartPrice(g.box.refRange);
  let fa: FinalAuctionState = createFinalAuction(orderOf(g), startPrice, BID_CHANCES);
  const coins = coinsMapOf(g);

  g = { ...g, clueAuction: null, shared: null, personal: { offers: [], boughtOfferId: null } };
  g = pushLog(
    g,
    'system',
    `—— 最终拍卖开始！起拍价 ${fmtMoney(startPrice)}；30 秒自由出价，每人最多 ${BID_CHANCES} 次，倒计时结束最高有效报价者得标 ——`,
  );

  if (withEarlyBidder && g.earlyBid.used && g.earlyBid.by) {
    const byId = g.earlyBid.by;
    const byPlayer = findPlayer(g, byId);
    if (byPlayer && canPlayerAct(fa, byId, coins[byId] ?? 0).can) {
      fa = applyFinalBid(fa, byId, startPrice, coins);
      g = pushLog(
        g,
        'early',
        `⚡ 提前竞拍生效：${personaLabel(byPlayer)} 以起拍价 ${fmtMoney(startPrice)} 自动参与最终竞拍（消耗 1 次出价机会）`,
      );
    } else {
      g = pushLog(g, 'system', '提前竞拍者余额不足以按起拍价应价，未能自动出价');
    }
  }

  fa = alignAuctionTurn(fa, coins);
  g = { ...g, finalAuction: fa, turnDeadline: null, stepCount: g.stepCount + 1 };
  return afterFinalAction(g);
}

/**
 * 最终拍卖每次状态变化后的统一收尾：
 * - 已结束：写落槌日志、进入 REVEAL
 * - 未结束：当前轮到玩家且可行动 → 设置倒计时；否则清空倒计时（等待 UI 调度 AI / 自动放弃）
 */
function afterFinalAction(input: PersistedGame): BuiltGame {
  let g = input;
  const fa = g.finalAuction;
  if (!fa) return { game: g, phase: 'FINAL_AUCTION' };

  if (fa.finished) {
    g = { ...g, turnDeadline: null };
    if (fa.winnerId) {
      const winner = findPlayer(g, fa.winnerId);
      if (winner) {
        g = pushLog(
          g,
          'gavel',
          `🔨 落槌！${personaLabel(winner)} 以 ${fmtMoney(fa.pricePaid)} 拍得盲盒（全场共 ${fa.totalBids} 次有效出价）`,
        );
      }
    } else {
      g = pushLog(g, 'gavel', '🔨 落槌！无人应价，本场流拍（成交价为零，入场费与已花线索费不退）');
    }
    return { game: g, phase: 'REVEAL' };
  }

  // 自由竞价：全局倒计时只初始化一次，后续出价不重置总倒计时
  const deadline = g.turnDeadline ?? Date.now() + FINAL_AUCTION_DURATION_MS;
  return { game: { ...g, turnDeadline: deadline }, phase: 'FINAL_AUCTION' };
}

/* ============================================================
 *  Store
 * ============================================================ */

const AI_EMOTE_REPLIES = ['好眼力。', '再加一口？', '稳住，别急。', '这价有点高了。', '有意思。', '我可不一定跟。'];
let emoteClearTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleEmoteClear(seq: number, ms: number): void {
  if (typeof window === 'undefined') return;
  if (emoteClearTimer !== null) clearTimeout(emoteClearTimer);
  emoteClearTimer = setTimeout(() => {
    emoteClearTimer = null;
    const st = useGameStore.getState();
    if (st.emote?.seq === seq) useGameStore.setState({ emote: null });
  }, ms);
}

/** 结束当前赛季：结算成就、最高纪录与跨赛季荣誉，并切到赛季结算页 */
function finalizeSeasonAt(s: GameStoreState, now: number): Partial<GameStoreState> {
  const finalRank = rankOf(s.season, HUMAN_ID);
  const candidateIds = evaluateSeasonAchievements({
    humanId: HUMAN_ID,
    finalRank,
    rankBeforeFinalGame: s.season.rankBeforeFinalGame,
    gamesPlayed: s.season.gamesPlayed,
  });
  const merged = mergeAchievements(s.achievements, candidateIds, now);
  const humanCum = s.season.players[HUMAN_ID]?.cumulative ?? 0;
  let best = s.best;
  if (humanCum > 0 && (!best || humanCum > best.cumulative)) {
    best = { cumulative: humanCum, seasonId: s.season.seasonId, achievedAt: now };
  }
  return {
    phase: 'SEASON_END',
    achievements: merged.next,
    pendingUnlocks: [...s.pendingUnlocks, ...merged.unlocked],
    best,
    honors: recordSeasonHonor(s.honors, s.season.seasonId, finalRank),
    career: recordCareerSeason(s.career, s.season),
    game: null,
    modal: null,
  };
}

function buildInitialState(): GameStoreState {
  const now = Date.now();
  const fresh = createDefaultSave(now);
  return {
    hydrated: false,
    phase: 'MENU',
    season: fresh.season,
    game: null,
    daily: fresh.daily,
    achievements: {},
    best: null,
    settings: fresh.settings,
    checkin: fresh.checkin,
    dex: fresh.dex,
    tasks: fresh.tasks,
    agentSkill: fresh.agentSkill,
    honors: fresh.honors,
    career: fresh.career,
    emote: null,
    emoteSeq: 0,
    slotRevision: 0,
    pendingUnlocks: [],
    modal: null,
    clueTimerPausedLeft: null,
    turnTimerPausedLeft: null,
    onlineActive: false,
    onlineMeta: null,
    onlineClockOffset: 0,
    challengeActive: false,
    challengeResult: null,
    toasts: [],
    toastSeq: 0,
    lastLoadStatus: 'empty',
    today: dateKey(new Date(now)),
  };
}

export const useGameStore = create<GameStore>()((set, get) => ({
  ...buildInitialState(),

  /* ------------------------------ 启动 / 存档 ------------------------------ */

  bootstrap() {
    const now = Date.now();
    const { save, status } = loadSave(getBrowserStorage(), now);
    get().bootstrapFromSave(save);
    set({ lastLoadStatus: status, today: dateKey(new Date(now)) });
    if (status === 'corrupt') {
      get().toast('存档损坏，已安全重置为全新赛季', 'info');
    } else if (status === 'recovered') {
      get().toast('规则版本已升级，已为你开启新赛季（保留成就、最高纪录、签到与设置）', 'info');
    }
  },

  bootstrapFromSave(save) {
    const now = Date.now();
    const src = save ?? createDefaultSave(now);
    const nextPhase: Phase = save ? src.phase : 'MENU';
    const nextGame = save ? src.game : null;
    setSoundMuted(src.settings.muted);
    set({
      hydrated: true,
      lastLoadStatus: save ? 'ok' : 'empty',
      today: dateKey(new Date(now)),
      phase: nextPhase,
      season: src.season,
      game: nextGame
        ? refreshEstRange(
            nextGame.phaseDeadline == null && cluePhaseDurationMs(nextPhase) !== null
              ? { ...nextGame, phaseDeadline: now + cluePhaseDurationMs(nextPhase)! }
              : nextGame,
            nextGame.selfId ?? HUMAN_ID,
            true,
          )
        : null,
      daily: src.daily,
      achievements: src.achievements,
      best: src.best,
      settings: src.settings,
      checkin: src.checkin,
      dex: normalizeDex(src.dex),
      tasks: rollTasks(normalizeTaskState(src.tasks, dateKey(new Date(now))), dateKey(new Date(now))),
      agentSkill: normalizeAgentSkill(src.agentSkill),
      honors: src.honors,
      career: src.career,
      emote: null,
      emoteSeq: 0,
      pendingUnlocks: [],
      modal: null,
      clueTimerPausedLeft: null,
      turnTimerPausedLeft: null,
      toasts: [],
      toastSeq: 0,
    });
    get().checkSeasonRollover(now);
  },

  openModal(kind) {
    const s = get();
    const now = Date.now();
    if (kind === 'tasks') {
      const today = dateKey(new Date(now));
      const rolled = rollTasks(normalizeTaskState(s.tasks, today), today);
      if (rolled !== s.tasks) set({ tasks: rolled, today });
    }
    if (!s.onlineActive && !s.challengeActive && s.game) {
      let g = s.game;
      const nextPatch: Partial<Pick<GameStoreState, 'clueTimerPausedLeft' | 'turnTimerPausedLeft'>> = {};
      if (g.phaseDeadline != null && s.clueTimerPausedLeft === null) {
        nextPatch.clueTimerPausedLeft = Math.max(0, g.phaseDeadline - now);
        g = { ...g, phaseDeadline: null };
      }
      if (s.phase === 'FINAL_AUCTION' && g.turnDeadline !== null && s.turnTimerPausedLeft === null) {
        nextPatch.turnTimerPausedLeft = Math.max(0, g.turnDeadline - now);
        g = { ...g, turnDeadline: null };
      }
      set({ modal: kind, game: g, ...nextPatch });
    } else {
      set({ modal: kind });
    }
    playSound('click');
  },

  closeModal() {
    const s = get();
    if (s.game && (s.clueTimerPausedLeft !== null || s.turnTimerPausedLeft !== null)) {
      const now = Date.now();
      set({
        modal: null,
        game: {
          ...s.game,
          phaseDeadline: s.clueTimerPausedLeft !== null ? now + s.clueTimerPausedLeft : s.game.phaseDeadline ?? null,
          turnDeadline: s.turnTimerPausedLeft !== null ? now + s.turnTimerPausedLeft : s.game.turnDeadline ?? null,
        },
        clueTimerPausedLeft: null,
        turnTimerPausedLeft: null,
      });
    } else {
      set({ modal: null, clueTimerPausedLeft: null, turnTimerPausedLeft: null });
    }
  },

  applyOnlineSnapshot({ game, phase, meta }) {
    const s = get();
    if (!game) {
      set({ onlineActive: true, onlineMeta: meta, game: null, phase, onlineClockOffset: meta.serverNow - Date.now() });
      return;
    }
    const selfId = game.selfId ?? HUMAN_ID;
    if (s.onlineActive && s.game && s.game.startedAt === game.startedAt && s.phase === 'CLUE_AUCTION' && phase !== 'CLUE_AUCTION') {
      // 离开珍贵线索阶段时，向本人提示本轮新入账的私线索结果（正文只走本地私有知识对比，不经公共日志）
      const gains = summarizeKnowledgeGain(s.game?.knowledge[selfId] ?? {}, s.game?.boxKnowledge?.[selfId] ?? {}, game.knowledge[selfId] ?? {}, game.boxKnowledge?.[selfId] ?? {});
      if (gains.length > 0) {
        const brief = gains.slice(0, 2).join('；');
        s.toast(`新线索已入账（点「线索」查看详情）：${brief}${gains.length > 2 ? ` 等 ${gains.length} 项` : ''}`, 'gold');
      }
    }
    const sameMatch = s.onlineActive && s.game?.startedAt === game.startedAt && s.game?.gameNumber === game.gameNumber;
    const myK = game.knowledge[selfId] ?? {};
    const myBK = game.boxKnowledge?.[selfId];
    const estRange = estimateRange(game.venue, game.box.items.length, myK, myBK, sameMatch ? s.game?.estRange : undefined);
    set({ onlineActive: true, onlineMeta: meta, game: { ...game, estRange }, phase, onlineClockOffset: meta.serverNow - Date.now() });
  },

  toast(text, tone = 'info') {
    const id = get().toastSeq + 1;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, tone }], toastSeq: id }));
    if (typeof window !== 'undefined') {
      setTimeout(() => get().dismissToast(id), 3600);
    }
  },

  dismissToast(id) {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },

  setMuted(muted) {
    setSoundMuted(muted);
    set((s) => ({ settings: { ...s.settings, muted } }));
    if (!muted) playSound('click');
  },

  setReduceMotion(reduce) {
    set((s) => ({ settings: { ...s.settings, reduceMotion: reduce } }));
  },

  setGodMode(enabled) {
    const s = get();
    const settings = { ...s.settings, godMode: enabled };
    const canApply = enabled && !s.onlineActive && !s.challengeActive && Boolean(s.game) && s.game!.mode !== 'online';
    if (canApply && s.game) {
      set({ settings, game: applyGodMode(s.game) });
      get().toast('上帝模式已开启：本局全知盲盒 + 充足硬币（仅单机生效）', 'gold');
    } else if (!enabled && s.game?.godMode) {
      // 关闭时同时结束当前局的全知估值标记（下一局完全恢复标准规则）
      set({ settings, game: { ...s.game, godMode: undefined } });
      get().toast('上帝模式已关闭：下一局恢复标准规则', 'info');
    } else {
      set({ settings });
      get().toast(
        enabled ? '上帝模式已开启：下一局单机（赛季 / 每日挑战）生效，联机与挑战榜不生效' : '上帝模式已关闭',
        enabled ? 'gold' : 'info',
      );
    }
    playSound('click');
  },

  setAgentSkill(id) {
    const next = normalizeAgentSkill(id);
    set({ agentSkill: next });
    const def = AGENTS[next];
    get().toast(
      next === 'none' ? '已切回标准竞拍规则' : `已启用代理人授权：${def.name} · ${def.skillName}（下局单机赛季生效）`,
      'gold',
    );
    playSound('click');
  },

  sendEmote(text) {
    const clean = text.trim().slice(0, 20);
    const s = get();
    const g = s.game;
    if (!clean || !g) return;
    const human = g.players.find((p) => p.isHuman);
    if (!human) return;
    const seq = s.emoteSeq + 1;
    set({ emote: { seq, playerId: human.id, name: '你', text: clean, isHuman: true }, emoteSeq: seq });
    scheduleEmoteClear(seq, 2200);
    const ais = g.players.filter((p) => !p.isHuman);
    if (ais.length === 0 || Math.random() > 0.45) return;
    const ai = ais[Math.floor(Math.random() * ais.length)]!;
    const reply = AI_EMOTE_REPLIES[Math.floor(Math.random() * AI_EMOTE_REPLIES.length)]!;
    setTimeout(() => {
      const cur = get();
      if (!cur.game || cur.game.startedAt !== g.startedAt) return;
      const nseq = cur.emoteSeq + 1;
      set({ emote: { seq: nseq, playerId: ai.id, name: ai.name, text: reply, isHuman: false }, emoteSeq: nseq });
      scheduleEmoteClear(nseq, 2400);
    }, 700);
  },

  resetSave() {
    const now = Date.now();
    clearSave(getBrowserStorage());
    const fresh = createDefaultSave(now);
    set((s) => ({
      phase: 'MENU',
      season: fresh.season,
      game: null,
      daily: fresh.daily,
      achievements: {},
      best: null,
      checkin: fresh.checkin,
      dex: fresh.dex,
      tasks: fresh.tasks,
      agentSkill: 'none',
      honors: createHonors(),
      career: fresh.career,
      emote: null,
      pendingUnlocks: [],
      modal: null,
      toasts: [],
      today: dateKey(new Date(now)),
      settings: s.settings,
    }));
    get().toast('存档已重置：赛季、成就、图鉴、任务与最高纪录已清空', 'info');
  },

  /* ------------------------------ 入场 ------------------------------ */

  selectVenue(venue) {
    let s = get();
    if (s.phase !== 'MENU') return;
    const now = Date.now();
    if (isSeasonExpired(s.season, now)) {
      // 赛季已到结束时间：有进度则先结算（进入 SEASON_END）；空赛季自动切换当前周后可继续入场
      get().checkSeasonRollover(now);
      s = get();
      if (s.phase !== 'MENU' || isSeasonExpired(s.season, now)) return;
    }
    const human = s.season.players[HUMAN_ID];
    if (!human) return;
    const unlock = venueUnlockStatus(venue, human.cumulative, s.season.venueGames);
    if (!unlock.unlocked) {
      s.toast(`${VENUES[venue].name}尚未解锁：${unlock.reason}`, 'danger');
      playSound('lose');
      return;
    }
    const gameNumber = s.season.gamesPlayed + 1;
    // 每局开始前记录名次与累计；赛季结束时保留的即最后一局开始前的数据（用于「逆转夺冠」）
    const cumulativeBeforeFinalGame: Record<PlayerId, Money> = {};
    for (const id of ALL_SEASON_IDS) cumulativeBeforeFinalGame[id] = s.season.players[id]?.cumulative ?? 0;
    const season = {
      ...s.season,
      rankBeforeFinalGame: rankOf(s.season, HUMAN_ID),
      cumulativeBeforeFinalGame,
    };
    const seed = deriveSeed(season.seasonSeed, 'game', gameNumber);
    const built = createGameState({
      mode: 'season',
      venue,
      seed,
      gameNumber,
      totalGames: 0,
      seasonPlayers: season.players,
      agentSkill: s.agentSkill,
      lineup: seasonAiLineup(season.seasonSeed, gameNumber),
    });
    set({ ...built, season, pendingUnlocks: [], modal: null, toastSeq: s.toastSeq });
    playSound('click');
  },

  startDaily() {
    const s = get();
    if (s.phase !== 'MENU') return;
    const today = dateKey(new Date());
    const seed = dailySeed(today);
    const built = createGameState({
      mode: 'daily',
      venue: 'nouveau',
      seed,
      gameNumber: 1,
      totalGames: 1,
      seasonPlayers: createSeasonPlayers(),
    });
    set({ ...built, today, pendingUnlocks: [], modal: null });
    playSound('click');
  },

  /* ------------------------------ 线索回合 ------------------------------ */

  startCluesFromMatch() {
    const s = get();
    if (s.onlineActive || s.challengeActive) { onlineBridge?.dispatch('startClues'); return; }
    if (s.phase !== 'MATCH' || !s.game) return;
    const base = s.settings.godMode ? applyGodMode(s.game) : s.game;
    const res = enterPersonalPhase(base, 1);
    set(builtPhaseState(res));
    playSound('click');
  },

  buyPersonalClue(offerId) {
    const s = get();
    if (s.onlineActive || s.challengeActive) { onlineBridge?.dispatch('buyPersonal', { offerId }); return; }
    if (s.phase !== 'CLUE_PERSONAL' || !s.game) return;
    let g = s.game;
    const boughtIdsBefore = boughtOfferIdsOf(g.personal);
    const limit = personalClueLimit(g.agentSkill ?? 'none', g.round);
    if (boughtIdsBefore.length >= limit) {
      s.toast(
        limit > 1 ? `本回合可购买 ${limit} 条线索，已购满` : '本回合已购买过线索，每人每回合限购 1 条',
        'info',
      );
      return;
    }
    const offer = g.personal.offers.find((o) => o.id === offerId);
    if (!offer || boughtIdsBefore.includes(offer.id)) return;
    const human = g.players.find((p) => p.isHuman);
    if (!human) return;
    const freeLeftBefore = g.agentSkill === 'pelois' ? Math.max(0, human.freeClueCredits ?? 0) : 0;
    const isFree = freeLeftBefore > 0;
    if (!isFree && human.coins < offer.price) {
      s.toast('余额不足，无法购买该线索', 'danger');
      playSound('lose');
      return;
    }
    const fact = findFact(g, offer.factId);
    if (!fact) return;

    g = withPlayers(g, (ps) =>
      ps.map((x) =>
        x.id === human.id
          ? {
              ...x,
              coins: isFree ? x.coins : Math.max(0, x.coins - offer.price),
              spend: isFree ? x.spend : { ...x.spend, personalClue: x.spend.personalClue + offer.price },
              cluesAcquired: x.cluesAcquired + 1,
              ...(x.freeClueCredits !== undefined
                ? { freeClueCredits: isFree ? Math.max(0, x.freeClueCredits - 1) : x.freeClueCredits }
                : {}),
            }
          : x,
      ),
    );
    const boughtIdsAfter = [...boughtIdsBefore, offer.id];
    g = {
      ...applyLearning(g, human.id, fact.id),
      personal: { ...g.personal, boughtOfferId: offer.id, boughtOfferIds: boughtIdsAfter },
    };
    const buyNote = isFree
      ? `佩洛伊斯 · 免费线索，剩余 ${freeLeftBefore - 1} 次`
      : `花费 ${fmtMoney(offer.price)}`;
    g = pushLog(
      g,
      'clue',
      `你 购入${logClueOfferLine(offer)}线索（${buyNote}）：${clueTextForFact(g.box, fact)}`,
    );
    set({ game: refreshEstRange(g, HUMAN_ID) });
    if (limit > 1 && boughtIdsAfter.length === limit) {
      s.toast(`菲欧妮 · 额外线索：本回合 2 条个人线索已购满，可继续进入公共线索`, 'gold');
    }
    playSound('clueFlip');
  },

  skipPersonalClue() {
    const s = get();
    if (s.onlineActive || s.challengeActive) { onlineBridge?.dispatch('skipPersonal'); return; }
    if (s.phase !== 'CLUE_PERSONAL' || !s.game) return;
    const res = enterSharedPhase(s.game);
    set(builtPhaseState(res));
    playSound('click');
  },

  tryEarlyBidHuman() {
    const s = get();
    if (s.onlineActive || s.challengeActive) { onlineBridge?.dispatch('earlyBid'); return; }
    if (s.phase !== 'CLUE_SHARED' || !s.game) return;
    const g = s.game;
    const fail = (msg: string): void => {
      s.toast(msg, 'danger');
      playSound('lose');
    };
    if (g.earlyBid.used) {
      fail('本局提前竞拍已被发起，无法再次发起');
      return;
    }
    if (g.round < 2) {
      fail('第 1 回合尚不能发起提前竞拍');
      return;
    }
    const fee = VENUES[g.venue].earlyBidFees[g.round];
    if (fee === undefined) {
      fail('当前回合无法发起提前竞拍');
      return;
    }
    const startPrice = computeStartPrice(g.box.refRange);
    const human = g.players.find((p) => p.isHuman);
    if (!human) return;
    if (human.coins < fee) {
      fail(`余额不足以支付提前竞拍费用 ${fmtMoney(fee)}`);
      return;
    }
    if (human.coins - fee < startPrice) {
      fail(
        `支付费用后余额不足以按起拍价 ${fmtMoney(startPrice)} 自动参与竞拍（至少需要 ${fmtMoney(fee + startPrice)}）`,
      );
      return;
    }
    const res = executeEarlyBid(g, human.id);
    set(builtPhaseState(res));
    playSound('lock');
  },

  skipShared() {
    const s = get();
    if (s.onlineActive || s.challengeActive) { onlineBridge?.dispatch('continueShared'); return; }
    if (s.phase !== 'CLUE_SHARED' || !s.game) return;
    const g = s.game;

    // 玩家没有抢拍：从第 2 回合起，三名 AI 依次获得抢先判定机会（基于各自可见信息与性格）
    if (g.round >= 2 && !g.earlyBid.used) {
      for (const p of g.players) {
        if (p.isHuman) continue;
        const obs = buildAiObservation({
          aiId: p.id,
          venue: g.venue,
          round: g.round,
          itemCount: g.box.items.length,
          players: g.players,
          ownKnowledge: g.knowledge[p.id] ?? {},
          ownBoxKnowledge: g.boxKnowledge?.[p.id],
          earlyBid: g.earlyBid,
          clueAuction: null,
          finalAuction: null,
        });
        const will = decideEarlyBid(obs, deriveRng(g.seed, 'ai-early', g.round, p.id));
        if (will) {
          const res = executeEarlyBid(g, p.id);
          set(builtPhaseState(res));
          playSound('lock');
          return;
        }
      }
    }

    const res = enterClueAuctionPhase(g);
    set(builtPhaseState(res));
    playSound('click');
  },

  ackEarlyBid() {
    const s = get();
    if (s.onlineActive || s.challengeActive) { onlineBridge?.dispatch('ackEarly'); return; }
    if (s.phase !== 'EARLY_BID' || !s.game) return;
    const res = startFinalAuctionPhase(s.game, true);
    set(builtPhaseState(res));
    playSound('gavel');
  },

  humanClueBid(lotId) {
    const s = get();
    if (s.onlineActive || s.challengeActive) { onlineBridge?.dispatch('clueBid', { lotId }); return; }
    if (s.phase !== 'CLUE_AUCTION' || !s.game || !s.game.clueAuction) return;
    let g: PersistedGame = s.game;
    let auction: ClueAuctionState = s.game.clueAuction;
    if (auction.finished) return;
    const lot = auction.lots.find((l) => l.id === lotId);
    if (!lot) return;
    const human = g.players.find((p) => p.isHuman);
    if (!human) return;
    const amount = lotMinBid(g.venue, lot);
    const check = validateClueBid(auction, g.venue, human.id, lotId, amount, human.coins);
    if (!check.ok) {
      s.toast(check.reason, 'danger');
      playSound('lose');
      return;
    }

    const prevLeader = lot.leaderId;
    auction = { ...applyClueBid(auction, g.venue, human.id, lotId, amount), quietRounds: 0 };
    g = { ...g, clueAuction: auction };
    g = pushLog(g, 'clue', `你 出价 ${fmtMoney(amount)} 竞拍${logClueOfferLine(lot)}线索`);
    if (prevLeader && prevLeader !== human.id) {
      g = withPlayers(g, (ps) =>
        ps.map((x) => (x.id === prevLeader ? { ...x, hostility: clamp01(x.hostility + 0.12) } : x)),
      );
    }

    g = { ...g, stepCount: g.stepCount + 1 };
    set({ game: g });
    playSound('bidPulse');
    if (!canAnyoneBidOnClues(auction, g.venue, g.players)) {
      get().endClueAuction();
    }
  },

  stepClueAuctionMarket() {
    const s = get();
    if (s.phase !== 'CLUE_AUCTION' || !s.game || !s.game.clueAuction) return;
    const initialAuction = s.game.clueAuction;
    let g: PersistedGame = s.game;
    let auction: ClueAuctionState = initialAuction;
    if (auction.finished) return;

    let step = g.stepCount;
    const bidsBefore = auction.events;
    const aiOrder = deriveRng(g.seed, 'clue-mkt-order', g.round, initialAuction.ticks ?? 0).shuffle(
      g.players.filter((p) => !p.isHuman).map((p) => p.id),
    );

    for (const aiId of aiOrder) {
      const p = findPlayer(g, aiId);
      if (!p) continue;
      step += 1;
      const obs = buildAiObservation({
        aiId: p.id,
        venue: g.venue,
        round: g.round,
        itemCount: g.box.items.length,
        players: g.players,
        ownKnowledge: g.knowledge[p.id] ?? {},
        earlyBid: g.earlyBid,
        clueAuction: auction,
        finalAuction: null,
      });
      if (!obs.clueMarket || obs.clueMarket.myLeadingLotId !== null) continue;
      const act = decideClueMarketAction(obs, deriveRng(g.seed, 'ai-clue-react', g.round, step, p.id));
      if (!act) continue;
      const chk = validateClueBid(auction, g.venue, p.id, act.lotId, act.amount, p.coins);
      if (!chk.ok) continue;
      const target = auction.lots.find((l) => l.id === act.lotId)!;
      const wasHumanLeader = target.leaderId === HUMAN_ID;
      auction = applyClueBid(auction, g.venue, p.id, act.lotId, act.amount);
      const contentLog = `${personaLabel(p)} 出价 ${fmtMoney(act.amount)} 竞拍${logClueOfferLine(target)}线索${wasHumanLeader ? '（顶回你的报价）' : ''}`;
      g = pushLog({ ...g, clueAuction: auction }, 'clue', contentLog);
      if (wasHumanLeader) playSound('bidPulse');
    }

    const changed = auction.events !== bidsBefore;
    const quietRounds = changed ? 0 : (auction.quietRounds ?? 0) + 1;
    const ticks = (auction.ticks ?? 0) + 1;
    auction = { ...auction, quietRounds, ticks };
    g = { ...g, clueAuction: auction, stepCount: Math.max(g.stepCount + 1, step) };
    if (changed) playSound('bidPulse');

    // 官方规则：不再按「AI 两轮静默」提前秒收摊；仅当全场所有标的都被领先锁定且无人再能出价时提前结束
    if (!canAnyoneBidOnClues(auction, g.venue, g.players)) {
      g = pushLog(g, 'system', '全部珍贵线索均已锁定且其他竞拍者无法再加价，提前结算本阶段');
      set({ game: g });
      get().endClueAuction();
      return;
    }
    set({ game: g });
  },

  tickCluePhase(now) {
    const s = get();
    if (s.onlineActive || s.challengeActive || s.modal !== null || !s.game) return;
    const g = s.game;
    if (g.phaseDeadline == null || now < g.phaseDeadline) return;

    if (s.phase === 'CLUE_PERSONAL') {
      const human = g.players.find((p) => p.id === (g.selfId ?? HUMAN_ID));
      const prefix = g.personal.boughtOfferId ? '已购入线索，倒计时结束自动进入公共线索' : `${human ? '本轮未选购线索' : ''}个人线索倒计时结束，视为跳过`;
      const nextG = pushLog({ ...g, phaseDeadline: null }, 'system', `⏰ ${prefix}`);
      const res = enterSharedPhase(nextG);
      set(builtPhaseState(res));
      playSound('click');
    } else if (s.phase === 'CLUE_SHARED') {
      set({ game: pushLog({ ...g, phaseDeadline: null }, 'system', '⏰ 公共线索公示倒计时结束，自动推进') });
      get().skipShared();
    } else if (s.phase === 'CLUE_AUCTION') {
      set({ game: pushLog(g, 'system', '⏰ 珍贵线索拍卖倒计时结束，按当前最高有效报价结算') });
      get().endClueAuction();
    }
  },

  endClueAuction() {
    const s = get();
    if (s.onlineActive || s.challengeActive) { onlineBridge?.dispatch('endClueAuction'); return; }
    if (s.phase !== 'CLUE_AUCTION' || !s.game || !s.game.clueAuction) return;
    let g: PersistedGame = s.game;
    const auction: ClueAuctionState = s.game.clueAuction;
    if (auction.finished) return;
    const wins = finalizeClueAuction(auction);
    const sold = new Set<string>();

    for (const win of wins) {
      const lot: ClueAuctionLot = win.lot;
      const winner = findPlayer(g, win.winnerId);
      const fact = findFact(g, lot.factId);
      if (!winner || !fact) continue;
      if (winner.coins < win.amount) continue; // 报价时已校验余额；异常兜底防止扣成负值
      g = withPlayers(g, (ps) =>
        ps.map((x) =>
          x.id === winner.id
            ? {
                ...x,
                coins: Math.max(0, x.coins - win.amount),
                spend: { ...x.spend, preciousClue: x.spend.preciousClue + win.amount },
                cluesAcquired: x.cluesAcquired + 1,
              }
            : x,
        ),
      );
      g = applyLearning(g, winner.id, fact.id, 'precious');
      if (winner.isHuman && g.agentSkill === 'severian') {
        const reveal = applySeverianReveal(g.box, g.knowledge[winner.id] ?? {}, g.seed, g.round, fact.id);
        if (reveal.note) {
          g = { ...g, knowledge: { ...g.knowledge, [winner.id]: reveal.knowledge } };
          g = appendAgentNote(g, winner.id, reveal.note);
          g = pushLog(g, 'clue', `【${reveal.note.title}】${reveal.note.text}`, g.round);
        }
      }
      sold.add(fact.id);
      const content = winner.isHuman ? `：${clueTextForFact(g.box, fact)}` : '（内容保密）';
      g = pushLog(
        g,
        'clue',
        `${personaLabel(winner)} 以 ${fmtMoney(win.amount)} 竞得${logClueOfferLine(lot)}线索${content}`,
      );
    }

    // 无人竞得的线索未曾公示内容，返还线索池
    for (const lot of auction.lots) {
      if (sold.has(lot.factId)) continue;
      const fact = findFact(g, lot.factId);
      if (fact && !g.pool.some((f) => f.id === fact.id)) {
        g = { ...g, pool: [...g.pool, fact] };
      }
    }
    if (auction.lots.length > wins.length) {
      g = pushLog(g, 'system', `有 ${auction.lots.length - wins.length} 条珍贵线索无人出价，已返还线索池`);
    }

    g = {
      ...g,
      clueAuction: {
        ...auction,
        finished: true,
        standing: Object.fromEntries(orderOf(g).map((id) => [id, null])) as Record<PlayerId, StandingBid | null>,
      },
      stepCount: g.stepCount + 1,
    };
    const res = advanceAfterClueAuction(g);
    set(builtPhaseState(res));
    playSound('click');
  },

  /* ------------------------------ 最终拍卖 ------------------------------ */

  humanFinalBid(amount) {
    const s = get();
    if (s.onlineActive || s.challengeActive) { onlineBridge?.dispatch('finalBid', { amount }); return; }
    if (s.phase !== 'FINAL_AUCTION' || !s.game || !s.game.finalAuction) return;
    let g: PersistedGame = s.game;
    const fa: FinalAuctionState = s.game.finalAuction;
    if (fa.finished) return;
    const human = g.players.find((p) => p.isHuman);
    if (!human) return;
    const check = validateFinalBid(fa, human.id, amount, human.coins);
    if (!check.ok) {
      s.toast(check.reason, 'danger');
      playSound('lose');
      return;
    }
    const prevLeader = fa.highBidderId;
    const min = nextMinBid(fa);
    const nextFa = applyFinalBid(fa, human.id, amount, coinsMapOf(g));
    let text = `你 出价 ${fmtMoney(amount)}`;
    if (fa.highBidderId === null) text += '（起拍价）';
    else if (amount === min) text += '（最低加价）';
    else text += `（高于最低应价 ${fmtMoney(amount - min)}）`;

    g = { ...g, finalAuction: nextFa, stepCount: g.stepCount + 1 };
    g = pushLog(g, 'human', text);
    g = withPlayers(g, (ps) =>
      ps.map((x) => {
        if (x.isHuman) return x;
        if (x.id === prevLeader) return { ...x, hostility: clamp01(x.hostility + 0.15) };
        return { ...x, hostility: clamp01(x.hostility + 0.03) };
      }),
    );
    const res = afterFinalAction(g);
    set(builtPhaseState(res));
    playSound('bidPulse');
    if (res.phase === 'REVEAL') playSound('gavel');
  },

  humanFinalPass() {
    const s = get();
    if (s.onlineActive || s.challengeActive) { onlineBridge?.dispatch('finalPass'); return; }
    if (s.phase !== 'FINAL_AUCTION' || !s.game || !s.game.finalAuction) return;
    let g: PersistedGame = s.game;
    const fa: FinalAuctionState = s.game.finalAuction;
    if (fa.finished || hasPassedOut(fa, HUMAN_ID) || fa.highBidderId === HUMAN_ID) return;
    const nextFa = applyFinalPass(fa, HUMAN_ID, coinsMapOf(g));
    g = { ...g, finalAuction: nextFa, stepCount: g.stepCount + 1 };
    g = pushLog(g, 'pass', '你 暂不跟价');
    const res = afterFinalAction(g);
    set(builtPhaseState(res));
    playSound('pass');
    if (res.phase === 'REVEAL') playSound('gavel');
  },

  humanExitAuction() {
    const s = get();
    if (s.onlineActive || s.challengeActive) { onlineBridge?.dispatch('finalExit'); return; }
    if (s.phase !== 'FINAL_AUCTION' || !s.game || !s.game.finalAuction) return;
    const fa = s.game.finalAuction;
    if (fa.finished || hasPassedOut(fa, HUMAN_ID) || fa.highBidderId === HUMAN_ID) return;
    let g: PersistedGame = s.game;
    const nextFa = applyFinalPass(fa, HUMAN_ID, coinsMapOf(g), true);
    g = { ...g, finalAuction: nextFa, stepCount: g.stepCount + 1 };
    g = pushLog(g, 'pass', '你 退出本场最终竞价（不再参与本件盲盒出价；若成交价超出身价仍可获得分红）');
    const res = afterFinalAction(g);
    set(builtPhaseState(res));
    playSound('pass');
    if (res.phase === 'REVEAL') playSound('gavel');
  },

  ensureHumanTimer(now) {
    const s = get();
    if (s.phase !== 'FINAL_AUCTION' || !s.game || !s.game.finalAuction) return;
    const fa = s.game.finalAuction;
    if (fa.finished || s.game.turnDeadline !== null) return;
    set({ game: { ...s.game, turnDeadline: now + FINAL_AUCTION_DURATION_MS } });
  },

  clearHumanTimer() {
    const s = get();
    if (!s.game || s.game.turnDeadline === null) return;
    set({ game: { ...s.game, turnDeadline: null } });
  },

  tickTimer(now) {
    const s = get();
    if (s.phase !== 'FINAL_AUCTION' || !s.game || !s.game.finalAuction) return;
    const g0: PersistedGame = s.game;
    const fa: FinalAuctionState = s.game.finalAuction;
    if (fa.finished) return;
    const deadline = g0.turnDeadline;
    if (deadline === null || now < deadline) return;
    const nextFa = forceFinish(fa);
    let g: PersistedGame = { ...g0, finalAuction: nextFa, stepCount: g0.stepCount + 1, turnDeadline: null };
    g = pushLog(g, 'system', '⏰ 最终拍卖倒计时结束，最高有效报价者得标');
    const res = afterFinalAction(g);
    set(builtPhaseState(res));
    playSound('gavel');
  },

  stepFinalAuction() {
    const s = get();
    if (s.phase !== 'FINAL_AUCTION' || !s.game || !s.game.finalAuction) return;
    let g: PersistedGame = s.game;
    const fa: FinalAuctionState = s.game.finalAuction;
    if (fa.finished) return;
    const now = Date.now();
    if (g.turnDeadline !== null && now >= g.turnDeadline) {
      get().tickTimer(now);
      return;
    }
    const coins = coinsMapOf(g);
    const aiIds = g.players.filter((p) => !p.isHuman && canPlayerAct(fa, p.id, coins[p.id] ?? 0).can).map((p) => p.id);
    g = { ...g, stepCount: g.stepCount + 1 };
    if (aiIds.length === 0) {
      set({ game: g });
      return;
    }
    const actor = aiIds[(g.stepCount - 1) % aiIds.length]!;
    const p = findPlayer(g, actor)!;
    const obs = buildAiObservation({
      aiId: actor,
      venue: g.venue,
      round: g.round,
      itemCount: g.box.items.length,
      players: g.players,
      ownKnowledge: g.knowledge[actor] ?? {},
      ownBoxKnowledge: g.boxKnowledge?.[actor],
      earlyBid: g.earlyBid,
      clueAuction: null,
      finalAuction: fa,
    });
    const decision = decideFinalBid(obs, deriveRng(g.seed, 'final-step', g.stepCount));

    if (decision.type === 'bid') {
      const nextFa = applyFinalBid(fa, actor, decision.amount, coins);
      if (nextFa !== fa) {
        let text: string;
        if (decision.flavor === 'bluff') text = `【南宫型】${p.name} 大额加价至 ${fmtMoney(decision.amount)}（起势诈唬）`;
        else if (decision.flavor === 'chase') text = `【收藏家型】${p.name} 出价 ${fmtMoney(decision.amount)}（为心仪品类出手）`;
        else if (decision.flavor === 'starter') text = `${personaLabel(p)} 出价 ${fmtMoney(decision.amount)}（起拍价）`;
        else text = `${personaLabel(p)} 出价 ${fmtMoney(decision.amount)}`;
        g = { ...g, finalAuction: nextFa };
        g = pushLog(g, decision.flavor === 'bluff' ? 'bluff' : 'bid', text);
        const res = afterFinalAction(g);
        set(builtPhaseState(res));
        playSound('bidPulse');
        if (res.phase === 'REVEAL') playSound('gavel');
        return;
      }
    }
    // AI 日常观望不提前清场（保持 30 秒全局倒计时推进），只刷新节拍
    set({ game: g });
  },

  /* ------------------------------ 结算 ------------------------------ */

  goSettlement() {
    const s = get();
    if (s.onlineActive || s.challengeActive) { onlineBridge?.dispatch('revealReady'); return; }
    if (s.phase !== 'REVEAL' || !s.game) return;
    if (s.game.settlement) {
      set({ phase: 'SETTLEMENT' });
      return;
    }
    const now = Date.now();
    let g: PersistedGame = s.game;
    const fa = g.finalAuction;
    const winnerId: PlayerId | null = fa?.winnerId ?? null;
    const pricePaid: Money = fa?.finished ? fa.pricePaid : 0;
    const boxValue = g.box.totalValue;

    const settlement: SettlementResult = computeSettlement({
      boxValue,
      pricePaid,
      winnerId,
      players: g.players.map((p) => ({
        id: p.id,
        spend: p.spend,
        cumulativeBefore: p.cumulativeBefore,
        winsBefore: p.winsBefore,
      })),
      order: orderOf(g),
    });

    // 费用（入场 / 线索 / 提前竞拍）与出价承诺均已在上游实时从钱包扣除；结算只入账成交后应得款项：
    // 获拍者入账「盲盒价值 − 成交价」，未获拍者入账分红。严格满足：结算后余额 = 入场初始余额 + 本局净收益。
    g = withPlayers(g, (ps) =>
      ps.map((p) => {
        const row = settlement.rows.find((r) => r.playerId === p.id);
        if (!row) return p;
        const credit = winnerId === p.id ? boxValue - pricePaid : row.dividend;
        return { ...p, coins: Math.max(0, p.coins + credit), cumulative: p.cumulativeBefore + row.net };
      }),
    );

    const human = g.players.find((p) => p.isHuman)!;
    const humanRow = settlement.rows.find((r) => r.playerId === human.id)!;
    const earlyById = g.earlyBid.used ? g.earlyBid.by : null;
    const earlyByPlayer = earlyById ? findPlayer(g, earlyById) : undefined;
    const earlyByPersona: PersonaId | null =
      earlyByPlayer && !earlyByPlayer.isHuman ? (earlyByPlayer.persona as PersonaId) : null;

    g = pushLog(
      g,
      'settle',
      `【结算】盲盒真实价值 ${fmtMoney(boxValue)}；成交价 ${fmtMoney(pricePaid)}；获拍者：${
        winnerId ? (findPlayer(g, winnerId)?.name ?? winnerId) : '流拍'
      }`,
    );
    if (settlement.excess > 0) {
      g = pushLog(
        g,
        'dividend',
        `成交价超出身价 ${fmtMoney(settlement.excess)}，按规则由其余 3 名未获拍玩家均分（每人 ${fmtMoney(settlement.dividendBase)}，除不尽的余数按座位补足）`,
      );
    }
    g = pushLog(
      g,
      'settle',
      humanRow.net >= 0
        ? `你的本局净收益：+${fmtMoney(humanRow.net)}（当前累计 ${fmtMoney(g.players.find((p) => p.isHuman)!.cumulative)}）`
        : `你的本局净收益：${fmtMoney(humanRow.net)}（当前累计 ${fmtMoney(g.players.find((p) => p.isHuman)!.cumulative)}）`,
    );
    g = { ...g, settlement, recorded: true };

    // 成就判定
    const candidateIds = evaluateGameAchievements({
      mode: g.mode,
      venue: g.venue,
      humanId: human.id,
      winnerId,
      humanNet: humanRow.net,
      humanDividend: humanRow.dividend,
      humanClueSpend: humanRow.clueSpend,
      humanCluesAcquired: human.cluesAcquired,
      humanBidsUsed: fa?.bidsUsed[human.id] ?? 0,
      humanEarlyBid: earlyById === human.id,
      earlyBidderId: earlyById,
      earlyBidderPersona: earlyByPersona,
      streamed: winnerId === null,
    });
    const merged = mergeAchievements(s.achievements, candidateIds, now);

    // 藏品图鉴收录（揭晓全箱首次计入）+ 每日拍卖任务进度
    const todayKey = dateKey(new Date(now));
    const dexRes = recordDex(normalizeDex(s.dex), g.box.items, now);
    const tasksBefore = rollTasks(normalizeTaskState(s.tasks, todayKey), todayKey);
    const tasksNext = applyGameToTasks(tasksBefore, {
      today: todayKey,
      cluesAcquired: Math.max(0, human.cluesAcquired),
      bidsUsed: fa?.bidsUsed[human.id] ?? 0,
      won: winnerId === human.id,
    });

    let season: SeasonState = s.season;
    let daily = s.daily;
    let best = s.best;

    if (g.mode === 'season') {
      season = applySettlementToSeason(season, settlement, {
        mode: 'season',
        venue: g.venue,
        gameNumber: g.gameNumber,
        earlyBidderId: earlyById,
        earlyBidderPersona: earlyByPersona,
      });
      const humanCum = season.players[HUMAN_ID]?.cumulative ?? 0;
      if (humanCum > 0 && (!best || humanCum > best.cumulative)) {
        best = { cumulative: humanCum, seasonId: season.seasonId, achievedAt: now };
      }
    } else {
      const prevBest = daily.bestNet;
      daily = {
        lastDate: s.today,
        lastNet: humanRow.net,
        bestNet: prevBest === null ? humanRow.net : Math.max(prevBest, humanRow.net),
        plays: daily.plays + 1,
      };
    }

    set({
      game: g,
      phase: 'SETTLEMENT',
      season,
      daily,
      best,
      achievements: merged.next,
      pendingUnlocks: [...s.pendingUnlocks, ...merged.unlocked],
      dex: dexRes.dex,
      tasks: tasksNext,
      today: todayKey,
      modal: null,
    });

    if (dexRes.added > 0) {
      s.toast(`图鉴新收录 ${dexRes.added} 件藏品（累计已收录 ${dexCount(dexRes.dex)} 件）`, 'gold');
    }
    if (claimableCount(tasksNext) > claimableCount(tasksBefore)) {
      s.toast('每日拍卖任务有奖励可领取（大厅 → 任务）', 'info');
    }
    if (humanRow.net > 0) playSound('coin');
    else if (humanRow.net < 0) playSound('lose');
    else playSound('click');
  },

  proceedFromSettlement() {
    const s = get();
    if (s.onlineActive || s.challengeActive) {
      if (s.challengeActive) { onlineBridge?.requestRematch(); return; }
      if (s.onlineMeta?.isHost) onlineBridge?.requestRematch();
      else s.toast('联机房由房主发起再来一局', 'info');
      return;
    }
    if (s.phase !== 'SETTLEMENT' || !s.game) return;
    const g = s.game;

    if (g.mode === 'daily') {
      set({ phase: 'SEASON_END', modal: null });
      playSound('click');
      return;
    }

    // 时间制赛季：本局结束（并已计入当前赛季）时如果赛季已到结束时间，直接进入赛季结算
    const now = Date.now();
    if (isSeasonExpired(s.season, now)) {
      const finalRank = rankOf(s.season, HUMAN_ID);
      set(finalizeSeasonAt(s, now));
      playSound(finalRank === 1 ? 'win' : 'click');
      return;
    }

    set({ phase: 'MENU', game: null, modal: null });
    playSound('click');
  },

  startNewSeason() {
    if (get().onlineActive || get().challengeActive) return;
    // 按当前时间开启对应的周赛季（赛季编号/种子/起止时间均由时间窗口决定）
    const season = createSeasonForTime(Date.now());
    set({ season, game: null, phase: 'MENU', modal: null, pendingUnlocks: [], toasts: [] });
    playSound('click');
  },

  checkSeasonRollover(now = Date.now()) {
    const s = get();
    if (!s.hydrated || s.onlineActive || s.challengeActive) return;
    if (s.phase === 'SEASON_END' || s.phase !== 'MENU') return;
    if (!isSeasonExpired(s.season, now)) return;
    // 空赛季（既无对局也无补贴）直接切换到当前时间对应的赛季，不展示空结算
    if (s.season.gamesPlayed <= 0 && s.season.subsidy <= 0) {
      set({ season: createSeasonForTime(now), game: null, modal: null });
      return;
    }
    const finalRank = rankOf(s.season, HUMAN_ID);
    set(finalizeSeasonAt(s, now));
    get().toast(`第 ${s.season.seasonId} 赛季已结束，按累计硬币结算`, finalRank === 1 ? 'gold' : 'info');
    playSound(finalRank === 1 ? 'win' : 'click');
  },

  backToMenu() {
    if (get().onlineActive || get().challengeActive) {
      onlineBridge?.leaveRoom();
      setOnlineBridge(null);
      set({ onlineActive: false, onlineMeta: null, onlineClockOffset: 0, challengeActive: false, challengeResult: null, phase: 'MENU', game: null, modal: null, pendingUnlocks: [] });
      playSound('click');
      return;
    }
    set({ phase: 'MENU', game: null, modal: null, pendingUnlocks: [] });
    // 回到大厅时立即检查赛季是否到点（对局/每日挑战期间可能已跨周）
    get().checkSeasonRollover();
    playSound('click');
  },

  /* ------------------------------ 每日签到 ------------------------------ */

  checkInNow(todayStr) {
    const s = get();
    if (s.phase !== 'MENU') {
      s.toast('对局进行中暂不可签到，请回到大厅后再领取奖励', 'info');
      return false;
    }
    const today = todayStr ?? dateKey(new Date());
    const res = performCheckin(s.checkin, today);
    if (!res.ok) {
      s.toast(res.reason, 'info');
      return false;
    }
    const players = { ...s.season.players };
    const human = players[HUMAN_ID];
    if (human) {
      players[HUMAN_ID] = { ...human, cumulative: human.cumulative + res.reward };
    }
    set({ checkin: res.state, season: { ...s.season, players, subsidy: s.season.subsidy + res.reward } });
    playSound('coin');
    s.toast(
      `签到成功（连续 ${res.state.streak} 天 · 第 ${res.cycleDay} 天）：${fmtMoney(res.reward)} 已计入赛季累计`,
      'gold',
    );
    return true;
  },

  /* ------------------------------ 每日拍卖任务 ------------------------------ */

  claimTask(id) {
    const s = get();
    if (s.onlineActive || s.challengeActive) return false;
    if (s.phase !== 'MENU' && s.phase !== 'SETTLEMENT' && s.phase !== 'SEASON_END') {
      s.toast('对局进行中暂不可领取任务奖励，请在结算或回到大厅后领取', 'info');
      return false;
    }
    const today = dateKey(new Date());
    const rolled = rollTasks(normalizeTaskState(s.tasks, today), today);
    const res = claimTaskReward(rolled, id);
    if (!res) return false;
    const players = { ...s.season.players };
    const human = players[HUMAN_ID];
    if (human) players[HUMAN_ID] = { ...human, cumulative: human.cumulative + res.def.reward };
    const season = { ...s.season, players, subsidy: s.season.subsidy + res.def.reward };
    const cum = players[HUMAN_ID]?.cumulative ?? 0;
    let best = s.best;
    if (cum > 0 && (!best || cum > best.cumulative)) {
      best = { cumulative: cum, seasonId: season.seasonId, achievedAt: Date.now() };
    }
    set({ tasks: res.state, season, best, today });
    playSound('coin');
    s.toast(`任务完成：${res.def.title}，${fmtMoney(res.def.reward)} 已计入赛季累计`, 'gold');
    return true;
  },

  /* ------------------------------ 多槽位存档与导入导出 ------------------------------ */

  saveToSlot(slot, storage = getBrowserStorage()) {
    if (get().onlineActive || get().challengeActive) { get().toast('联机/轻联机对局不占用单机存档槽位', 'info'); return false; }
    if (!isManualSlot(slot)) return false;
    const save = buildSave(get(), Date.now());
    const ok = writeSlotSave(storage, slot, save);
    if (ok) {
      set((st) => ({ slotRevision: st.slotRevision + 1 }));
      playSound('click');
      get().toast(`已保存到存档位 ${slot}`, 'gold');
    } else {
      get().toast('保存失败：浏览器本地存储不可用或空间不足', 'danger');
    }
    return ok;
  },

  loadFromSlot(slot, storage = getBrowserStorage()) {
    if (get().onlineActive || get().challengeActive) { get().toast('请先返回大厅再读取单机存档', 'info'); return false; }
    if (!isManualSlot(slot)) return false;
    const { save } = readSlotSave(storage, slot, Date.now());
    if (!save) {
      get().toast('该存档位为空或数据损坏，无法读取', 'danger');
      return false;
    }
    get().bootstrapFromSave(save);
    // 读档后清掉旧的倒计时截止戳，让 ensureHumanTimer 重新给予完整思考时间
    const cur = get();
    if (cur.game && cur.game.turnDeadline !== null) {
      set({ game: { ...cur.game, turnDeadline: null } });
    }
    set((st) => ({ slotRevision: st.slotRevision + 1 }));
    saveNow();
    playSound('click');
    get().toast(`已读取存档位 ${slot} 的进度`, 'gold');
    return true;
  },

  deleteSaveSlot(slot, storage = getBrowserStorage()) {
    if (!isManualSlot(slot)) return false;
    const ok = removeSlotSave(storage, slot);
    if (ok) {
      set((st) => ({ slotRevision: st.slotRevision + 1 }));
      playSound('click');
      get().toast(`已清空存档位 ${slot}`, 'info');
    } else {
      get().toast('删除失败：无法访问本地存储', 'danger');
    }
    return ok;
  },

  exportSaveJsonString(now = Date.now()) {
    return serializeSaveJson(buildSave(get(), now));
  },

  importSaveFromText(text) {
    const res = parseImportedSave(text, Date.now());
    if (!res.ok) {
      get().toast(`导入失败：${res.reason}`, 'danger');
      return { ok: false, message: res.reason };
    }
    get().bootstrapFromSave(res.save);
    const cur = get();
    if (cur.game && cur.game.turnDeadline !== null) {
      set({ game: { ...cur.game, turnDeadline: null } });
    }
    saveNow();
    playSound('win');
    const msg = res.recovered
      ? '存档文件已导入（部分缺失或异常字段已安全修复）'
      : '存档文件导入成功，进度已恢复';
    get().toast(msg, 'gold');
    return { ok: true, message: msg };
  },
}));

/* ============================================================
 *  存档序列化与自动保存
 * ============================================================ */

export function buildSave(state: GameStoreState, now: number): SaveData {
  return {
    version: SAVE_VERSION,
    savedAt: now,
    phase: state.phase,
    season: state.season,
    game: state.phase === 'MENU' ? null : state.game,
    daily: state.daily,
    achievements: state.achievements,
    best: state.best,
    settings: state.settings,
    checkin: state.checkin,
    dex: state.dex,
    tasks: state.tasks,
    agentSkill: state.agentSkill,
    honors: state.honors,
    career: state.career,
  };
}

export function saveNow(): boolean {
  const s = useGameStore.getState();
  if (!s.hydrated) return false;
  return writeSave(getBrowserStorage(), buildSave(s, Date.now()));
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSave(): void {
  if (typeof window === 'undefined') return;
  if (saveTimer !== null) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveNow();
  }, 120);
}

/** 页面切后台或即将卸载时立即冲刷防抖存档，避免调完设置立刻关闭丢设置 */
function flushPendingSave(): void {
  if (saveTimer === null) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  saveNow();
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushPendingSave);
  window.addEventListener('beforeunload', flushPendingSave);
}

useGameStore.subscribe((state, prev) => {
  if (!state.hydrated || state.onlineActive || state.challengeActive) return;
  // 仅在与存档相关的切片发生变化时写入
  if (
    state.phase !== prev.phase ||
    state.season !== prev.season ||
    state.game !== prev.game ||
    state.daily !== prev.daily ||
    state.achievements !== prev.achievements ||
    state.best !== prev.best ||
    state.settings !== prev.settings ||
    state.checkin !== prev.checkin ||
    state.dex !== prev.dex ||
    state.tasks !== prev.tasks ||
    state.agentSkill !== prev.agentSkill ||
    state.career !== prev.career
  ) {
    scheduleSave();
  }
});
