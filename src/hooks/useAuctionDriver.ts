import { useEffect } from 'react';
import { actorIdOf, canPlayerAct, hasPassedOut } from '../engine/auction';
import { AI_TURN_DELAY_MS, HUMAN_ID } from '../engine/constants';
import { useGameStore } from '../store/gameStore';

/** 珍贵线索自动竞价的节拍间隔（毫秒）：每次 AI 轮流出价后停顿再推进 */
const CLUE_MARKET_TICK_MS = 1150;

/**
 * 对局自动驱动器：
 * - 最终拍卖：非玩家可行动回合延时调用 stepFinalAuction；玩家可行动回合驱动 20 秒倒计时，归零视为本轮不出价；
 * - 珍贵线索拍卖：AI 按节拍自动出价，连续 2 轮静默自动结算（玩家无需充当主持人）；
 * - 任何弹窗打开时暂停推进与倒计时，关闭后恢复。
 */
export function useAuctionDriver(): void {
  const phase = useGameStore((s) => s.phase);
  const game = useGameStore((s) => s.game);
  const modal = useGameStore((s) => s.modal);
  const mpOnlineActive = useGameStore((s) => s.onlineActive);
  const challengeActive = useGameStore((s) => s.challengeActive);
  const onlineActive = mpOnlineActive || challengeActive;

  const fa = game?.finalAuction ?? null;
  const actor = fa && !fa.finished ? actorIdOf(fa) : null;
  const human = game?.players.find((p) => p.isHuman);
  const humanCanAct = Boolean(
    !onlineActive && phase === 'FINAL_AUCTION' && fa && !fa.finished && actor === HUMAN_ID && human && canPlayerAct(fa, actor, human.coins).can,
  );
  const shouldAutoStep = !onlineActive && phase === 'FINAL_AUCTION' && Boolean(fa) && !fa!.finished && !humanCanAct && modal === null;
  const humanExited = Boolean(fa && hasPassedOut(fa, HUMAN_ID));

  // 弹窗打开时冻结玩家回合计时：清空截止时间，关闭后重新给满 HUMAN_TURN_MS
  useEffect(() => {
    if (!onlineActive && modal !== null) {
      useGameStore.getState().clearHumanTimer();
    }
  }, [modal, onlineActive]);

  // 最终拍卖：AI 出价 / 未可行动玩家自动推进（每次只推进一步）
  useEffect(() => {
    if (onlineActive || !shouldAutoStep) return;
    const timer = setTimeout(() => {
      useGameStore.getState().stepFinalAuction();
    }, humanExited ? 260 : AI_TURN_DELAY_MS); // 玩家退出本场后加速播放剩余 AI 竞价
    return () => clearTimeout(timer);
  }, [shouldAutoStep, fa, modal, humanExited, onlineActive]);

  // 最终拍卖：玩家回合倒计时
  useEffect(() => {
    if (onlineActive || !humanCanAct || modal !== null) return;
    useGameStore.getState().ensureHumanTimer(Date.now());
    const interval = setInterval(() => {
      const st = useGameStore.getState();
      st.ensureHumanTimer(Date.now());
      st.tickTimer(Date.now());
    }, 250);
    return () => clearInterval(interval);
  }, [humanCanAct, modal, fa, onlineActive]);

  // 珍贵线索拍卖：AI 自动竞价节拍（玩家出价后 clueAuction 变化会重置节拍，保证给 AI 反应时间）
  const clueAuction = phase === 'CLUE_AUCTION' ? (game?.clueAuction ?? null) : null;
  const shouldTickClueMarket = !onlineActive && Boolean(clueAuction && !clueAuction.finished && modal === null);
  useEffect(() => {
    if (!shouldTickClueMarket) return;
    const timer = setTimeout(() => {
      useGameStore.getState().stepClueAuctionMarket();
    }, CLUE_MARKET_TICK_MS);
    return () => clearTimeout(timer);
  }, [shouldTickClueMarket, clueAuction, modal, onlineActive]);
}
