import {
  DAILY_TASK_DEFS,
  claimableCount,
  isTaskClaimed,
  isTaskDone,
  taskProgressOf,
} from '../engine/tasks';
import { useGameStore } from '../store/gameStore';
import { fmtMoney } from '../utils/format';
import { ModalShell } from './ModalShell';

/** 每日拍卖任务（仿绝区零「拍卖任务 / 限时奖励」）：进度 / 领取 / 一键领取 */
export function TasksModal() {
  const tasks = useGameStore((s) => s.tasks);
  const claimTask = useGameStore((s) => s.claimTask);
  const phase = useGameStore((s) => s.phase);
  const onlineActive = useGameStore((s) => s.onlineActive);
  const challengeActive = useGameStore((s) => s.challengeActive);
  const close = useGameStore((s) => s.closeModal);

  const canClaimNow =
    !onlineActive && !challengeActive && (phase === 'MENU' || phase === 'SETTLEMENT' || phase === 'SEASON_END');
  const claimable = claimableCount(tasks);
  const blocked = claimable > 0 && !canClaimNow;

  const claimAll = (): void => {
    for (const def of DAILY_TASK_DEFS) {
      if (isTaskDone(tasks, def.id) && !isTaskClaimed(tasks, def.id)) claimTask(def.id);
    }
  };

  return (
    <ModalShell title={`拍卖任务 · ${claimable > 0 ? `${claimable} 项可领` : '今日任务'}`} icon="check" onClose={close} wide>
      <div className="task-head">
        <p>
          每日 0 点刷新 · 奖励直接计入<b>赛季累计硬币</b> · 每局结算时自动写入进度
        </p>
        <button type="button" className="ic-pill-btn lime" disabled={claimable === 0 || !canClaimNow} onClick={claimAll}>
          一键领取全部{claimable > 0 ? `（${claimable}）` : ''}
        </button>
      </div>

      {blocked ? (
        <p className="task-lock" role="note">
          对局进行中，完成任务后可先继续对局，暂不可领取奖励（对局结算后立即可领）。
        </p>
      ) : null}

      <div className="task-list">
        {DAILY_TASK_DEFS.map((def) => {
          const cur = taskProgressOf(tasks, def.id);
          const done = cur >= def.target;
          const claimed = isTaskClaimed(tasks, def.id);
          const pct = Math.min(100, Math.round((cur / def.target) * 100));
          return (
            <article key={def.id} className={`task-card${done ? ' is-done' : ''}${claimed ? ' is-claimed' : ''}`}>
              <div className="task-state-col">
                <span className={`task-state${claimed ? ' is-claimed' : done ? ' is-done' : ''}`}>
                  {claimed ? '已领' : done ? '可领' : '进行中'}
                </span>
                <small>
                  {cur} / {def.target}
                </small>
              </div>
              <div className="task-main">
                <b>{def.title}</b>
                <p>{def.desc}</p>
                <div className="task-bar" aria-hidden="true">
                  <span style={{ width: `${pct}%` }} />
                </div>
                <div className="task-meta">
                  <span>奖励 {fmtMoney(def.reward)}</span>
                  <span>进度 {pct}%</span>
                </div>
              </div>
              <button
                type="button"
                className={`btn btn-sm${done && !claimed ? ' btn-primary' : ''}`}
                disabled={!done || claimed || !canClaimNow}
                onClick={() => claimTask(def.id)}
              >
                {claimed ? '已领取' : done ? (canClaimNow ? '领取' : '结算后可领') : '未完成'}
              </button>
            </article>
          );
        })}
      </div>

      <p className="task-foot">
        任务覆盖单机赛季与每日挑战（每局：完成 1 局、本局购入线索数、最终拍卖出价次数、是否获拍）。联机房与轻联机挑战不计入单机任务。
      </p>
    </ModalShell>
  );
}
