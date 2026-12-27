import { Capacitor, registerPlugin } from '@capacitor/core';
import { create } from 'zustand';
import { useGameStore } from '../store/gameStore';
import {
  isValidManifest,
  readSkipVersion,
  resolveManifestUrl,
  shouldPromptUpdate,
  writeSkipVersion,
  type AppVersionManifest,
} from '../utils/appUpdate';

interface AppInfo {
  versionName: string;
  versionCode: number;
  packageName?: string;
  canInstall?: boolean;
}

interface DownloadResult {
  status: 'installing' | 'need_permission' | 'install_failed';
}

interface AppUpdaterPlugin {
  getAppInfo(): Promise<AppInfo>;
  downloadAndInstall(options: { url: string; sha256: string }): Promise<DownloadResult>;
  openInstallSettings(): Promise<{ status: string }>;
  installPending(): Promise<{ status: string }>;
  cancelDownload(): Promise<{ status: string }>;
  addListener(eventName: 'downloadProgress', listenerFunc: (data: { percent: number; loaded: number; total: number }) => void): Promise<{ remove: () => Promise<void> }>;
}

const Updater = registerPlugin<AppUpdaterPlugin>('AppUpdater');

export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export type UpdateStatus = 'idle' | 'checking' | 'downloading' | 'need_permission' | 'error';

interface AppUpdaterState {
  manifest: AppVersionManifest | null;
  current: AppInfo | null;
  modalOpen: boolean;
  status: UpdateStatus;
  percent: number;
  error: string | null;
  checkForUpdate(force?: boolean): Promise<'updated' | 'up-to-date' | 'unavailable' | 'error'>;
  startDownload(): Promise<void>;
  openInstallSettings(): Promise<void>;
  installPending(): Promise<void>;
  cancelDownload(): Promise<void>;
  dismiss(): void;
  ignoreThisVersion(): void;
}

let progressAttached = false;
let cancelRequested = false;

function attachProgressListener(): void {
  if (progressAttached) return;
  progressAttached = true;
  void Updater.addListener('downloadProgress', (ev) => {
    const pct = Math.max(0, Math.min(100, Number(ev?.percent ?? 0)));
    useAppUpdaterStore.setState({ percent: pct });
  }).catch(() => {
    progressAttached = false;
  });
}

export const useAppUpdaterStore = create<AppUpdaterState>((set, get) => ({
  manifest: null,
  current: null,
  modalOpen: false,
  status: 'idle',
  percent: 0,
  error: null,

  async checkForUpdate(force = false) {
    if (!isNativeAndroid()) return 'unavailable';
    set({ status: 'checking', error: null });
    try {
      attachProgressListener();
      const current = await Updater.getAppInfo();
      const base = (import.meta.env.BASE_URL ?? '/') || '/';
      const manifestUrl = resolveManifestUrl(isNativeAndroid(), base);
      const res = await fetch(`${manifestUrl}?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`版本清单读取失败（HTTP ${res.status}）`);
      const raw: unknown = await res.json();
      if (!isValidManifest(raw)) throw new Error('版本清单格式无效');
      const prompt = shouldPromptUpdate(raw, current.versionCode, force ? null : readSkipVersion());
      set({ current, manifest: raw, modalOpen: prompt, status: 'idle', percent: 0 });
      if (prompt) {
        useGameStore.getState().closeModal();
        useGameStore.getState().toast(`发现新版本 v${raw.versionName}，可在更新弹窗中安装`, 'gold');
        return 'updated';
      }
      return 'up-to-date';
    } catch (e) {
      set({ status: 'error', error: e instanceof Error ? e.message : '检查更新失败' });
      return 'error';
    }
  },

  async startDownload() {
    const m = get().manifest;
    if (!m) return;
    cancelRequested = false;
    set({ status: 'downloading', percent: 0, error: null });
    const sources = [m.apkUrl, m.apkMirrorUrl].filter((u, i, arr): u is string => Boolean(u) && arr.indexOf(u) === i);
    let lastErr = '下载未完成';
    for (const url of sources) {
      try {
        const result = await Updater.downloadAndInstall({ url, sha256: m.sha256 });
        if (result?.status === 'installing') {
          set({ modalOpen: false, status: 'idle', percent: 100 });
          useGameStore.getState().toast('已开始安装新版本，请按系统提示完成', 'gold');
          return;
        }
        if (result?.status === 'need_permission') {
          set({ status: 'need_permission', percent: 100 });
          return;
        }
        lastErr = '无法调起系统安装，请确认已允许安装未知来源应用';
      } catch (e) {
        if (cancelRequested) {
          set({ status: 'idle', percent: 0 });
          return;
        }
        lastErr = e instanceof Error ? e.message : '网络异常，下载失败';
      }
    }
    set({ status: 'error', error: lastErr });
  },

  async openInstallSettings() {
    try {
      await Updater.openInstallSettings();
    } catch {
      useGameStore.getState().toast('无法打开安装权限设置页，请手动在系统设置中允许安装未知来源应用', 'danger');
    }
  },

  async installPending() {
    try {
      const res = await Updater.installPending();
      if (res?.status === 'installing') {
        set({ modalOpen: false, status: 'idle' });
        useGameStore.getState().toast('已开始安装新版本', 'gold');
      }
    } catch {
      // ignore
    }
  },

  async cancelDownload() {
    cancelRequested = true;
    try {
      await Updater.cancelDownload();
    } catch {
      // ignore
    }
    set({ status: 'idle', percent: 0 });
  },

  dismiss() {
    set({ modalOpen: false, status: 'idle', percent: 0, error: null });
  },

  ignoreThisVersion() {
    const m = get().manifest;
    if (m) writeSkipVersion(m.versionCode);
    set({ modalOpen: false, status: 'idle', percent: 0, error: null });
    useGameStore.getState().toast(`已忽略 v${m?.versionName ?? ''}，可在设置中再次检查更新`, 'info');
  },
}));

/** 启动后静默检查一次，并在从安装权限设置页返回时继续安装 */
export function initAppUpdater(): void {
  if (!isNativeAndroid()) return;
  void useAppUpdaterStore.getState().checkForUpdate();
  void import('@capacitor/app')
    .then(({ App }) => App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) return;
      const st = useAppUpdaterStore.getState();
      if (st.status === 'need_permission') void st.installPending();
    }))
    .catch(() => {
      // ignore
    });
}
