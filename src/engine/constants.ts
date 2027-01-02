import type {
  CategoryId,
  ClueGrade,
  ClueKind,
  MoneyRange,
  PersonaId,
  PlayerId,
  QualityId,
  VenueId,
} from './types';

/** 1 万 = 10,000 元 */
export const WAN = 10_000;

/** 对局与赛季基础参数 */
export const START_COINS = 3_000_000;
/** @deprecated 时间制周赛季不再限制局数；仅保留用于兼容旧存档与联机/挑战的字段默认值 */
export const SEASON_GAMES = 8;
export const MAX_ROUNDS = 4;
export const BID_CHANCES = 5;
/** 最终拍卖自由竞价总时长（30 秒，倒计时结束最高有效报价者得标） */
export const FINAL_AUCTION_DURATION_MS = 30_000;
export const HUMAN_TURN_MS = FINAL_AUCTION_DURATION_MS;
export const AI_TURN_DELAY_MS = 950;
/** 线索收集三阶段的统一阶段时限（官方规则：各阶段均有时间限制，倒计时结束自动推进） */
export const PERSONAL_CLUE_DURATION_MS = 45_000;
export const SHARED_CLUE_DURATION_MS = 25_000;
export const CLUE_AUCTION_DURATION_MS = 40_000;
/** 玩家可用余额的破产保护下限（不影响累计硬币排名） */
export const MIN_COINS_FLOOR = 1_500_000;

/** 盲盒网格：7 列 × 6 行（42 格），可容纳图鉴真实 宽×高 矩形藏品 */
export const GRID_ROWS = 6;
export const GRID_COLS = 7;
export const GRID_CELLS = GRID_ROWS * GRID_COLS;
export const ITEM_COUNT_MIN = 8;
export const ITEM_COUNT_MAX = 14;
/** 自由竞价中连续无人加价达到此次数则提前落槌（防拖沓兜底；倒计时结束同样落槌） */
export const FINAL_PASS_CLOSE_LIMIT = 4;

export const HUMAN_ID: PlayerId = 'you';

/* ------------------------------ 藏品模型常量（绝区零拍卖图鉴体系） ------------------------------ */

export const CATEGORY_IDS: CategoryId[] = ['tactical', 'industrial', 'collect', 'daily', 'jewel', 'audio'];

export const CATEGORY_NAME: Record<CategoryId, string> = {
  tactical: '战术装备',
  industrial: '工业物资',
  collect: '收藏纪念',
  daily: '日用服饰',
  jewel: '珠宝饰品',
  audio: '音像文件',
};

export const CATEGORY_GLYPH: Record<CategoryId, string> = {
  tactical: '武',
  industrial: '工',
  collect: '藏',
  daily: '用',
  jewel: '珠',
  audio: '音',
};

export const QUALITY_IDS: QualityId[] = ['C', 'B', 'A', 'S', 'Z'];

export const QUALITY_NAME: Record<QualityId, string> = {
  C: 'C 级',
  B: 'B 级',
  A: 'A 级',
  S: 'S 级',
  Z: 'Z 级',
};

export const QUALITY_FULL_NAME: Record<QualityId, string> = {
  C: 'C 级（普通）',
  B: 'B 级（精良）',
  A: 'A 级（珍稀）',
  S: 'S 级（典藏）',
  Z: 'Z 级（臻品）',
};

/** 仅作无图鉴兜底时的品质均价参考（万元）；正常估值全部走图鉴真实候选价格 */
export const QUALITY_VALUE: Record<QualityId, number> = {
  C: 1,
  B: 3,
  A: 12,
  S: 28,
  Z: 130,
};

/* ------------------------------ 线索 ------------------------------ */

/** 官方品质颜色名（来自 3.4 BidKing_Clue 原文：绿色 C / 蓝色 B / 紫色 A / 金色 S / 红色 Z） */
export const QUALITY_COLOR_NAME: Record<QualityId, string> = {
  C: '绿色',
  B: '蓝色',
  A: '紫色',
  S: '金色',
  Z: '红色',
};

export const QUALITY_COLOR_HEX: Record<QualityId, string> = {
  C: '#83bdac',
  B: '#1eb2fe',
  A: '#fd45ff',
  S: '#ffb500',
  Z: '#ff3333',
};

/** 全部线索类型（共 27 种，覆盖官方主要线索族；纯盒级聚合线索 itemId=0） */
export const CLUE_KINDS: ClueKind[] = [
  'category',
  'quality',
  'footprint',
  'identity',
  'itemValue',
  'totalCells',
  'avgCell',
  'batchFootprint',
  'batchQuality',
  'comboScan',
  'qualityFootprint',
  'categoryFootprint',
  'categoryQuality',
  'topQualityInfo',
  'maxSizeInfo',
  'topValueInfo',
  'rareCategory',
  'maxQuality',
  'qualityCells',
  'qualityCount',
  'categoryCount',
  'qualityTotal',
  'categoryTotal',
  'qualityAvg',
  'categoryAvg',
  'sizeAvgPrice',
  'avgItemPrice',
];
/** 每件藏品固定生成的 4 类基础线索；价值线索仅对盒内最高价前 3 的藏品生成 */
export const BASE_ITEM_CLUE_KINDS: ClueKind[] = ['category', 'quality', 'footprint', 'identity'];
export const ITEM_VALUE_TOP_COUNT = 3;

/** 各线索类型的默认品级（具体事实可在 buildFacts 按目标品质/强度覆盖 fact.grade） */
export const CLUE_GRADE_OF: Record<ClueKind, ClueGrade> = {
  category: 'common',
  quality: 'rare',
  footprint: 'rare',
  identity: 'epic',
  itemValue: 'rare',
  totalCells: 'rare',
  avgCell: 'epic',
  batchFootprint: 'rare',
  batchQuality: 'common',
  comboScan: 'rare',
  qualityFootprint: 'rare',
  categoryFootprint: 'common',
  categoryQuality: 'rare',
  topQualityInfo: 'rare',
  maxSizeInfo: 'rare',
  topValueInfo: 'rare',
  rareCategory: 'epic',
  maxQuality: 'common',
  qualityCells: 'rare',
  qualityCount: 'common',
  categoryCount: 'common',
  qualityTotal: 'rare',
  categoryTotal: 'rare',
  qualityAvg: 'rare',
  categoryAvg: 'rare',
  sizeAvgPrice: 'rare',
  avgItemPrice: 'rare',
};

export const CLUE_KIND_LABEL: Record<ClueKind, string> = {
  category: '品类线索',
  quality: '品质线索',
  footprint: '轮廓线索',
  identity: '完整线索',
  itemValue: '价值线索',
  totalCells: '占格线索',
  avgCell: '均价线索',
  batchFootprint: '批量轮廓',
  batchQuality: '批量品质',
  comboScan: '复合鉴别',
  qualityFootprint: '品质鉴影',
  categoryFootprint: '专类鉴影',
  categoryQuality: '品类探光',
  topQualityInfo: '顶阶情报',
  maxSizeInfo: '巨物情报',
  topValueInfo: '头筹情报',
  rareCategory: '稀类现身',
  maxQuality: '顶阶探测',
  qualityCells: '品质测绘',
  qualityCount: '品质清点',
  categoryCount: '专类清点',
  qualityTotal: '品质总账',
  categoryTotal: '专类总账',
  qualityAvg: '品质均价',
  categoryAvg: '专类均价',
  sizeAvgPrice: '定格估价',
  avgItemPrice: '全仓均价',
};

export const CLUE_GRADE_LABEL: Record<ClueGrade, string> = {
  common: '寻常',
  rare: '稀有',
  epic: '珍稀',
};

export const CLUE_GRADE_ORDER: Record<ClueGrade, number> = {
  common: 1,
  rare: 2,
  epic: 3,
};

/** AI 对珍贵线索的最高心理价位（以「线索竞价步长」为单位） */
export const CLUE_MAX_STEPS: Record<ClueGrade, number> = {
  common: 1.5,
  rare: 3,
  epic: 5,
};

/* ------------------------------ 场次 ------------------------------ */

export interface VenueDef {
  id: VenueId;
  name: string;
  code: string;
  tagline: string;
  tier: number;
  entryFee: number;
  /** 兼容保留的参考缩放系数（图鉴模式下物品真值取图鉴标价，不再乘 scale） */
  scale: number;
  refRange: MoneyRange;
  /** 盲盒投放藏品件数区间 [min, max] */
  itemCountRange: [number, number];
  /** 第 2/3/4 回合发起提前竞拍的费用 */
  earlyBidFees: Record<number, number>;
  cluePrices: Record<ClueGrade, number>;
  /** 珍贵线索每次加价步长 */
  clueStep: number;
  qualityWeights: Record<QualityId, number>;
  /** AI 强度系数（越大越激进、越会买线索） */
  aiSkill: number;
  /** 场次保底资金附加（入场时余额低于 300 万 + 此值时补足，玩家与 AI 同标准；仅影响可玩性，不影响解锁） */
  floorBonus: number;
  unlockCumulative: number;
  unlockNouveauGames: number;
  unlockText: string;
  accent: string;
}

export const VENUES: Record<VenueId, VenueDef> = {
  mass: {
    id: 'mass',
    name: '大众场',
    code: 'MASS',
    tagline: '零门槛入场，练眼力也练心态',
    tier: 1,
    entryFee: 0,
    scale: 1,
    refRange: { lo: 1_200_000, hi: 3_200_000 },
    itemCountRange: [10, 14],
    earlyBidFees: { 2: 150_000, 3: 100_000, 4: 50_000 },
    cluePrices: { common: 10_000, rare: 20_000, epic: 30_000 },
    clueStep: 30_000,
    qualityWeights: { C: 0.04, B: 0.28, A: 0.34, S: 0.28, Z: 0.06 },
    aiSkill: 0.82,
    floorBonus: 0,
    unlockCumulative: 0,
    unlockNouveauGames: 0,
    unlockText: '默认开放',
    accent: '#8a94a6',
  },
  nouveau: {
    id: 'nouveau',
    name: '新贵场',
    code: 'NOUVEAU',
    tagline: '新钱登场，信息就是筹码',
    tier: 2,
    entryFee: 200_000,
    scale: 1,
    refRange: { lo: 2_400_000, hi: 5_200_000 },
    itemCountRange: [9, 13],
    earlyBidFees: { 2: 300_000, 3: 200_000, 4: 100_000 },
    cluePrices: { common: 20_000, rare: 40_000, epic: 50_000 },
    clueStep: 50_000,
    qualityWeights: { C: 0.01, B: 0.18, A: 0.31, S: 0.36, Z: 0.14 },
    aiSkill: 1.0,
    floorBonus: 0,
    unlockCumulative: 0,
    unlockNouveauGames: 0,
    unlockText: '默认开放',
    accent: '#d9a441',
  },
  tycoon: {
    id: 'tycoon',
    name: '富豪场',
    code: 'TYCOON',
    tagline: '一锤定音，也可能一锤倾家',
    tier: 3,
    entryFee: 500_000,
    scale: 1,
    refRange: { lo: 4_800_000, hi: 9_800_000 },
    itemCountRange: [9, 12],
    earlyBidFees: { 2: 600_000, 3: 400_000, 4: 200_000 },
    cluePrices: { common: 40_000, rare: 70_000, epic: 120_000 },
    clueStep: 100_000,
    qualityWeights: { C: 0, B: 0.07, A: 0.21, S: 0.38, Z: 0.34 },
    aiSkill: 1.15,
    floorBonus: 1_500_000,
    unlockCumulative: 0,
    unlockNouveauGames: 0,
    unlockText: '默认开放',
    accent: '#b4643f',
  },
};

export const VENUE_IDS: VenueId[] = ['mass', 'nouveau', 'tycoon'];

/* ------------------------------ AI 角色 ------------------------------ */

export interface PersonaDef {
  id: PersonaId;
  name: string;
  typeLabel: string;
  style: string;
  desc: string;
  color: string;
  short: string;
}

export const PERSONAS: Record<PersonaId, PersonaDef> = {
  nangong: {
    id: 'nangong',
    name: '南宫策',
    typeLabel: '南宫型',
    style: '诈唬 · 抢拍',
    desc: '喜欢提前抢拍锁定局面，也爱在开局大额加价诈唬；有时又按兵不动，等对手耗尽机会再出手。',
    color: '#c26a4a',
    short: '南',
  },
  kafka: {
    id: 'kafka',
    name: '卡芙卡',
    typeLabel: '卡芙卡型',
    style: '快攻 · 信息流',
    desc: '前两回合大量购入个人线索，用信息优势判断是否抢拍、该出到什么价。',
    color: '#9a72d6',
    short: '卡',
  },
  conservative: {
    id: 'conservative',
    name: '秦守拙',
    typeLabel: '保守型',
    style: '稳健 · 不追高',
    desc: '出价上限只有自身估值的 75%，觉得贵就放弃，几乎不提前竞拍。',
    color: '#7096b8',
    short: '秦',
  },
  collector: {
    id: 'collector',
    name: '沈藏',
    typeLabel: '收藏家型',
    style: '偏爱 · 略追高',
    desc: '对特定品类情有独钟（估值 +20%），出价上限 95%，偶尔为心头好追高。',
    color: '#59ab89',
    short: '沈',
  },
};

export const PERSONA_IDS: PersonaId[] = ['nangong', 'kafka', 'conservative', 'collector'];

export interface PersonaParams {
  /** 最终拍卖出价上限 = 自身估值 × 该比例 */
  baseCap: number;
  /** 购线索概率（未分回合） */
  clueBuy?: number;
  clueBuyEarly?: number;
  clueBuyLate?: number;
  clueCapMult: number;
  earlyBidProbs: Record<number, number>;
  /** 南宫：空场开局大额加价（诈唬）概率 */
  bluffJumpProb: number;
  /** 南宫：前期按兵不动概率 */
  holdPassProb: number;
  /** 收藏家：心仪品类估值加成 */
  favoriteBonus: number;
  /** 收藏家：为心头好略微追高 */
  chaseProb: number;
  chaseMult: number;
  /** 初始对玩家敌意 */
  startHostility: number;
}

export const AI_PARAMS: Record<PersonaId, PersonaParams> = {
  nangong: {
    baseCap: 0.96,
    clueBuy: 0.5,
    clueCapMult: 1.15,
    earlyBidProbs: { 2: 0.45, 3: 0.32, 4: 0.22 },
    bluffJumpProb: 0.38,
    holdPassProb: 0.36,
    favoriteBonus: 0,
    chaseProb: 0,
    chaseMult: 1,
    startHostility: 0.5,
  },
  kafka: {
    baseCap: 0.92,
    clueBuyEarly: 0.95,
    clueBuyLate: 0.32,
    clueCapMult: 1.0,
    earlyBidProbs: { 2: 0.35, 3: 0.4, 4: 0.35 },
    bluffJumpProb: 0,
    holdPassProb: 0,
    favoriteBonus: 0,
    chaseProb: 0,
    chaseMult: 1,
    startHostility: 0.35,
  },
  conservative: {
    baseCap: 0.75,
    clueBuy: 0.25,
    clueCapMult: 0.65,
    earlyBidProbs: { 2: 0.02, 3: 0.03, 4: 0.04 },
    bluffJumpProb: 0,
    holdPassProb: 0,
    favoriteBonus: 0,
    chaseProb: 0,
    chaseMult: 1,
    startHostility: 0.1,
  },
  collector: {
    baseCap: 0.95,
    clueBuy: 0.45,
    clueCapMult: 0.95,
    earlyBidProbs: { 2: 0.15, 3: 0.28, 4: 0.3 },
    bluffJumpProb: 0,
    holdPassProb: 0,
    favoriteBonus: 0.2,
    chaseProb: 0.3,
    chaseMult: 1.08,
    startHostility: 0.15,
  },
};

/* ------------------------------ 成就 ------------------------------ */

export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  icon: string;
}

export const ACHIEVEMENT_DEFS: AchievementDef[] = [
  { id: 'first_profit', name: '首局获利', desc: '首次在单局结算中实现净收益为正。', icon: '🌱' },
  { id: 'big_win', name: '一锤百万', desc: '单局净赚超过 ¥100 万。', icon: '💰' },
  { id: 'bluff_buster', name: '识破诈唬', desc: '南宫型发起提前竞拍的那一局，你依然实现盈利。', icon: '🃏' },
  { id: 'zero_clue_win', name: '零线索制胜', desc: '不花一分钱买线索，仍然拍得盲盒。', icon: '🙈' },
  { id: 'dividend_master', name: '分红大师', desc: '单局获得超过 ¥50 万的超额分红。', icon: '🧧' },
  { id: 'tycoon_first_win', name: '富豪场首胜', desc: '在富豪场拍得盲盒。', icon: '👑' },
  { id: 'comeback_champion', name: '逆转夺冠', desc: '赛季最后一局开始前你不在第一名，赛季结束时却夺得冠军。', icon: '🔥' },
  { id: 'daily_done', name: '每日挑战', desc: '完成一次每日种子挑战。', icon: '📅' },
  { id: 'season_champion', name: '赛季冠军', desc: '在赛季结算中累计硬币排名第一。', icon: '🏆' },
  { id: 'stream_sniper', name: '流拍见证', desc: '见证一次无人应价的流拍。', icon: '🔨' },
  { id: 'clue_collector', name: '线索大师', desc: '单局通过购买或竞拍获得 4 条及以上线索。', icon: '🔍' },
  { id: 'all_five_win', name: '五次出价', desc: '用满 5 次出价机会并最终拍得盲盒。', icon: '🎯' },
];

export const ACHIEVEMENT_IDS: string[] = ACHIEVEMENT_DEFS.map((a) => a.id);

export const PERSON_NAME_BY_ID: Record<PlayerId, string> = {
  you: '你',
  nangong: '南宫策',
  kafka: '卡芙卡',
  conservative: '秦守拙',
  collector: '沈藏',
};

/** 回合顺序名称 */
export const PHASE_LABEL: Record<string, string> = {
  MENU: '大厅',
  MATCH: '入场匹配',
  CLUE_PERSONAL: '个人线索选购',
  CLUE_SHARED: '共享线索公示',
  CLUE_AUCTION: '珍贵线索拍卖',
  EARLY_BID: '提前竞拍锁定',
  FINAL_AUCTION: '最终拍卖',
  REVEAL: '盲盒揭晓',
  SETTLEMENT: '收益结算',
  SEASON_END: '赛季结算',
};
