import { motion } from 'framer-motion';
import type { CSSProperties } from 'react';
import {
  ACHIEVEMENT_DEFS,
  HUMAN_ID,
  PERSONAS,
  PERSON_NAME_BY_ID,
  VENUES,
  VENUE_IDS,
  type VenueDef,
} from '../engine/constants';
import { CHECKIN_CYCLE_TOTAL, canCheckin, previewNextCheckin } from '../engine/checkin';
import { dailySeed, dateKey } from '../engine/rng';
import { coinsForPlayer, rankSeasonPlayers, venueUnlockStatus } from '../engine/season';
import type { PersonaId, VenueId } from '../engine/types';
import { useGameStore } from '../store/gameStore';
import { isNativeApp, useLandscapeMode } from '../hooks/useLandscapeMode';
import { useCompactLandscape } from '../hooks/useCompactLandscape';
import { fmtMoney, fmtSeed, fmtSigned } from '../utils/format';
import { Avatar } from './Avatar';

const AI_STRENGTH_LABEL: Record<VenueId, string> = {
  mass: '偏弱（0.82×）',
  nouveau: '标准（1.00×）',
  tycoon: '强（1.15×）',
};

function VenueCard({ venue, index, compact }: { venue: VenueDef; index: number; compact: boolean }) {
  const season = useGameStore((s) => s.season);
  const selectVenue = useGameStore((s) => s.selectVenue);
  const human = season.players[HUMAN_ID]!;
  const unlock = venueUnlockStatus(venue.id, human.cumulative, season.venueGames);
  const played = season.venueGames[venue.id] ?? 0;

  return (
    <motion.article
      className={`venue-card${unlock.unlocked ? '' : ' is-locked'}`}
      style={{ '--venue-accent': venue.accent } as CSSProperties}
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.06 * index, duration: 0.35, ease: 'easeOut' }}
    >
      <header className="venue-head">
        <div>
          <span className="venue-code">{venue.code}</span>
          <h2>{venue.name}</h2>
          <p className="venue-tagline">{venue.tagline}</p>
        </div>
        <span className="venue-tier">TIER {venue.tier}</span>
      </header>
      <dl className="venue-stats">
        <div>
          <dt>入场费</dt>
          <dd>{fmtMoney(venue.entryFee)}</dd>
        </div>
        <div>
          <dt>盲盒参考区间</dt>
          <dd>
            {fmtMoney(venue.refRange.lo)} – {fmtMoney(venue.refRange.hi)}
          </dd>
        </div>
        <div>
          <dt>提前竞拍费（R2 / R3 / R4）</dt>
          <dd>
            {fmtMoney(venue.earlyBidFees[2] ?? 0)} / {fmtMoney(venue.earlyBidFees[3] ?? 0)} / {fmtMoney(venue.earlyBidFees[4] ?? 0)}
          </dd>
        </div>
        {compact ? (
          <div>
            <dt>线索价 / AI 强度</dt>
            <dd>
              {venue.cluePrices.common / 10000}/{venue.cluePrices.rare / 10000}/{venue.cluePrices.epic / 10000} 万 · {AI_STRENGTH_LABEL[venue.id]}
            </dd>
          </div>
        ) : (
          <>
            <div>
              <dt>线索价格（寻常 / 稀有 / 珍稀）</dt>
              <dd>
                {fmtMoney(venue.cluePrices.common)} / {fmtMoney(venue.cluePrices.rare)} / {fmtMoney(venue.cluePrices.epic)}
              </dd>
            </div>
            <div>
              <dt>AI 强度</dt>
              <dd>{AI_STRENGTH_LABEL[venue.id]}</dd>
            </div>
          </>
        )}
      </dl>
      <footer className="venue-foot">
        <span className="venue-played">本季已进行 {played} 局</span>
        {unlock.unlocked ? (
          <button type="button" className="btn btn-primary" onClick={() => selectVenue(venue.id)}>
            进入{venue.name}
          </button>
        ) : (
          <button type="button" className="btn" disabled title={unlock.reason}>
            🔒 未解锁
          </button>
        )}
      </footer>
      {!unlock.unlocked ? <p className="venue-lock-note">{unlock.reason}</p> : null}
    </motion.article>
  );
}

export function MenuScreen() {
  const season = useGameStore((s) => s.season);
  const daily = useGameStore((s) => s.daily);
  const achievements = useGameStore((s) => s.achievements);
  const best = useGameStore((s) => s.best);
  const today = useGameStore((s) => s.today);
  const startDaily = useGameStore((s) => s.startDaily);
  const openModal = useGameStore((s) => s.openModal);
  const checkin = useGameStore((s) => s.checkin);
  const checkInNow = useGameStore((s) => s.checkInNow);
  const { landscapeActive, toggleLandscape } = useLandscapeMode();
  const compact = useCompactLandscape();

  const human = season.players[HUMAN_ID]!;
  const coins = coinsForPlayer(human, human.cumulative, 'mass');
  const standings = rankSeasonPlayers(season.players);
  const unlockedCount = ACHIEVEMENT_DEFS.filter((a) => achievements[a.id] !== undefined).length;
  const daySeed = dailySeed(today);
  const playedToday = daily.lastDate === today;
  const progressPct = Math.min(100, (season.gamesPlayed / season.totalGames) * 100);
  const todayStr = dateKey(new Date());
  const checkinGate = canCheckin(checkin, todayStr);
  const nextCheckin = previewNextCheckin(checkin, todayStr);
  const checkedToday = checkin.lastDate === todayStr;

  return (
    <motion.main
      className="screen menu-screen"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
    >
      <header className="menu-hero">
        <div className="hero-emblem" aria-hidden="true">
          <span>拍</span>
        </div>
        <div className="hero-copy">
          <p className="kicker">
            SEASON {season.seasonId} · 单人策略拍卖 · 对局种子 #{fmtSeed(season.seasonSeed)}
          </p>
          <h1>
            拍卖大亨<span>盲盒博弈</span>
          </h1>
          <p className="hero-sub">
            八局赛季，四人对局。用线索把盲盒的估值区间一寸寸收紧，在提前抢拍与最终拍卖里和三种性格的 AI 对手博弈——记住：赢下拍卖，不等于赚到钱。
          </p>
        </div>
        <div className="hero-stats">
          <div className="hero-stat">
            <span>赛季累计</span>
            <b className={human.cumulative > 0 ? 'pos' : human.cumulative < 0 ? 'neg' : ''}>{fmtSigned(human.cumulative)}</b>
          </div>
          <div className="hero-stat">
            <span>可用硬币</span>
            <b>{fmtMoney(coins)}</b>
          </div>
          <div className="hero-stat">
            <span>胜场</span>
            <b>{human.wins}</b>
          </div>
          <div className="hero-stat">
            <span>历史最高累计</span>
            <b>{best ? fmtMoney(best.cumulative) : '暂无纪录'}</b>
          </div>
        </div>
      </header>

      <section className="season-strip" aria-label="赛季进度与排名">
        <div className="season-progress">
          <div className="season-progress-head">
            <span>
              第 <b>{season.seasonId}</b> 季 · 已完成 <b>{season.gamesPlayed}</b> / {season.totalGames} 局
            </span>
            <span className="season-progress-next">
              {season.gamesPlayed < season.totalGames ? `下一局：第 ${season.gamesPlayed + 1} 局` : '本赛季已结束'}
            </span>
          </div>
          <div className="progress-track">
            <motion.div
              className="progress-fill"
              initial={false}
              animate={{ width: `${progressPct}%` }}
              transition={{ duration: 0.5, ease: 'easeOut' }}
            />
          </div>
        </div>
        <ol className="standings">
          {standings.map((id, i) => {
            const sp = season.players[id]!;
            const persona = sp.persona;
            const name = sp.isHuman ? '你' : PERSON_NAME_BY_ID[id] ?? id;
            return (
              <li key={id} className={`standing${sp.isHuman ? ' is-you' : ''}`}>
                <span className="standing-rank">{i + 1}</span>
                <Avatar persona={persona} size={24} />
                <span className="standing-name">
                  {name}
                  {!sp.isHuman ? (
                    <small style={{ color: PERSONAS[persona as PersonaId].color }}>
                      {PERSONAS[persona as PersonaId].typeLabel}
                    </small>
                  ) : null}
                </span>
                <b className={`standing-cum ${sp.cumulative > 0 ? 'pos' : sp.cumulative < 0 ? 'neg' : ''}`}>
                  {fmtSigned(sp.cumulative)}
                </b>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="venue-grid" aria-label="场次选择">
        {VENUE_IDS.map((id, i) => (
          <VenueCard key={id} venue={VENUES[id]} index={i} compact={compact} />
        ))}
      </section>

      <div className="menu-daily-duo">
      <section className="daily-card checkin-entry-card" aria-label="每日签到">
        <div className="daily-main">
          <p className="kicker">DAILY CHECK-IN · 7 天循环共 {fmtMoney(CHECKIN_CYCLE_TOTAL)}</p>
          <h2>每日签到 · 当前连签 {checkin.streak} 天</h2>
          <p className="daily-desc">
            每日签到领取赛季累计硬币补贴，可直接助力场次解锁与赛季排名；连续签到第 7 天领取 12 万大奖，中断则从第 1 天重新累计。
          </p>
        </div>
        <div className="daily-stats">
          <div>
            <span>今日状态</span>
            <b>{checkedToday ? '已签到 ✓' : '今日可领'}</b>
          </div>
          <div>
            <span>{checkedToday ? '下次签到可领' : '今日签到可领'}</span>
            <b className="pos">{fmtMoney(nextCheckin.reward)}</b>
          </div>
        </div>
        <div className="checkin-entry-btns">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!checkinGate.ok}
            title={checkinGate.ok ? '立即领取今日签到奖励' : checkinGate.reason}
            onClick={() => checkInNow()}
          >
            {checkedToday ? '今日已签到 ✓' : `立即签到领 ${fmtMoney(nextCheckin.reward)}`}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => openModal('checkin')}>
            📅 签到日历
          </button>
        </div>
      </section>

      <section className="daily-card" aria-label="每日挑战">
        <div className="daily-main">
          <p className="kicker">DAILY SEED CHALLENGE</p>
          <h2>每日种子挑战 · {today}</h2>
          <p className="daily-desc">
            种子 <code>#{fmtSeed(daySeed)}</code> 由当天日期生成：同一天内，盲盒、AI 阵容与 AI 的初始行为对所有人完全一致、可复现。单局新贵场，不影响赛季累计。
          </p>
        </div>
        <div className="daily-stats">
          <div>
            <span>今日状态</span>
            <b>{playedToday ? '已完成' : '未挑战'}</b>
          </div>
          <div>
            <span>今日最佳净收益</span>
            <b className={daily.bestNet !== null && daily.bestNet > 0 ? 'pos' : daily.bestNet !== null && daily.bestNet < 0 ? 'neg' : ''}>
              {daily.bestNet !== null ? fmtSigned(daily.bestNet) : '—'}
            </b>
          </div>
          <div>
            <span>累计挑战次数</span>
            <b>{daily.plays}</b>
          </div>
        </div>
        <button type="button" className="btn btn-primary btn-lg" onClick={() => startDaily()}>
          {playedToday ? '再战今日挑战' : '开始每日挑战'}
        </button>
      </section>

      </div>

      <footer className="menu-footer">
        <button type="button" className="btn btn-ghost" onClick={() => openModal('achievements')}>
          🏆 成就 {unlockedCount} / {ACHIEVEMENT_DEFS.length}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => openModal('rules')}>
          📖 玩法说明
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => openModal('settings')}>
          ⚙ 设置
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => openModal('saves')}>
          💾 存档管理
        </button>
        {!isNativeApp() ? (
          <button
            type="button"
            className={`btn btn-ghost${landscapeActive ? ' is-active' : ''}`}
            onClick={() => void toggleLandscape()}
            aria-pressed={landscapeActive}
          >
            📱 {landscapeActive ? '退出横屏锁定' : '横屏全屏模式'}
          </button>
        ) : null}
        <button type="button" className="btn btn-ghost btn-danger-ghost" onClick={() => openModal('confirmReset')}>
          ♻️ 重置存档
        </button>
      </footer>
    </motion.main>
  );
}
