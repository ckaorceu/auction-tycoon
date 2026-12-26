import { actorIdOf, hasPassedOut } from '../engine/auction';
import { HUMAN_ID, PERSONAS } from '../engine/constants';
import type { PersonaId } from '../engine/types';
import { useGameStore } from '../store/gameStore';
import { useCompactLandscape } from '../hooks/useCompactLandscape';
import { Avatar } from './Avatar';

const SEAT_COLORS = ['#e2572b', '#f2c14e', '#c45de0', '#4f8ef7'];

/** 左侧 1P~4P 圆形席位轨：资产与花费收纳进右上角「···」详情弹窗，头像旁仅保留关键状态 */
export function PlayerRail() {
  const game = useGameStore((s) => s.game);
  const phase = useGameStore((s) => s.phase);
  const openModal = useGameStore((s) => s.openModal);
  const compact = useCompactLandscape();
  const myId = game?.selfId ?? HUMAN_ID;
  if (!game) return null;

  const fa = game.finalAuction;
  const ca = game.clueAuction;
  const inFinal = phase === 'FINAL_AUCTION' || phase === 'REVEAL' || phase === 'SETTLEMENT';
  const actor = phase === 'FINAL_AUCTION' && fa && !fa.finished ? actorIdOf(fa) : null;

  return (
    <aside className="ic-seat-rail" aria-label="竞拍席席位">
      {game.players.map((p, i) => {
        const color = SEAT_COLORS[i % SEAT_COLORS.length]!;
        const def = p.isHuman ? null : PERSONAS[p.persona as PersonaId];
        const out = Boolean(inFinal && fa && hasPassedOut(fa, p.id));
        const isHigh = Boolean(inFinal && fa && fa.highBidderId === p.id && phase !== 'SETTLEMENT');
        const isActor = actor === p.id;
        const leadLot = phase === 'CLUE_AUCTION' && ca ? ca.lots.find((l) => l.leaderId === p.id) : undefined;
        const isEarly = game.earlyBid.used && game.earlyBid.by === p.id;
        const faLeft = fa ? Math.max(0, fa.bidChances - (fa.bidsUsed[p.id] ?? 0)) : null;

        let tag = '';
        if (out) tag = '已退出';
        else if (phase === 'FINAL_AUCTION') {
          const base = faLeft !== null && faLeft < (fa?.bidChances ?? 5) ? `${faLeft}次` : '';
          if (isHigh) tag = base ? `领先·${base}` : '领先';
          else if (isActor) tag = base ? `出价·${base}` : '行动中';
          else tag = base || '5次';
        } else if (isActor) tag = '决策中';
        else if (leadLot) tag = '线索领先';
        else if (isEarly) tag = '已抢拍';
        else if (!compact && def) tag = def.typeLabel;

        return (
          <div
            key={p.id}
            className={`ic-seat-node${out ? ' is-out' : ''}${isActor ? ' is-turn' : ''}`}
            style={{ ['--seat-color' as string]: color }}
          >
            <button
              type="button"
              className="ic-seat-ava-btn"
              onClick={() => openModal('players')}
              title={`${p.id === myId ? '你' : p.name} 的资产与出价详情`}
              aria-label={`查看${p.id === myId ? '你' : p.name}详情`}
            >
              <span className="ic-seat-ring">
                <Avatar persona={p.persona} size={compact ? 38 : 50} text={p.persona === 'human' && p.id !== myId ? p.name.slice(0, 1) : undefined} />
              </span>
              <span className="ic-seat-pos">{i + 1}P</span>
            </button>
            <button
              type="button"
              className="ic-seat-more"
              onClick={() => openModal('players')}
              aria-label={`${p.isHuman ? '玩家' : p.name}详情`}
              title="资产 / 累计 / 已扣费用"
            >
              ···
            </button>
            {tag ? <span className={`ic-seat-tag${out ? ' is-muted' : ''}`}>{tag}</span> : null}
          </div>
        );
      })}
      <button
        type="button"
        className="ic-rail-log-btn"
        onClick={() => openModal('logDetail')}
        title={`查看竞价日志（共 ${game.log.length} 条）`}
        aria-label="竞价日志"
      >
        <span aria-hidden="true">≡</span>
        {compact ? null : <small>日志</small>}
      </button>
    </aside>
  );
}
