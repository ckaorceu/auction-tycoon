/** 网页版推荐下载安卓版：自动推荐弹窗记录与横幅关闭态（仅 localStorage，读写失败静默降级） */
export const ANDROID_PROMO_SEEN_KEY = 'auction-tycoon-android-promo-seen-v1';
export const ANDROID_BANNER_CLOSED_KEY = 'auction-tycoon-android-banner-closed-v1';

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStore(): KeyValueStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function isAndroidBrowser(ua: string | undefined | null): boolean {
  return typeof ua === 'string' && /android/i.test(ua);
}

/** 安卓手机浏览器（非原生 App 壳）首次访问自动推荐一次安卓版；桌面浏览器不自动弹窗 */
export function shouldAutoPromptAndroid(ua: string | undefined | null, native: boolean, seen: string | null): boolean {
  return !native && isAndroidBrowser(ua) && seen !== '1';
}

export function readPromoSeen(store: KeyValueStore | null = defaultStore()): boolean {
  try {
    return store?.getItem(ANDROID_PROMO_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function markPromoSeen(store: KeyValueStore | null = defaultStore()): void {
  try {
    store?.setItem(ANDROID_PROMO_SEEN_KEY, '1');
  } catch {
    // ignore
  }
}

export function readBannerClosed(store: KeyValueStore | null = defaultStore()): boolean {
  try {
    return store?.getItem(ANDROID_BANNER_CLOSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markBannerClosed(store: KeyValueStore | null = defaultStore()): void {
  try {
    store?.setItem(ANDROID_BANNER_CLOSED_KEY, '1');
  } catch {
    // ignore
  }
}

/** 清单拉取失败时的兜底下载源（与 public/version.json 保持一致） */
export const ANDROID_FALLBACK_SITE_URL = 'https://game.tutw.cn/downloads/auction-tycoon-android.apk';
export const ANDROID_FALLBACK_CNB_URL =
  'https://cnb.cool/ckaorceu/paimaigame/-/git/raw/main/public/downloads/auction-tycoon-android.apk';
export const ANDROID_FALLBACK_GITHUB_URL =
  'https://github.com/ckaorceu/auction-tycoon/releases/latest/download/auction-tycoon-android.apk';
