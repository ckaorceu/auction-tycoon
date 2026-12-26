import { useCallback, useEffect, useState } from 'react';
import { useGameStore } from '../store/gameStore';

interface OrientationLockLike {
  lock?: (orientation: string) => Promise<void>;
  unlock?: () => void;
}

function getOrientation(): OrientationLockLike | null {
  if (typeof screen === 'undefined') return null;
  return (screen as unknown as { orientation?: OrientationLockLike }).orientation ?? null;
}

/** 是否运行在 Capacitor 原生壳内（原生 APK 已通过 AndroidManifest 锁定横屏，无需再显示切换按钮） */
export function isNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
}

/**
 * 网页端横屏切换：
 * - 进入：尝试 requestFullscreen（安卓 Chrome 上隐藏地址栏，释放纵向空间）→ screen.orientation.lock('landscape')；
 * - 退出：screen.orientation.unlock() 并退出全屏；
 * - 浏览器不支持方向锁定时优雅降级：仍然切到全屏并提示用户横持手机，不报错、不阻塞。
 */
export function useLandscapeMode() {
  const toast = useGameStore((s) => s.toast);
  const [lockedLandscape, setLockedLandscape] = useState<boolean>(() => {
    if (typeof screen === 'undefined' || !getOrientation()) return false;
    const type = (screen.orientation as ScreenOrientation).type ?? '';
    return type.startsWith('landscape');
  });

  useEffect(() => {
    const onChange = () => {
      const ori = (screen.orientation as ScreenOrientation | undefined)?.type ?? '';
      setLockedLandscape(ori.startsWith('landscape'));
    };
    window.addEventListener('orientationchange', onChange);
    if (screen.orientation) screen.orientation.addEventListener('change', onChange);
    return () => {
      window.removeEventListener('orientationchange', onChange);
      if (screen.orientation) screen.orientation.removeEventListener('change', onChange);
    };
  }, []);

  const toggleLandscape = useCallback(async () => {
    const ori = getOrientation();
    if (lockedLandscape) {
      try {
        ori?.unlock?.();
      } catch {
        /* 部分浏览器 unlock 不可用时忽略 */
      }
      if (typeof document !== 'undefined' && document.fullscreenElement && document.exitFullscreen) {
        try {
          await document.exitFullscreen();
        } catch {
          /* 忽略 */
        }
      }
      setLockedLandscape(false);
      toast('已退出横屏锁定', 'info');
      return;
    }

    let lockedOk = false;
    if (ori && typeof ori.lock === 'function') {
      try {
        if (typeof document !== 'undefined' && !document.fullscreenElement && document.documentElement.requestFullscreen) {
          try {
            await document.documentElement.requestFullscreen();
          } catch {
            /* 全屏被拒仍可尝试锁屏方向（部分浏览器要求在全屏中） */
          }
        }
        await ori.lock('landscape');
        lockedOk = true;
      } catch {
        lockedOk = false;
      }
    } else if (typeof document !== 'undefined' && !document.fullscreenElement && document.documentElement.requestFullscreen) {
      try {
        await document.documentElement.requestFullscreen();
      } catch {
        /* 忽略 */
      }
    }

    setLockedLandscape(lockedOk || (typeof screen !== 'undefined' && (screen.orientation as ScreenOrientation | undefined)?.type?.startsWith('landscape') === true));
    toast(
      lockedOk
        ? '已锁定横屏模式，横持手机体验更佳'
        : '已切换横屏适配：当前浏览器不支持强制旋转，请手动横持手机并关闭系统方向锁定',
      lockedOk ? 'gold' : 'info',
    );
  }, [lockedLandscape, toast]);

  return { landscapeActive: lockedLandscape, toggleLandscape };
}
