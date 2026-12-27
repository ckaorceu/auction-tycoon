import { hasPassedOut } from '../engine/auction';
import { HUMAN_ID } from '../engine/constants';
import { PERSONAS } from '../engine/constants';
import type { PersonaId } from '../engine/types';
import { useGameStore } from '../store/gameStore';
import { fmtMoney, fmtSigned } from '../utils/format';
import { Avatar } from './Avatar';
import { useCompactLandscape } from '../hooks/useCompactLandscape';

/** 竞拍席：4 位玩家的硬币、累计、已花费用、出价机会与当前状态 */
export function PlayersPanel({ forceFull = false }: { forceFull?: boolean }) {
  const game = useGameStore((s) => s.game);
  const phase = useGameStore((s) => s.phase);
  const compactRaw = useCompactLandscape();
  const compact = forceFull ? false : compactRaw;
  const myId = game?.selfId ?? HUMAN_ID;
  if (!game) return null;

  const fa = game.finalAuction;
  const ca = game.clueAuction;
  const inFinal = phase === 'FINAL_AUCTION' || phase === 'REVEAL' || phase === 'SETTLEMENT';
  const actor: string | null = null;
  const winnerId = phase === 'REVEAL' || phase === 'SETTLEMENT' ? (game.settlement?.winnerId ?? fa?.winnerId ?? null) : null;

  return (
    <section className="panel players-panel" aria-label="竞拍席">
      <header className="panel-head">
        <h3>
          竞拍席<span className="panel-sub">{game.players.filter((p) => p.isHuman).length} 位真人 + {game.players.filter((p) => !p.isHuman).length} 位 AI</span>
        </h3>
      </header>
      <div className="players-list">
        {game.players.map((p) => {
          const def = p.isHuman ? null : PERSONAS[p.persona as PersonaId];
          const isActor = actor === p.id;
          const isHigh = Boolean(fa && fa.highBidderId === p.id) && inFinal && phase !== 'SETTLEMENT';
          const leadLot = ca && phase === 'CLUE_AUCTION' ? ca.lots.find((l) => l.leaderId === p.id) : undefined;
          const bidsUsed = fa ? (fa.bidsUsed[p.id] ?? 0) : 0;
          const isEarly = game.earlyBid.used && game.earlyBid.by === p.id;
          const isWinner = winnerId === p.id;
          const clueSpend = p.spend.personalClue + p.spend.preciousClue;

          return (
            <div
              key={p.id}
              className={`player-card${p.id === myId ? ' is-you' : ''}${isActor ? ' is-actor' : ''}${isHigh ? ' is-leader' : ''}${
                leadLot ? ' is-leader' : ''
              }${isWinner ? ' is-leader' : ''}`}
            >
              <Avatar persona={p.persona} size={36} text={p.persona === 'human' && p.id !== myId ? p.name.slice(0, 1) : undefined} />
              <div className="player-main">
                <div className="player-name">
                  <b>{p.id === myId ? '你' : p.name}</b>
                  {p.isHuman ? (
                    <span className="tag tag-you">真人</span>
                  ) : (
                    <span
                      className="tag persona-tag"
                      title={def!.typeLabel}
                      style={{ color: def!.color, borderColor: `${def!.color}66` }}
                    >
                      {compact ? def!.typeLabel.slice(0, 1) : def!.typeLabel}
                    </span>
                  )}
                  {isEarly ? <span className="tag tag-early">提前竞拍</span> : null}
                </div>
                <div className="player-nums">
                  <span>
                    币 <b>{fmtMoney(p.coins)}</b>
                  </span>
                  {!compact ? (
                    <span>
                      累计 <b className={p.cumulative > 0 ? 'pos' : p.cumulative < 0 ? 'neg' : ''}>{fmtSigned(p.cumulative)}</b>
                    </span>
                  ) : null}
                </div>
                {inFinal && fa ? (
                  <div className="bid-dots" title={`已用 ${bidsUsed} / ${fa.bidChances} 次出价机会`}>
                    {Array.from({ length: fa.bidChances }, (_, i) => (
                      <span key={i} className={`bid-dot${i < bidsUsed ? ' used' : ''}`} />
                    ))}
                    <span className="bid-dots-label">出价机会 {fa.bidChances - bidsUsed} / {fa.bidChances}</span>
                  </div>
                ) : (
                  <div className="player-spend">
                    已扣费用：入场 {fmtMoney(p.spend.entry)} · 线索 {fmtMoney(clueSpend)}
                    {p.spend.earlyBid > 0 ? ` · 抢拍 ${fmtMoney(p.spend.earlyBid)}` : ''}
                  </div>
                )}
              </div>
              <div className="player-badges">
                {isWinner ? <span className="tag tag-lead">获拍</span> : null}
                {!isWinner && isHigh && phase === 'FINAL_AUCTION' ? <span className="tag tag-lead">最高价</span> : null}
                {leadLot ? (
                  <span className="tag tag-lead" title={`领先【${leadLot.grade}·${leadLot.kind}】线索`}>
                    线索领先
                  </span>
                ) : null}
                {inFinal && fa && phase === 'FINAL_AUCTION' && hasPassedOut(fa, p.id) ? <span className="tag tag-out">已退出</span> : null}
                {isActor && !isHigh && !isWinner ? <span className="tag tag-turn">决策中</span> : null}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
