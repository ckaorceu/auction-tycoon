import { AnimatePresence, motion } from 'framer-motion';
import { useGameStore } from '../store/gameStore';
import { useCompactLandscape } from '../hooks/useCompactLandscape';
import { ClueAuctionPanel } from './ClueAuctionPanel';
import { CluePersonalPanel } from './CluePersonalPanel';
import { ClueSharedPanel } from './ClueSharedPanel';
import { EarlyBidPanel } from './EarlyBidPanel';
import { FinalAuctionPanel } from './FinalAuctionPanel';
import { GameTopBar } from './GameTopBar';
import { GridChassis } from './GridChassis';
import { PlayerRail } from './PlayerRail';
import { RevealPanel } from './RevealPanel';
import { SettlementPanel } from './SettlementPanel';

/** 对局主界面（工业卡匣风）：顶栏 + 左侧席位轨 + 中央金属盲盒舱 + 右侧阶段操作舱 */
export function GameScreen() {
  const phase = useGameStore((s) => s.phase);
  const compact = useCompactLandscape();
  const wideSide = phase === 'REVEAL' || phase === 'SETTLEMENT';

  return (
    <motion.main
      className={`screen game-screen ic-game${wideSide ? ' is-wide-side' : ''}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
    >
      <GameTopBar />
      <div className="ic-game-body">
        <PlayerRail />
        <GridChassis />
        <div className="ic-chassis ic-side-chassis">
          <span className="ic-rivet tl" aria-hidden="true" />
          <span className="ic-rivet tr" aria-hidden="true" />
          <span className="ic-rivet br" aria-hidden="true" />
          <div className="ic-side-screen">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={phase}
                className="ic-phase-wrap"
                initial={compact ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={compact ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={{ duration: compact ? 0.08 : 0.16, ease: 'easeOut' }}
              >
                {phase === 'CLUE_PERSONAL' && <CluePersonalPanel />}
                {phase === 'CLUE_SHARED' && <ClueSharedPanel />}
                {phase === 'CLUE_AUCTION' && <ClueAuctionPanel />}
                {phase === 'EARLY_BID' && <EarlyBidPanel />}
                {phase === 'FINAL_AUCTION' && <FinalAuctionPanel />}
                {phase === 'REVEAL' && <RevealPanel />}
                {phase === 'SETTLEMENT' && <SettlementPanel />}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </motion.main>
  );
}
