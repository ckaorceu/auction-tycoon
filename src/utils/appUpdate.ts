export interface AppVersionManifest {
  versionName: string;
  versionCode: number;
  apkUrl: string;
  apkSiteUrl?: string;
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

function isHttpsUrl(value: unknown): value is string {
  return typeof value === 'string' && /^https:\/\//.test(value);
}

export function isValidManifest(raw: unknown): raw is AppVersionManifest {
  if (!raw || typeof raw !== 'object') return false;
  const m = raw as Partial<AppVersionManifest>;
  return (
    typeof m.versionName === 'string' && m.versionName.length > 0 &&
    Number.isInteger(m.versionCode) && (m.versionCode ?? 0) > 0 &&
    isHttpsUrl(m.apkUrl) &&
    (m.apkSiteUrl === undefined || isHttpsUrl(m.apkSiteUrl)) &&
    (m.apkMirrorUrl === undefined || isHttpsUrl(m.apkMirrorUrl)) &&
    typeof m.sha256 === 'string' && /^[a-fA-F0-9]{64}$/.test(m.sha256)
  );
}

/**
 * 下载源优先级：清单主源（新版为 CNB）→ 站点镜像 → GitHub 备用。
 * 仅保留 HTTPS 地址并去重，下载时逐源尝试，失败自动回退且由原生端校验 SHA-256。
 */
export function manifestDownloadSources(
  m: Pick<AppVersionManifest, 'apkUrl' | 'apkSiteUrl' | 'apkMirrorUrl'>,
): string[] {
  const out: string[] = [];
  for (const u of [m.apkUrl, m.apkSiteUrl, m.apkMirrorUrl]) {
    if (isHttpsUrl(u) && !out.includes(u)) out.push(u);
  }
  return out;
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
/** 更新优先走 CNB 国内源，失败再回退线上域名 */
export const CNB_VERSION_MANIFEST_URL = 'https://cnb.cool/ckaorceu/paimaigame/-/git/raw/main/public/version.json';
export const ANDROID_VERSION_MANIFEST_URLS = [CNB_VERSION_MANIFEST_URL, ANDROID_VERSION_MANIFEST_URL];

export function resolveManifestUrl(isNative: boolean, baseUrl: string): string {
  if (isNative) return ANDROID_VERSION_MANIFEST_URL;
  const prefix = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return `${prefix}version.json`;
}

export const MANIFEST_TIMEOUT_MS = 12000;
export const APP_INFO_TIMEOUT_MS = 6000;
export const TIMEOUT_MESSAGE = '请求超时，请检查网络后重试';

/** Promise 超时保护：防止原生方法异常或网络挂起时界面永远停在「检查中…」 */
export function withTimeout<T>(promise: Promise<T>, ms: number, message = TIMEOUT_MESSAGE): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(message));
    }, ms);
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** 拉取并校验更新清单，对网络异常、超时、HTTP 错误、解析失败给出可读的中文提示 */
export async function fetchManifest(url: string, timeoutMs = MANIFEST_TIMEOUT_MS): Promise<AppVersionManifest> {
  const requestUrl = `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`;
  let res: Response;
  try {
    res = await withTimeout(fetch(requestUrl, { cache: 'no-store' }), timeoutMs, TIMEOUT_MESSAGE);
  } catch (e) {
    if (e instanceof Error && e.message === TIMEOUT_MESSAGE) throw e;
    throw new Error('网络异常，无法连接更新服务器');
  }
  if (!res.ok) throw new Error(`版本清单读取失败（HTTP ${res.status}）`);
  let raw: unknown;
  try {
    raw = await res.json();
  } catch {
    throw new Error('版本清单解析失败，请稍后重试');
  }
  if (!isValidManifest(raw)) throw new Error('版本清单格式无效');
  return raw;
}

export function toUpdateError(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}
