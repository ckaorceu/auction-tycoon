import { useEffect } from 'react';
import { isNativeApp } from './useLandscapeMode';
import { useGameStore } from '../store/gameStore';

/**
 * Capacitor 原生壳增强：
 * - Android 物理返回键：有弹窗则先关弹窗，否则最小化应用（不直接杀进程，避免误触退出）；
 * - 原生 APK 已在 AndroidManifest 中锁定 sensorLandscape。
 */
export function useNativeBridge(): void {
  useEffect(() => {
    if (!isNativeApp()) return;
    let disposed = false;
    let handle: { remove: () => Promise<void> } | null = null;

    void import('@capacitor/app')
      .then(({ App }) => {
        if (disposed) return;
        return App.addListener('backButton', () => {
          const st = useGameStore.getState();
          if (st.modal !== null) {
            st.closeModal();
          } else {
            void App.minimizeApp();
          }
        }).then((h) => {
          handle = h;
          if (disposed) void h.remove();
        });
      })
      .catch(() => {
        /* 非原生环境或插件缺失时静默忽略 */
      });

    return () => {
      disposed = true;
      if (handle) void handle.remove();
    };
  }, []);
}
