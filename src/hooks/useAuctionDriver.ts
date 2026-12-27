import { useEffect } from 'react';
import { hasPassedOut } from '../engine/auction';
import { AI_TURN_DELAY_MS, HUMAN_ID } from '../engine/constants';
import { useGameStore } from '../store/gameStore';

/** 珍贵线索自动竞价的节拍间隔（毫秒） */
const CLUE_MARKET_TICK_MS = 1150;

/**
 * 对局自动驱动器（自由竞价版）：
 * - 最终拍卖：30 秒全局倒计时归零落槌；AI 按固定节拍自由出价（真人随时可以出价打断，无需等回合）；
 * - 珍贵线索拍卖：AI 按节拍自动出价；
 * - 任何弹窗打开时暂停倒计时与推进，关闭后恢复。
 */
export function useAuctionDriver(): void {
  const phase = useGameStore((s) => s.phase);
  const game = useGameStore((s) => s.game);
  const modal = useGameStore((s) => s.modal);
  const mpOnlineActive = useGameStore((s) => s.onlineActive);
  const challengeActive = useGameStore((s) => s.challengeActive);
  const onlineActive = mpOnlineActive || challengeActive;

  const fa = phase === 'FINAL_AUCTION' ? (game?.finalAuction ?? null) : null;
  const finalRunning = !onlineActive && Boolean(fa && !fa.finished);
  const humanExited = Boolean(fa && hasPassedOut(fa, HUMAN_ID));
  const stepCount = game?.stepCount ?? 0;

  // 弹窗打开时冻结倒计时：清空截止时间，关闭后重新给满 30 秒窗口
  useEffect(() => {
    if (!onlineActive && modal !== null) {
      useGameStore.getState().clearHumanTimer();
    }
  }, [modal, onlineActive]);

  // 最终拍卖：全局倒计时推进（任何时刻都在走，不因为轮到谁就暂停）
  useEffect(() => {
    if (!finalRunning || modal !== null) return;
    useGameStore.getState().ensureHumanTimer(Date.now());
    const interval = setInterval(() => {
      useGameStore.getState().tickTimer(Date.now());
    }, 200);
    return () => clearInterval(interval);
  }, [finalRunning, modal, onlineActive]);

  // 最终拍卖：AI 自由出价节拍（真人退出本场后加速收尾）
  useEffect(() => {
    if (!finalRunning || modal !== null) return;
    const timer = setTimeout(() => {
      useGameStore.getState().stepFinalAuction();
    }, humanExited ? 320 : AI_TURN_DELAY_MS);
    return () => clearTimeout(timer);
  }, [finalRunning, modal, stepCount, humanExited, onlineActive]);

  // 珍贵线索拍卖：AI 自动竞价节拍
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
