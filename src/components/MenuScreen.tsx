import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import {
  ACHIEVEMENT_DEFS,
  HUMAN_ID,
  PERSONAS,
  PERSONA_IDS,
  PERSON_NAME_BY_ID,
  VENUES,
  VENUE_IDS,
} from '../engine/constants';
import { computeStartPrice } from '../engine/auction';
import { CHECKIN_CYCLE_TOTAL, canCheckin, previewNextCheckin } from '../engine/checkin';
import { dailySeed, dateKey } from '../engine/rng';
import { coinsForPlayer, rankSeasonPlayers, seasonAiLineup, venueUnlockStatus } from '../engine/season';
import type { PersonaId, VenueId } from '../engine/types';
import { useGameStore } from '../store/gameStore';
import { isNativeApp, useLandscapeMode } from '../hooks/useLandscapeMode';
import {
  isAndroidBrowser,
  markBannerClosed,
  markPromoSeen,
  readBannerClosed,
  readPromoSeen,
  shouldAutoPromptAndroid,
} from '../utils/androidPromo';
import { fetchManifest, resolveManifestUrl } from '../utils/appUpdate';
import { useCompactLandscape } from '../hooks/useCompactLandscape';
import { useNarrowViewport } from '../hooks/useNarrowViewport';
import { useMpUiStore } from '../online/mpController';
import { fmtCompact, fmtCompactSigned, fmtDateRange, fmtDuration, fmtMoney, fmtSeed, fmtSigned } from '../utils/format';
import { AGENTS } from '../engine/agents';
import { DEX_TOTAL, dexCount } from '../engine/dex';
import { claimableCount } from '../engine/tasks';
import { Avatar } from './Avatar';
import { CoinIcon, GavelIcon, PanelIcon } from './IndustrialBits';

const MEDALLION_RING: Record<VenueId, string> = {
  mass: '#d29a86',
  nouveau: '#9ec9e8',
  tycoon: '#f2c14e',
};

function firstUnlockedVenue(cumulative: number, venueGames: Record<VenueId, number>): VenueId {
  for (const id of VENUE_IDS) {
    if (venueUnlockStatus(id, cumulative, venueGames).unlocked) return id;
  }
  return 'mass';
}

export function MenuScreen() {
  const season = useGameStore((s) => s.season);
  const daily = useGameStore((s) => s.daily);
  const achievements = useGameStore((s) => s.achievements);
  const best = useGameStore((s) => s.best);
  const today = useGameStore((s) => s.today);
  const dex = useGameStore((s) => s.dex);
  const tasks = useGameStore((s) => s.tasks);
  const agentSkill = useGameStore((s) => s.agentSkill);
  const honors = useGameStore((s) => s.honors);
  const startDaily = useGameStore((s) => s.startDaily);
  const selectVenue = useGameStore((s) => s.selectVenue);
  const openModal = useGameStore((s) => s.openModal);
  const checkin = useGameStore((s) => s.checkin);
  const checkInNow = useGameStore((s) => s.checkInNow);
  const { landscapeActive, toggleLandscape } = useLandscapeMode();
  const compact = useCompactLandscape();
  const narrow = useNarrowViewport();
  const tight = compact || narrow;

  const human = season.players[HUMAN_ID]!;
  const coins = coinsForPlayer(human, human.cumulative, 'mass');
  const standings = rankSeasonPlayers(season.players);
  const unlockedCount = ACHIEVEMENT_DEFS.filter((a) => achievements[a.id] !== undefined).length;
  const daySeed = dailySeed(today);
  const playedToday = daily.lastDate === today;
  // 时间制赛季：每 15 秒刷新一次倒计时，并在到点时触发赛季结算/切换
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => {
      setNow(Date.now());
      useGameStore.getState().checkSeasonRollover();
    };
    const timer = window.setInterval(tick, 15000);
    return () => window.clearInterval(timer);
  }, []);
  const remainingMs = Math.max(0, season.endsAt - now);
  const seasonRange = fmtDateRange(season.startsAt, season.endsAt);

  const span = Math.max(1, season.endsAt - season.startsAt);
  const progressPct = Math.min(100, Math.max(0, ((now - season.startsAt) / span) * 100));
  const todayStr = dateKey(new Date());
  const checkinGate = canCheckin(checkin, todayStr);
  const nextCheckin = previewNextCheckin(checkin, todayStr);
  const checkedToday = checkin.lastDate === todayStr;

  const [bannerClosed, setBannerClosed] = useState<boolean>(() => readBannerClosed());
  // 安卓手机浏览器首次访问：自动推荐一次安卓版（已看过 / 原生 App 内不弹，桌面浏览器不弹）
  useEffect(() => {
    if (isNativeApp()) return;
    const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
    if (!shouldAutoPromptAndroid(ua, false, readPromoSeen() ? '1' : null)) return;
    if (!isAndroidBrowser(ua)) return;
    let cancelled = false;
    const base = (import.meta.env.BASE_URL ?? '/') || '/';
    const timer = window.setTimeout(() => {
      fetchManifest(resolveManifestUrl(false, base))
        .then((m) => {
          if (cancelled || !m || readPromoSeen()) return;
          markPromoSeen();
          useGameStore.getState().openModal('download');
        })
        .catch(() => {
          /* 清单拉取失败时不打扰用户，横幅与入口仍可用 */
        });
    }, 800);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  const dismissBanner = () => {
    markBannerClosed();
    setBannerClosed(true);
  };

  const [picked, setPicked] = useState<VenueId>(() => firstUnlockedVenue(human.cumulative, season.venueGames));
  const pickedVenue = VENUES[picked];
  const pickedUnlock = venueUnlockStatus(picked, human.cumulative, season.venueGames);
  const winRate = season.gamesPlayed > 0 ? Math.round((human.wins / season.gamesPlayed) * 1000) / 10 : 0;

  // 赛季目标感：当前名次差距 + 下一局 AI 对手预览（均衡轮换）
  const humanRank = standings.indexOf(HUMAN_ID) + 1;
  const prevRankId = humanRank > 1 ? standings[humanRank - 2] : null;
  const gapToPrev = prevRankId ? Math.max(0, season.players[prevRankId]!.cumulative - human.cumulative) : 0;
  const nextRankId = humanRank < standings.length ? standings[humanRank] : null;
  const leadOverNext = nextRankId ? human.cumulative - season.players[nextRankId]!.cumulative : 0;
  const goalText =
    season.gamesPlayed === 0
      ? '新赛季开局 · 目标：本周累计登顶'
      : prevRankId
        ? gapToPrev > 0
          ? `距第 ${humanRank - 1} 名 ${PERSON_NAME_BY_ID[prevRankId] ?? prevRankId} 还差 ${fmtMoney(gapToPrev)}`
          : `与第 ${humanRank - 1} 名 ${PERSON_NAME_BY_ID[prevRankId] ?? prevRankId} 同分，下局拉开差距`
        : nextRankId
          ? leadOverNext > 0
            ? `榜首领先第 2 名 ${fmtMoney(leadOverNext)}`
            : '并列榜首，下局扩大优势'
          : '赛季第一行';
  const nextGameNo = season.gamesPlayed + 1;
  const nextLineup = seasonAiLineup(season.seasonSeed, nextGameNo);
  const nextRest = PERSONA_IDS.find((id) => !nextLineup.includes(id));

  return (
    <motion.main
      className="screen menu-screen ic-menu"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
    >
      <div className="ic-menu-scroll" id="ic-menu-scroll">
        <div className="ic-watermark wm-a" aria-hidden="true">AUCTION</div>
        <div className="ic-watermark wm-b" aria-hidden="true">BLIND BOX</div>

        <header className="ic-topbar ic-menu-top">
        <div className="ic-menu-brand">
          <span className="ic-brand-emblem" aria-hidden="true"><GavelIcon size={18} /></span>
          <h1>拍卖大亨</h1>
          {!compact ? <span className="ic-brand-sub">盲盒博弈</span> : null}
        </div>
        <div className="ic-menu-top-right">
          <span className="ic-top-pill" title={`周赛 ${seasonRange} · 每周一 00:00 结算`}>赛季 {season.seasonId} · 剩 {fmtDuration(remainingMs)}</span>
          {compact ? <span className="ic-top-pill">连签 {checkin.streak} 天</span> : null}
          <div className="ic-balance-pill" title={`可用硬币 ${fmtMoney(coins)}（赛季累计净收益 ${fmtMoney(human.cumulative)}）`}>
            <span className="ic-balance-lbl">{compact ? '硬币' : '可用硬币'}</span>
            <b>{fmtCompact(coins)}</b>
            <CoinIcon size={14} />
          </div>
          <button
            type="button"
            className="ic-top-icon-btn"
            onClick={() => openModal('catalog')}
            aria-label="藏品图鉴"
            title={`藏品图鉴 · 已收录 ${dexCount(dex)} / ${DEX_TOTAL}`}
          >
            <PanelIcon name="grid" size={15} />
          </button>
          <button
            type="button"
            className="ic-top-icon-btn"
            onClick={() => openModal('tasks')}
            aria-label="每日拍卖任务"
            title={claimableCount(tasks) > 0 ? `每日拍卖任务 · ${claimableCount(tasks)} 项可领` : '每日拍卖任务'}
          >
            <PanelIcon name="check" size={15} />
            {claimableCount(tasks) > 0 ? <span className="ic-top-dot" aria-hidden="true" /> : null}
          </button>
          <button
            type="button"
            className={`ic-top-icon-btn${agentSkill !== 'none' ? ' is-active' : ''}`}
            onClick={() => openModal('agents')}
            aria-label="代理人授权"
            title={`代理人授权 · ${AGENTS[agentSkill].name}`}
          >
            <PanelIcon name="users" size={15} />
          </button>
          <button type="button" className="ic-help-btn" onClick={() => openModal('rules')} aria-label="玩法说明" title="玩法说明">?</button>
        </div>
      </header>

      {!isNativeApp() && !bannerClosed ? (
        <div className="ic-android-promo" role="note" aria-label="推荐下载安卓版">
          <span className="ic-apk-badge" aria-hidden="true">APK</span>
          <div className="ic-android-promo-txt">
            <b>推荐下载安卓版</b>
            <small>{tight ? '横屏沉浸 · 本地加载 · 体验更顺手' : '系统级横屏锁定 + 全屏沉浸，本地加载更快，支持应用内一键更新'}</small>
          </div>
          <button type="button" className="ic-promo-cta" onClick={() => openModal('download')}>
            下载安卓版
          </button>
          <button type="button" className="ic-promo-close" aria-label="关闭安卓版推荐条" title="关闭推荐条（仍可在「设置」或底部「安卓版」找到下载）" onClick={dismissBanner}>
            ✕
          </button>
        </div>
      ) : null}

      <section className="ic-stats-bar" aria-label="赛季核心数据">
        <div className="ic-stat-cell">
          <small title={`赛季胜场 ${human.wins} / ${season.gamesPlayed} 局`}>赛季胜率</small>
          <div className="ic-stat-val">{winRate.toFixed(1)}%</div>
        </div>
        <div className="ic-stat-cell">
          <small>赛季累计净收益</small>
          <div className={`ic-stat-val${human.cumulative > 0 ? ' pos' : human.cumulative < 0 ? ' neg' : ''}`}>
            <CoinIcon size={13} />
            {fmtCompactSigned(human.cumulative)}
          </div>
        </div>
        <div className="ic-stat-cell">
          <small>历史最高累计</small>
          <div className="ic-stat-val"><CoinIcon size={13} />{best ? fmtCompact(best.cumulative) : '—'}</div>
        </div>
      </section>

      <section className="ic-venues" aria-label="场次选择">
        {VENUE_IDS.map((id, index) => {
          const v = VENUES[id];
          const unlock = venueUnlockStatus(id, human.cumulative, season.venueGames);
          const isPicked = picked === id;
          const clueFee = v.cluePrices.common / 10000;
          return (
            <motion.article
              key={id}
              className={`ic-venue-card${isPicked ? ' is-picked' : ''}${unlock.unlocked ? '' : ' is-locked'}`}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: compact ? 0.03 * index : 0.05 * index, duration: 0.24, ease: 'easeOut' }}
              onClick={() => setPicked(id)}
              data-venue={id}
            >
              <div className="ic-chassis ic-venue-metal">
                <span className="ic-rivet tl" aria-hidden="true" />
                <span className="ic-rivet tr" aria-hidden="true" />
                <span className="ic-venue-emboss">AUCTION · T{v.tier}</span>
                <div className="ic-uslot">
                  <div className="ic-medallion" style={{ ['--mc' as string]: MEDALLION_RING[id] }}>
                    <div className="ic-medallion-in"><GavelIcon size={32} /></div>
                  </div>
                </div>
              </div>
              {!unlock.unlocked ? <span className="ic-venue-lock-pill">未解锁</span> : null}
              <div className="ic-venue-name">{v.name}</div>
              <div className="ic-venue-plate">
                <div className="ic-fee-row">
                  <span>入场费</span>
                  <div className="ic-fee-val"><CoinIcon size={12} />{fmtCompact(v.entryFee)}</div>
                </div>
                <div className="ic-fee-row">
                  <span>盲盒起拍</span>
                  <div
                    className="ic-fee-val"
                    title={`参考区间 ${fmtMoney(v.refRange.lo)} ~ ${fmtMoney(v.refRange.hi)} · 提前竞拍费 R2/R3/R4 = ${fmtCompact(v.earlyBidFees[2] ?? 0)} / ${fmtCompact(v.earlyBidFees[3] ?? 0)} / ${fmtCompact(v.earlyBidFees[4] ?? 0)}`}
                  >
                    <CoinIcon size={12} />{fmtCompact(computeStartPrice(v.refRange))}
                  </div>
                </div>
                {unlock.unlocked ? (
                  <p className="ic-venue-sub" title={`线索价（寻常/稀有/珍稀）：${fmtMoney(v.cluePrices.common)} / ${fmtMoney(v.cluePrices.rare)} / ${fmtMoney(v.cluePrices.epic)}`}>
                    参考 {fmtCompact(v.refRange.lo)}~{fmtCompact(v.refRange.hi)} · 线索{clueFee}万起
                  </p>
                ) : (
                  <p className="ic-venue-lock-reason" title={unlock.reason}>{unlock.reason}</p>
                )}
              </div>
            </motion.article>
          );
        })}
      </section>

      {!compact ? (
        <section className="ic-menu-more" aria-label="赛季进度、签到与每日挑战详情">
          <div className="ic-dark-card ic-season-card">
            <div className="ic-season-head">
              <b>第 {season.seasonId} 赛季 · 剩 {fmtDuration(remainingMs)}</b>
              <span>
                周赛 {seasonRange} · 已战 {season.gamesPlayed} 局 · 胜场 {human.wins} · 4 位 AI 均衡轮换
                {honors.championships > 0 ? ` · 历史夺冠 ${honors.championships} 次` : ''}
              </span>
            </div>
            <div className="progress-track"><motion.div className="progress-fill" initial={false} animate={{ width: `${progressPct}%` }} /></div>
            <ol className="ic-standings">
              {standings.map((id, i) => {
                const sp = season.players[id]!;
                const pId = sp.persona as PersonaId;
                const name = sp.isHuman ? '你' : PERSON_NAME_BY_ID[id] ?? id;
                return (
                  <li key={id} className={`ic-standing${sp.isHuman ? ' is-you' : ''}`}>
                    <span className="ic-standing-rank">{i + 1}</span>
                    <Avatar persona={sp.persona} size={20} />
                    <span>{name}</span>
                    {!sp.isHuman ? <small style={{ color: PERSONAS[pId].color }}>{PERSONAS[pId].typeLabel}</small> : null}
                    <b className={sp.cumulative > 0 ? 'pos' : sp.cumulative < 0 ? 'neg' : ''}>{fmtSigned(sp.cumulative)}</b>
                  </li>
                );
              })}
            </ol>
            <div className="ic-season-goal">
              <span className="ic-goal-item">{goalText}</span>
              <span className="ic-goal-item">
                下局第 {nextGameNo} 局对手：{nextLineup.map((id) => PERSON_NAME_BY_ID[id] ?? id).join(' / ')}
                {nextRest ? <small>（{PERSON_NAME_BY_ID[nextRest]} 轮休）</small> : null}
              </span>
            </div>
          </div>
          <div className="ic-dark-card">
            <p className="ic-kicker">DAILY CHECK-IN · 7 天循环共 {fmtMoney(CHECKIN_CYCLE_TOTAL)}</p>
            <h3>每日签到 · 连签 {checkin.streak} 天 · {checkedToday ? '今日已签' : `可领 ${fmtMoney(nextCheckin.reward)}`}</h3>
            <p>补贴直接计入赛季累计硬币，助力赛季排名；断签 streak 归 1 但累计签到天数保留。</p>
            <div className="ic-card-btn-row">
              <button type="button" className="ic-pill-btn lime" disabled={!checkinGate.ok} title={checkinGate.reason} onClick={() => checkInNow()}>
                {checkedToday ? '今日已签到 ✓' : `立即签到领 ${fmtCompact(nextCheckin.reward)}`}
              </button>
              <button type="button" className="ic-pill-btn" onClick={() => openModal('checkin')}>签到日历</button>
            </div>
          </div>
          <div className="ic-dark-card">
            <p className="ic-kicker">DAILY SEED · {today}</p>
            <h3>每日种子挑战 · 种子 #{fmtSeed(daySeed)}</h3>
            <p>同日盲盒与 AI 完全一致可复现；单局新贵场，不影响赛季累计。今日最佳：{daily.bestNet !== null ? fmtSigned(daily.bestNet) : '—'} · 累计 {daily.plays} 次</p>
            <div className="ic-card-btn-row">
              <button type="button" className="ic-pill-btn lime" onClick={() => startDaily()}>
                {playedToday ? '再战今日挑战' : '开始每日挑战'}
              </button>
            </div>
          </div>
        </section>
      ) : null}
      </div>

      <footer className="ic-menu-dock">
        <div className="ic-dock-left">
          <button type="button" className="ic-pill-btn ic-dock-btn" onClick={() => openModal('checkin')} aria-label="每日签到">
            签到
            <span className={`ic-dock-badge${checkedToday ? ' is-done' : ''}`}>{checkedToday ? '已签' : '可领'}</span>
          </button>
          <button type="button" className="ic-pill-btn ic-dock-btn" onClick={() => openModal('rules')}>{tight ? '玩法' : '玩法说明'}</button>
          <button type="button" className="ic-pill-btn ic-dock-btn" onClick={() => openModal('achievements')}>
            成就{tight ? '' : ` ${unlockedCount}/${ACHIEVEMENT_DEFS.length}`}
          </button>
          <button type="button" className="ic-pill-btn ic-dock-btn" onClick={() => openModal('leaderboard')} title="硬币累积排行榜：本赛季实时榜与跨赛季总榜">
            排行榜
          </button>
          {!isNativeApp() ? (
            <button type="button" className="ic-pill-btn ic-dock-btn ic-dock-android" onClick={() => openModal('download')} title="推荐下载安卓版 APK（横屏全屏、本地加载、应用内更新）">
              安卓版
            </button>
          ) : null}
          <button type="button" className="ic-pill-btn ic-dock-btn" onClick={() => openModal('saves')}>存档</button>
          <button type="button" className="ic-pill-btn ic-dock-btn ic-mp-entry-btn" onClick={() => useMpUiStore.getState().openModal()} title="真人 4 人联机房间">联机</button>
          <button type="button" className="ic-pill-btn ic-dock-btn" onClick={() => openModal('settings')}>设置</button>
          {!compact ? (
            <>
              {!isNativeApp() ? (
                <button type="button" className="ic-pill-btn ic-dock-btn" onClick={() => void toggleLandscape()} aria-pressed={landscapeActive}>
                  {landscapeActive ? '退出横屏锁定' : '横屏全屏模式'}
                </button>
              ) : null}
              <button type="button" className="ic-pill-btn ic-dock-btn is-danger-text" onClick={() => openModal('confirmReset')}>重置存档</button>
            </>
          ) : null}
        </div>
        <div className="ic-dock-right">
          <button type="button" className="ic-pill-btn lime ic-dock-btn ic-quick-match-btn" onClick={() => useMpUiStore.getState().setQuickMatchOpen(true)} title="自动匹配真人对局，人数不足补 AI">快速匹配</button>
          <button
            type="button"
            className={`ic-pill-btn ic-dock-btn${tight ? '' : ' ic-daily-dock-btn'}`}
            onClick={() => startDaily()}
            title={`每日种子挑战（#${fmtSeed(daySeed)}），今日${playedToday ? '已完成，可再战' : '未挑战'}`}
          >
            {tight ? (playedToday ? '每日挑战 ✓' : '每日挑战') : (playedToday ? '再战每日挑战' : '开始每日挑战')}
          </button>
          <button
            type="button"
            className="ic-pill-btn ic-menu-cta"
            disabled={!pickedUnlock.unlocked}
            title={pickedUnlock.unlocked ? `进入${pickedVenue.name}（入场费 ${fmtMoney(pickedVenue.entryFee)}）` : pickedUnlock.reason}
            onClick={() => selectVenue(picked)}
          >
            <span className="ic-chevs" aria-hidden="true">»</span>
            {pickedUnlock.unlocked ? `进入${pickedVenue.name}` : '未解锁'}
          </button>
        </div>
      </footer>
    </motion.main>
  );
}
