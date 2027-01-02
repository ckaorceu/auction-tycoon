import { motion } from 'framer-motion';
import { ACHIEVEMENT_DEFS, HUMAN_ID, PERSONAS, PERSON_NAME_BY_ID, VENUES } from '../engine/constants';
import { rankSeasonPlayers, seasonTitle, seasonWindow } from '../engine/season';
import type { PersonaId } from '../engine/types';
import { useGameStore } from '../store/gameStore';
import { fmtCompactSigned, fmtDateRange, fmtMoney, fmtSeed, fmtSigned } from '../utils/format';
import { Avatar } from './Avatar';
import { UnlockBanner } from './UnlockBanner';

const MEDALS = ['1', '2', '3', '4'];

/** 赛季结算（周赛到期后按累计硬币排名）/ 每日挑战结算 */
export function SeasonEndScreen() {
  const season = useGameStore((s) => s.season);
  const game = useGameStore((s) => s.game);
  const achievements = useGameStore((s) => s.achievements);
  const pendingUnlocks = useGameStore((s) => s.pendingUnlocks);
  const best = useGameStore((s) => s.best);
  const honors = useGameStore((s) => s.honors);
  const daily = useGameStore((s) => s.daily);
  const today = useGameStore((s) => s.today);
  const openModal = useGameStore((s) => s.openModal);
  const startNewSeason = useGameStore((s) => s.startNewSeason);
  const backToMenu = useGameStore((s) => s.backToMenu);
  const startDaily = useGameStore((s) => s.startDaily);
  const unlockedCount = ACHIEVEMENT_DEFS.filter((a) => achievements[a.id] !== undefined).length;

  /* ---------------- 每日挑战结算 ---------------- */
  if (game && game.mode === 'daily') {
    const humanRow = game.settlement?.rows.find((r) => r.playerId === HUMAN_ID);
    const net = humanRow?.net ?? 0;
    const isBestToday = daily.bestNet !== null && daily.lastNet !== null && net >= daily.bestNet;
    return (
      <motion.main
        className="screen season-screen"
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -10 }}
        transition={{ duration: 0.32, ease: 'easeOut' }}
      >
        <header className="season-hero">
          <p className="kicker">DAILY SEED CHALLENGE · {today} · 种子 #{fmtSeed(game.seed)}</p>
          <h1>
            每日挑战完成
            <span className={`season-net ${net > 0 ? 'pos' : net < 0 ? 'neg' : ''}`}>{fmtSigned(net)}</span>
          </h1>
          <p className="season-sub">
            {net > 0
              ? '漂亮的眼光！同一天内所有玩家面对同一副盲盒与同一套 AI 行为，明天再来刷新纪录。'
              : '今天的盲盒不太友好——明天换一副新牌，再来一次。'}
          </p>
        </header>

        <section className="daily-result-grid">
          <div className="result-card">
            <span>本局净收益</span>
            <b className={net > 0 ? 'pos' : net < 0 ? 'neg' : ''}>{fmtSigned(net)}</b>
          </div>
          <div className="result-card">
            <span>今日最佳</span>
            <b className={daily.bestNet !== null && daily.bestNet > 0 ? 'pos' : daily.bestNet !== null && daily.bestNet < 0 ? 'neg' : ''}>
              {daily.bestNet !== null ? fmtSigned(daily.bestNet) : '—'}
            </b>
          </div>
          <div className="result-card">
            <span>今日挑战次数</span>
            <b>{daily.plays}</b>
          </div>
          <div className="result-card">
            <span>本局获拍</span>
            <b>{game.settlement?.winnerId === HUMAN_ID ? '是' : '否'}</b>
          </div>
        </section>
        {isBestToday && daily.plays > 1 ? <p className="season-best-note">刷新了今日最佳净收益！</p> : null}

        <UnlockBanner ids={pendingUnlocks} />

        <div className="season-actions">
          <button type="button" className="btn btn-ghost" onClick={() => openModal('achievements')}>
            成就 {unlockedCount} / {ACHIEVEMENT_DEFS.length}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => backToMenu()}>
            返回大厅
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              backToMenu();
              startDaily();
            }}
          >
            再挑战一次
          </button>
        </div>
      </motion.main>
    );
  }

  /* ---------------- 赛季结算 ---------------- */
  const ranking = rankSeasonPlayers(season.players);
  const humanRank = ranking.indexOf(HUMAN_ID) + 1;
  const human = season.players[HUMAN_ID]!;
  const championId = ranking[0]!;
  const champion = season.players[championId]!;
  const championName = champion.isHuman ? '你' : (PERSON_NAME_BY_ID[championId] ?? championId);
  const nets = season.results.map((r) => r.humanNet);
  const bestGame = nets.length > 0 ? Math.max(...nets) : 0;
  const worstGame = nets.length > 0 ? Math.min(...nets) : 0;
  const venueWins = season.results.filter((r) => r.winnerId === HUMAN_ID).length;
  const title = seasonTitle(humanRank, human.cumulative, season.gamesPlayed);
  const nextSeasonId = seasonWindow(Date.now()).seasonId;
  const playNet = human.cumulative - season.subsidy;
  const maxAbsNet = Math.max(1, ...season.results.map((r) => Math.abs(r.humanNet)));

  return (
    <motion.main
      className="screen season-screen"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ duration: 0.32, ease: 'easeOut' }}
    >
      <header className="season-hero">
        <p className="kicker">
          SEASON {season.seasonId} · 周赛 {fmtDateRange(season.startsAt, season.endsAt)} 结算 · 对局种子 #{fmtSeed(season.seasonSeed)}
        </p>
        <div className={`season-title-badge grade-${title.grade}`}>
          <span className="season-title-grade">{title.grade}</span>
          <b>{title.name}</b>
          <small>{title.subtitle}</small>
        </div>
        <h1>
          {humanRank === 1 ? '你夺得了赛季冠军' : `${championName} 夺得赛季冠军`}
          <span className={`season-net ${human.cumulative > 0 ? 'pos' : human.cumulative < 0 ? 'neg' : ''}`}>
            {fmtSigned(human.cumulative)}
          </span>
        </h1>
        <p className="season-sub">
          {humanRank === 1
            ? '整个赛季的鏖战，你的累计硬币全场最高。眼光、克制与一点点诈唬，缺一不可。'
            : `你最终排名第 ${humanRank}，累计硬币 ${fmtSigned(human.cumulative)}。信息、时机与出价纪律，下个赛季再战。`}
        </p>
      </header>

      <section className="season-board">
        <div className="season-rank">
          <h2 className="section-title">最终排名（按累计硬币）</h2>
          <ol className="rank-list">
            {ranking.map((id, i) => {
              const sp = season.players[id]!;
              const isYou = sp.isHuman;
              const def = sp.isHuman ? null : PERSONAS[sp.persona as PersonaId];
              const cums = season.results.map((r) => r.nets[id] ?? 0);
              const bestR = cums.length > 0 ? Math.max(...cums) : 0;
              return (
                <motion.li
                  key={id}
                  className={`rank-row${isYou ? ' is-you' : ''}${i === 0 ? ' is-champion' : ''}`}
                  initial={{ opacity: 0, x: -16 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.1 + i * 0.1, duration: 0.32 }}
                >
                  <span className="rank-medal">{MEDALS[i] ?? i + 1}</span>
                  <Avatar persona={sp.persona} size={40} />
                  <div className="rank-main">
                    <b>
                      {isYou ? '你' : (PERSON_NAME_BY_ID[id] ?? id)}
                      {def ? (
                        <span className="tag" style={{ color: def.color, borderColor: `${def.color}66` }}>
                          {def.typeLabel}
                        </span>
                      ) : (
                        <span className="tag tag-you">真人</span>
                      )}
                    </b>
                    <span className="rank-sub">
                      {sp.gamesPlayed} 局 · 胜场 {sp.wins} · 单局最佳 {fmtSigned(bestR)} · 单局最差 {fmtSigned(Math.min(0, ...cums))}
                    </span>
                  </div>
                  <b className={`rank-cum ${sp.cumulative > 0 ? 'pos' : sp.cumulative < 0 ? 'neg' : ''}`}>
                    {fmtSigned(sp.cumulative)}
                  </b>
                </motion.li>
              );
            })}
          </ol>
        </div>

        <div className="season-side">
          <div className="season-card">
            <h3>你的赛季数据</h3>
            <dl className="season-stats">
              <div>
                <dt>最终名次</dt>
                <dd>第 {humanRank} 名</dd>
              </div>
              <div>
                <dt>累计硬币（排名依据）</dt>
                <dd className={human.cumulative > 0 ? 'pos' : human.cumulative < 0 ? 'neg' : ''}>{fmtSigned(human.cumulative)}</dd>
              </div>
              <div>
                <dt>其中：对局净收益</dt>
                <dd className={playNet > 0 ? 'pos' : playNet < 0 ? 'neg' : ''}>{fmtSigned(playNet)}</dd>
              </div>
              <div>
                <dt>其中：签到 / 任务补贴</dt>
                <dd>{fmtMoney(season.subsidy)}</dd>
              </div>
              <div>
                <dt>获胜场次</dt>
                <dd>
                  {venueWins} / {season.gamesPlayed} 局
                </dd>
              </div>
              <div>
                <dt>单局最佳</dt>
                <dd>{nets.length > 0 ? fmtSigned(bestGame) : '—'}</dd>
              </div>
              <div>
                <dt>单局最差</dt>
                <dd>{nets.length > 0 ? fmtSigned(worstGame) : '—'}</dd>
              </div>
              <div>
                <dt>历史最高累计</dt>
                <dd>{best ? `${fmtMoney(best.cumulative)}（第 ${best.seasonId} 季）` : '暂无纪录'}</dd>
              </div>
            </dl>
          </div>
          <div className="season-card">
            <h3>场次足迹</h3>
            <div className="venue-footprints">
              <span>大众场 ×{season.venueGames.mass}</span>
              <span>新贵场 ×{season.venueGames.nouveau}</span>
              <span>富豪场 ×{season.venueGames.tycoon}</span>
            </div>
            <h3>成就</h3>
            <p className="season-ach-line">
              已解锁 <b>{unlockedCount}</b> / {ACHIEVEMENT_DEFS.length} · 夺冠 <b>{honors.championships}</b> / {honors.seasonsPlayed} 季
            </p>
          </div>
        </div>
      </section>

      {season.results.length > 0 ? (
        <section className="season-card season-trend-card" aria-label="赛季逐局净收益走势">
          <div className="season-trend-head">
            <h3>逐局净收益走势</h3>
            <span>绿柱为盈利、红柱为亏损 · 横轴为赛季第 N 局（含场次）</span>
          </div>
          <svg className="season-trend-svg" viewBox="0 0 640 108" role="img" aria-label="逐局净收益柱状图">
            <line x1="0" y1="54" x2="640" y2="54" className="season-trend-zero" />
            {season.results.map((r, i) => {
              const step = 640 / season.results.length;
              const bw = Math.min(44, step * 0.52);
              const x = i * step + (step - bw) / 2;
              const h = Math.max(3, (Math.abs(r.humanNet) / maxAbsNet) * 40);
              const y = r.humanNet >= 0 ? 54 - h : 54;
              return (
                <g key={r.gameNumber}>
                  <title>{`第 ${r.gameNumber} 局 · ${VENUES[r.venue].name} · 净收益 ${fmtSigned(r.humanNet)}`}</title>
                  <rect x={x} y={y} width={bw} height={h} rx="3" className={r.humanNet >= 0 ? 'trend-pos' : 'trend-neg'} />
                  <text x={x + bw / 2} y={r.humanNet >= 0 ? y - 4 : y + h + 11} textAnchor="middle" className="trend-val">
                    {fmtCompactSigned(r.humanNet)}
                  </text>
                  <text x={x + bw / 2} y="100" textAnchor="middle" className="trend-idx">
                    #{r.gameNumber} {VENUES[r.venue].name.slice(0, 2)}
                  </text>
                </g>
              );
            })}
          </svg>
        </section>
      ) : null}

      <UnlockBanner ids={pendingUnlocks} />

      <div className="season-actions">
        <button type="button" className="btn btn-ghost" onClick={() => openModal('achievements')}>
          查看成就
        </button>
        <button type="button" className="btn btn-primary btn-lg" onClick={() => startNewSeason()}>
          {nextSeasonId > season.seasonId ? `开启第 ${nextSeasonId} 赛季 →` : '开启新赛季 →'}
        </button>
      </div>
      <p className="season-reset-note">
        周赛每周一 00:00（本地时间）自动结算并开启新一周；开启新赛季会重置累计硬币、可用硬币与场次进度，已解锁的成就、历史最高累计硬币与跨赛季冠军荣誉会保留。
      </p>
    </motion.main>
  );
}
