import { AnimatePresence, MotionConfig } from 'framer-motion';
import { useEffect } from 'react';
import { GameScreen } from './components/GameScreen';
import { MatchScreen } from './components/MatchScreen';
import { MenuScreen } from './components/MenuScreen';
import { Modals } from './components/Modals';
import { SeasonEndScreen } from './components/SeasonEndScreen';
import { MpRoomLobby } from './components/MpRoomLobby';
import { OnlineAuthModal } from './components/OnlineAuthModal';
import { Toasts } from './components/Toasts';
import { useAuctionDriver } from './hooks/useAuctionDriver';
import { useGlobalHotkeys } from './hooks/useGlobalHotkeys';
import { useNativeBridge } from './hooks/useNativeBridge';
import { useGameStore } from './store/gameStore';
import { mpController } from './online/mpController';

const GAME_PHASES = ['CLUE_PERSONAL', 'CLUE_SHARED', 'CLUE_AUCTION', 'EARLY_BID', 'FINAL_AUCTION', 'REVEAL', 'SETTLEMENT'];

export default function App() {
  const hydrated = useGameStore((s) => s.hydrated);
  const phase = useGameStore((s) => s.phase);
  const game = useGameStore((s) => s.game);
  const reduceMotion = useGameStore((s) => s.settings.reduceMotion);
  const onlineWaiting = useGameStore((s) => s.onlineActive && s.onlineMeta?.status === 'waiting');

  useEffect(() => {
    useGameStore.getState().bootstrap();
    void mpController.init();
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
            {onlineWaiting && <MpRoomLobby key="mp-lobby" />}
            {!onlineWaiting && phase === 'MENU' && <MenuScreen key="menu" />}
            {!onlineWaiting && phase === 'MATCH' && <MatchScreen key="match" />}
            {!onlineWaiting && showGame && <GameScreen key="game" />}
            {!onlineWaiting && phase === 'SEASON_END' && <SeasonEndScreen key="season-end" />}
          </AnimatePresence>
        )}
        <Modals />
        <OnlineAuthModal />
        <Toasts />
      </div>
    </MotionConfig>
  );
}
