/**
 * 引擎层公共类型：全部为可 JSON 序列化的纯数据，不含任何 DOM / 随机副作用。
 * 金额单位统一为「元」（整数）。
 */

export type Money = number;

export type VenueId = 'mass' | 'nouveau' | 'tycoon';
export type CategoryId = 'tactical' | 'industrial' | 'collect' | 'daily' | 'jewel' | 'audio';
/** 官方五档品质，从低到高：C < B < A < S < Z */
export type QualityId = 'C' | 'B' | 'A' | 'S' | 'Z';
/**
 * 线索类型（对齐绝区零 3.4「拍卖大亨」BidKing_Clue 官方线索族）：
 * - 单品基础：品类 / 品质 / 轮廓位置 / 完整信息 / 精确价值 / 总占格 / 全仓格价
 * - 批量与复合：批量轮廓 / 批量品质 / 复合属性（品质+轮廓、轮廓+类型等）
 * - 条件筛选：品质鉴影 / 专类鉴影 / 品类探光 / 顶阶（最高品质）/ 巨物（最大占格）/ 头筹（最高价值）/ 稀类现身
 * - 聚合账本：顶阶探测 / 品质测绘 / 品质清点 / 专类清点 / 品质总账 / 专类总账 / 品质均价 / 专类均价 / 定格估价 / 全仓均价
 */
export type ClueKind =
  | 'category'
  | 'quality'
  | 'footprint'
  | 'identity'
  | 'itemValue'
  | 'totalCells'
  | 'avgCell'
  | 'batchFootprint'
  | 'batchQuality'
  | 'comboScan'
  | 'qualityFootprint'
  | 'categoryFootprint'
  | 'categoryQuality'
  | 'topQualityInfo'
  | 'maxSizeInfo'
  | 'topValueInfo'
  | 'rareCategory'
  | 'maxQuality'
  | 'qualityCells'
  | 'qualityCount'
  | 'categoryCount'
  | 'qualityTotal'
  | 'categoryTotal'
  | 'qualityAvg'
  | 'categoryAvg'
  | 'sizeAvgPrice'
  | 'avgItemPrice';

/** 线索可揭示的藏品属性（itemSize = 仅占格数不定位；footprint = 位置与宽×高轮廓） */
export type ClueAttr = 'category' | 'quality' | 'footprint' | 'identity' | 'itemValue' | 'itemSize';
export type ClueGrade = 'common' | 'rare' | 'epic';
export type PersonaId = 'nangong' | 'kafka' | 'conservative' | 'collector';
/** 玩家 ID：真人固定为 'you'，三名 AI 使用其 PersonaId */
export type PlayerId = string;
export type GameMode = 'season' | 'daily' | 'online';

export type Phase =
  | 'MENU'
  | 'MATCH'
  | 'CLUE_PERSONAL'
  | 'CLUE_SHARED'
  | 'CLUE_AUCTION'
  | 'EARLY_BID'
  | 'FINAL_AUCTION'
  | 'REVEAL'
  | 'SETTLEMENT'
  | 'SEASON_END';

export interface MoneyRange {
  lo: Money;
  hi: Money;
}

/* ------------------------------ 盲盒 ------------------------------ */

export interface BoxItem {
  /** 盒内藏品编号，从 1 开始，即线索中的「N 号藏品」 */
  id: number;
  /** 图鉴物资 ID */
  catalogId: number;
  /** 物资真实名称 */
  name: string;
  category: CategoryId;
  quality: QualityId;
  /** 占用的格子索引（按行优先编号：index = row * GRID_COLS + col） */
  cells: number[];
  /** 宽（横向格数）与高（纵向格数） */
  w: number;
  h: number;
  /** 占格总数 w × h */
  size: number;
  /** 隐藏真实价值（元）= 图鉴标准价格 */
  value: Money;
}

export interface ClueFact {
  /** `${itemId}:${kind}`（带参数的批量/聚合事实允许追加 `:param` 后缀保证唯一） */
  id: string;
  kind: ClueKind;
  grade: ClueGrade;
  /** 主目标藏品编号；纯盒级线索为 0 */
  itemId: number;
  /** 批量/筛选/条件目标线索在生成时确定的目标藏品编号列表（仅服务端/单机池可见，永不下发给未购买者） */
  targetIds?: number[];
  /** 复合线索额外揭示的属性组合（缺省时按 kind 默认单属性） */
  attrs?: ClueAttr[];
  /** 品质参数（品质鉴影 / 品质测绘 / 品质清点 / 品质总账 / 品质均价等） */
  paramQuality?: QualityId;
  /** 品类参数（专类鉴影 / 品类探光 / 专类清点 / 专类总账 / 专类均价等） */
  paramCategory?: CategoryId;
  /** 精确占格参数（定格估价·一格/两格/四格/六格） */
  paramSize?: number;
  /** 官方线索名（如「全仓格价」「金色总账」「定格估价·两格」） */
  title?: string;
  /** 官方购买前预览文案（PreviewDesc，未知数值以 ? 表示） */
  preview?: string;
  /** 官方风格星级展示（3~6 星） */
  stars?: number;
}

export interface BlindBox {
  venue: VenueId;
  seed: number;
  items: BoxItem[];
  totalValue: Money;
  refRange: MoneyRange;
  /** 盲盒内全部可被线索揭示的事实（基础单品事实 + 官方多目标/聚合/复合线索事实池） */
  facts: ClueFact[];
}

/* ------------------------------ 线索 ------------------------------ */

export interface ItemKnowledge {
  category?: CategoryId;
  quality?: QualityId;
  cells?: number[];
  size?: number;
  /** 已知精确宽×高（轮廓线索定位后） */
  w?: number;
  h?: number;
  /** 完整身份线索直接揭示图鉴 ID */
  catalogId?: number;
  /** 价值线索直接揭示精确价格（不揭示名称与图鉴 ID） */
  exactPrice?: Money;
}
/** 某玩家对盒内各藏品的已知信息（键为藏品编号） */
export type Knowledge = Record<number, ItemKnowledge>;

/** 一组藏品（同品质 / 同品类）的聚合统计知识 */
export interface GroupStatKnowledge {
  /** 件数 */
  count?: number;
  /** 总占格数 */
  totalCells?: number;
  /** 总价值（元） */
  totalValue?: Money;
  /** 平均单件价值（元，四舍五入到整数） */
  avgPrice?: Money;
}

/** 盒级聚合线索的已知结果（均价 / 占格 / 件数 / 总账 / 最高品质等，按玩家严格隔离） */
export interface BoxKnowledge {
  /** 全盒藏品合计占格数（0..42） */
  totalCells?: number;
  /** 全盒占格每格的均价（元，四舍五入到整数） */
  avgCellPrice?: Money;
  /** 全仓平均单件价值（元，四舍五入到整数） */
  avgItemPrice?: Money;
  /** 本场藏品的最高品质 */
  maxQuality?: QualityId;
  /** 按品质（C/B/A/S/Z）记录的聚合统计 */
  qualityStats?: Partial<Record<QualityId, GroupStatKnowledge>>;
  /** 按品类记录的聚合统计 */
  categoryStats?: Partial<Record<CategoryId, GroupStatKnowledge>>;
  /** 按精确占格数（1/2/4/6）记录的平均单件价值 */
  sizeAvgPrice?: Record<number, Money>;
}

export interface ClueOffer {
  /** 本次出现的线索报价单 ID（`factId#来源`），仅作 UI key 与去重 */
  id: string;
  factId: string;
  kind: ClueKind;
  grade: ClueGrade;
  /** 个人线索售价 / 珍贵线索起拍价（元） */
  price: Money;
  /** 联机可选：该候选已被其他玩家抢先买走（服务端投影标记） */
  soldOut?: boolean;
  /** 官方线索名（公开可见，如「金色鉴影」「专类总账」） */
  title?: string;
  /** 官方购买前预览说明（公开可见，具体数值以 ? 表示，不含目标藏品编号） */
  preview?: string;
  /** 官方风格星级（公开可见） */
  stars?: number;
}

export interface ClueAuctionLot extends ClueOffer {
  /** 0 表示尚无人出价 */
  currentBid: Money;
  leaderId: PlayerId | null;
}

export interface StandingBid {
  lotId: string;
  amount: Money;
}

export interface ClueAuctionState {
  lots: ClueAuctionLot[];
  /** 每位玩家至多保持 1 条有效报价；被超过后清空为 null */
  standing: Record<PlayerId, StandingBid | null>;
  /** 已发生的出价事件数（用于封顶，防死循环） */
  events: number;
  /** 连续无新报价的 AI 竞价检查轮数（≥ 2 时自动结束竞价，防卡死） */
  quietRounds?: number;
  /** 已推进的自动竞价节拍数（用于随机流派生与最大轮数兜底） */
  ticks?: number;
  finished: boolean;
}

/* ------------------------------ 最终拍卖 ------------------------------ */

export interface FinalAuctionState {
  startPrice: Money;
  /** 当前最高价（无人出价时等于起拍价） */
  currentPrice: Money;
  highBidderId: PlayerId | null;
  /** 座位顺序（固定 4 人） */
  order: PlayerId[];
  /** 自由竞价模式下为兼容保留字段；不再按 turnIndex 限制谁可出价 */
  turnIndex: number;
  /** 每位玩家个人最高有效出价（用于 1st~4th 报价榜展示） */
  bestBids?: Record<PlayerId, Money>;
  bidsUsed: Record<PlayerId, number>;
  /** 每位玩家每局出价机会上限（5） */
  bidChances: number;
  /** 自上一次有效出价以来主动放弃本轮出价的可行动者人数 */
  consecutivePasses: number;
  /** 主动退出本场最终竞价（不再参与本件盲盒出价）的玩家列表 */
  passedOut?: PlayerId[];
  totalBids: number;
  finished: boolean;
  winnerId: PlayerId | null;
  /** 实际成交价；流拍为 0 */
  pricePaid: Money;
}

/* ------------------------------ 玩家 / 对局 ------------------------------ */

export interface SpendBreakdown {
  entry: Money;
  personalClue: Money;
  preciousClue: Money;
  earlyBid: Money;
}

export interface GamePlayer {
  id: PlayerId;
  name: string;
  persona: PersonaId | 'human';
  isHuman: boolean;
  /** 当前可用硬币余额（已扣除本局已花费用） */
  coins: Money;
  /** 本局开始时的赛季累计硬币 */
  cumulativeBefore: Money;
  /** 实时累计硬币（结算前等于 cumulativeBefore） */
  cumulative: Money;
  winsBefore: number;
  /** 本局各项花费 */
  spend: SpendBreakdown;
  /** AI 对玩家的敌意（0..1），仅影响抬价倾向 */
  hostility: number;
  /** 本局通过购买 / 竞得获得的线索数量（不含共享线索） */
  cluesAcquired: number;
  /** 收藏家型专爱心仪品类 */
  favoriteCategory?: CategoryId;
  /** 代理人「佩洛伊斯·免费线索」剩余免扣费次数（仅赛季单人玩家，其他玩家/模式缺省） */
  freeClueCredits?: number;
}

export interface LogEntry {
  id: number;
  kind: LogKind;
  text: string;
  round?: number;
}

export type LogKind =
  | 'system'
  | 'clue'
  | 'bid'
  | 'pass'
  | 'early'
  | 'gavel'
  | 'settle'
  | 'bluff'
  | 'human'
  | 'dividend';

export interface EarlyBidState {
  used: boolean;
  by: PlayerId | null;
  round: number;
  fee: Money;
  /** 提前竞拍附赠的私人线索（内容仅发起者可见） */
  extraClue: { factId: string; kind: ClueKind; text: string } | null;
}

export interface PersonalOffersState {
  offers: ClueOffer[];
  boughtOfferId: string | null;
}

export interface SharedClueState {
  factId: string;
  kind: ClueKind;
  text: string;
  /** 官方线索名（公开，如「翠光显形」「红色总账」） */
  title?: string;
  /** 官方预览说明模板（带 ?，公开） */
  preview?: string;
  /** 官方线索品级（公开） */
  grade?: ClueGrade;
  /** 官方星级展示（公开） */
  stars?: number;
}

/** 线索来源（用于「线索原文档案」标注） */
export type OwnedClueSource = 'personal' | 'shared' | 'precious' | 'early' | 'agent' | 'steal';

/** 玩家已获得的一条线索原文记录（按玩家严格隔离，联机只下发本人那份） */
export interface OwnedClueEntry {
  factId: string;
  kind: ClueKind;
  title?: string;
  stars?: number;
  text: string;
  source: OwnedClueSource;
  round: number;
}

export interface SettlementRow {
  playerId: PlayerId;
  entryFee: Money;
  personalClue: Money;
  preciousClue: Money;
  earlyBidFee: Money;
  clueSpend: Money;
  pricePaid: Money;
  boxValue: Money;
  dividend: Money;
  net: Money;
}

export interface SettlementResult {
  winnerId: PlayerId | null;
  pricePaid: Money;
  boxValue: Money;
  /** 成交价超出身价的部分（用于未获拍者分红） */
  excess: Money;
  /** 每位未获拍玩家的基础分红 */
  dividendBase: Money;
  flow: 'sold' | 'unsold';
  rows: SettlementRow[];
  /** 名次（按本局后累计硬币排序） */
  rankAfter: PlayerId[];
}

export interface SettlementInput {
  boxValue: Money;
  pricePaid: Money;
  winnerId: PlayerId | null;
  players: { id: PlayerId; spend: SpendBreakdown; cumulativeBefore: Money; winsBefore?: number }[];
  /** 座位顺序（用于分配除不尽的分红余数） */
  order: PlayerId[];
}

/* ------------------------------ 赛季 ------------------------------ */

export interface SeasonPlayer {
  id: PlayerId;
  persona: PersonaId | 'human';
  isHuman: boolean;
  cumulative: Money;
  wins: number;
  /** 已参与的赛季对局数 */
  gamesPlayed: number;
}

export interface GameResultSummary {
  gameNumber: number;
  venue: VenueId;
  mode: GameMode;
  winnerId: PlayerId | null;
  boxValue: Money;
  pricePaid: Money;
  humanNet: Money;
  earlyBidderId: PlayerId | null;
  earlyBidderPersona: PersonaId | null;
  nets: Record<PlayerId, Money>;
  rankAfter: PlayerId[];
}

export interface SeasonState {
  seasonId: number;
  seasonSeed: number;
  gamesPlayed: number;
  /** 赛季开始 / 结束时间戳（毫秒）：时间制周赛季，每周一 00:00（本地时间）开启，持续 7 天 */
  startsAt: number;
  endsAt: number;
  venueGames: Record<VenueId, number>;
  players: Record<PlayerId, SeasonPlayer>;
  results: GameResultSummary[];
  /** 本季签到与每日任务补贴累计（计入玩家累计硬币，单独统计以便复盘对局盈亏） */
  subsidy: Money;
  /** 最近一局开始前玩家的名次（每局开局前刷新；赛季结束时即最后一局开始前，用于「逆转夺冠」） */
  rankBeforeFinalGame: number | null;
  cumulativeBeforeFinalGame: Record<PlayerId, Money> | null;
}

/** 跨赛季保留的荣誉记录（开新赛季不清空，完整重置存档时清空） */
export interface SeasonHonors {
  seasonsPlayed: number;
  championships: number;
  championSeasons: number[];
}

/** 单个玩家的跨赛季累计硬币统计（赛季结算时累加，完整重置存档时清空） */
export interface CareerPlayerStats {
  /** 历届已结算赛季的累计硬币之和 */
  cumulative: Money;
  /** 已结算赛季数 */
  seasons: number;
  /** 赛季冠军次数（赛季结算累计硬币第一） */
  titles: number;
  /** 跨赛季胜场（单局获拍） */
  wins: number;
  /** 跨赛季参赛局数 */
  gamesPlayed: number;
}

/** 跨赛季硬币累积总榜 */
export interface CareerStats {
  players: Record<PlayerId, CareerPlayerStats>;
  /** 最近一次计入历史总榜的赛季编号（同一赛季重复结算不会重复累加） */
  lastSeasonId: number;
}

export interface DailyState {
  /** 最近一次完成的每日挑战日期（YYYY-MM-DD） */
  lastDate: string | null;
  lastNet: Money | null;
  bestNet: Money | null;
  plays: number;
}

export interface Settings {
  muted: boolean;
  reduceMotion: boolean;
  /** 上帝模式：仅单机赛季/每日挑战生效，全知盲盒并拥有充足硬币（联机与挑战榜不生效） */
  godMode: boolean;
}

export interface BestRecord {
  cumulative: Money;
  seasonId: number;
  achievedAt: number;
}

/* ------------------------------ AI 观察 ------------------------------ */

export interface ClueMarketLotView {
  id: string;
  kind: ClueKind;
  grade: ClueGrade;
  /** 当前领先者是否为真人（多真人联机房不依赖固定 humanId） */
  leaderIsHuman?: boolean;
  currentBid: Money;
  minBid: Money;
  leaderId: PlayerId | null;
  price: Money;
}

export interface ClueMarketView {
  lots: ClueMarketLotView[];
  /** 自己当前保持有效报价且领先的线索（null 表示没有领先中的报价） */
  myLeadingLotId: string | null;
  myLeadingAmount: Money;
}

export interface FinalAuctionView {
  startPrice: Money;
  currentPrice: Money;
  highBidderId: PlayerId | null;
  nextMinBid: Money;
  totalBids: Money;
  consecutivePasses: number;
  totalPassesAllowed: number;
  bidsUsed: Record<PlayerId, number>;
  bidChances: number;
  playerCoins: Record<PlayerId, Money>;
  playerCumulative: Record<PlayerId, Money>;
  highBidderIsHuman: boolean;
}

/**
 * AI 的全部可见信息。类型层面不包含盲盒真值、盲盒藏品、他人私有线索、线索对应的具体藏品编号。
 * AI 的估值只依赖 venue / itemCount / refRange / 自身 knowledge。
 */
export interface AiObservation {
  selfId: PlayerId;
  persona: PersonaId;
  venue: VenueId;
  round: number;
  itemCount: number;
  refRange: MoneyRange;
  knowledge: Knowledge;
  coins: Money;
  cumulative: Money;
  cumulativeRank: number;
  playerCount: number;
  aiSkill: number;
  startPrice: Money;
  clueStep: Money;
  earlyBidUsed: boolean;
  earlyBidFee: Money | null;
  earlyBidAffordable: boolean;
  favoriteCategory?: CategoryId;
  hostility: number;
  ownCluesAcquired: number;
  /** 本局已花在线索上的硬币（个人线索 + 珍贵线索） */
  clueSpend: Money;
  /** 本局线索预算上限（按场次与性格给定的软预算，避免 AI 把资金都压在线索上） */
  clueBudget: Money;
  /** 该 AI 自己已掌握的盒级聚合线索（均价 / 占格 / 总账 / 件数 / 最高品质等） */
  ownBoxKnowledge?: BoxKnowledge;
  humanId: PlayerId;
  personalOffers?: { id: string; kind: ClueKind; grade: ClueGrade; price: Money }[];
  clueMarket?: ClueMarketView;
  finalAuction?: FinalAuctionView;
}
