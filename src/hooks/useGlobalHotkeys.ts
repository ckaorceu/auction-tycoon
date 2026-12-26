import { useEffect } from 'react';
import { useGameStore } from '../store/gameStore';

const GAME_PHASES = ['CLUE_PERSONAL', 'CLUE_SHARED', 'CLUE_AUCTION', 'EARLY_BID', 'FINAL_AUCTION', 'REVEAL', 'SETTLEMENT'];

/**
 * 全局快捷键：
 * - C：打开 / 关闭线索记录（对局中）
 * - Esc：关闭当前弹窗
 * 最终拍卖的 空格 / Enter / P 由 FinalAuctionPanel 单独监听（需要访问输入框状态）。
 */
export function useGlobalHotkeys(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const st = useGameStore.getState();
      const target = e.target as HTMLElement | null;
      const typing = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable));

      if (e.key === 'Escape') {
        if (st.modal !== null) {
          e.preventDefault();
          st.closeModal();
        }
        return;
      }
      if (typing) return;
      if (e.key === 'c' || e.key === 'C') {
        if (st.modal === 'clues') {
          st.closeModal();
          e.preventDefault();
        } else if (st.modal === null && st.game && GAME_PHASES.includes(st.phase)) {
          st.openModal('clues');
          e.preventDefault();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
