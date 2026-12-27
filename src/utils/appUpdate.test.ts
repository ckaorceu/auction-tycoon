import { afterEach, describe, expect, it } from 'vitest';
import {
  fmtBytes,
  isNewerVersion,
  isValidManifest,
  readSkipVersion,
  shouldPromptUpdate,
  SKIP_VERSION_KEY,
  writeSkipVersion,
  type AppVersionManifest,
  resolveManifestUrl,
  ANDROID_VERSION_MANIFEST_URL,
} from './appUpdate';

const manifest: AppVersionManifest = {
  versionName: '1.7.0',
  versionCode: 8,
  apkUrl: 'https://game.tutw.cn/downloads/auction-tycoon-android.apk',
  apkMirrorUrl: 'https://github.com/ckaorceu/auction-tycoon/releases/download/android-v1.1.0/auction-tycoon-android.apk',
  sha256: 'a'.repeat(64),
  size: 7035538,
  notes: '测试更新',
};

describe('安卓应用内更新版本清单校验', () => {
  const store = new Map<string, string>();
  const origLocal = globalThis.localStorage;
  const fakeLocal = {
    get length() { return store.size; },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => [...store.keys()][i] ?? null,
    removeItem: (k: string) => { store.delete(k); },
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
  } as Storage;

  afterEach(() => {
    writeSkipVersion(null);
    Object.defineProperty(globalThis, 'localStorage', { value: origLocal, configurable: true, writable: true });
  });

  const installLocal = (): void => {
    store.clear();
    Object.defineProperty(globalThis, 'localStorage', { value: fakeLocal, configurable: true, writable: true });
  };

  it('仅当远端版本更高且未被忽略时提示更新', () => {
    expect(isNewerVersion(8, 7)).toBe(true);
    expect(isNewerVersion(7, 7)).toBe(false);
    expect(isNewerVersion(6, 7)).toBe(false);
    expect(shouldPromptUpdate(manifest, 7, null)).toBe(true);
    expect(shouldPromptUpdate(manifest, 8, null)).toBe(false);
    expect(shouldPromptUpdate(manifest, 7, 8)).toBe(false);
    expect(shouldPromptUpdate(null, 7, null)).toBe(false);
  });

  it('忽略版本持久化后可读取并清除', () => {
    installLocal();
    expect(readSkipVersion()).toBeNull();
    writeSkipVersion(8);
    expect(readSkipVersion()).toBe(8);
    expect(shouldPromptUpdate(manifest, 7, readSkipVersion())).toBe(false);
    writeSkipVersion(null);
    expect(localStorage.getItem(SKIP_VERSION_KEY)).toBeNull();
  });

  it('拒绝非法清单（非 HTTPS、错误 SHA-256、非整数版本号）', () => {
    expect(isValidManifest(manifest)).toBe(true);
    expect(isValidManifest({ ...manifest, apkUrl: 'http://insecure.example.com/a.apk' })).toBe(false);
    expect(isValidManifest({ ...manifest, sha256: 'short' })).toBe(false);
    expect(isValidManifest({ ...manifest, versionCode: 7.5 })).toBe(false);
    expect(isValidManifest({})).toBe(false);
    expect(fmtBytes(7035538)).toBe('6.7 MB');
    expect(fmtBytes(51200)).toBe('50 KB');
  });

  it('安卓原生从线上域名读取更新清单，网页端走站点相对路径', () => {
    expect(ANDROID_VERSION_MANIFEST_URL).toBe('https://game.tutw.cn/version.json');
    expect(resolveManifestUrl(true, '/')).toBe('https://game.tutw.cn/version.json');
    expect(resolveManifestUrl(false, '/')).toBe('/version.json');
    expect(resolveManifestUrl(false, '/sub')).toBe('/sub/version.json');
    expect(resolveManifestUrl(false, '/sub/')).toBe('/sub/version.json');
  });
});
