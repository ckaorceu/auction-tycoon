import type { CheckinState } from '../engine/checkin';
import type { AgentSkillId } from '../engine/agents';
import type { DexState } from '../engine/dex';
import type { TaskState } from '../engine/tasks';
import type {
  BestRecord,
  CareerStats,
  BoxKnowledge,
  OwnedClueEntry,
  DailyState,
  GameMode,
  Knowledge,
  LogEntry,
  MoneyRange,
  Phase,
  PlayerId,
  SeasonHonors,
  Settings,
  SeasonState,
} from '../engine/types';
import type {
  BlindBox,
  ClueAuctionState,
  ClueFact,
  ClueOffer,
  EarlyBidState,
  FinalAuctionState,
  GamePlayer,
  PersonaId,
  SettlementResult,
  SharedClueState,
  VenueId,
} from '../engine/types';

/** 一局对局的完整运行时状态（可 JSON 序列化） */
export interface PersistedGame {
  mode: GameMode;
  venue: VenueId;
  seed: number;
  /** 本局在赛季中的序号（每日挑战固定为 1）；时间制赛季不设总局数上限，totalGames=0 表示不限 */
  gameNumber: number;
  totalGames: number;
  lineup: PersonaId[];
  box: BlindBox;
  /** 尚未被消费的线索事实池 */
  pool: ClueFact[];
  round: number;
  players: GamePlayer[];
  knowledge: Record<PlayerId, Knowledge>;
  /** 各玩家已掌握的盒级聚合线索（均价 / 总占格数），键为玩家 ID */
  boxKnowledge?: Record<PlayerId, BoxKnowledge>;
  /** 各玩家已获得的线索原文档案（私有；联机投影仅下发本人键） */
  clueJournal?: Record<PlayerId, OwnedClueEntry[]>;
  /** 当前展示者的估值区间（带单调包络，只缩不扩；仅本人视图有效） */
  estRange?: MoneyRange;
  earlyBid: EarlyBidState;
  personal: { offers: ClueOffer[]; boughtOfferId: string | null; boughtOfferIds?: string[] };
  shared: SharedClueState | null;
  clueAuction: ClueAuctionState | null;
  finalAuction: FinalAuctionState | null;
  /** 玩家回合倒计时截止时间戳（毫秒）；非玩家回合为 null */
  turnDeadline: number | null;
  /** 线索收集三阶段（个人/公共/珍贵）的阶段截止时间；联机由服务端下发 */
  phaseDeadline?: number | null;
  /** 最终拍卖已推进的步数（同时作为 AI 随机流标签） */
  stepCount: number;
  log: LogEntry[];
  logSeq: number;
  settlement: SettlementResult | null;
  startedAt: number;
  /** 本局是否已写入赛季/每日统计（幂等保护） */
  recorded: boolean;
  /** 联机模式：当前观看者自己的座位玩家 ID（单机为空，回退 HUMAN_ID） */
  selfId?: PlayerId;
  /** 联机模式：已购入个人线索的预计算展示文本（服务端投影专用，避免下发完整线索事实） */
  onlineBoughtText?: string;
  /** 本局生效的代理人授权（仅单机赛季；缺省为标准规则） */
  agentSkill?: AgentSkillId;
  /** 本局是否由上帝模式开启（单机：全知 + 充足硬币 + 精确估值） */
  godMode?: boolean;
}

export interface SaveData {
  version: number;
  savedAt: number;
  phase: Phase;
  season: SeasonState;
  game: PersistedGame | null;
  daily: DailyState;
  achievements: Record<string, number>;
  best: BestRecord | null;
  settings: Settings;
  /** 每日签到状态（跨赛季保留，仅完整重置存档时清空） */
  checkin: CheckinState;
  /** 藏品图鉴收录（跨赛季保留，仅完整重置存档时清空） */
  dex: DexState;
  /** 每日拍卖任务进度（本地日期变更自动重置） */
  tasks: TaskState;
  /** 常驻代理人授权（仅下局单机赛季生效） */
  agentSkill: AgentSkillId;
  /** 跨赛季荣誉（赛季数、夺冠次数与夺冠赛季） */
  honors: SeasonHonors;
  /** 跨赛季硬币累积总榜（每季结算累加，完整重置存档清空） */
  career: CareerStats;
}

export type ToastTone = 'info' | 'gold' | 'danger';

export interface Toast {
  id: number;
  text: string;
  tone: ToastTone;
}

export type ModalKind =
  | null
  | 'clues'
  | 'achievements'
  | 'rules'
  | 'confirmReset'
  | 'checkin'
  | 'saves'
  | 'settings'
  | 'valDetail'
  | 'logDetail'
  | 'settleDetail'
  | 'players'
  | 'catalog'
  | 'tasks'
  | 'agents'
  | 'leaderboard'
  | 'download';

export const DEFAULT_SETTINGS: Settings = { muted: false, reduceMotion: false, godMode: false };
