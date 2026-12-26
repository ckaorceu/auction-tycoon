import { useEffect, useState } from 'react';

export const COMPACT_LANDSCAPE_QUERY = '(orientation: landscape) and (max-height: 560px)';

function matches(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(COMPACT_LANDSCAPE_QUERY).matches;
}

/** 是否处于手机横屏（横向且视口高度 ≤ 560px）紧凑单屏模式 */
export function useCompactLandscape(): boolean {
  const [compact, setCompact] = useState<boolean>(matches);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(COMPACT_LANDSCAPE_QUERY);
    const onChange = () => setCompact(mql.matches);
    setCompact(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  return compact;
}
