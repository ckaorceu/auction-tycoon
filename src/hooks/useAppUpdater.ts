import { Capacitor, registerPlugin } from '@capacitor/core';
import { create } from 'zustand';
import { useGameStore } from '../store/gameStore';
import {
  ANDROID_VERSION_MANIFEST_URLS,
  APP_INFO_TIMEOUT_MS,
  fetchManifest,
  isValidManifest,
  manifestDownloadSources,
  readSkipVersion,
  resolveManifestUrl,
  shouldPromptUpdate,
  toUpdateError,
  withTimeout,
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

/** 安卓端清单回退链：CNB → 线上域名，全部失败时抛出最后一个错误 */
async function fetchAndroidManifest(): Promise<AppVersionManifest> {
  let lastErr: unknown = null;
  for (const url of ANDROID_VERSION_MANIFEST_URLS) {
    try {
      return await fetchManifest(url);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('网络异常，无法连接更新服务器');
}

export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export type UpdateStatus = 'idle' | 'checking' | 'downloading' | 'need_permission' | 'error';
export type CheckResult = 'updated' | 'up-to-date' | 'unavailable' | 'error';

interface AppUpdaterState {
  manifest: AppVersionManifest | null;
  current: AppInfo | null;
  modalOpen: boolean;
  status: UpdateStatus;
  percent: number;
  error: string | null;
  checkForUpdate(force?: boolean): Promise<CheckResult>;
  startDownload(): Promise<void>;
  openInstallSettings(): Promise<void>;
  installPending(): Promise<void>;
  cancelDownload(): Promise<void>;
  dismiss(): void;
  ignoreThisVersion(): void;
}

let progressAttached = false;
let cancelRequested = false;
let inflightCheck: Promise<CheckResult> | null = null;
let inflightForce = false;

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
    if (get().status === 'downloading') {
      set({ error: '正在下载更新，请先完成或取消当前下载' });
      return 'error';
    }
    if (inflightCheck) {
      if (force && !inflightForce) {
        // 启动时的静默检查尚未结束：等它完成后按手动语义（忽略已跳过版本）重新检查一次
        return inflightCheck.then(() => get().checkForUpdate(true));
      }
      return inflightCheck;
    }
    inflightForce = force;
    const run = (async (): Promise<CheckResult> => {
      set({ status: 'checking', error: null });
      try {
        attachProgressListener();
        const current = await withTimeout(Updater.getAppInfo(), APP_INFO_TIMEOUT_MS, '读取当前版本超时，请重试');
        if (!current || !Number.isInteger(current.versionCode) || current.versionCode <= 0) {
          throw new Error('无法读取当前安装版本，请重新打开应用后再试');
        }
        const base = (import.meta.env.BASE_URL ?? '/') || '/';
        // 安卓端更新清单优先从 CNB 拉取，失败再回退线上域名
        const manifest = isNativeAndroid()
          ? await fetchAndroidManifest()
          : await fetchManifest(resolveManifestUrl(false, base));
        if (!isValidManifest(manifest)) throw new Error('版本清单格式无效');
        const prompt = shouldPromptUpdate(manifest, current.versionCode, force ? null : readSkipVersion());
        set({ current, manifest, modalOpen: prompt, status: 'idle', percent: 0 });
        if (prompt) {
          useGameStore.getState().closeModal();
          useGameStore.getState().toast(`发现新版本 v${manifest.versionName}，可在更新弹窗中安装`, 'gold');
          return 'updated';
        }
        return 'up-to-date';
      } catch (e) {
        set({ status: 'error', error: toUpdateError(e, '检查更新失败') });
        return 'error';
      }
    })().finally(() => {
      inflightCheck = null;
      inflightForce = false;
    });
    inflightCheck = run;
    return run;
  },

  async startDownload() {
    const m = get().manifest;
    if (!m) return;
    cancelRequested = false;
    set({ status: 'downloading', percent: 0, error: null });
    const sources = manifestDownloadSources(m);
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
let updaterInitialized = false;
export function initAppUpdater(): void {
  if (updaterInitialized) return;
  if (!isNativeAndroid()) return;
  updaterInitialized = true;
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
