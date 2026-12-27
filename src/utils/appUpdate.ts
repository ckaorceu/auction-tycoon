export interface AppVersionManifest {
  versionName: string;
  versionCode: number;
  apkUrl: string;
  apkMirrorUrl?: string;
  sha256: string;
  size?: number;
  notes?: string;
  publishedAt?: string;
}

export const SKIP_VERSION_KEY = 'auction-tycoon-skip-version-v1';

export function isNewerVersion(remoteCode: number, currentCode: number): boolean {
  return Number.isInteger(remoteCode) && Number.isInteger(currentCode) && remoteCode > currentCode;
}

export function isValidManifest(raw: unknown): raw is AppVersionManifest {
  if (!raw || typeof raw !== 'object') return false;
  const m = raw as Partial<AppVersionManifest>;
  return (
    typeof m.versionName === 'string' && m.versionName.length > 0 &&
    Number.isInteger(m.versionCode) && (m.versionCode ?? 0) > 0 &&
    typeof m.apkUrl === 'string' && /^https:\/\//.test(m.apkUrl) &&
    typeof m.sha256 === 'string' && /^[a-fA-F0-9]{64}$/.test(m.sha256)
  );
}

export function shouldPromptUpdate(
  manifest: AppVersionManifest | null,
  currentCode: number,
  skipCode: number | null,
): boolean {
  return Boolean(
    manifest &&
    isValidManifest(manifest) &&
    isNewerVersion(manifest.versionCode, currentCode) &&
    manifest.versionCode !== skipCode,
  );
}

export function readSkipVersion(): number | null {
  try {
    const raw = localStorage.getItem(SKIP_VERSION_KEY);
    const n = raw === null ? NaN : Number(raw);
    return Number.isInteger(n) ? n : null;
  } catch {
    return null;
  }
}

export function writeSkipVersion(code: number | null): void {
  try {
    if (code === null) localStorage.removeItem(SKIP_VERSION_KEY);
    else localStorage.setItem(SKIP_VERSION_KEY, String(code));
  } catch {
    // ignore
  }
}

export function fmtBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** 安卓原生 WebView 的页面由本地安装包提供，更新清单必须走线上域名才能发现新版本 */
export const ANDROID_VERSION_MANIFEST_URL = 'https://game.tutw.cn/version.json';

export function resolveManifestUrl(isNative: boolean, baseUrl: string): string {
  if (isNative) return ANDROID_VERSION_MANIFEST_URL;
  const prefix = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return `${prefix}version.json`;
}
