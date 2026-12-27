/** 代理人授权（仿绝区零「拍卖大亨」代理人技能，仅在单机赛季模式生效；标准规则为默认） */
export type AgentSkillId = 'none' | 'wanzhou' | 'kafka' | 'pelois';

export interface AgentDef {
  id: AgentSkillId;
  name: string;
  org: string;
  skillName: string;
  desc: string;
  tag: string;
}

export const AGENT_IDS: AgentSkillId[] = ['none', 'wanzhou', 'kafka', 'pelois'];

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
};

export function normalizeAgentSkill(raw: unknown): AgentSkillId {
  return typeof raw === 'string' && raw in AGENTS ? (raw as AgentSkillId) : 'none';
}

/** 只有赛季单人局应用代理人技能；每日挑战 / 联机 / 轻联机统一使用标准规则 */
export function skillForMode(mode: string, skill: AgentSkillId): AgentSkillId {
  return mode === 'season' ? skill : 'none';
}
