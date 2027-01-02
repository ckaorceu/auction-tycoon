import { useEffect, useRef, useState } from 'react';
import { BID_CHANCES, CLUE_AUCTION_DURATION_MS, HUMAN_ID, HUMAN_TURN_MS, MAX_ROUNDS, PERSONAL_CLUE_DURATION_MS, PHASE_LABEL, SHARED_CLUE_DURATION_MS, VENUES } from '../engine/constants';
import { useGameStore } from '../store/gameStore';
import { isNativeApp, useLandscapeMode } from '../hooks/useLandscapeMode';
import { useCompactLandscape } from '../hooks/useCompactLandscape';
import { useNarrowViewport } from '../hooks/useNarrowViewport';
import { fmtCompact, fmtMoney } from '../utils/format';
import { BackArrowIcon, CoinIcon, GavelIcon, PanelIcon } from './IndustrialBits';

const EMOTE_TEXTS = ['好眼力！', '再加一口？', '稳住，别急', '这价有点高了', '漂亮！', '我可不一定跟'];

const COMPACT_PHASE_LABEL: Record<string, string> = {
  CLUE_PERSONAL: '线索购买',
  CLUE_SHARED: '共享公示',
  CLUE_AUCTION: '珍贵竞拍',
  EARLY_BID: '抢拍锁定',
  FINAL_AUCTION: '最终拍卖',
  REVEAL: '盲盒揭晓',
  SETTLEMENT: '收益结算',
};

/** 工业卡匣风顶栏：左侧返回（二次确认放弃本局）+ 中央回合/计时圆环/阶段胶囊 + 右侧余额与收纳按钮 */
export function GameTopBar() {
  const game = useGameStore((s) => s.game);
  const phase = useGameStore((s) => s.phase);
  const openModal = useGameStore((s) => s.openModal);
  const backToMenu = useGameStore((s) => s.backToMenu);
  const { landscapeActive, toggleLandscape } = useLandscapeMode();
  const compact = useCompactLandscape();
  const narrow = useNarrowViewport();
  const compactUi = compact || narrow;
  const onlineActive = useGameStore((s) => s.onlineActive);
  const challengeActive = useGameStore((s) => s.challengeActive);
  const onlineClockOffset = useGameStore((s) => s.onlineClockOffset);
  const onlineDeadline = useGameStore((s) => s.onlineMeta?.deadline ?? null);
  const sendEmote = useGameStore((s) => s.sendEmote);
  const [confirmBack, setConfirmBack] = useState(false);
  const [emoteOpen, setEmoteOpen] = useState(false);
  const emoteRef = useRef<HTMLDivElement | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const isCluePhase = phase === 'CLUE_PERSONAL' || phase === 'CLUE_SHARED' || phase === 'CLUE_AUCTION';
  const clueTotalMs =
    phase === 'CLUE_PERSONAL' ? PERSONAL_CLUE_DURATION_MS : phase === 'CLUE_SHARED' ? SHARED_CLUE_DURATION_MS : CLUE_AUCTION_DURATION_MS;
  const clueDeadline = onlineActive ? onlineDeadline : (game?.phaseDeadline ?? null);
  const timed = Boolean(game && ((phase === 'FINAL_AUCTION' && game.turnDeadline !== null) || (isCluePhase && clueDeadline !== null)));
  useEffect(() => {
    if (!timed) return;
    setNow(Date.now());
    const iv = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(iv);
  }, [timed]);

  useEffect(() => {
    if (!confirmBack) return;
    const t = setTimeout(() => setConfirmBack(false), 3500);
    return () => clearTimeout(t);
  }, [confirmBack]);

  useEffect(() => {
    if (!emoteOpen) return;
    const onDown = (e: PointerEvent): void => {
      if (emoteRef.current && !emoteRef.current.contains(e.target as Node)) setEmoteOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [emoteOpen]);

  if (!game) return null;
  const venue = VENUES[game.venue];
  const myId = game.selfId ?? HUMAN_ID;
  const human = game.players.find((p) => p.id === myId) ?? game.players[0]!;
  const effDeadline = phase === 'FINAL_AUCTION' ? game.turnDeadline : clueDeadline;
  const godActive = Boolean(game.godMode && !onlineActive && !challengeActive && game.mode !== 'online');

  const remainMs = effDeadline !== null ? Math.max(0, effDeadline - (onlineActive ? now + onlineClockOffset : now)) : HUMAN_TURN_MS;
  const ringNum = timed ? Math.ceil(remainMs / 1000) : game.round > 0 ? game.round : 1;
  const ringPct = timed
    ? Math.max(0, Math.min(100, (remainMs / (isCluePhase ? clueTotalMs : HUMAN_TURN_MS)) * 100))
    : phase === 'FINAL_AUCTION' || phase === 'REVEAL' || phase === 'SETTLEMENT'
      ? 100
      : Math.max(12, ((game.round || 1) / MAX_ROUNDS) * 100);
  const dash = (ringPct / 100) * 88;

  const phaseText = compactUi ? (COMPACT_PHASE_LABEL[phase] ?? PHASE_LABEL[phase] ?? phase) : (PHASE_LABEL[phase] ?? phase);
  const roundText = game.round > 0 ? (compactUi ? `第${game.round}回合` : `第 ${game.round} / ${MAX_ROUNDS} 回合`) : venue.name;
  const showGavel = !timed && (phase === 'FINAL_AUCTION' || phase === 'REVEAL' || phase === 'SETTLEMENT');

  return (
    <header className="game-topbar ic-topbar">
      <div className="ic-tb-left">
        <button
          type="button"
          className="ic-back-btn"
          onClick={() => (confirmBack ? setConfirmBack(false) : setConfirmBack(true))}
          title="返回大厅（需二次确认，本局进度不结算）"
          aria-label="返回大厅"
        >
          <BackArrowIcon />
        </button>
        <span className="ic-tb-venue">{compactUi ? venue.name : `${venue.name} · ${game.mode === 'daily' ? '每日挑战' : game.totalGames > 0 ? `第 ${game.gameNumber}/${game.totalGames} 局` : `第 ${game.gameNumber} 局`}`}</span>
        {godActive ? (
          <span className="ic-god-chip" title="上帝模式已开启：全知盲盒 + 无限硬币 + 精确估值（仅单机生效）">上帝模式</span>
        ) : null}
        {confirmBack ? (
          <div className="ic-back-pop" role="alertdialog" aria-label="确认放弃本局">
            <span>{onlineActive ? '离开当前联机房间回单机大厅？对局将转为离线超时处理。' : '放弃当前盲盒回大厅？已扣入场与线索费不退。'}</span>
            <div>
              <button type="button" className="btn btn-sm" onClick={() => setConfirmBack(false)}>
                留下继续
              </button>
              <button type="button" className="btn btn-sm btn-danger" onClick={() => backToMenu()}>
                确认放弃本局
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <div className="ic-phase-capsule" aria-label="当前回合与阶段">
        <span className="ic-pc-round">{roundText}</span>
        <div className={`ic-pc-ring${timed && remainMs < 6000 ? ' is-low' : ''}`} title={timed ? `阶段倒计时剩余 ${Math.ceil(remainMs / 1000)} 秒` : `第 ${game.round || 1} 回合`}>
          <svg width="38" height="38" viewBox="0 0 38 38" aria-hidden="true">
            <circle cx="19" cy="19" r="14" fill="none" stroke="#34332f" strokeWidth="3" />
            <circle
              cx="19"
              cy="19"
              r="14"
              fill="none"
              stroke={timed && remainMs < 6000 ? '#ff6b4a' : '#e8f25a'}
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={`${dash} 100`}
              transform="rotate(-90 19 19)"
            />
          </svg>
          {showGavel ? (
            <span className="ic-ring-gavel"><GavelIcon size={14} /></span>
          ) : (
            <span>{ringNum}</span>
          )}
        </div>
        <span className="ic-pc-phase">{phaseText}</span>
      </div>

      <div className="ic-tb-right">
        <div className="ic-emote-wrap" ref={emoteRef}>
          <button
            type="button"
            className={`ic-tb-icon-btn${emoteOpen ? ' is-on' : ''}`}
            onClick={() => setEmoteOpen((v) => !v)}
            aria-label="快捷表情"
            aria-expanded={emoteOpen}
            title="发送表情 / 喊话"
          >
            <PanelIcon name="smile" size={15} />
          </button>
          {emoteOpen ? (
            <div className="ic-emote-pop" role="menu" aria-label="选择快捷表情">
              {EMOTE_TEXTS.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="menuitem"
                  className="ic-emote-item"
                  onClick={() => {
                    sendEmote(t);
                    setEmoteOpen(false);
                  }}
                >
                  {t}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="ic-balance-pill" title={`可用硬币 ${godActive ? '无限（上帝模式）' : fmtMoney(human.coins)} · 本局已扣费用 ${fmtMoney(human.spend.entry + human.spend.personalClue + human.spend.preciousClue + human.spend.earlyBid)} · 剩余出价 ${game.finalAuction ? Math.max(0, (game.finalAuction.bidChances) - (game.finalAuction.bidsUsed[human.id] ?? 0)) : BID_CHANCES} 次`}>
          <span className="ic-balance-lbl">{compactUi ? '可用' : '可用硬币'}</span>
          <b>{godActive ? '∞' : compactUi ? fmtCompact(human.coins) : fmtMoney(human.coins)}</b>
          <CoinIcon size={14} />
        </div>
        {compactUi ? (
          <>
            <button type="button" className="ic-tb-mini-btn" onClick={() => openModal('clues')} aria-label="线索记录" title="我的线索记录（快捷键 C）">
              线索
            </button>
            <button type="button" className="ic-tb-mini-btn" onClick={() => openModal('saves')} aria-label="存档" title="存档保存 / 读取 / 导入导出">
              存档
            </button>
            <button type="button" className="ic-tb-mini-btn" onClick={() => openModal('settings')} aria-label="设置" title="设置（音效 / 横屏 / 规则）">
              设置
            </button>
          </>
        ) : (
          <>
            <button type="button" className="ic-tb-mini-btn" onClick={() => openModal('clues')}>线索记录</button>
            <button type="button" className="ic-tb-mini-btn" onClick={() => openModal('saves')}>存档</button>
            <button type="button" className="ic-tb-mini-btn" onClick={() => openModal('achievements')}>成就</button>
            {!isNativeApp() ? (
              <button type="button" className="ic-tb-mini-btn" onClick={() => void toggleLandscape()} aria-pressed={landscapeActive}>
                {landscapeActive ? '退出横屏' : '横屏'}
              </button>
            ) : null}
            <button type="button" className="ic-tb-mini-btn" onClick={() => openModal('rules')} aria-label="玩法说明">?</button>
            <button type="button" className="ic-tb-mini-btn" onClick={() => openModal('settings')} aria-label="设置">设置</button>
          </>
        )}
      </div>
    </header>
  );
}
