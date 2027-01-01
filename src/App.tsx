import { AnimatePresence, MotionConfig } from 'framer-motion';
import { useEffect } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GameScreen } from './components/GameScreen';
import { MatchScreen } from './components/MatchScreen';
import { MenuScreen } from './components/MenuScreen';
import { Modals } from './components/Modals';
import { SeasonEndScreen } from './components/SeasonEndScreen';
import { MpRoomLobby } from './components/MpRoomLobby';
import { OnlineAuthModal } from './components/OnlineAuthModal';
import { MpQuickMatchModal } from './components/MpQuickMatchModal';
import { MpMatchQueueModal } from './components/MpMatchQueueModal';
import { MpChallengeModal } from './components/MpChallengeModal';
import { Toasts } from './components/Toasts';
import { UpdateModal } from './components/UpdateModal';
import { useAuctionDriver } from './hooks/useAuctionDriver';
import { useGlobalHotkeys } from './hooks/useGlobalHotkeys';
import { useNativeBridge } from './hooks/useNativeBridge';
import { initAppUpdater } from './hooks/useAppUpdater';
import { useGameStore } from './store/gameStore';
import { mpController, useMpUiStore } from './online/mpController';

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
    initAppUpdater();
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const st = useMpUiStore.getState();
      if (st.boardModalOpen) st.closeBoardModal();
      else if (st.modalOpen) st.closeModal();
      else if (st.quickMatchOpen) st.setQuickMatchOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, []);

  useAuctionDriver();
  useGlobalHotkeys();
  useNativeBridge();

  const showGame = GAME_PHASES.includes(phase) && game !== null;

  return (
    <ErrorBoundary>
    <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'} transition={{ duration: 0.18, ease: [0.2, 0.75, 0.25, 1] }}>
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
        <MpQuickMatchModal />
        <MpMatchQueueModal />
        <MpChallengeModal />
        <UpdateModal />
        <Toasts />
      </div>
    </MotionConfig>
    </ErrorBoundary>
  );
}
