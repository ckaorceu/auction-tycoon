import { useEffect, useState } from 'react';

export const NARROW_VIEWPORT_QUERY = '(max-width: 680px)';

function matches(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(NARROW_VIEWPORT_QUERY).matches;
}

/** 窄屏视口（手机竖屏 / 窄窗口）：用于收敛顶栏按钮与文案，避免横向挤压 */
export function useNarrowViewport(): boolean {
  const [narrow, setNarrow] = useState<boolean>(matches);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(NARROW_VIEWPORT_QUERY);
    const onChange = () => setNarrow(mql.matches);
    setNarrow(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  return narrow;
}
