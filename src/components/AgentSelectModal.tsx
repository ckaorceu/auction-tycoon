import { AGENT_IDS, AGENTS } from '../engine/agents';
import { useGameStore } from '../store/gameStore';
import { ModalShell } from './ModalShell';

/** 代理人授权（仿绝区零「拍卖大亨」代理人技能）：仅单机赛季生效，可随时切换，下局起生效 */
export function AgentSelectModal() {
  const agentSkill = useGameStore((s) => s.agentSkill);
  const setAgentSkill = useGameStore((s) => s.setAgentSkill);
  const close = useGameStore((s) => s.closeModal);
  const game = useGameStore((s) => s.game);
  const phase = useGameStore((s) => s.phase);
  const inGame = Boolean(game && phase !== 'MENU');

  return (
    <ModalShell title="代理人授权 · 拍卖中心" icon="users" onClose={close} wide>
      <p className="agent-note">
        选择一位常驻代理人，其专属技能只在<b>下一局单机赛季</b>生效；每日挑战、联机房间与轻联机挑战统一保持标准竞拍规则，保证对局公平。
      </p>

      <div className="agent-grid">
        {AGENT_IDS.map((id) => {
          const def = AGENTS[id];
          const on = agentSkill === id;
          return (
            <article key={id} className={`agent-card${on ? ' is-on' : ''}`}>
              <header>
                <span className="agent-tag">{def.tag}</span>
                <span className="agent-org">{def.org}</span>
              </header>
              <div className="agent-name-row">
                <b>{def.name}</b>
                <em>{def.skillName}</em>
              </div>
              <p className="agent-desc">{def.desc}</p>
              <button
                type="button"
                className={`ic-pill-btn${on ? ' lime' : ''}`}
                aria-pressed={on}
                onClick={() => setAgentSkill(id)}
              >
                {on ? '已启用 ✓' : '启用授权'}
              </button>
            </article>
          );
        })}
      </div>

      {inGame ? <p className="agent-foot">当前对局进行中：更换授权不会改变本局已生效的技能与线索，自下一局入场起生效。</p> : null}
      <p className="agent-foot">标准授权下与以往规则完全一致；代理人技能不写入侧写档案，也不影响联机钱包与每日挑战。</p>
    </ModalShell>
  );
}
