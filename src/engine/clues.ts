import {
  CATEGORY_NAME,
  CLUE_GRADE_OF,
  CLUE_KINDS,
  GRID_COLS,
  QUALITY_NAME,
  VENUES,
} from './constants';
import { factIdOf } from './blindbox';
import type { Rng } from './rng';
import type {
  BlindBox,
  BoxItem,
  BoxKnowledge,
  ClueAuctionLot,
  ClueAuctionState,
  ClueFact,
  ClueGrade,
  ClueKind,
  ClueOffer,
  ItemKnowledge,
  Knowledge,
  Money,
  PlayerId,
  StandingBid,
  VenueId,
} from './types';

export { factIdOf };

export function parseFactId(id: string): { itemId: number; kind: ClueKind } {
  const [rawItem, rawKind] = id.split(':');
  return { itemId: Number(rawItem), kind: (rawKind as ClueKind) ?? 'category' };
}

export function shapeLabel(cells: number[]): string {
  if (cells.length <= 1) return '1×1 单格';
  const rows = cells.map((c) => Math.floor(c / GRID_COLS));
  const cols = cells.map((c) => c % GRID_COLS);
  const h = Math.max(...rows) - Math.min(...rows) + 1;
  const w = Math.max(...cols) - Math.min(...cols) + 1;
  return `${w}×${h}`;
}

/** 是否为盒级聚合线索（不对应某一件藏品） */
export function isBoxClueKind(kind: ClueKind): boolean {
  return kind === 'avgCell' || kind === 'totalCells';
}

/** 全盒藏品合计占格数 */
export function boxTotalCells(box: Pick<BlindBox, 'items'>): number {
  return box.items.reduce((s, it) => s + (it.size || it.cells.length), 0);
}

/** 盒级单格均价（四舍五入到整数元） */
export function boxAvgCellPrice(box: BlindBox): number {
  const cells = Math.max(1, boxTotalCells(box));
  return Math.round(box.totalValue / cells);
}

/** 玩家是否已掌握某条事实 */
export function knowsFact(
  knowledge: Knowledge,
  fact: { itemId: number; kind: ClueKind; quality?: unknown },
  boxKnowledge?: BoxKnowledge,
): boolean {
  if (fact.kind === 'avgCell') return boxKnowledge?.avgCellPrice !== undefined;
  if (fact.kind === 'totalCells') return boxKnowledge?.totalCells !== undefined;
  const ik = knowledge[fact.itemId];
  if (!ik) return false;
  if (fact.kind === 'identity') return ik.catalogId !== undefined;
  if (fact.kind === 'itemValue') return ik.exactPrice !== undefined || ik.catalogId !== undefined;
  if (fact.kind === 'category') return ik.category !== undefined;
  if (fact.kind === 'quality') return ik.quality !== undefined;
  return ik.cells !== undefined && ik.cells.length > 0;
}

/** 不可变地把一条线索写进知识（只新增该属性，不覆盖其他属性；完整身份线索会补齐全部属性） */
export function learnFact(knowledge: Knowledge, item: BoxItem, kind: ClueKind): Knowledge {
  const prev: ItemKnowledge = knowledge[item.id] ?? {};
  const next: ItemKnowledge = { ...prev };
  if (kind === 'identity') {
    next.catalogId = item.catalogId;
    next.category = item.category;
    next.quality = item.quality;
    next.cells = item.cells.slice();
    next.w = item.w;
    next.h = item.h;
    next.size = item.size;
    next.exactPrice = item.value;
  } else if (kind === 'itemValue') {
    next.exactPrice = item.value;
  } else if (isBoxClueKind(kind)) {
    return knowledge;
  } else if (kind === 'category') next.category = item.category;
  else if (kind === 'quality') next.quality = item.quality;
  else {
    next.cells = item.cells.slice();
    next.w = item.w;
    next.h = item.h;
    next.size = item.size;
  }
  return { ...knowledge, [item.id]: next };
}

/** 轮廓范围简写（矩形藏品用起止行列表达，比逐格列坐标更清晰简短） */
export function footprintRangeLabel(cells: number[]): string {
  if (cells.length <= 1) {
    return `第${Math.floor(cells[0]! / GRID_COLS) + 1}行第${(cells[0]! % GRID_COLS) + 1}列`;
  }
  const rows = cells.map((c) => Math.floor(c / GRID_COLS) + 1);
  const cols = cells.map((c) => (c % GRID_COLS) + 1);
  const r1 = Math.min(...rows);
  const r2 = Math.max(...rows);
  const c1 = Math.min(...cols);
  const c2 = Math.max(...cols);
  const rowPart = r1 === r2 ? `第${r1}行` : `第${r1}~${r2}行`;
  const colPart = c1 === c2 ? `第${c1}列` : `第${c1}~${c2}列`;
  return `${rowPart}${colPart}`;
}

/** 某条线索对某件藏品的文案 */
export function clueTextForItem(item: BoxItem, kind: ClueKind): string {
  if (kind === 'identity') return `${item.id} 号是「${item.name}」（${QUALITY_NAME[item.quality]}·价值 ¥${item.value.toLocaleString('zh-CN')}）`;
  if (kind === 'itemValue') return `${item.id} 号藏品的价值为 ¥${item.value.toLocaleString('zh-CN')}`;
  if (kind === 'category') return `${item.id} 号藏品属于「${CATEGORY_NAME[item.category]}」`;
  if (kind === 'quality') return `${item.id} 号藏品的品质为 ${QUALITY_NAME[item.quality]}`;
  if (isBoxClueKind(kind)) return '';
  return `${item.id} 号位于${footprintRangeLabel(item.cells)}（${shapeLabel(item.cells)}）`;
}

/** 由盲盒事实取文案 */
export function clueTextForFact(box: BlindBox, fact: ClueFact): string {
  if (fact.kind === 'avgCell') return `所有藏品的每格平均价值是 ¥${boxAvgCellPrice(box).toLocaleString('zh-CN')}`;
  if (fact.kind === 'totalCells') return `本盒全部藏品合计占用 ${boxTotalCells(box)} 格（共 42 格）`;
  const item = box.items.find((it) => it.id === fact.itemId);
  if (!item) return '未知线索';
  return clueTextForItem(item, fact.kind);
}

/** 把一条事实应用到玩家的单品知识（盒级线索不改写单品知识） */
export function applyFactToKnowledge(box: BlindBox, knowledge: Knowledge, factId: string): Knowledge {
  const { itemId, kind } = parseFactId(factId);
  if (itemId <= 0 || isBoxClueKind(kind)) return knowledge;
  const item = box.items.find((it) => it.id === itemId);
  if (!item) return knowledge;
  return learnFact(knowledge, item, kind);
}

/** 把一条事实应用到玩家的盒级聚合知识（均价 / 总占格数） */
export function applyFactToBoxKnowledge(box: BlindBox, boxKnowledge: BoxKnowledge, factId: string): BoxKnowledge {
  const { kind } = parseFactId(factId);
  if (kind === 'avgCell') {
    return { ...boxKnowledge, avgCellPrice: boxAvgCellPrice(box) };
  }
  if (kind === 'totalCells') {
    return { ...boxKnowledge, totalCells: boxTotalCells(box) };
  }
  return boxKnowledge;
}

/** 一次性把事实应用到某玩家（同时返回单品知识与盒级聚合知识） */
export function applyFactForPlayer(
  box: BlindBox,
  knowledge: Knowledge,
  boxKnowledge: BoxKnowledge | undefined,
  factId: string,
): { knowledge: Knowledge; boxKnowledge: BoxKnowledge } {
  return {
    knowledge: applyFactToKnowledge(box, knowledge, factId),
    boxKnowledge: applyFactToBoxKnowledge(box, boxKnowledge ?? {}, factId),
  };
}

/**
 * 把一条事实包装成对外可见的线索报价单。
 * 注意：报价单 ID 必须是「不透明」的（不能包含 factId / 藏品编号），
 * 否则通过 UI key、AI 观察等公开渠道会泄露线索指向哪件藏品。
 */
export function offerFromFact(fact: ClueFact, opaqueId: string, venueId: VenueId): ClueOffer {
  const grade = fact.grade ?? CLUE_GRADE_OF[fact.kind];
  return { id: opaqueId, factId: fact.id, kind: fact.kind, grade, price: VENUES[venueId].cluePrices[grade] };
}

/**
 * 个人线索候选：从线索池抽该玩家尚未掌握的事实（已购买/已公示的已不在 pool 中，天然不会再出现）。
 * 优先抽取「不同藏品 + 不同类型」的候选组合，避免 3 条候选全挤在同一藏品或同一类型上。
 * 支持 excludeIds（补抽替换时避开已展示事实）与 makeId（生成唯一不透明报价单 ID）。
 */
export function drawPersonalOffers(
  pool: ClueFact[],
  knowledge: Knowledge,
  venueId: VenueId,
  rng: Rng,
  count = 3,
  opts?: { excludeIds?: ReadonlySet<string>; makeId?: (index: number) => string; boxKnowledge?: BoxKnowledge },
): ClueOffer[] {
  const candidates = pool.filter(
    (f) => !knowsFact(knowledge, f, opts?.boxKnowledge) && !(opts?.excludeIds?.has(f.id) ?? false),
  );
  const shuffled = rng.shuffle(candidates);
  const picked: ClueFact[] = [];
  const usedItems = new Set<number>();
  const usedKinds = new Set<ClueKind>();

  // 第一轮：同时满足新藏品 + 新类型；第二轮：仅新藏品；第三轮：池子见底时补齐
  for (const mode of ['both', 'item', 'any'] as const) {
    for (const f of shuffled) {
      if (picked.length >= count) break;
      if (picked.includes(f)) continue;
      if (mode === 'both' && (usedItems.has(f.itemId) || usedKinds.has(f.kind))) continue;
      if (mode === 'item' && usedItems.has(f.itemId)) continue;
      picked.push(f);
      usedItems.add(f.itemId);
      usedKinds.add(f.kind);
    }
    if (picked.length >= count) break;
  }

  return picked.slice(0, count).map((f, i) => offerFromFact(f, opts?.makeId ? opts.makeId(i) : `personal-${i + 1}`, venueId));
}

/** 官方规则：珍贵线索是否还有任何玩家能提出有效加价（正在领先某条的人不能切换也不能自加价） */
export function canAnyoneBidOnClues(
  auction: ClueAuctionState,
  venueId: VenueId,
  players: { id: PlayerId; coins: Money }[],
): boolean {
  if (auction.finished) return false;
  for (const p of players) {
    if (playerLeadingLot(auction, p.id)) continue; // 正在领先某条线索 → 无法提出任何新报价
    for (const lot of auction.lots) {
      if (lot.leaderId === p.id) continue;
      if (lotMinBid(venueId, lot) <= p.coins) return true;
    }
  }
  return false;
}

/** 共享线索：优先公示「所有玩家都还不知道」的事实 */
export function drawSharedClue(pool: ClueFact[], knowers: Knowledge[], rng: Rng, boxKnowers?: (BoxKnowledge | undefined)[]): ClueFact | null {
  if (pool.length === 0) return null;
  const score = (f: ClueFact): number => knowers.reduce((s, k, i) => s + (knowsFact(k, f, boxKnowers?.[i]) ? 1 : 0), 0);
  const minScore = Math.min(...pool.map(score));
  const finalists = pool.filter((f) => score(f) === minScore);
  return rng.pick(finalists);
}

/** 珍贵线索：每种类型优先各取 1 条「知情者最少」的事实 */
export function drawPreciousLots(
  pool: ClueFact[],
  knowers: Knowledge[],
  venueId: VenueId,
  rng: Rng,
  count = 3,
  boxKnowers?: (BoxKnowledge | undefined)[],
): ClueOffer[] {
  const score = (f: ClueFact): number => knowers.reduce((s, k, i) => s + (knowsFact(k, f, boxKnowers?.[i]) ? 1 : 0), 0);
  const shuffled = rng.shuffle(pool);
  const picked: ClueFact[] = [];

  const kinds = rng.shuffle(CLUE_KINDS);
  for (const kind of kinds) {
    if (picked.length >= count) break;
    const cands = shuffled.filter((f) => f.kind === kind && !picked.includes(f));
    if (cands.length === 0) continue;
    const minScore = Math.min(...cands.map(score));
    picked.push(rng.pick(cands.filter((f) => score(f) === minScore)));
  }
  if (picked.length < count) {
    const rest = shuffled.filter((f) => !picked.includes(f)).sort((a, b) => score(a) - score(b));
    for (const f of rest) {
      if (picked.length >= count) break;
      picked.push(f);
    }
  }
  return picked.map((f, i) => offerFromFact(f, `lot-${i + 1}`, venueId));
}

/* ------------------------------ 珍贵线索竞价 ------------------------------ */

export function lotMinBid(venueId: VenueId, lot: Pick<ClueAuctionLot, 'currentBid' | 'price'>): Money {
  const step = VENUES[venueId].clueStep;
  return lot.currentBid === 0 ? lot.price : lot.currentBid + step;
}

/** 某玩家当前正在领先的线索（没有则 null） */
export function playerLeadingLot(auction: ClueAuctionState, playerId: PlayerId): ClueAuctionLot | null {
  const lot = auction.lots.find((l) => l.leaderId === playerId);
  return lot ?? null;
}

export type BidCheck = { ok: true } | { ok: false; reason: string };

export function validateClueBid(
  auction: ClueAuctionState,
  venueId: VenueId,
  playerId: PlayerId,
  lotId: string,
  amount: Money,
  coins: Money,
): BidCheck {
  if (auction.finished) return { ok: false, reason: '线索竞价已结束' };
  const lot = auction.lots.find((l) => l.id === lotId);
  if (!lot) return { ok: false, reason: '该线索不存在' };
  if (lot.leaderId === playerId) return { ok: false, reason: '你正在该线索上领先，不能对自己加价' };
  const leading = playerLeadingLot(auction, playerId);
  if (leading && leading.id !== lotId) {
    return { ok: false, reason: '你正在另一条线索上领先，领先期间不能切换' };
  }
  if (!Number.isInteger(amount)) return { ok: false, reason: '出价必须为整数金额' };
  const min = lotMinBid(venueId, lot);
  if (amount < min) return { ok: false, reason: `出价不得低于最低加价` };
  if (amount > coins) return { ok: false, reason: '出价不能超过可用硬币余额' };
  return { ok: true };
}

/**
 * 应用一次线索出价：
 * - 领先中的玩家不能切换到别的线索（校验已拦截）；
 * - 若把原领先者顶掉，原领先者的 standing 清空，可重新选择（再次出价或换一条线索）；
 * - 被顶掉的那条线索之前若有非领先的 standing，会在新报价写入时被覆盖。
 */
export function applyClueBid(
  auction: ClueAuctionState,
  venueId: VenueId,
  playerId: PlayerId,
  lotId: string,
  amount: Money,
): ClueAuctionState {
  const check = validateClueBid(auction, venueId, playerId, lotId, amount, Number.POSITIVE_INFINITY);
  if (!check.ok) return auction;

  const standing: Record<PlayerId, StandingBid | null> = { ...auction.standing };
  let displaced: PlayerId | null = null;
  const lots = auction.lots.map((l) => {
    if (l.id !== lotId) return l;
    if (l.leaderId && l.leaderId !== playerId) {
      displaced = l.leaderId;
    }
    return { ...l, currentBid: amount, leaderId: playerId };
  });
  if (displaced) {
    const old: StandingBid | null = standing[displaced] ?? null;
    if (old && old.lotId === lotId) standing[displaced] = null;
  }
  standing[playerId] = { lotId, amount };
  return { ...auction, lots, standing, events: auction.events + 1 };
}

export interface ClueAuctionWin {
  lot: ClueAuctionLot;
  winnerId: PlayerId;
  amount: Money;
}

/** 结束线索竞价：每条线索由当前领先者按其报价成交 */
export function finalizeClueAuction(auction: ClueAuctionState): ClueAuctionWin[] {
  const wins: ClueAuctionWin[] = [];
  for (const lot of auction.lots) {
    if (lot.leaderId && lot.currentBid > 0) {
      wins.push({ lot, winnerId: lot.leaderId, amount: lot.currentBid });
    }
  }
  return wins;
}

/** 线索池里剩余的事实 ID 列表（移除已消费的事实） */
export function removeFactsFromPool(pool: ClueFact[], factIds: string[]): ClueFact[] {
  if (factIds.length === 0) return pool;
  const set = new Set(factIds);
  return pool.filter((f) => !set.has(f.id));
}

export function gradeOf(kind: ClueKind): ClueGrade {
  return CLUE_GRADE_OF[kind];
}
