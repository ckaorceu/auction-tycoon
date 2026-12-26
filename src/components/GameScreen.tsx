import { AnimatePresence, motion } from 'framer-motion';
import { useGameStore } from '../store/gameStore';
import { BidLog } from './BidLog';
import { BlindBoxGrid } from './BlindBoxGrid';
import { ClueAuctionPanel } from './ClueAuctionPanel';
import { CluePersonalPanel } from './CluePersonalPanel';
import { ClueSharedPanel } from './ClueSharedPanel';
import { EarlyBidPanel } from './EarlyBidPanel';
import { FinalAuctionPanel } from './FinalAuctionPanel';
import { GameTopBar } from './GameTopBar';
import { PlayersPanel } from './PlayersPanel';
import { RevealPanel } from './RevealPanel';
import { SettlementPanel } from './SettlementPanel';
import { ValuationPanel } from './ValuationPanel';

/** 对局主界面：顶栏 + 左（盲盒格子图 / 估值罗盘）+ 中（当前阶段面板）+ 右（竞拍席 / 竞价日志） */
export function GameScreen() {
  const phase = useGameStore((s) => s.phase);

  return (
    <motion.main
      className="screen game-screen"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
    >
      <GameTopBar />
      <div className="game-grid">
        <div className="game-col game-col-left">
          <BlindBoxGrid />
          <ValuationPanel />
        </div>
        <div className="game-col game-col-center">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={phase}
              className="phase-wrap"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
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
        <div className="game-col game-col-right">
          <PlayersPanel />
          <BidLog />
        </div>
      </div>
    </motion.main>
  );
}
