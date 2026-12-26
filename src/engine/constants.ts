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
export const SEASON_GAMES = 8;
export const MAX_ROUNDS = 4;
export const BID_CHANCES = 5;
export const HUMAN_TURN_MS = 20_000;
export const AI_TURN_DELAY_MS = 850;
/** 玩家可用余额的破产保护下限（不影响累计硬币排名） */
export const MIN_COINS_FLOOR = 1_500_000;

/** 盲盒网格 */
export const GRID_ROWS = 3;
export const GRID_COLS = 4;
export const GRID_CELLS = GRID_ROWS * GRID_COLS;
export const ITEM_COUNT_MIN = 6;
export const ITEM_COUNT_MAX = 9;

export const HUMAN_ID: PlayerId = 'you';

/* ------------------------------ 藏品模型常量 ------------------------------ */

export const CATEGORY_IDS: CategoryId[] = ['painting', 'porcelain', 'jewelry', 'books', 'digital'];

export const CATEGORY_NAME: Record<CategoryId, string> = {
  painting: '油画',
  porcelain: '瓷器',
  jewelry: '珠宝',
  books: '古籍',
  digital: '数字艺术',
};

export const CATEGORY_GLYPH: Record<CategoryId, string> = {
  painting: '画',
  porcelain: '瓷',
  jewelry: '珠',
  books: '籍',
  digital: '数',
};

/* 说明：以下乘数与品质基准经过数值模拟调优，保证「已知线索能明显收窄估值区间」：
 * - 品质未知时单件上界约 189 万（新贵场），全部品质线索集齐后整盒区间可收缩约 45%~60%；
 * - 全部线索集齐后区间收缩约 85%；任意新增线索都不会让区间变宽。 */

/** 品类对价值的乘数（最小 0.92 / 最大 1.09） */
export const CATEGORY_FACTORS: Record<CategoryId, number> = {
  painting: 1.03,
  porcelain: 1.0,
  jewelry: 1.07,
  books: 0.92,
  digital: 1.09,
};

export const QUALITY_IDS: QualityId[] = ['B', 'A', 'Z', 'S'];

export const QUALITY_NAME: Record<QualityId, string> = {
  B: 'B 级',
  A: 'A 级',
  Z: 'Z 级',
  S: 'S 级',
};

export const QUALITY_FULL_NAME: Record<QualityId, string> = {
  B: 'B 级（普通）',
  A: 'A 级（精良）',
  Z: 'Z 级（珍稀）',
  S: 'S 级（传世）',
};

/** 品质基准价值（单位：万，按新贵场 scale = 1 计）：B 38 / A 60 / Z 95 / S 150 */
export const QUALITY_VALUE: Record<QualityId, number> = {
  B: 38,
  A: 60,
  Z: 95,
  S: 150,
};

/** 占格数对价值的乘数（最小 0.90 / 最大 1.10） */
export const FOOTPRINT_FACTORS: Record<1 | 2 | 4, number> = {
  1: 0.9,
  2: 1.0,
  4: 1.1,
};

/** 隐藏随机扰动区间（真值 = 基准 × 扰动，扰动 ∈ [EPS_MIN, EPS_MAX]） */
export const EPS_MIN = 0.95;
export const EPS_MAX = 1.05;

/** 未知属性的取值范围（用于估值上下界） */
export const Q_RANGE: [number, number] = [QUALITY_VALUE.B, QUALITY_VALUE.S];
export const C_RANGE: [number, number] = [CATEGORY_FACTORS.books, CATEGORY_FACTORS.digital];
export const F_RANGE: [number, number] = [FOOTPRINT_FACTORS[1], FOOTPRINT_FACTORS[4]];

/* ------------------------------ 线索 ------------------------------ */

export const CLUE_KINDS: ClueKind[] = ['category', 'quality', 'footprint'];

/** 线索品级由线索类型决定：品类=寻常，轮廓=稀有，品质=珍稀 */
export const CLUE_GRADE_OF: Record<ClueKind, ClueGrade> = {
  category: 'common',
  footprint: 'rare',
  quality: 'epic',
};

export const CLUE_KIND_LABEL: Record<ClueKind, string> = {
  category: '品类线索',
  quality: '品质线索',
  footprint: '轮廓线索',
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
  /** 价值缩放系数（新贵场 = 1） */
  scale: number;
  refRange: MoneyRange;
  /** 第 2/3/4 回合发起提前竞拍的费用 */
  earlyBidFees: Record<number, number>;
  cluePrices: Record<ClueGrade, number>;
  /** 珍贵线索每次加价步长 */
  clueStep: number;
  qualityWeights: Record<QualityId, number>;
  /** AI 强度系数（越大越激进、越会买线索） */
  aiSkill: number;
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
    tagline: '小赌怡情，练眼力也练心态',
    tier: 1,
    entryFee: 50_000,
    scale: 0.5,
    refRange: { lo: 1_400_000, hi: 3_400_000 },
    earlyBidFees: { 2: 150_000, 3: 100_000, 4: 50_000 },
    cluePrices: { common: 30_000, rare: 60_000, epic: 90_000 },
    clueStep: 30_000,
    qualityWeights: { B: 0.5, A: 0.32, Z: 0.14, S: 0.04 },
    aiSkill: 0.82,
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
    scale: 1.0,
    refRange: { lo: 3_000_000, hi: 7_000_000 },
    earlyBidFees: { 2: 300_000, 3: 200_000, 4: 100_000 },
    cluePrices: { common: 50_000, rare: 100_000, epic: 150_000 },
    clueStep: 50_000,
    qualityWeights: { B: 0.42, A: 0.32, Z: 0.18, S: 0.08 },
    aiSkill: 1.0,
    unlockCumulative: 1_000_000,
    unlockNouveauGames: 0,
    unlockText: '累计硬币达到 ¥100 万后解锁',
    accent: '#d9a441',
  },
  tycoon: {
    id: 'tycoon',
    name: '富豪场',
    code: 'TYCOON',
    tagline: '一锤定音，也可能一锤倾家',
    tier: 3,
    entryFee: 500_000,
    scale: 2.2,
    refRange: { lo: 7_000_000, hi: 15_000_000 },
    earlyBidFees: { 2: 600_000, 3: 400_000, 4: 200_000 },
    cluePrices: { common: 100_000, rare: 200_000, epic: 350_000 },
    clueStep: 100_000,
    qualityWeights: { B: 0.34, A: 0.32, Z: 0.22, S: 0.12 },
    aiSkill: 1.15,
    unlockCumulative: 3_000_000,
    unlockNouveauGames: 3,
    unlockText: '累计硬币达到 ¥300 万，且完成 3 局新贵场',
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
  { id: 'comeback_champion', name: '逆转夺冠', desc: '赛季最后一局开始前你不在第一名，最终却夺得赛季冠军。', icon: '🔥' },
  { id: 'daily_done', name: '每日挑战', desc: '完成一次每日种子挑战。', icon: '📅' },
  { id: 'season_champion', name: '赛季冠军', desc: '在 8 局赛季结算中累计硬币排名第一。', icon: '🏆' },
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
