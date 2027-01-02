import { motion } from 'framer-motion';
import { CATEGORY_NAME, MAX_ROUNDS, PERSONAS, VENUES } from '../engine/constants';
import type { PersonaId } from '../engine/types';
import { useGameStore } from '../store/gameStore';
import { fmtMoney, fmtSeed } from '../utils/format';
import { Avatar } from './Avatar';
import { useCompactLandscape } from '../hooks/useCompactLandscape';

function reduceDelay(i: number): number {
  return 0.04 + i * 0.05;
}

export function MatchScreen() {
  const game = useGameStore((s) => s.game);
  const startCluesFromMatch = useGameStore((s) => s.startCluesFromMatch);
  const compact = useCompactLandscape();
  const challengeActive = useGameStore((s) => s.challengeActive);
  if (!game) return null;

  const venue = VENUES[game.venue];
  const title = challengeActive ? '轻联机挑战' : game.mode === 'daily' ? '每日挑战' : game.mode === 'online' ? `联机第 ${game.gameNumber} 局` : game.totalGames > 0 ? `第 ${game.gameNumber} / ${game.totalGames} 局` : `第 ${game.gameNumber} 局`;

  return (
    <motion.main
      className="screen match-screen ic-match"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
    >
      <header className="match-head">
        <p className="kicker">
          {title} · 入场匹配完成 · 对局种子 #{fmtSeed(game.seed)}
        </p>
        <h1>
          {venue.name}
          {!compact ? <span className="match-venue-tag">{venue.tagline}</span> : <span className="match-venue-tag"> · {title}</span>}
        </h1>
        <p className="match-sub">
          {compact
            ? `${venue.entryFee === 0 ? '免费入场' : `入场费 ${fmtMoney(venue.entryFee)} 已缴`} · 参考 ${fmtMoney(game.box.refRange.lo)}–${fmtMoney(game.box.refRange.hi)} · 5 次出价`
            : `${venue.entryFee === 0 ? '本场免费入场' : `入场费 ${fmtMoney(venue.entryFee)} 已由四人缴纳`} · 盲盒参考区间 ${fmtMoney(game.box.refRange.lo)} – ${fmtMoney(game.box.refRange.hi)} · 最多 ${MAX_ROUNDS} 回合线索收集 + 最终拍卖 · 每人 5 次出价机会`}
        </p>
      </header>

      <section className="match-grid" aria-label="四人对局阵容">
        {game.players.map((p, i) => {
          const persona = p.persona;
          const def = p.isHuman ? null : PERSONAS[persona as PersonaId];
          const isMe = p.id === (game.selfId ?? 'you');
          return (
            <motion.article
              key={p.id}
              className={`match-card${isMe ? ' is-you' : ''}`}
              initial={{ opacity: 0, y: 24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ delay: reduceDelay(i), duration: 0.25, ease: 'easeOut' }}
            >
              <div className="match-card-top">
                <Avatar persona={persona} size={compact ? 28 : 54} text={persona === 'human' && p.id !== (game.selfId ?? 'you') ? p.name.slice(0, 1) : undefined} />
                <div>
                  <h2>
                    {p.name}
                    {p.isHuman ? <span className="tag tag-you">真人</span> : null}
                  </h2>
                  {def ? (
                    <p className="match-persona" style={{ color: def.color }}>
                      {compact ? def.typeLabel : `${def.typeLabel} · ${def.style}`}
                    </p>
                  ) : (
                    <p className="match-persona">真人玩家 · 信息不全才好玩</p>
                  )}
                </div>
              </div>
              {!compact ? (
                <p className="match-desc">
                  {def
                    ? def.desc
                    : '你只看到自己的私有线索。AI 对手只依据自身已学线索与公开估值行动，不会读取你的私有线索或盲盒真值。'}
                </p>
              ) : null}
              <dl className="match-nums">
                <div>
                  <dt>本局可用硬币</dt>
                  <dd>{fmtMoney(p.coins)}</dd>
                </div>
                <div>
                  <dt>赛季累计</dt>
                  <dd>{fmtMoney(p.cumulativeBefore)}</dd>
                </div>
                <div>
                  <dt>{p.spend.entry === 0 ? '免费入场' : '入场费'}</dt>
                  <dd>{p.spend.entry === 0 ? '¥0' : fmtMoney(p.spend.entry)}</dd>
                </div>
              </dl>
              {p.favoriteCategory && def ? (
                <p className="match-favorite">
                  {compact ? `心仪：${CATEGORY_NAME[p.favoriteCategory]} +20%` : `心仪品类：${def.name} 对「${CATEGORY_NAME[p.favoriteCategory]}」情有独钟（已知时估值 +20%）`}
                </p>
              ) : null}
              {p.isHuman && !compact ? (
                <p className="match-favorite">
                  {game.mode === 'online'
                    ? '本局使用联机独立钱包（按场次核定本金），不影响你的单机赛季累计与签到奖励。'
                    : '入场费与线索费、抢拍费实时从可用硬币扣除，成交价在获拍结算时支付；AI 对手享有场次保底资金。'}
                </p>
              ) : null}
            </motion.article>
          );
        })}
      </section>

      <div className="match-actions">
        <p className="match-note">
          {compact
            ? '藏品与真实价值全部隐藏；最多 4 回合线索收集后进入最终拍卖。'
            : `盲盒内共 ${game.box.items.length} 件藏品，编号牌先在箱下停靠栏展示；随着轮廓、品质、品类、均价等线索获取逐步在网格中定位与揭晓。接下来你将经历最多 ${MAX_ROUNDS} 回合线索收集——个人线索选购、共享线索公示与珍贵线索拍卖。`}
        </p>
        <button type="button" className="btn btn-primary btn-lg" onClick={() => startCluesFromMatch()}>
          开始鉴宝 →
        </button>
      </div>
    </motion.main>
  );
}
