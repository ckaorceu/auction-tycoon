import type { Money } from './types';

/** 每日拍卖任务（仿绝区零拍卖任务 / 限时奖励；奖励计入赛季累计硬币） */
export type TaskId = 'play' | 'clue' | 'bid' | 'win';

export interface TaskDef {
  id: TaskId;
  title: string;
  desc: string;
  target: number;
  reward: Money;
}

export const DAILY_TASK_DEFS: TaskDef[] = [
  { id: 'play', title: '完成今日拍卖', desc: '完成 1 局拍卖（任意场次，每日挑战同样计入）', target: 1, reward: 20000 },
  { id: 'clue', title: '线索猎人', desc: '单局累计购买或竞得 2 条线索', target: 2, reward: 15000 },
  { id: 'bid', title: '亮出底价', desc: '在最终拍卖中累计出价 2 次', target: 2, reward: 15000 },
  { id: 'win', title: '一锤定音', desc: '成功拍得 1 个盲盒', target: 1, reward: 30000 },
];

export const TASK_BY_ID: Record<TaskId, TaskDef> = DAILY_TASK_DEFS.reduce(
  (acc, def) => {
    acc[def.id] = def;
    return acc;
  },
  {} as Record<TaskId, TaskDef>,
);

export interface TaskState {
  /** 当前进度所属日期（YYYY-MM-DD，本地时区） */
  date: string;
  progress: Partial<Record<TaskId, number>>;
  claimed: TaskId[];
}

export function defaultTasks(date: string): TaskState {
  return { date, progress: {}, claimed: [] };
}

export function normalizeTaskState(raw: unknown, date: string): TaskState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaultTasks(date);
  const r = raw as Record<string, unknown>;
  // 保留存档内原日期（由运行时 rollTasks 在跨天时重置，保证导出/导入无损往返）
  const stateDate = typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : date;
  const progress: Partial<Record<TaskId, number>> = {};
  if (r.progress && typeof r.progress === 'object' && !Array.isArray(r.progress)) {
    for (const def of DAILY_TASK_DEFS) {
      const v = (r.progress as Record<string, unknown>)[def.id];
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) progress[def.id] = Math.floor(v);
    }
  }
  const claimed: TaskId[] = [];
  if (Array.isArray(r.claimed)) {
    for (const id of r.claimed) {
      if (typeof id === 'string' && id in TASK_BY_ID && !claimed.includes(id as TaskId)) claimed.push(id as TaskId);
    }
  }
  return { date: stateDate, progress, claimed };
}

/** 跨天（本地日期变化）自动重置每日任务进度与领取状态 */
export function rollTasks(state: TaskState, today: string): TaskState {
  return state.date === today ? state : defaultTasks(today);
}

export function addTaskProgress(state: TaskState, id: TaskId, delta: number): TaskState {
  if (delta <= 0) return state;
  const def = TASK_BY_ID[id];
  const cur = state.progress[id] ?? 0;
  const next = Math.min(def.target, cur + delta);
  if (next === cur) return state;
  return { ...state, progress: { ...state.progress, [id]: next } };
}

export function taskProgressOf(state: TaskState, id: TaskId): number {
  return Math.min(TASK_BY_ID[id].target, Math.max(0, Math.floor(state.progress[id] ?? 0)));
}

export function isTaskDone(state: TaskState, id: TaskId): boolean {
  return taskProgressOf(state, id) >= TASK_BY_ID[id].target;
}

export function isTaskClaimed(state: TaskState, id: TaskId): boolean {
  return state.claimed.includes(id);
}

export function claimableCount(state: TaskState): number {
  return DAILY_TASK_DEFS.filter((d) => isTaskDone(state, d.id) && !isTaskClaimed(state, d.id)).length;
}

/** 领取单个任务奖励：未达成或已领取返回 null */
export function claimTaskReward(state: TaskState, id: TaskId): { state: TaskState; def: TaskDef } | null {
  const def = TASK_BY_ID[id];
  if (!def || !isTaskDone(state, id) || isTaskClaimed(state, id)) return null;
  return { state: { ...state, claimed: [...state.claimed, id] }, def };
}

/** 记录一局结算对任务进度的贡献（dayKey 用于跨天滚动） */
export function applyGameToTasks(
  state: TaskState,
  input: { today: string; cluesAcquired: number; bidsUsed: number; won: boolean },
): TaskState {
  let next = rollTasks(state, input.today);
  next = addTaskProgress(next, 'play', 1);
  next = addTaskProgress(next, 'clue', input.cluesAcquired);
  next = addTaskProgress(next, 'bid', input.bidsUsed);
  if (input.won) next = addTaskProgress(next, 'win', 1);
  return next;
}
