/** 代理人授权（仿绝区零「拍卖大亨」12 位竞拍人专属技能，仅在单机赛季模式生效；标准规则为默认） */
export type AgentSkillId =
  | 'none'
  | 'wanzhou'
  | 'kafka'
  | 'pelois'
  | 'yeshunguang'
  | 'ya'
  | 'remiel'
  | 'nike'
  | 'fione'
  | 'severian'
  | 'vivian'
  | 'nangongyu'
  | 'ellen';

export interface AgentDef {
  id: AgentSkillId;
  name: string;
  org: string;
  skillName: string;
  desc: string;
  tag: string;
}

export const AGENT_IDS: AgentSkillId[] = [
  'none',
  'wanzhou',
  'kafka',
  'pelois',
  'yeshunguang',
  'ya',
  'remiel',
  'nike',
  'fione',
  'severian',
  'vivian',
  'nangongyu',
  'ellen',
];

export const AGENTS: Record<AgentSkillId, AgentDef> = {
  none: {
    id: 'none',
    name: '标准授权',
    org: 'AUCTION CENTER',
    skillName: '标准规则',
    desc: '不携带代理人特权，按拍卖中心基础规则进行四人竞拍。',
    tag: 'STD',
  },
  wanzhou: {
    id: 'wanzhou',
    name: '挽昼',
    org: 'HIGH-GRADE CLUES',
    skillName: '高阶线索',
    desc: '个人线索选购阶段不会刷新 3★ 以下线索：每次 3 条候选均为 4★ 及以上（线索池见底时按剩余线索补齐）。',
    tag: 'INFO',
  },
  kafka: {
    id: 'kafka',
    name: '卡芙卡',
    org: 'Z-CLASS DETECT',
    skillName: 'Z 级检测',
    desc: '第 1 回合开始时获知本盒 Z 级藏品的总数量（可能为 0 件），该情报直接计入估值与全仓账簿。',
    tag: 'SCAN',
  },
  pelois: {
    id: 'pelois',
    name: '佩洛伊斯',
    org: 'FREE CLUES',
    skillName: '免费线索',
    desc: '每局前 3 次个人线索购买不扣硬币，未使用次数可留到后续回合（每回合仍限购 1 条）。',
    tag: 'FREE',
  },
  yeshunguang: {
    id: 'yeshunguang',
    name: '叶瞬光',
    org: 'CATEGORY REVEAL',
    skillName: '品类揭示',
    desc: '第 1、2、3 回合开始时，各随机选择 1 种不重复品类，显示该品类全部藏品的轮廓与品质，并告知所选品类。',
    tag: 'INFO',
  },
  ya: {
    id: 'ya',
    name: '星见雅',
    org: 'STAGED REVEAL',
    skillName: '分轮显形',
    desc: '第 1、2、3 回合开始时，依次显示全部 C 级、B 级、A 级藏品的轮廓与品质（不覆盖 S 级与 Z 级）。',
    tag: 'STAGE',
  },
  remiel: {
    id: 'remiel',
    name: '蕾米埃尔',
    org: 'QUALITY SCAN',
    skillName: '品质全显',
    desc: '第 4 回合开始时，一次性显示全部藏品的品质；若对局提前抢拍结束则无法触发。',
    tag: 'LATE',
  },
  nike: {
    id: 'nike',
    name: '妮可',
    org: 'OUTLINE PEEK',
    skillName: '轮廓透视',
    desc: '第 1、2 回合各随机选 1 种品类，显示该品类全部藏品的品质与品类信息；第 4 回合显示所有已获知品质藏品的轮廓。',
    tag: 'PEEK',
  },
  fione: {
    id: 'fione',
    name: '菲欧妮',
    org: 'EXTRA CLUES',
    skillName: '额外线索',
    desc: '第 1 回合个人线索可额外购买 1 条（正常扣费，共可购 2 条）；第 2–4 回合每次成功发起提前竞拍，额外获得 2 条随机线索。',
    tag: 'BID',
  },
  severian: {
    id: 'severian',
    name: '赛维里安',
    org: 'EXTRA REVEAL',
    skillName: '额外揭示',
    desc: '每次在珍贵线索拍卖中拍得线索时，额外随机显示 2 件藏品的完整信息（含名称、品质、品类、轮廓与价值）。',
    tag: 'REVEAL',
  },
  vivian: {
    id: 'vivian',
    name: '薇薇安',
    org: 'CLUE STEAL',
    skillName: '线索窃取',
    desc: '第 2、3 回合个人选购结束后，各随机获得一位其他玩家的一条线索结果（不含公共线索）。',
    tag: 'STEAL',
  },
  nangongyu: {
    id: 'nangongyu',
    name: '南宫羽',
    org: 'VALUABLE SCAN',
    skillName: '贵重检测',
    desc: '第 1 回合开始时，显示「珠宝饰品」与「收藏纪念」两个品类全部藏品的轮廓。',
    tag: 'SCAN',
  },
  ellen: {
    id: 'ellen',
    name: '艾莲',
    org: 'COLLECT FOCUS',
    skillName: '收藏揭示',
    desc: '第 1 回合获知「收藏纪念」类藏品总数；第 2 回合显示其轮廓；第 3 回合显示其品质与品类；第 4 回合随机显示该类 1/3 藏品的完整信息。',
    tag: 'FOCUS',
  },
};

export function normalizeAgentSkill(raw: unknown): AgentSkillId {
  return typeof raw === 'string' && raw in AGENTS ? (raw as AgentSkillId) : 'none';
}

/** 只有赛季单人局应用代理人技能；每日挑战 / 联机 / 轻联机统一使用标准规则 */
export function skillForMode(mode: string, skill: AgentSkillId): AgentSkillId {
  return mode === 'season' ? skill : 'none';
}

/** 每回合个人线索可购条数：菲欧妮第 1 回合额外 +1（共 2 条），其余情况每人每回合 1 条 */
export function personalClueLimit(skill: AgentSkillId, round: number): number {
  return skill === 'fione' && round === 1 ? 2 : 1;
}
