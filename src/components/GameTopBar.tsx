import {
  ACHIEVEMENT_DEFS,
  BID_CHANCES,
  HUMAN_ID,
  PERSONAS,
  PHASE_LABEL,
  VENUES,
} from '../engine/constants';
import type { PersonaId } from '../engine/types';
import { useGameStore } from '../store/gameStore';
import { isNativeApp, useLandscapeMode } from '../hooks/useLandscapeMode';
import { useCompactLandscape } from '../hooks/useCompactLandscape';
import { fmtMoney, fmtSeed, fmtSigned } from '../utils/format';

/** 对局内顶栏：场次 / 回合 / 阶段 / 硬币 / 出价次数 / 提前竞拍状态 / 功能入口 */
export function GameTopBar() {
  const game = useGameStore((s) => s.game);
  const phase = useGameStore((s) => s.phase);
  const season = useGameStore((s) => s.season);
  const achievements = useGameStore((s) => s.achievements);
  const openModal = useGameStore((s) => s.openModal);
  const { landscapeActive, toggleLandscape } = useLandscapeMode();
  const compact = useCompactLandscape();
  if (!game) return null;

  const venue = VENUES[game.venue];
  const human = game.players.find((p) => p.isHuman)!;
  const fa = game.finalAuction;
  const bidsLeft = fa ? Math.max(0, fa.bidChances - (fa.bidsUsed[HUMAN_ID] ?? 0)) : BID_CHANCES;
  const earlyById = game.earlyBid.used ? game.earlyBid.by : null;
  const earlyBy = earlyById ? game.players.find((p) => p.id === earlyById) : undefined;
  const earlyByLabel = earlyBy
    ? earlyBy.isHuman
      ? '你'
      : `${PERSONAS[earlyBy.persona as PersonaId].typeLabel}·${earlyBy.name}`
    : null;

  const inFinal = phase === 'FINAL_AUCTION' || phase === 'REVEAL' || phase === 'SETTLEMENT';
  let earlyText: string;
  let earlyTone: '' | 'is-open' | 'is-locked' = '';
  if (inFinal) {
    earlyText = game.earlyBid.used ? `已锁定 · ${earlyByLabel}` : '未使用';
    earlyTone = game.earlyBid.used ? 'is-locked' : '';
  } else if (game.round < 2) {
    earlyText = '第 2 回合起开放';
  } else if (game.earlyBid.used) {
    earlyText = `已锁定 · ${earlyByLabel}`;
    earlyTone = 'is-locked';
  } else {
    earlyText = `可用 · ${fmtMoney(venue.earlyBidFees[game.round] ?? 0)}`;
    earlyTone = 'is-open';
  }

  const unlockedCount = ACHIEVEMENT_DEFS.filter((a) => achievements[a.id] !== undefined).length;
  const title = game.mode === 'daily' ? '每日挑战' : `第 ${game.gameNumber}/${game.totalGames} 局`;

  return (
    <header className="game-topbar">
      <div className="gtb-left">
        <span className="gtb-venue">{venue.name}</span>
        <span className="gtb-meta">
          {game.mode === 'daily' ? title : `赛季 ${season.seasonId} · ${title}`} · 种子 #{fmtSeed(game.seed)}
        </span>
        <span className="gtb-phase">
          {game.round > 0 ? `R${game.round}/4 · ` : ''}
          {PHASE_LABEL[phase] ?? phase}
        </span>
      </div>
      <div className="gtb-stats">
        <div className="gtb-stat">
          <span>可用余额</span>
          <b>{fmtMoney(human.coins)}</b>
        </div>
        <div className="gtb-stat">
          <span>累计</span>
          <b className={human.cumulative > 0 ? 'pos' : human.cumulative < 0 ? 'neg' : ''}>
            {fmtSigned(human.cumulative)}
          </b>
        </div>
        <div className={`gtb-stat gtb-bids${bidsLeft === 0 ? ' is-empty' : ''}`}>
          <span>剩余出价</span>
          <b>
            {bidsLeft}
            <i> / {fa?.bidChances ?? BID_CHANCES}</i>
          </b>
        </div>
        <div className={`gtb-stat gtb-early ${earlyTone}`}>
          <span>提前竞拍</span>
          <b>{earlyText}</b>
        </div>
      </div>
      <div className="gtb-buttons">
        {compact ? (
          <>
            <button type="button" className="icon-btn gtb-text-btn" onClick={() => openModal('clues')} title="我的线索记录（快捷键 C）" aria-label="线索记录">
              线索
            </button>
            <button type="button" className="icon-btn gtb-text-btn" onClick={() => openModal('saves')} title="存档保存 / 读取 / 导入导出" aria-label="存档">
              存档
            </button>
            <button type="button" className="icon-btn gtb-text-btn" onClick={() => openModal('settings')} title="设置（音效 / 动效 / 横屏全屏 / 规则）" aria-label="设置">
              设置
            </button>
          </>
        ) : (
          <>
            <button type="button" className="icon-btn icon-btn-wide" onClick={() => openModal('saves')} title="存档保存 / 读取 / 导入导出">
              💾<span>存档</span>
            </button>
            {!isNativeApp() ? (
              <button
                type="button"
                className={`icon-btn icon-btn-wide${landscapeActive ? ' is-on' : ''}`}
                onClick={() => void toggleLandscape()}
                title={landscapeActive ? '退出横屏锁定' : '全屏并锁定横屏（安卓推荐）'}
                aria-pressed={landscapeActive}
              >
                📱<span>{landscapeActive ? '退出横屏' : '横屏'}</span>
              </button>
            ) : null}
            <button type="button" className="icon-btn icon-btn-wide" onClick={() => openModal('clues')} title="线索记录（快捷键 C）">
              📜<span>线索记录</span>
            </button>
            <button type="button" className="icon-btn icon-btn-wide" onClick={() => openModal('achievements')} title="成就">
              🏆<span>{unlockedCount}/{ACHIEVEMENT_DEFS.length}</span>
            </button>
            <button type="button" className="icon-btn" onClick={() => openModal('rules')} title="玩法说明" aria-label="玩法说明">
              ?
            </button>
            <button type="button" className="icon-btn" onClick={() => openModal('settings')} title="设置（音效 / 动效 / 辅助功能）" aria-label="设置">
              ⚙
            </button>
          </>
        )}
      </div>
    </header>
  );
}
