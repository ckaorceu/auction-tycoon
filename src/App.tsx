import { AnimatePresence, MotionConfig } from 'framer-motion';
import { useEffect } from 'react';
import { GameScreen } from './components/GameScreen';
import { MatchScreen } from './components/MatchScreen';
import { MenuScreen } from './components/MenuScreen';
import { Modals } from './components/Modals';
import { SeasonEndScreen } from './components/SeasonEndScreen';
import { Toasts } from './components/Toasts';
import { useAuctionDriver } from './hooks/useAuctionDriver';
import { useGlobalHotkeys } from './hooks/useGlobalHotkeys';
import { useNativeBridge } from './hooks/useNativeBridge';
import { useGameStore } from './store/gameStore';

const GAME_PHASES = ['CLUE_PERSONAL', 'CLUE_SHARED', 'CLUE_AUCTION', 'EARLY_BID', 'FINAL_AUCTION', 'REVEAL', 'SETTLEMENT'];

export default function App() {
  const hydrated = useGameStore((s) => s.hydrated);
  const phase = useGameStore((s) => s.phase);
  const game = useGameStore((s) => s.game);
  const reduceMotion = useGameStore((s) => s.settings.reduceMotion);

  useEffect(() => {
    useGameStore.getState().bootstrap();
  }, []);

  useAuctionDriver();
  useGlobalHotkeys();
  useNativeBridge();

  const showGame = GAME_PHASES.includes(phase) && game !== null;

  return (
    <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>
      <div className={`app${reduceMotion ? ' reduce-motion' : ''}`}>
        {!hydrated ? (
          <div className="boot-screen">
            <div className="hero-emblem">拍</div>
            <p>正在开启拍卖行……</p>
          </div>
        ) : (
          <AnimatePresence mode="wait" initial={false}>
            {phase === 'MENU' && <MenuScreen key="menu" />}
            {phase === 'MATCH' && <MatchScreen key="match" />}
            {showGame && <GameScreen key="game" />}
            {phase === 'SEASON_END' && <SeasonEndScreen key="season-end" />}
          </AnimatePresence>
        )}
        <Modals />
        <Toasts />
      </div>
    </MotionConfig>
  );
}
