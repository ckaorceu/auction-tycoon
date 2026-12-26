import { useEffect } from 'react';
import { actorIdOf, canPlayerAct } from '../engine/auction';
import { AI_TURN_DELAY_MS, HUMAN_ID } from '../engine/constants';
import { useGameStore } from '../store/gameStore';

/**
 * 最终拍卖的「驱动器」：
 * - AI 回合 / 无法行动的玩家：延时自动推进 stepFinalAuction（每次只推进一步，避免同步死循环）；
 * - 玩家可行动回合：启动计时器（每 250ms ensureHumanTimer + tickTimer），归零自动放弃；
 * - 任何弹窗打开时暂停推进与倒计时，关闭后恢复。
 */
export function useAuctionDriver(): void {
  const phase = useGameStore((s) => s.phase);
  const game = useGameStore((s) => s.game);
  const modal = useGameStore((s) => s.modal);

  const fa = game?.finalAuction ?? null;
  const actor = fa && !fa.finished ? actorIdOf(fa) : null;
  const human = game?.players.find((p) => p.isHuman);
  const humanCanAct = Boolean(
    phase === 'FINAL_AUCTION' && fa && !fa.finished && actor === HUMAN_ID && human && canPlayerAct(fa, actor, human.coins).can,
  );
  const shouldAutoStep = phase === 'FINAL_AUCTION' && Boolean(fa) && !fa!.finished && !humanCanAct && modal === null;

  // 弹窗打开时冻结玩家回合计时：清空截止时间，关闭后重新给满 HUMAN_TURN_MS
  useEffect(() => {
    if (modal !== null) {
      useGameStore.getState().clearHumanTimer();
    }
  }, [modal]);

  // AI / 自动放弃推进
  useEffect(() => {
    if (!shouldAutoStep) return;
    const timer = setTimeout(() => {
      useGameStore.getState().stepFinalAuction();
    }, AI_TURN_DELAY_MS);
    return () => clearTimeout(timer);
  }, [shouldAutoStep, fa, modal]);

  // 玩家回合倒计时
  useEffect(() => {
    if (!humanCanAct || modal !== null) return;
    useGameStore.getState().ensureHumanTimer(Date.now());
    const interval = setInterval(() => {
      const st = useGameStore.getState();
      st.ensureHumanTimer(Date.now());
      st.tickTimer(Date.now());
    }, 250);
    return () => clearInterval(interval);
  }, [humanCanAct, modal, fa]);
}
