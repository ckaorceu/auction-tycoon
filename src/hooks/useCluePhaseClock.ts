import { useEffect, useRef, useState } from 'react';
import { useGameStore } from '../store/gameStore';

/** 线索三阶段倒计时：联机读 onlineMeta.deadline（按服务器时钟偏移校正），本地/轻联机读 game.phaseDeadline；弹窗暂停期间定格剩余时间 */
export function useCluePhaseClock(totalMs: number) {
  const onlineActive = useGameStore((s) => s.onlineActive);
  const onlineClockOffset = useGameStore((s) => s.onlineClockOffset);
  const onlineDeadline = useGameStore((s) => s.onlineMeta?.deadline ?? null);
  const gameDeadline = useGameStore((s) => s.game?.phaseDeadline ?? null);
  const [now, setNow] = useState<number>(() => Date.now());
  const lastRemainRef = useRef<number>(totalMs);

  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(iv);
  }, []);

  const rawDeadline = onlineActive ? onlineDeadline : gameDeadline;
  const clockNow = onlineActive ? now + onlineClockOffset : now;
  const computedMs = rawDeadline !== null ? Math.max(0, rawDeadline - clockNow) : lastRemainRef.current;
  if (rawDeadline !== null) lastRemainRef.current = computedMs;
  const remainMs = computedMs;
  const pct = Math.max(0, Math.min(100, (remainMs / totalMs) * 100));
  return { seconds: Math.ceil(remainMs / 1000), pct, remainMs };
}
