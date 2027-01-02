import { describe, expect, it } from 'vitest';
import {
  ANDROID_BANNER_CLOSED_KEY,
  ANDROID_FALLBACK_CNB_URL,
  ANDROID_FALLBACK_GITHUB_URL,
  ANDROID_FALLBACK_SITE_URL,
  ANDROID_PROMO_SEEN_KEY,
  isAndroidBrowser,
  markBannerClosed,
  markPromoSeen,
  readBannerClosed,
  readPromoSeen,
  shouldAutoPromptAndroid,
  type KeyValueStore,
} from './androidPromo';

function memoryStore(): KeyValueStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  };
}

describe('androidPromo 网页版安卓版推荐', () => {
  it('仅识别安卓浏览器 UA，桌面与 iOS 不触发自动推荐', () => {
    const androidUa = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36';
    expect(isAndroidBrowser(androidUa)).toBe(true);
    expect(isAndroidBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe(false);
    expect(isAndroidBrowser('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe(false);
    expect(isAndroidBrowser(undefined)).toBe(false);
    expect(isAndroidBrowser('')).toBe(false);

    expect(shouldAutoPromptAndroid(androidUa, false, null)).toBe(true);
    expect(shouldAutoPromptAndroid(androidUa, false, '1')).toBe(false);
    expect(shouldAutoPromptAndroid(androidUa, true, null)).toBe(false);
    expect(shouldAutoPromptAndroid('Mozilla/5.0 (Windows NT 10.0)', false, null)).toBe(false);
  });

  it('已读标记与推荐条关闭态可持久化，存储异常时静默降级', () => {
    const store = memoryStore();
    expect(readPromoSeen(store)).toBe(false);
    markPromoSeen(store);
    expect(store.map.get(ANDROID_PROMO_SEEN_KEY)).toBe('1');
    expect(readPromoSeen(store)).toBe(true);

    expect(readBannerClosed(store)).toBe(false);
    markBannerClosed(store);
    expect(store.map.get(ANDROID_BANNER_CLOSED_KEY)).toBe('1');
    expect(readBannerClosed(store)).toBe(true);

    const broken: KeyValueStore = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(readPromoSeen(broken)).toBe(false);
    expect(readBannerClosed(broken)).toBe(false);
    expect(() => markPromoSeen(broken)).not.toThrow();
    expect(() => markBannerClosed(broken)).not.toThrow();
    expect(readPromoSeen(null)).toBe(false);
  });

  it('兜底下载源均为 HTTPS 且指向 APK', () => {
    for (const url of [ANDROID_FALLBACK_SITE_URL, ANDROID_FALLBACK_CNB_URL, ANDROID_FALLBACK_GITHUB_URL]) {
      expect(url).toMatch(/^https:\/\//);
      expect(url).toMatch(/auction-tycoon-android\.apk$/);
    }
  });
});
