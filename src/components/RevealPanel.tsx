import { motion, useReducedMotion } from 'framer-motion';
import { catalogById, catalogIconUrl } from '../data/catalogItems';
import { HUMAN_ID, QUALITY_NAME } from '../engine/constants';
import { computeSettlement } from '../engine/settlement';
import { useCompactLandscape } from '../hooks/useCompactLandscape';
import { useGameStore } from '../store/gameStore';
import { fmtCompact, fmtMoney, fmtSigned } from '../utils/format';
import { Avatar } from './Avatar';

/** BID WON 揭晓面板（参考官方 Page 5）：金色铭牌 + 左侧成交价/真值/净收益与三人净收支 + 最贵藏品速览 */
export function RevealPanel() {
  const game = useGameStore((s) => s.game);
  const goSettlement = useGameStore((s) => s.goSettlement);
  const reduceMotion = useGameStore((s) => s.settings.reduceMotion);
  const prefersReducedMotion = useReducedMotion();
  const motionOff = reduceMotion || prefersReducedMotion;
  const compact = useCompactLandscape();
  const myId = game?.selfId ?? HUMAN_ID;
  if (!game) return null;

  const fa = game.finalAuction;
  const winner = fa?.winnerId ? game.players.find((p) => p.id === fa.winnerId) : undefined;
  const price = fa?.pricePaid ?? 0;
  const value = game.box.totalValue;

  const preview = computeSettlement({
    boxValue: value,
    pricePaid: price,
    winnerId: winner?.id ?? null,
    players: game.players.map((p) => ({ id: p.id, spend: p.spend, cumulativeBefore: p.cumulativeBefore, winsBefore: p.winsBefore })),
    order: game.players.map((p) => p.id),
  });
  const myRow = preview.rows.find((r) => r.playerId === myId)!;
  const winnerRow = winner ? preview.rows.find((r) => r.playerId === winner.id)! : null;
  const others = game.players.filter((p) => p.id !== winner?.id);
  const topPriced = [...game.box.items].sort((a, b) => b.value - a.value).slice(0, 3);

  return (
    <section className="panel phase-panel reveal-panel bid-won-panel" aria-label="盲盒揭晓">
      <div className={`bw-plaque${winner ? '' : ' is-unsold'}`}>
        <b>{winner ? 'BID WON' : '流拍 · UNSOLD'}</b>
        <span>{winner ? `${winner.id === myId ? '你' : winner.name} 竞得盲盒` : '无人应价 · 盲盒未成交'}</span>
      </div>

      <div className="bw-hero-card">
        <div className="bw-winner-row">
          {winner ? (
            <>
              <Avatar persona={winner.persona} size={28} text={winner.persona === 'human' && winner.id !== myId ? winner.name.slice(0, 1) : undefined} />
              <div className="bw-winner-name">
                <b>{winner.id === myId ? '你（获拍者）' : `${winner.name}（获拍者）`}</b>
                <span>{winner.id === myId ? `你的净收益 ${fmtSigned(myRow.net)}` : `获拍者净收益 ${fmtSigned(winnerRow?.net ?? 0)}`}</span>
              </div>
            </>
          ) : (
            <div className="bw-winner-name"><b>本场流拍</b><span>仅扣除入场费与已花线索费</span></div>
          )}
        </div>

        <div className="bw-two-stats">
          <div><small>成交价</small><b>{winner ? fmtCompact(price) : '¥0'}</b></div>
          <div><small>盲盒真实价值</small><b className="gold">{fmtCompact(value)}</b></div>
        </div>

        <div className="bw-net-bar">
          你的本局净收益 <b className={myRow.net >= 0 ? 'pos' : 'neg'}>{fmtSigned(myRow.net)}</b>
        </div>

        <div className="bw-others-row">
          {others.map((p) => {
            const r = preview.rows.find((x) => x.playerId === p.id)!;
            return (
              <div key={p.id} className="bw-other-chip" title={`${p.name} 分红 ${fmtMoney(r.dividend)}，净收益 ${fmtMoney(r.net)}`}>
                <Avatar persona={p.persona} size={20} text={p.persona === 'human' && p.id !== myId ? p.name.slice(0, 1) : undefined} />
                <span className={r.net >= 0 ? 'pos' : 'neg'}>{fmtCompact(r.net)}</span>
              </div>
            );
          })}
        </div>
      </div>

      {!compact ? (
        <div className="bw-top-items" aria-label="盒内最贵藏品">
          <div className="bw-top-title">本盒最贵藏品 TOP 3</div>
          {topPriced.map((it, i) => {
            const cat = catalogById(it.catalogId);
            return (
              <motion.div
                key={it.id}
                className={`bw-top-row q-${it.quality}`}
                layout="position"
                initial={motionOff ? false : { opacity: 0, x: 12, y: 4 }}
                animate={{ opacity: 1, x: 0, y: 0 }}
                transition={
                  reduceMotion
                    ? { duration: 0 }
                    : { type: 'spring', stiffness: 320, damping: 28, mass: 0.75, delay: i * 0.055 }
                }
              >
                {cat ? <img src={catalogIconUrl(cat.icon)} alt={it.name} loading="lazy" decoding="async" /> : null}
                <div className="bw-top-meta">
                  <b>{it.name}</b>
                  <span>{QUALITY_NAME[it.quality]} · {it.w}×{it.h}</span>
                </div>
                <span className="bw-top-val">{fmtCompact(it.value)}</span>
              </motion.div>
            );
          })}
        </div>
      ) : null}

      <div className="phase-actions">
        <span className="phase-status">{game.box.items.length} 件图标已在左箱展开</span>
        <button type="button" className="btn btn-primary btn-lg" onClick={() => goSettlement()}>
          结算明细 →
        </button>
      </div>
    </section>
  );
}
